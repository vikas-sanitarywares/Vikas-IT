// Typed access to the Flask API. Every page goes through these functions.
import { hold } from "./update";
import { BAD_BRANCH_EVENT, useBranchStore } from "./branch";
import { slimExcel } from "./slimExcel";

/** Must match API_VERSION in inventory/app.py. */
export const EXPECTED_API_VERSION = 19;

export type Direction = "IN" | "OUT";
/** RESERVED / RELEASED appear in Movement History only: they move no stock. */
export type MovementType = "OPENING" | Direction | "RESERVED" | "RELEASED";

export interface Config {
  shop: string;
  place: string;
  /** The branch this screen works in; "" = all branches (admin only). */
  branch: string;
  branches: string[];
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
  /** Everything in stock, reserved units included. */
  balance: number;
  /** How many of the balance are held for customers. */
  reserved: number;
  barcodes?: string[];
  /** Only for an admin viewing all branches: this product in every branch. */
  by_branch?: { branch: string; stock_in: number; stock_out: number; balance: number; reserved: number }[];
  /** From a scan lookup: how many units one scan stands for (a "2P…" box = 2). */
  scan_units?: number;
}

/** The details of an entry an admin can correct. */
export interface MovementDetails { date: string; qty: number; reason: string; party: string; voucher_no: string; remarks: string }
export interface MovementEdit { at: string; by: string; changes: Partial<Record<keyof MovementDetails, [string | number, string | number]>> }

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
  /** A sale made before its stock was entered ("Sell anyway"). */
  early?: boolean;
  /** A stock out that collected a reservation. */
  handed_over?: boolean;
  /** Corrected by an admin after it was saved. `edits`: newest first. */
  edited?: boolean;
  edits?: MovementEdit[];
  /** Reservation rows: the sales executive. */
  executive?: string;
  /** A stock count: the figure counted, and what the register showed before it. */
  counted?: number;
  register?: number;
  code?: string;
  description?: string;
  balance?: number;
}

/** A row of a checked product file. was = the name now; why = the reason it is left out. */
export interface ProductImportRow { row: number; code: string; description: string; was?: string; why?: string }
export interface ProductCheck extends Record<"new" | "renamed" | "same" | "repeated" | "clashes" | "problems", ProductImportRow[]> {
  brand: string;
  applied: boolean;
  /** Where the products were read: the sheet, and the headings of the columns ("" = no such column). */
  read: { sheet: string; more_sheets: string[]; code: string; description: string; brand: string };
  /** Products of other brands in the same file. They are left out. */
  others: { brand: string; count: number }[];
}

/** `fixed`: one of the shop's main brands, which always stay in the list. */
export interface BrandRow { name: string; products: number }

/** One product held for a customer. Products reserved together share `no`. */
export interface Reservation {
  id: number; no: number; branch: string; product_id: number; code: string; description: string;
  customer: string; executive: string; reserved_on: string; reserved_until: string; days: number; remarks: string;
  qty: number;
  /** Collected so far, and still held. */
  taken: number;
  remaining: number;
  /** Held on paper but no longer covered by stock (given to another customer). */
  short: number;
  /** overdue = the date has passed and staff haven't answered yet; still held. */
  state: "active" | "overdue" | "collected" | "cancelled";
}
export interface ReservationFilter { state?: string; from?: string; to?: string; q?: string; product_id?: number }

/** What the server sends when a stock out would use other customers' reserved stock. */
export interface ReservedConflict {
  product_id: number; code: string; description: string; qty: number; balance: number; reserved: number; free: number;
  held_for: Pick<Reservation, "no" | "customer" | "executive" | "remaining" | "reserved_until">[];
}

/** A product sold before its stock was entered: how many are owed, since when. */
export interface Waiting {
  product_id: number;
  code: string;
  description: string;
  owed: number;
  since: string | null;
  branch: string;
}

export interface Summary {
  products: number;
  today: string;
  moved_today: { in: number; out: number };
  stock: { units: number; products: number };
  /** Units held for customers, and of how many products. */
  reserved: { units: number; products: number };
  recent: Movement[];
  waiting?: Waiting[];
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

/** viewer = view only: a login that can only look at products and stock.
 *  accounts = can only compare the GST files. */
export type Role = "admin" | "staff" | "viewer" | "accounts";

export type GstAmounts = Record<"taxable" | "igst" | "cgst" | "sgst", number>;
export interface GstEntry extends GstAmounts {
  gstin: string; name: string; number: string; date: string;
  /** Only on the shop's own entries. */
  vouchers?: string[]; branches?: string[];
}
export type GstGroup = "differ" | "missing" | "check" | "extra" | "reverse" | "matched";
/** One transaction. Credit notes and returns are negative; diff = ours minus the GST website. */
export interface GstRow {
  kind: "invoice" | "credit" | "debit" | "amended" | "amended-credit" | "amended-debit";
  reverse: boolean; reason: string; official: GstEntry | null; own: GstEntry | null; diff: GstAmounts | null;
}
export interface GstResult {
  /** Month of most bills, YYYY-MM. */
  period: string;
  official: { count: number; tabs: { name: string; count: number; used: boolean; kind: "invoices" | "notes" | "amended" }[] };
  own: { count: number; sheets: string[] };
  groups: Record<GstGroup, GstRow[]>;
  skipped: { file: "official" | "own"; sheet: string; row: number; why: string }[];
}

/** One entry of the GST history. */
export interface GstSaved {
  id: number; period: string; official_name: string; own_name: string; amended: boolean;
  counts: Record<GstGroup, number>; saved_by: string; saved_at: string;
}

export interface Me {
  id: number;
  username: string;
  name: string;
  role: Role;
  active: boolean;
  /** Staff: the one branch they work in. Admins: "". */
  branch: string;
  session_id: number;
}

export interface AuthStatus {
  shop: string;
  place: string;
  setup_needed: boolean;
  /** The website asks for its setup code before the first admin is created. */
  setup_code_required?: boolean;
  branches: string[];
  /** Place and type by branch name; empty for staff, who see one branch. */
  branch_details?: Record<string, BranchPlace>;
  user: Me | null;
  idle_hours: number;
}

export interface SessionRow {
  id: number;
  user_id: number;
  username: string;
  name: string;
  role: Role;
  branch: string;
  created_at: string;
  last_seen: string;
  user_agent: string;
  ip: string;
  current: boolean;
}

export interface UserRow {
  id: number;
  username: string;
  name: string;
  role: Role;
  active: boolean;
  branch: string;
  sessions: number;
  last_seen: string | null;
  created_at: string;
}

export type BranchKind = "warehouse" | "store";
/** "" = not set yet. */
export interface BranchPlace { place: string; kind: BranchKind | "" }

export interface BranchRow extends BranchPlace {
  id: number;
  name: string;
  /** Entries saved without a branch belong to this one. */
  is_default: boolean;
  entries: number;
  staff: number;
  created_at: string;
}

export interface BranchInput { name: string; place: string; kind: BranchKind }

/** Fired when the server says the session has ended; the sign-in screen listens for it. */
export const SIGNED_OUT_EVENT = "stock-register:signed-out";

export interface LabelRead { product: Product | null; code: string | null; suggestions: Product[] }

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export interface CountInput {
  rack: string; date: string; counted_by: string; remarks: string;
  items: { product_id: number; counted: number | null }[];
}
export interface CountSaved {
  id: number; no: number; taking_no: number; rack: string; adjusted: number;
  results: { product_id: number; code: string; description: string; register: number; counted: number; difference: number; balance: number }[];
}
export interface CountRow {
  id: number; taking_no: number; no: number | null; branch: string; status: "draft" | "saved"; rack: string;
  count_date: string; counted_by: string; remarks: string; version: number; updated_at: string; saved_at: string | null;
  products: number; adjusted: number;
}
export interface CountDetail extends CountRow {
  items: { id: number; product_id: number | null; code: string; description: string; counted: number | null;
    register: number | null; difference: number | null; balance: number | null; removed: number }[];
}
export interface CountOverview {
  taking: { no: number; started_at: string | null; last_saved: string | null };
  next_no: number;
  done: { no: number; rack: string; count_date: string; saved_at: string }[];
  drafts: CountRow[];
  racks: string[];
  /** product id → its latest count on each rack in this stock-taking */
  counted: Record<string, { rack: string; counted: number; no: number }[]>;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  // The branch an admin chose. Staff always get their own branch; the server ignores this for them.
  const headers = new Headers(init.headers);
  const branch = useBranchStore.getState().branch;
  if (branch) headers.set("X-Branch", branch);
  try {
    const sent = fetch(path, { ...init, headers });
    // A save must not be cut off when a new version loads.
    res = await (init.method && init.method !== "GET" ? hold(sent) : sent);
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
  if (res.status === 401 && data.signed_out) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (res.status === 400 && data.bad_branch) window.dispatchEvent(new Event(BAD_BRANCH_EVENT));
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

export interface GstFiles { official: File; own: File; amended: boolean }
/** One list, with only the rows matching the search. Left out = all lists. */
export interface GstOnly { group: GstGroup; q: string }
const gstForm = ({ official, own, amended }: GstFiles) => {
  const f = new FormData();
  f.set("official", official);
  f.set("own", own);
  if (amended) f.set("amended", "1");
  return f;
};

async function gstBlob(url: string, init?: RequestInit) {
  const res = await hold(fetch(url, init));
  if (res.ok) return hold(res.blob());
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.signed_out) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  throw new ApiError(String(data.error || `Something went wrong (${res.status})`), res.status, data);
}

export const api = {
  config: () => request<Config>("/api/config"),
  summary: () => request<Summary>("/api/summary?limit=10"),
  products: () => request<Product[]>("/api/products?limit=50000"),
  search: (q: string, limit = 20) => request<Product[]>(`/api/products?${qs({ q, limit })}`),
  product: (id: number) => request<Product>(`/api/products/${id}`),
  updateProduct: (id: number, body: { description?: string; brand?: string; unit?: string }) =>
    request<Product>(`/api/products/${id}`, json("PATCH", body)),
  addProduct: (body: { code: string; description: string; brand: string; unit?: string; barcode?: string }) =>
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
  /** A QR label (a long text with the code inside): the product, or what it may be. */
  readLabel: async (text: string): Promise<LabelRead> => {
    try {
      return { product: await request<Product>(`/api/lookup?${qs({ code: text })}`), code: null, suggestions: [] };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404)
        return { product: null, code: (e.data.label_code as string | null) ?? null, suggestions: (e.data.suggestions as Product[]) ?? [] };
      throw e;
    }
  },
  saveMovement: (body: {
    type: Direction; reason: string; date: string; party: string; voucher_no: string;
    remarks: string; items: { product_id: number; qty: number }[];
    /** Stock out only: sell even though the register shows too little (stock not entered yet). */
    early?: boolean;
    /** The reservation being collected, and whether other customers' reserved stock may be used. */
    reservation?: number;
    use_reserved?: boolean;
  }) => request<{ saved: number; ids: number[] }>("/api/movements", json("POST", body)),
  waiting: () => request<Waiting[]>("/api/waiting"),
  reservations: (f: ReservationFilter) => request<Reservation[]>(`/api/reservations?${qs({ ...f })}`),
  reservationsExcelUrl: (f: ReservationFilter) =>
    `/api/reservations.xlsx?${qs({ ...f, branch: useBranchStore.getState().branch })}`,
  reserve: (body: { customer: string; executive: string; reserved_until: string; remarks: string; items: { product_id: number; qty: number }[] }) =>
    request<{ no: number }>("/api/reservations", json("POST", body)),
  editReservation: (id: number, body: Partial<Pick<Reservation, "qty" | "reserved_until" | "customer" | "executive" | "remarks">>) =>
    request<{ ok: true }>(`/api/reservations/${id}`, json("PATCH", body)),
  /** Only finished ones (collected or cancelled) are deleted; `kept` counts those still open. */
  deleteReservations: (ids: number[]) => request<{ deleted: number; kept: number }>("/api/reservations/delete", json("POST", { ids })),
  cancelReservation: (id: number) => request<{ ok: true }>(`/api/reservations/${id}/cancel`, { method: "POST" }),
  deleteMovement: (id: number) => request<{ ok: true }>(`/api/movements/${id}`, { method: "DELETE" }),
  editMovement: (id: number, details: Partial<Omit<MovementDetails, "qty"> & { qty: string }>) =>
    request<{ changed: string[] }>(`/api/movements/${id}`, json("PATCH", details)),
  deleteMovements: (ids: number[]) => request<{ deleted: number; products: number }>("/api/movements/delete", json("POST", { ids })),
  productsWithEntries: () => request<number[]>("/api/products/with-entries"),
  deleteProducts: (ids: number[]) => request<{ deleted: string[]; skipped: string[] }>("/api/products/delete", json("POST", { ids })),
  ledger: (productId: number, from = "", to = "", type = "") =>
    request<Ledger>(`/api/ledger?${qs({ product_id: productId, from, to, type })}`),
  ledgerExcelUrl: (productId: number, from = "", to = "", type = "") =>
    `/api/ledger.xlsx?${qs({ product_id: productId, from, to, type, branch: useBranchStore.getState().branch })}`,
  history: (f: { from?: string; to?: string; type?: string; q?: string; limit: number; offset: number }) =>
    request<History>(`/api/movements?${qs(f)}`),
  // stock count: racks, numbered counts, drafts, history
  countOverview: () => request<CountOverview>("/api/stock-count"),
  saveCount: (b: CountInput & { draft_id?: number | null }) => request<CountSaved>("/api/stock-count", json("POST", b)),
  newStockTaking: () => request<CountOverview>("/api/stock-count/new", json("POST", {})),
  /** keepalive lets the last change still be sent while the page is closing. */
  saveCountDraft: (b: CountInput, draft: { id: number; version: number } | null, keepalive = false) =>
    request<{ id: number; version: number; updated_at: string }>(`/api/stock-count/drafts${draft ? `/${draft.id}` : ""}`,
      { ...json(draft ? "PUT" : "POST", { ...b, version: draft?.version }), keepalive }),
  discardCountDraft: (id: number) => request<{ ok: true }>(`/api/stock-count/drafts/${id}`, { method: "DELETE" }),
  countHistory: (f: { from?: string; to?: string; q?: string; page?: number }) =>
    request<{ rows: CountRow[]; total: number; page: number; size: number }>(`/api/stock-counts?${qs(f)}`),
  deleteCount: (id: number) => request<{ no: number; rack: string; entries: number }>(`/api/stock-counts/${id}`, { method: "DELETE" }),
  countDetail: (id: number) => request<CountDetail>(`/api/stock-counts/${id}`),
  historyExcelUrl: (f: { from?: string; to?: string; type?: string; q?: string }) =>
    `/api/movements.xlsx?${qs({ ...f, branch: useBranchStore.getState().branch })}`,
  setOpening: (productId: number, qty: number, date: string) =>
    request<Product>("/api/opening", json("POST", { product_id: productId, qty, date })),
  barcodes: () => request<BarcodeLink[]>("/api/barcodes"),
  linkBarcode: (barcode: string, productId: number, move = false) =>
    request<Product>("/api/barcodes", json("POST", { barcode, product_id: productId, move })),
  unlinkBarcode: (barcode: string) =>
    request<{ ok: true }>(`/api/barcodes/${encodeURIComponent(barcode)}`, { method: "DELETE" }),
  parties: (q: string, kind = "") => request<string[]>(`/api/parties?${qs({ q, kind })}`),
  brands: () => request<string[]>("/api/brands"),
  brandList: () => request<BrandRow[]>("/api/brand-list"),
  deleteBrand: (name: string) => request<{ removed: string }>(`/api/brands/${encodeURIComponent(name)}`, { method: "DELETE" }),
  saveBrand: (name: string) => request<{ name: string; brands: string[] }>("/api/brands", json("POST", { name })),
  upload: async <T,>(path: string, form: FormData) => {
    const file = form.get("file");
    if (path.startsWith("/api/import/") && file instanceof File) form.set("file", await slimExcel(file), file.name);
    return request<T>(path, { method: "POST", body: form });
  },

  compareGst: (f: GstFiles) => request<GstResult>("/api/gst/compare", { method: "POST", body: gstForm(f) }),
  /** The files are not kept on the server, so the Excel is made from them again. */
  gstExcel: (f: GstFiles, only?: GstOnly) => {
    const form = gstForm(f);
    form.set("excel", "1");
    if (only) { form.set("group", only.group); form.set("q", only.q); }
    return gstBlob("/api/gst/compare", { method: "POST", body: form });
  },
  saveGst: (f: GstFiles) => request<GstSaved>("/api/gst/history", { method: "POST", body: gstForm(f) }),
  gstHistory: () => request<GstSaved[]>("/api/gst/history"),
  gstSaved: (id: number) => request<GstSaved & { result: GstResult }>(`/api/gst/history/${id}`),
  gstSavedExcel: (id: number, only?: GstOnly) => gstBlob(`/api/gst/history/${id}/excel?${only ? qs({ ...only }) : ""}`),
  deleteGst: (id: number) => request<{ ok: true }>(`/api/gst/history/${id}`, { method: "DELETE" }),

  // sign-in and sessions
  authStatus: () => request<AuthStatus>("/api/auth/status"),
  setup: (body: { username: string; name: string; password: string; setup_code?: string }) =>
    request<{ user: Me }>("/api/auth/setup", json("POST", body)),
  login: (username: string, password: string) =>
    request<{ user: Me }>("/api/auth/login", json("POST", { username, password })),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),
  changePassword: (current: string, next: string) =>
    request<{ ok: true }>("/api/auth/password", json("POST", { current, new: next })),
  mySessions: () => request<SessionRow[]>("/api/auth/sessions"),
  allSessions: () => request<SessionRow[]>("/api/auth/all-sessions"),
  endSession: (id: number) => request<{ ok: true }>(`/api/auth/sessions/${id}`, { method: "DELETE" }),
  endOtherSessions: () => request<{ ok: true }>("/api/auth/sessions/end-others", { method: "POST" }),
  branchList: () => request<BranchRow[]>("/api/branches"),
  addBranch: (b: BranchInput) => request<{ name: string }>("/api/branches", json("POST", b)),
  updateBranch: (id: number, b: BranchInput) =>
    request<{ old: string; name: string; relabelled: number }>(`/api/branches/${id}`, json("PATCH", b)),
  deleteBranch: (id: number) => request<{ removed: string }>(`/api/branches/${id}`, { method: "DELETE" }),
  users: () => request<UserRow[]>("/api/users"),
  addUser: (body: { username: string; name: string; password: string; role: Role; branch: string }) =>
    request<{ ok: true }>("/api/users", json("POST", body)),
  removeUser: (id: number) => request<{ removed: string }>(`/api/users/${id}`, { method: "DELETE" }),
  updateUser: (id: number, body: { name?: string; role?: Role; active?: boolean; password?: string; branch?: string }) =>
    request<{ ok: true }>(`/api/users/${id}`, json("PATCH", body)),
};
