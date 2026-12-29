// Shared product pieces: search box, add / edit dialog, unknown-barcode dialog.
import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { ArrowDownToLine, ArrowUpFromLine, BookmarkCheck, BookmarkX, Search, ScanBarcode, Link2, Plus, X } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { api, ApiError, type Movement, type MovementDetails, type MovementEdit, type Product } from "@/lib/api";
import { cn, fmtDate, fmtTime } from "@/lib/utils";
import { isLabel, NO_ENTER, useQr } from "@/lib/qr";
import { QrChoices } from "./QrChoices";
import { useProduct, useRefreshStock } from "@/lib/queries";
import { Button } from "./ui/button";
import { BrandSelect } from "./BrandSelect";
import { useAuth } from "./AuthGate";
import { Badge, Callout, Code, Field, Input, Spinner } from "./ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter, DialogClose } from "./ui/overlays";

export function ProductName({ p, className }: { p: { description?: string | null }; className?: string }) {
  return p.description ? (
    <span className={className}>{p.description}</span>
  ) : (
    <span className={cn("italic text-slate-400", className)}>No description</span>
  );
}

export function StockBadge({ balance }: { balance: number }) {
  if (balance < 0)
    return <Badge tone="amber" title="Sold before its stock was entered. Enter the Stock In.">{-balance} awaiting stock in</Badge>;
  return balance > 0 ? (
    <Badge tone="in"><span className="size-1.5 rounded-full bg-in" />In stock</Badge>
  ) : (
    <Badge>Out of stock</Badge>
  );
}

export const EDIT_LABELS: Record<keyof MovementDetails, string> = {
  date: "Date", qty: "Quantity", reason: "Reason", party: "Party", voucher_no: "Voucher / bill no", remarks: "Remarks",
};
export const editValue = (k: string, v: string | number) => (v === "" ? "empty" : k === "date" ? fmtDate(String(v)) : String(v));

/** What was changed in one edit: "Quantity 3 → 5, Party A → B". */
export function EditChanges({ changes }: { changes: MovementEdit["changes"] }) {
  const keys = (Object.keys(EDIT_LABELS) as (keyof MovementDetails)[]).filter((k) => changes[k]);
  return <>{keys.map((k, i) => <React.Fragment key={k}>{i > 0 && ", "}{EDIT_LABELS[k]} {editValue(k, changes[k]![0])} → <b className="font-semibold">{editValue(k, changes[k]![1])}</b></React.Fragment>)}</>;
}

/** The edits of an entry as lines under its row in Movement History, on screen and printed. */
export function EditLines({ m }: { m: Pick<Movement, "edits"> }) {
  return <>{m.edits?.map((e, i) => (
    <span key={i} className="mt-0.5 block break-words text-[12px] text-amber-800 print:text-[10px] print:text-black">
      Edited {fmtDate(e.at)} {fmtTime(e.at)} by {e.by}: <EditChanges changes={e.changes} />
    </span>
  ))}</>;
}

export function EditedBadge() {
  return <Badge title="An admin corrected this entry. Its card on the product page shows what was changed">Edited</Badge>;
}

export function ReasonText({ m }: { m: Pick<Movement, "type" | "reason" | "early" | "counted" | "handed_over" | "edited"> }) {
  if (!m.edited) return <ReasonBadge m={m} />;
  return <span className="inline-flex flex-wrap items-center gap-1"><ReasonBadge m={m} /><EditedBadge /></span>;
}

function ReasonBadge({ m }: { m: Pick<Movement, "type" | "reason" | "early" | "counted" | "handed_over"> }) {
  if (m.type === "OPENING") return <Badge tone="blue">Opening stock</Badge>;
  if (m.reason === "Stock count") {
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Badge tone="amber" title="Stock counted on the shelf; this entry sets the balance to the count">Stock count</Badge>
        {m.counted !== undefined && <span className="text-[12px] text-slate-600">counted {m.counted}</span>}
      </span>
    );
  }
  if (isReservation(m)) return <Badge tone={m.type === "RESERVED" ? "blue" : undefined}>{m.reason}</Badge>;
  const reason = !m.reason
    ? <span className="text-slate-400" title="Recorded without a reason (imported or older entry)">—</span>
    : <Badge tone={m.type === "IN" ? "in" : "out"}>{m.reason}</Badge>;
  if (!m.early && !m.handed_over) return reason;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {reason}
      {m.early && <EarlyBadge />}
      {m.handed_over && <Badge tone="blue" title="This stock was reserved for the customer and handed over">Reserved stock</Badge>}
    </span>
  );
}

/** Stock being reserved or released: shown in the history, but no stock moves. */
export const isReservation = (m: Pick<Movement, "type">) => m.type === "RESERVED" || m.type === "RELEASED";

export function MovementDirection({ m }: { m: Pick<Movement, "type"> }) {
  const [Icon, label, tone] =
    m.type === "RESERVED" ? [BookmarkCheck, "Reserved", "text-amber-700"] as const
    : m.type === "RELEASED" ? [BookmarkX, "Released", "text-slate-500"] as const
    : m.type === "OUT" ? [ArrowUpFromLine, "Out", "text-out"] as const
    : [ArrowDownToLine, "In", "text-in"] as const;
  return <span className={cn("inline-flex items-center gap-1 text-[12.5px] font-medium", tone)}><Icon className="size-3.5" />{label}</span>;
}

/** + in, − out; a plain number for reservations, because the total doesn't change. */
export function MovementQty({ m }: { m: Pick<Movement, "type" | "qty"> }) {
  if (isReservation(m)) return <span className="font-medium text-slate-500" title="Stock total not changed">{m.qty}</span>;
  return <span className={cn("font-semibold", m.type === "OUT" ? "text-out" : "text-in")}>{m.type === "OUT" ? "−" : "+"}{m.qty}</span>;
}

/** Marks a sale made before its stock was entered. */
export function EarlyBadge() {
  return (
    <Badge tone="amber" title="Sold before the stock was entered with Stock In">
      Sold before stock-in
    </Badge>
  );
}

/**
 * Search box with a result list. Enter on an exact product code or linked
 * barcode (a scan) picks it at once; otherwise the highlighted result.
 */
export function ProductPicker({ onPick, placeholder = "Scan a barcode, or type a name or code", autoFocus, className, inputClassName, inline, onUnknown }: {
  onPick: (p: Product) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
  /** Show results in the page flow instead of a floating list. */
  inline?: boolean;
  /** Called when Enter is pressed on a code that matches nothing. */
  onUnknown?: (code: string) => void;
}) {
  const [q, setQ] = React.useState("");
  const [items, setItems] = React.useState<Product[]>([]);
  const [sel, setSel] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const seq = React.useRef(0);

  React.useEffect(() => {
    const term = q.trim();
    if (!term) { setItems([]); return; }
    const my = ++seq.current;
    if (isLabel(term)) {
      setItems([]);
      const t = setTimeout(() => readLabel(term), NO_ENTER);
      return () => clearTimeout(t);
    }
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const rows = await api.search(term, 12);
        if (my === seq.current) { setItems(rows); setSel(0); setOpen(true); }
      } catch { /* the list just stays empty */ }
      finally { if (my === seq.current) setBusy(false); }
    }, 140);
    return () => clearTimeout(t);
  }, [q]);

  // A QR label: the product code is inside the text.
  const qr = useQr();
  const [choices, setChoices] = React.useState<Product[] | null>(null);
  const [notice, setNotice] = React.useState("");
  const readLabel = async (text: string) => {
    seq.current++; setBusy(false); setQ(""); setItems([]);
    try {
      const r = await qr.read(text);
      if (r.kind === "found") pick(r.product);
      else if (r.kind === "choose") { setNotice(""); setChoices(r.suggestions); }
      else if (r.kind === "unknown") { setChoices(null); if (onUnknown) onUnknown(r.code); else setNotice(`No product has the code ${r.code}, read from the QR code.`); }
    } catch (e) { failed(e); }
  };

  const pick = (p: Product) => { setChoices(null); setNotice(""); seq.current++; setBusy(false); setQ(""); setItems([]); setOpen(false); onPick(p); };

  const onKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setSel((s) => (s + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const code = q.trim();
      if (!code) return;
      if (isLabel(code)) return readLabel(code);
      const exact = await api.lookup(code).catch(() => null);
      if (exact) return pick(exact);
      if (items[sel]) return pick(items[sel]);
      if (onUnknown) { setQ(""); setItems([]); onUnknown(code); }
    } else if (e.key === "Escape") setOpen(false);
  };

  const showList = open && q.trim() !== "" && !isLabel(q);
  return (
    <div className={cn("relative", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => { qr.typed(q); setNotice(""); setQ(e.target.value); }}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onBlur={() => !inline && setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          className={cn("pl-8.5", inputClassName)}
          spellCheck={false}
          autoComplete="off"
          aria-label={placeholder}
        />
        {busy && <Spinner className="absolute right-2.5 top-1/2 -translate-y-1/2" />}
      </div>
      {notice && <p role="status" className="mt-1.5 text-[13px] font-medium text-out">{notice}</p>}
      {choices && <div className="mt-2"><QrChoices items={choices} onPick={(p) => { qr.chosen(p); pick(p); }} onClose={() => setChoices(null)} /></div>}
      {showList && (
        <ul
          className={cn(
            "max-h-80 overflow-auto rounded-md border border-slate-200 bg-white p-1",
            inline ? "mt-1.5 max-h-52" : "absolute inset-x-0 top-full z-30 mt-1 shadow-lg",
          )}
        >
          {items.length === 0 && !busy && <li className="px-2.5 py-2 text-[13px] text-slate-500">No product matches “{q.trim()}”</li>}
          {items.map((p, i) => (
            <li
              key={p.id}
              onMouseDown={(e) => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setSel(i)}
              className={cn("flex cursor-pointer items-center gap-3 rounded px-2.5 py-1.5", i === sel && "bg-slate-100")}
            >
              <div className="min-w-0 flex-1">
                <ProductName p={p} className="block truncate text-[13px]" />
                <span className="flex items-center gap-1.5 text-[12px] text-slate-500"><Code className="truncate">{p.code}</Code>· {p.brand}</span>
              </div>
              <span className={cn("shrink-0 text-[12px] font-medium tabular", p.balance > 0 ? "text-in" : "text-slate-400")}>
                {p.balance > 0 ? `${p.balance} available` : "Out of stock"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Add a new product, or edit the name / brand of an existing one. */
export function ProductFormDialog({ open, onOpenChange, product, initialCode = "", barcode, onSaved }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  product?: Product | null;
  initialCode?: string;
  /** A scanned barcode to link to the new product when it differs from the code. */
  barcode?: string;
  onSaved?: (p: Product) => void;
}) {
  const [code, setCode] = React.useState("");
  const [desc, setDesc] = React.useState("");
  const [brand, setBrand] = React.useState("");
  const [unit, setUnit] = React.useState("Nos");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const refresh = useRefreshStock();
  React.useEffect(() => {
    if (open) {
      setCode(product?.code ?? initialCode);
      setDesc(product?.description ?? "");
      setBrand(product?.brand ?? "");
      setUnit(product?.unit ?? "Nos");
      setError("");
    }
  }, [open, product, initialCode]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const p = product
        ? await api.updateProduct(product.id, { description: desc, brand, unit })
        : await api.addProduct({ code, description: desc, brand, unit, barcode: barcode && barcode !== code ? barcode : undefined });
      await refresh();
      done(product ? "Product updated" : "Product added", `${p.description} (${p.code}) · ${p.brand}`);
      onOpenChange(false);
      onSaved?.(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err)); failed(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={product ? "Edit product details" : "Add product"}
        description={product ? "Stock and the ledger are not affected. The product code can't be changed, because Excel imports find products by it." : undefined}
      >
        <form onSubmit={save}>
          <DialogBody>
            <div className="grid grid-cols-[1fr_100px] gap-3">
              <Field label="Product code">
                <ScanInput entry value={code} onText={setCode} disabled={!!product} required className="font-mono" autoFocus={!product} />
              </Field>
              <Field label="Unit">
                <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Nos" />
              </Field>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-slate-600">Brand</span>
              <BrandSelect value={brand} onChange={setBrand} />
            </div>
            <Field label="Description">
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} required autoFocus={!!product} placeholder="e.g. Accent Soap Dish AF" />
            </Field>
            {product && <BarcodeEditor productId={product.id} />}
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !desc.trim() || !brand}>{product ? "Save details" : "Add product"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Extra barcodes that scan as this product. Linking a barcode already used by
 *  another product is refused here (Settings → Barcode mapping can move it). */
function BarcodeEditor({ productId }: { productId: number }) {
  const { isAdmin } = useAuth();
  const product = useProduct(productId);
  const refresh = useRefreshStock();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const barcodes = product.data?.barcodes ?? [];
  const add = async () => {
    const b = code.trim();
    if (!b) return;
    setBusy(true);
    setError("");
    try {
      await api.linkBarcode(b, productId);
      setCode("");
      await refresh();
      done("Barcode added", `${b} now scans as this product`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err)); failed(err);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!removing) return;
    try {
      await api.unlinkBarcode(removing);
      await refresh();
      done("Barcode removed", removing);
    } catch (err) {
      failed(err);
    }
    setRemoving(null);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12px] font-medium text-slate-600">Extra barcodes</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {barcodes.length === 0 && <span className="text-[12.5px] text-slate-500">None. The product code itself always scans.</span>}
        {barcodes.map((b) => (
          <span key={b} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-0.5 pl-2 pr-1 font-mono text-[12px]">
            {b}
            {isAdmin && (
              <button type="button" onClick={() => setRemoving(b)} aria-label={`Remove barcode ${b}`} className="grid size-5 cursor-pointer place-items-center rounded text-slate-500 hover:bg-slate-200 hover:text-slate-900">
                <X className="size-3.5" />
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <ScanInput entry value={code} onText={setCode} placeholder="Scan or type a barcode to add"
          className="font-mono" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <Button type="button" variant="outline" onClick={add} disabled={busy || !code.trim()}><Plus />Add</Button>
      </div>
      {error && <Callout tone="error">{error}</Callout>}
      <ConfirmDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)} title="Remove this barcode?" confirmLabel="Remove" tone="danger" onConfirm={remove}>
        Scanning <b>{removing}</b> will no longer find this product. Stock is not affected.
      </ConfirmDialog>
    </div>
  );
}

/**
 * Asked when a scanned barcode matches nothing: link it to an existing
 * product (it then scans straight away) or add a new product. Never creates
 * anything silently; moving a barcode that belongs to another product asks first.
 */
export function UnknownBarcodeDialog({ code, onDone }: { code: string | null; onDone: (p: Product | null) => void }) {
  const [adding, setAdding] = React.useState(false);
  const [move, setMove] = React.useState<{ product: Product; message: string } | null>(null);
  const refresh = useRefreshStock();
  const { isAdmin } = useAuth();

  React.useEffect(() => { if (code) { setAdding(false); setMove(null); } }, [code]);

  const link = async (p: Product, force = false) => {
    if (!code) return;
    try {
      const linked = await api.linkBarcode(code, p.id, force);
      await refresh();
      done("Barcode added", `${code} now scans as ${linked.code}`);
      onDone(linked);
    } catch (e) {
      if (e instanceof ApiError && e.data.in_use && isAdmin) setMove({ product: p, message: e.message });
      else if (e instanceof ApiError && e.data.in_use) failed(`${e.message}. Only an admin can move it to another product.`);
      else failed(e);
    }
  };

  return (
    <>
      <Dialog open={!!code && !adding} onOpenChange={(v) => !v && onDone(null)}>
        <DialogContent
          title={<span className="flex items-center gap-2"><ScanBarcode className="size-4.5 text-out" />Barcode not recognised</span>}
          description={<>No product has the code or barcode <Code className="rounded bg-slate-100 px-1.5 py-0.5">{code}</Code>.</>}
        >
          <DialogBody>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[13px] font-medium"><Link2 className="size-4 text-slate-500" />Link it to an existing product</div>
              <p className="text-[12.5px] text-slate-500">It will scan as that product from now on.</p>
              <ProductPicker onPick={(p) => link(p)} placeholder="Type the product's name or code" autoFocus inline />
            </div>
          </DialogBody>
          <DialogFooter className="justify-between">
            <Button variant="outline" onClick={() => setAdding(true)}><Plus />Add as a new product</Button>
            <DialogClose asChild><Button variant="ghost">Skip this scan</Button></DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ProductFormDialog
        open={!!code && adding}
        onOpenChange={(v) => { if (!v) setAdding(false); }}
        initialCode={code ?? ""}
        barcode={code ?? undefined}
        onSaved={(p) => onDone(p)}
      />
      <ConfirmDialog
        open={!!move}
        onOpenChange={(v) => !v && setMove(null)}
        title="Move this barcode?"
        confirmLabel="Move barcode"
        onConfirm={() => { if (move) { const p = move.product; setMove(null); link(p, true); } }}
      >
        {move?.message}. Move it to <b>{move?.product.code}</b> ({move?.product.description || "No description"}) instead?
      </ConfirmDialog>
    </>
  );
}
