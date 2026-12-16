// Shared product pieces: search box, add / edit dialog, unknown-barcode dialog.
import * as React from "react";
import { Search, ScanBarcode, Link2, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, type Movement, type Product } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useRefreshStock } from "@/lib/queries";
import { Button } from "./ui/button";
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
  return balance > 0 ? (
    <Badge tone="in"><span className="size-1.5 rounded-full bg-in" />In stock</Badge>
  ) : (
    <Badge>Out of stock</Badge>
  );
}

export function ReasonText({ m }: { m: Pick<Movement, "type" | "reason"> }) {
  if (m.type === "OPENING") return <Badge tone="blue">Opening stock</Badge>;
  if (!m.reason) return <span className="text-slate-400" title="Recorded without a reason (imported or older entry)">—</span>;
  return <Badge tone={m.type === "IN" ? "in" : "out"}>{m.reason}</Badge>;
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

  const pick = (p: Product) => { seq.current++; setQ(""); setItems([]); setOpen(false); onPick(p); };

  const onKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setSel((s) => (s + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const code = q.trim();
      if (!code) return;
      const exact = await api.lookup(code).catch(() => null);
      if (exact) return pick(exact);
      if (items[sel]) return pick(items[sel]);
      if (onUnknown) { setQ(""); setItems([]); onUnknown(code); }
    } else if (e.key === "Escape") setOpen(false);
  };

  const showList = open && q.trim() !== "";
  return (
    <div className={cn("relative", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => setQ(e.target.value)}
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
              <Code className="w-32 shrink-0 truncate">{p.code}</Code>
              <ProductName p={p} className="min-w-0 flex-1 truncate text-[13px]" />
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
  const [brand, setBrand] = React.useState("Kohler");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const refresh = useRefreshStock();
  React.useEffect(() => {
    if (open) {
      setCode(product?.code ?? initialCode);
      setDesc(product?.description ?? "");
      setBrand(product?.brand ?? "Kohler");
      setError("");
    }
  }, [open, product, initialCode]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const p = product
        ? await api.updateProduct(product.id, { description: desc, brand })
        : await api.addProduct({ code, description: desc, brand, barcode: barcode && barcode !== code ? barcode : undefined });
      await refresh();
      toast.success(product ? `Saved ${p.code}` : `Added ${p.code}`);
      onOpenChange(false);
      onSaved?.(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={product ? "Edit product" : "Add product"} description={product ? "The product code can't be changed; stock is not affected." : undefined}>
        <form onSubmit={save}>
          <DialogBody>
            <div className="grid grid-cols-[1fr_140px] gap-3">
              <Field label="Product code">
                <Input value={code} onChange={(e) => setCode(e.target.value)} disabled={!!product} required className="font-mono" autoFocus={!product} />
              </Field>
              <Field label="Brand">
                <Input value={brand} onChange={(e) => setBrand(e.target.value)} />
              </Field>
            </div>
            <Field label="Description">
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} required autoFocus={!!product} placeholder="e.g. Accent Soap Dish AF" />
            </Field>
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy}>{product ? "Save" : "Add product"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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

  React.useEffect(() => { if (code) { setAdding(false); setMove(null); } }, [code]);

  const link = async (p: Product, force = false) => {
    if (!code) return;
    try {
      const linked = await api.linkBarcode(code, p.id, force);
      await refresh();
      toast.success(`Barcode ${code} now scans as ${linked.code}`);
      onDone(linked);
    } catch (e) {
      if (e instanceof ApiError && e.data.in_use) setMove({ product: p, message: e.message });
      else toast.error(e instanceof Error ? e.message : String(e));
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
