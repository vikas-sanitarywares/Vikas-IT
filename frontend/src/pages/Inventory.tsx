import * as React from "react";
import { flushSync } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { done, failed } from "@/lib/notify";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, FileUp, PackageSearch, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Checkbox, Code, EmptyState, ErrorState, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, Select } from "@/components/ui/overlays";
import { TD, TH } from "@/components/ui/table";
import { ProductFormDialog, StockBadge } from "@/components/products";
import { ProductImportDialog } from "@/components/ProductImport";
import { ProductReservationsDialog, StockWithReserved } from "@/components/reservations";
import { api, type Product } from "@/lib/api";
import { isLabel, NO_ENTER, useTyped } from "@/lib/qr";
import { useBrands, useProducts, useRefreshStock } from "@/lib/queries";
import { useAuth } from "@/components/AuthGate";
import { cn, fmtNum } from "@/lib/utils";

type ColId = "description" | "code" | "brand" | "opening" | "stock_in" | "stock_out" | "balance" | "status";
interface Col {
  id: ColId;
  label: string;
  right?: boolean;
  /** Columns that can't be hidden. */
  fixed?: boolean;
  sort?: (a: Product, b: Product) => number;
  width?: string;
}
const num = (k: "opening" | "stock_in" | "stock_out" | "balance") => (a: Product, b: Product) => a[k] - b[k];
const COLS: Col[] = [
  { id: "description", label: "Product description", fixed: true, width: "w-[42%]",
    sort: (a, b) => (a.description || "￿").localeCompare(b.description || "￿") },
  { id: "code", label: "Product code", fixed: true, sort: (a, b) => a.code.localeCompare(b.code) },
  { id: "brand", label: "Brand", sort: (a, b) => a.brand.localeCompare(b.brand) },
  { id: "opening", label: "Opening", right: true, sort: num("opening") },
  { id: "stock_in", label: "Stock in", right: true, sort: num("stock_in") },
  { id: "stock_out", label: "Stock out", right: true, sort: num("stock_out") },
  { id: "balance", label: "Stock / reserved", right: true, sort: num("balance") },
  { id: "status", label: "Status", width: "w-32" },
];
const VIS_KEY = "inventory-hidden-columns";

export default function Inventory() {
  const products = useProducts();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const stock = params.get("stock") ?? "";
  const brand = params.get("brand") ?? "";
  const page = Math.max(0, parseInt(params.get("page") ?? "1", 10) - 1);
  const setParam = (k: string, v: string) =>
    setParams((p) => { if (v) p.set(k, v); else p.delete(k); if (k !== "page") p.delete("page"); return p; }, { replace: true });

  const [sort, setSort] = React.useState<{ id: ColId; desc: boolean }>({ id: "description", desc: false });
  const [hidden, setHidden] = React.useState<ColId[]>(() => {
    try { return JSON.parse(localStorage.getItem(VIS_KEY) || "") as ColId[]; }
    catch { return ["opening", "stock_in", "stock_out"]; }
  });
  React.useEffect(() => localStorage.setItem(VIS_KEY, JSON.stringify(hidden)), [hidden]);
  const [pageSize, setPageSize] = React.useState(25);
  const [editing, setEditing] = React.useState<Product | null>(null);
  const [reservedOf, setReservedOf] = React.useState<Product | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [importing, setImporting] = React.useState(false);

  // Admin: delete products that have no stock entries (a wrong code added by mistake).
  const { isAdmin, isViewer } = useAuth();
  const refresh = useRefreshStock();
  const used = useQuery({ queryKey: ["products", "with-entries"], queryFn: api.productsWithEntries, enabled: isAdmin });
  const usedSet = React.useMemo(() => new Set(used.data ?? []), [used.data]);
  const [picked, setPicked] = React.useState<Map<number, string>>(new Map());
  // What the delete window is about: the selected products, or a whole brand.
  const [ask, setAsk] = React.useState<{ ids: number[]; codes: string[]; brand?: string; kept: number } | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const togglePick = (p: Product) => setPicked((s) => { const n = new Map(s); if (n.has(p.id)) n.delete(p.id); else n.set(p.id, p.code); return n; });
  const doDelete = async () => {
    if (!ask) return;
    setDeleting(true);
    try {
      const r = await api.deleteProducts(ask.ids);
      done(r.deleted.length === 1 ? "Product deleted" : "Products deleted", `${ask.brand ? `${ask.brand}: ` : ""}${fmtNum(r.deleted.length)} deleted${ask.kept + r.skipped.length ? `, ${fmtNum(ask.kept + r.skipped.length)} kept because they have stock entries` : ""}`);
      setPicked(new Map());
      await refresh();
    } catch (e) { failed(e); }
    finally { setDeleting(false); setAsk(null); }
  };

  const all = React.useMemo(() => products.data ?? [], [products.data]);
  const brands = useBrands().data ?? [];
  const rows = React.useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all.filter((p) => {
      if (brand && p.brand !== brand) return false;
      if (stock === "in" && p.balance <= 0) return false;
      if (stock === "out" && p.balance > 0) return false;
      if (stock === "reserved" && !p.reserved) return false;
      const hay = `${p.code} ${p.description}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const col = COLS.find((c) => c.id === sort.id);
    if (col?.sort) {
      list.sort(col.sort);
      if (sort.desc) list.reverse();
    }
    return list;
  }, [all, q, stock, brand, sort]);

  // The box at the top selects every product in this view, on all pages.
  const free = React.useMemo(() => (used.data ? rows.filter((p) => !usedSet.has(p.id)) : []), [rows, used.data, usedSet]);
  const allPicked = free.length > 0 && free.every((p) => picked.has(p.id));
  const toggleAll = () => setPicked((s) => (allPicked ? new Map() : new Map([...s, ...free.map((p) => [p.id, p.code] as const)])));
  const askBrand = () => {
    const mine = all.filter((p) => p.brand === brand);
    const go = mine.filter((p) => !usedSet.has(p.id));
    setAsk({ ids: go.map((p) => p.id), codes: go.map((p) => p.code), brand, kept: mine.length - go.length });
  };

  const cols = COLS.filter((c) => !hidden.includes(c.id));
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, pages - 1);
  const first = cur * pageSize;
  const pageRows = rows.slice(first, first + pageSize);

  const [text, setText] = useTyped(q, (v) => setParam("q", v));
  const searchRef = React.useRef<HTMLInputElement>(null);
  const openScanned = async (typed: string) => {
    const label = isLabel(typed);
    if (label) setText("");   // ready for the next read
    // A scanned barcode or exact code opens the product straight away.
    // A QR label that was only partly read leaves the best guess in the search.
    const r = await api.readLabel(typed).catch(() => null);
    if (r?.product) navigate(`/inventory/${r.product.id}`);
    else if (label) {
      const guess = r?.suggestions[0]?.code ?? r?.code ?? "";
      flushSync(() => setText(guess));
      searchRef.current?.select();   // the next read replaces it
      failed(guess ? `Showing the closest match, ${guess}. Scan again if it is not the one.` : "Scan it again, or type the product code.", "The QR code was only partly read");
    }
  };
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && text.trim()) openScanned(text.trim());
  };
  React.useEffect(() => {   // a QR label typed without Enter at the end
    if (!isLabel(text)) return;
    const t = setTimeout(() => openScanned(text.trim()), NO_ENTER);
    return () => clearTimeout(t);
  }, [text]);

  const cell = (p: Product, id: ColId) => {
    switch (id) {
      case "description":
        return p.description ? (
          <span className="font-medium">{p.description}</span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="italic text-slate-400">No description</span>
            {!isViewer && <button
              type="button"
              className="cursor-pointer rounded-full border border-slate-200 bg-white px-2 text-[11.5px] font-medium text-slate-600 hover:bg-slate-50"
              onClick={(e) => { e.stopPropagation(); setEditing(p); }}
            >
              Add name
            </button>}
          </span>
        );
      case "code": return <Code>{p.code}</Code>;
      case "brand": return <span className="text-slate-600">{p.brand}</span>;
      case "opening": return <span className={p.opening ? "" : "text-slate-400"}>{p.opening}</span>;
      case "stock_in": return <span className={p.stock_in ? "text-in" : "text-slate-400"}>{p.stock_in}</span>;
      case "stock_out": return <span className={p.stock_out ? "text-out" : "text-slate-400"}>{p.stock_out}</span>;
      case "balance": return <span className={cn("font-semibold", p.balance > 0 ? "text-slate-900" : "text-slate-400")}><StockWithReserved p={p} onOpen={isViewer ? undefined : setReservedOf} /></span>;
      case "status": return <StockBadge balance={p.balance} />;
    }
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Inventory" }]} actions={!isViewer && (
        <>
          {isAdmin && <Button variant="outline" title="Import products" aria-label="Import products" onClick={() => setImporting(true)}><FileUp />Import products</Button>}
          <Button onClick={() => setAdding(true)}><Plus />Add product</Button>
        </>
      )} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[280px] flex-1 max-sm:min-w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              ref={searchRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder="Search name or code, or scan a barcode"
              className="pl-8.5"
              spellCheck={false}
              aria-label="Search products"
            />
          </div>
          <Select ariaLabel="Brand" prefix="Brand:" className="w-44 max-sm:w-[calc(50%-4px)]" value={brand} onValueChange={(v) => setParam("brand", v)}
            options={[{ value: "", label: "All" }, ...brands.map((b) => ({ value: b, label: b }))]} />
          <Select ariaLabel="Stock" prefix="Stock:" className="w-44 max-sm:w-[calc(50%-4px)]" value={stock} onValueChange={(v) => setParam("stock", v)}
            options={[{ value: "", label: "All" }, { value: "in", label: "In stock" }, { value: "out", label: "Out of stock" }, { value: "reserved", label: "Reserved" }]} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline"><Columns3 />Columns</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
              {COLS.map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={!hidden.includes(c.id)}
                  disabled={c.fixed}
                  onCheckedChange={(v) => setHidden((h) => (v ? h.filter((x) => x !== c.id) : [...h, c.id]))}
                >
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {isAdmin && brand && used.data && all.some((p) => p.brand === brand) && (
            <Button variant="outline" className="text-out hover:bg-out-soft hover:text-out" onClick={askBrand}><Trash2 />Delete all {brand}</Button>
          )}
        </div>

        {isAdmin && picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-out-line bg-out-soft px-3 py-2 text-[13px]">
            <b>{fmtNum(picked.size)} product{picked.size === 1 ? "" : "s"} selected</b>
            <span className="text-slate-600">{[...picked.values()].slice(0, 8).join(", ")}{picked.size > 8 && " …"}</span>
            <Button variant="danger" size="sm" className="ml-auto" onClick={() => setAsk({ ids: [...picked.keys()], codes: [...picked.values()], kept: 0 })}><Trash2 />Delete {fmtNum(picked.size)} product{picked.size === 1 ? "" : "s"}</Button>
          </div>
        )}
        <Card className="flex min-h-0 flex-col overflow-hidden">
          {products.isPending ? (
            <Loading label="Loading products…" />
          ) : products.isError ? (
            <ErrorState error={products.error} onRetry={() => products.refetch()} />
          ) : total === 0 ? (
            <EmptyState icon={PackageSearch} title={q ? `No product matches “${q}”` : all.length === 0 ? "No products yet" : "No products in this view"}>
              {all.length === 0 ? isAdmin ? "Add your products with Import products, at the top." : "An admin can import the product list." : "Try a different search or filter."}
            </EmptyState>
          ) : (
            <div data-table className="max-h-[calc(100vh-205px)] overflow-auto">
              <table className="stack w-full border-separate border-spacing-0 text-[13px]">
                <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10">
                  <tr>
                    {isAdmin && (
                      <TH keep className="w-10">
                        <Checkbox checked={allPicked ? true : picked.size > 0 ? "indeterminate" : false} disabled={!free.length} onCheckedChange={toggleAll}
                          aria-label="Select all products in this view" title={`Select all ${fmtNum(free.length)} products in this view that can be deleted`} />
                        <span className="md:hidden">All</span>
                      </TH>
                    )}
                    {cols.map((c) => {
                      const on = sort.id === c.id;
                      return (
                        <TH key={c.id} keep={!!c.sort} align={c.right ? "right" : "left"} className={c.width} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
                          {c.sort ? (
                            <button
                              type="button"
                              onClick={() => setSort((s) => ({ id: c.id, desc: s.id === c.id ? !s.desc : c.right === true }))}
                              className={cn("inline-flex cursor-pointer items-center gap-1 hover:text-slate-900", c.right && "flex-row-reverse", on && "text-slate-900")}
                            >
                              {c.label}
                              {on ? (sort.desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : <ArrowUpDown className="size-3 opacity-40" />}
                            </button>
                          ) : c.label}
                        </TH>
                      );
                    })}
                    {!isViewer && <TH className="w-12"><span className="sr-only">Edit</span></TH>}
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {pageRows.map((p) => (
                    <tr key={p.id} className={cn("cursor-pointer hover:bg-slate-50", picked.has(p.id) && "bg-out-soft/60")} onClick={() => navigate(`/inventory/${p.id}`)}>
                      {isAdmin && (
                        <TD cell="pick" onClick={(e) => e.stopPropagation()}>
                          {usedSet.has(p.id) ? (
                            <span title="Has stock entries, so it can't be deleted (its history is kept)"><Checkbox disabled aria-label={`${p.code} has stock entries and can't be deleted`} /></span>
                          ) : (
                            <Checkbox checked={picked.has(p.id)} onCheckedChange={() => togglePick(p)} aria-label={`Select ${p.code}`} />
                          )}
                        </TD>
                      )}
                      {cols.map((c) => <TD key={c.id} align={c.right ? "right" : "left"} cell={c.id === "description" ? "title" : "plain"} label={c.right ? c.label : undefined}>{cell(p, c.id)}</TD>)}
                      {!isViewer && <TD align="right" cell="corner">
                        <Button variant="ghost" size="icon-sm" aria-label={`Edit details of ${p.code}`} title="Edit product details"
                          onClick={(e) => { e.stopPropagation(); setEditing(p); }}><Pencil /></Button>
                      </TD>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5 text-[12.5px] text-slate-500">
              <span>
                Showing <b className="text-slate-900">{fmtNum(first + 1)}–{fmtNum(Math.min(first + pageSize, total))}</b> of <b className="text-slate-900">{fmtNum(total)}</b> products
                {total !== all.length && <Badge className="ml-2">filtered from {fmtNum(all.length)}</Badge>}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                Rows per page
                <Select ariaLabel="Rows per page" className="h-7.5 w-18" value={String(pageSize)}
                  onValueChange={(v) => { setPageSize(Number(v)); setParam("page", ""); }}
                  options={["25", "50", "100"].map((v) => ({ value: v, label: v }))} />
                <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={cur <= 0} onClick={() => setParam("page", String(cur))}><ChevronLeft /></Button>
                <span className="px-1 text-slate-900">Page {cur + 1} of {pages}</span>
                <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setParam("page", String(cur + 2))}><ChevronRight /></Button>
              </div>
            </div>
          )}
        </Card>
      </PageBody>
      {ask && (
        <ConfirmDialog open onOpenChange={(v) => !v && !deleting && setAsk(null)} tone="danger"
          title={ask.brand ? `Delete all ${ask.brand} products?` : `Delete ${fmtNum(ask.ids.length)} product${ask.ids.length === 1 ? "" : "s"}?`}
          confirmLabel={deleting ? "Deleting…" : `Delete ${fmtNum(ask.ids.length)}`} onConfirm={doDelete}
          busy={deleting || !ask.ids.length}
          mustType={!ask.ids.length ? undefined : ask.brand ?? (ask.ids.length > 25 ? "DELETE" : undefined)}>
          {ask.ids.length > 0 ? (
            <p>
              {ask.brand && <><b>{fmtNum(ask.ids.length)}</b> {ask.brand} product{ask.ids.length === 1 ? "" : "s"}: </>}
              <b>{ask.codes.slice(0, ask.brand ? 5 : 20).join(", ")}{ask.codes.length > (ask.brand ? 5 : 20) && ` and ${fmtNum(ask.codes.length - (ask.brand ? 5 : 20))} more`}</b> will be removed from the product list in every branch, with any barcodes linked to them. This can't be undone.
            </p>
          ) : <p>None of the {ask.brand} products can be deleted.</p>}
          <p className="mt-2 text-slate-600">
            {ask.kept > 0 ? <><b>{fmtNum(ask.kept)}</b> will be kept, because they have stock entries or reservations.</> : "Products with stock entries or reservations are never deleted."}
          </p>
        </ConfirmDialog>
      )}
      <ProductFormDialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} product={editing} />
      {reservedOf && <ProductReservationsDialog product={reservedOf} onClose={() => setReservedOf(null)} />}
      {isAdmin && <ProductImportDialog open={importing} onOpenChange={setImporting} />}
      <ProductFormDialog open={adding} onOpenChange={setAdding} onSaved={(p) => navigate(`/inventory/${p.id}`)} />
    </>
  );
}
