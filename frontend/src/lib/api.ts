// Typed access to the Flask API. Every page goes through these functions.

/** Must match API_VERSION in inventory/app.py. */
export const EXPECTED_API_VERSION = 3;

export type Direction = "IN" | "OUT";
export type MovementType = "OPENING" | Direction;

export interface Config {
  shop: string;
  place: string;
  branch: string;
  today: string;
  products: number;
  reasons?: Record<Direction, string[]>;
  api_version?: number;
}

export interface Product {
  id: number;
  code: string;
  description: string;
  brand: string;
  unit: string;
  created_at: string;
  opening: number;
  stock_in: number;
  stock_out: number;
  balance: number;
  barcodes?: string[];
}

export interface Movement {
  id: number;
  product_id: number;
  date: string;
  type: MovementType;
  qty: number;
  voucher_no: string;
  branch: string;
  party: string;
  note: string;
  created_at: string;
  reason: string;
  remarks: string;
  code?: string;
  description?: string;
  balance?: number;
}

export interface Summary {
  products: number;
  today: string;
  moved_today: { in: number; out: number };
  stock: { units: number; products: number };
  recent: Movement[];
}

export interface Ledger {
  balance_bf: number;
  rows: (Movement & { balance: number })[];
  total_receipts: number;
  total_issues: number;
  closing: number;
  product: Product;
}

export interface History {
  total: number;
  rows: Movement[];
}

export interface BarcodeLink {
  barcode: string;
  product_id: number;
  code: string;
  description: string;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError("Can't reach the stock register. Check that the app window (run.bat) is still open.", 0);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // An HTML error page: usually an older server that doesn't know this request.
    if (!res.ok) {
      throw new ApiError(
        res.status === 404 || res.status === 405
          ? "The server is an older version that doesn't support this. Close the app window and start run.bat again."
          : `The server answered with an error (${res.status}).`,
        res.status,
      );
    }
  }
  if (!res.ok) throw new ApiError(String(data.error || `Something went wrong (${res.status})`), res.status, data);
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const qs = (params: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  return p.toString();
};

export const api = {
  config: () => request<Config>("/api/config"),
  summary: () => request<Summary>("/api/summary?limit=10"),
  products: () => request<Product[]>("/api/products?limit=5000"),
  search: (q: string, limit = 20) => request<Product[]>(`/api/products?${qs({ q, limit })}`),
  product: (id: number) => request<Product>(`/api/products/${id}`),
  updateProduct: (id: number, body: { description?: string; brand?: string }) =>
    request<Product>(`/api/products/${id}`, json("PATCH", body)),
  addProduct: (body: { code: string; description: string; brand: string; barcode?: string }) =>
    request<Product>("/api/products", json("POST", body)),
  /** Resolves to null when the code / barcode is unknown. */
  lookup: async (code: string) => {
    try {
      return await request<Product>(`/api/lookup?${qs({ code })}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  saveMovement: (body: {
    type: Direction; reason: string; date: string; party: string; voucher_no: string;
    remarks: string; branch: string; items: { product_id: number; qty: number }[];
  }) => request<{ saved: number; ids: number[] }>("/api/movements", json("POST", body)),
  deleteMovement: (id: number) => request<{ ok: true }>(`/api/movements/${id}`, { method: "DELETE" }),
  ledger: (productId: number, from = "", to = "", type = "") =>
    request<Ledger>(`/api/ledger?${qs({ product_id: productId, from, to, type })}`),
  ledgerExcelUrl: (productId: number, from = "", to = "", type = "") =>
    `/api/ledger.xlsx?${qs({ product_id: productId, from, to, type })}`,
  history: (f: { from?: string; to?: string; type?: string; q?: string; limit: number; offset: number }) =>
    request<History>(`/api/movements?${qs(f)}`),
  setOpening: (productId: number, qty: number, date: string) =>
    request<Product>("/api/opening", json("POST", { product_id: productId, qty, date })),
  barcodes: () => request<BarcodeLink[]>("/api/barcodes"),
  linkBarcode: (barcode: string, productId: number, move = false) =>
    request<Product>("/api/barcodes", json("POST", { barcode, product_id: productId, move })),
  unlinkBarcode: (barcode: string) =>
    request<{ ok: true }>(`/api/barcodes/${encodeURIComponent(barcode)}`, { method: "DELETE" }),
  parties: (q: string) => request<string[]>(`/api/parties?${qs({ q })}`),
  upload: <T,>(path: string, form: FormData) => request<T>(path, { method: "POST", body: form }),
};
