import * as React from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, PackageSearch, Pencil, Plus, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Code, EmptyState, ErrorState, Input, Loading } from "@/components/ui/primitives";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, Select } from "@/components/ui/overlays";
import { TD, TH } from "@/components/ui/table";
import { ProductFormDialog, StockBadge } from "@/components/products";
import { api, type Product } from "@/lib/api";
import { useProducts } from "@/lib/queries";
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
  { id: "balance", label: "Available", right: true, sort: num("balance") },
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
  const [adding, setAdding] = React.useState(false);

  const all = React.useMemo(() => products.data ?? [], [products.data]);
  const brands = React.useMemo(() => [...new Set(all.map((p) => p.brand))].sort(), [all]);
  const rows = React.useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = all.filter((p) => {
      if (brand && p.brand !== brand) return false;
      if (stock === "in" && p.balance <= 0) return false;
      if (stock === "out" && p.balance > 0) return false;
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

  const cols = COLS.filter((c) => !hidden.includes(c.id));
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, pages - 1);
  const first = cur * pageSize;
  const pageRows = rows.slice(first, first + pageSize);

  const onSearchKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || !q.trim()) return;
    // A scanned barcode or exact code opens the product straight away.
    const p = await api.lookup(q.trim()).catch(() => null);
    if (p) navigate(`/inventory/${p.id}`);
  };

  const cell = (p: Product, id: ColId) => {
    switch (id) {
      case "description":
        return p.description ? (
          <span className="font-medium">{p.description}</span>
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="italic text-slate-400">No description</span>
            <button
              type="button"
              className="cursor-pointer rounded-full border border-slate-200 bg-white px-2 text-[11.5px] font-medium text-slate-600 hover:bg-slate-50"
              onClick={(e) => { e.stopPropagation(); setEditing(p); }}
            >
              Add name
            </button>
          </span>
        );
      case "code": return <Code>{p.code}</Code>;
      case "brand": return <span className="text-slate-600">{p.brand}</span>;
      case "opening": return <span className={p.opening ? "" : "text-slate-400"}>{p.opening}</span>;
      case "stock_in": return <span className={p.stock_in ? "text-in" : "text-slate-400"}>{p.stock_in}</span>;
      case "stock_out": return <span className={p.stock_out ? "text-out" : "text-slate-400"}>{p.stock_out}</span>;
      case "balance": return <span className={cn("font-semibold", p.balance > 0 ? "text-slate-900" : "text-slate-400")}>{p.balance}</span>;
      case "status": return <StockBadge balance={p.balance} />;
    }
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Inventory" }]} actions={<Button onClick={() => setAdding(true)}><Plus />Add product</Button>} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[280px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              autoFocus
              value={q}
              onChange={(e) => setParam("q", e.target.value)}
              onKeyDown={onSearchKey}
              placeholder="Search name or code, or scan a barcode"
              className="pl-8.5"
              spellCheck={false}
              aria-label="Search products"
            />
          </div>
          <Select ariaLabel="Brand" prefix="Brand:" className="w-44" value={brand} onValueChange={(v) => setParam("brand", v)}
            options={[{ value: "", label: "All" }, ...brands.map((b) => ({ value: b, label: b }))]} />
          <Select ariaLabel="Stock" prefix="Stock:" className="w-44" value={stock} onValueChange={(v) => setParam("stock", v)}
            options={[{ value: "", label: "All" }, { value: "in", label: "In stock" }, { value: "out", label: "Out of stock" }]} />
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
        </div>

        <Card className="flex min-h-0 flex-col overflow-hidden">
          {products.isPending ? (
            <Loading label="Loading products…" />
          ) : products.isError ? (
            <ErrorState error={products.error} onRetry={() => products.refetch()} />
          ) : total === 0 ? (
            <EmptyState icon={PackageSearch} title={q ? `No product matches “${q}”` : all.length === 0 ? "No products yet" : "No products in this view"}>
              {all.length === 0 ? "Import your Stock Master in Settings → Product import." : "Try a different search or filter."}
            </EmptyState>
          ) : (
            <div className="max-h-[calc(100vh-205px)] overflow-auto">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <thead className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10">
                  <tr>
                    {cols.map((c) => {
                      const on = sort.id === c.id;
                      return (
                        <TH key={c.id} align={c.right ? "right" : "left"} className={c.width} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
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
                    <TH className="w-12"><span className="sr-only">Edit</span></TH>
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-0">
                  {pageRows.map((p) => (
                    <tr key={p.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${p.id}`)}>
                      {cols.map((c) => <TD key={c.id} align={c.right ? "right" : "left"}>{cell(p, c.id)}</TD>)}
                      <TD align="right">
                        <Button variant="ghost" size="icon-sm" aria-label={`Edit details of ${p.code}`} title="Edit product details"
                          onClick={(e) => { e.stopPropagation(); setEditing(p); }}><Pencil /></Button>
                      </TD>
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
              <div className="flex items-center gap-2">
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
      <ProductFormDialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} product={editing} />
      <ProductFormDialog open={adding} onOpenChange={setAdding} onSaved={(p) => navigate(`/inventory/${p.id}`)} />
    </>
  );
}
