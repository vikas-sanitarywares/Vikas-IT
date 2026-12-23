import * as React from "react";
import { Link } from "react-router-dom";
import { ClipboardCheck, Minus, Plus, X } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Callout, Card, CardHeader, Code, EmptyState, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ProductPicker } from "@/components/products";
import { useAuth } from "@/components/AuthGate";
import { ChooseBranch } from "@/components/ChooseBranch";
import { api, type Product } from "@/lib/api";
import { useConfig, useProducts, useRefreshStock } from "@/lib/queries";
import { beep, cn, fmtDate } from "@/lib/utils";

type CountLine = { product: Product; counted: number | null };
type Saved = { adjusted: number; results: { product_id: number; code: string; description: string; register: number; counted: number; difference: number }[] };

/** Stock count: type (or scan) what is on the shelf; saving sets each balance to the count. */
export default function StockCountPage() {
  const { branch } = useAuth();
  if (!branch) {
    return (
      <>
        <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Stock count" }]} />
        <PageBody><ChooseBranch what="count stock" /></PageBody>
      </>
    );
  }
  return <StockCount branch={branch} key={branch} />;
}

function StockCount({ branch }: { branch: string }) {
  const config = useConfig();
  const { me } = useAuth();
  const products = useProducts();
  const refresh = useRefreshStock();
  const today = config.data?.today ?? "";
  // The list survives leaving the page (a count can take a while), per branch.
  const store = `stock-count:${branch}`;
  const [lines, setLines] = React.useState<CountLine[]>(() => {
    try { return JSON.parse(localStorage.getItem(store) || "[]"); } catch { return []; }
  });
  React.useEffect(() => { localStorage.setItem(store, JSON.stringify(lines)); }, [lines, store]);
  const [date, setDate] = React.useState("");
  const [countedBy, setCountedBy] = React.useState(me.name || me.username || "");
  const [remarks, setRemarks] = React.useState("");
  const [ask, setAsk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [saved, setSaved] = React.useState<Saved | null>(null);
  const [flash, setFlash] = React.useState<number | null>(null);
  const d = date || today;

  const live = React.useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.balance])), [products.data]);
  const register = (l: CountLine) => live.get(l.product.id) ?? l.product.balance;

  // Scanning a product adds what is in its box to its count; typing a number replaces it.
  const pick = (p: Product) => {
    setSaved(null); setError("");
    const units = Math.max(1, p.scan_units ?? 1);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product.id === p.id);
      if (i < 0) { setFlash(ls.length); return [...ls, { product: p, counted: units }]; }
      setFlash(i);
      return ls.map((l, j) => (j === i ? { ...l, counted: (l.counted ?? 0) + units } : l));
    });
    beep(true);
  };
  const setCounted = (i: number, v: number | null) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, counted: v } : l)));

  const missing = lines.filter((l) => l.counted === null);
  const changes = lines.filter((l) => l.counted !== null && l.counted !== register(l));
  const canSave = lines.length > 0 && !missing.length && countedBy.trim() !== "" && !!d && !busy;

  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await api.saveCount({ date: d, counted_by: countedBy.trim(), remarks, items: lines.map((l) => ({ product_id: l.product.id, counted: l.counted ?? 0 })) });
      setSaved(r); setLines([]); setRemarks("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); setAsk(false); }
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Stock count" }]} />
      <PageBody>
        <Callout tone="info" title="Count what is on the shelf">
          For each product, enter the quantity you counted. Saving adds one <b>Stock count</b> entry of the difference, so the balance becomes your count. Earlier entries are not changed, and the count shows in Movement History and the product ledger.
        </Callout>

        <Card className="flex flex-wrap items-end gap-3 px-4 py-3.5">
          <Field label="Counted by *" className="w-[220px]">
            <Input value={countedBy} onChange={(e) => setCountedBy(e.target.value)} placeholder="Required" />
          </Field>
          <Field label="Count date" className="w-[160px]">
            <Input type="date" value={d} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Remarks" className="min-w-[220px] flex-1">
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional, e.g. monthly count, rack A" />
          </Field>
          <span className="pb-2 text-[12.5px] text-slate-500">Branch: <b className="text-slate-800">{branch}</b></span>
        </Card>

        <Card className="flex flex-col gap-2 px-3.5 py-3">
          <ProductPicker onPick={pick} autoFocus placeholder="Scan a product, or type a name or code to add it to the count" inputClassName="h-11 text-[15px]" />
          <p className="text-[12px] text-slate-500">Scanning the same product again adds to its count (a box barcode like 2P… adds 2). You can also type the counted number in the list.</p>
        </Card>

        {saved && (
          <Callout tone="success" title={`Stock count saved: ${saved.adjusted} product${saved.adjusted === 1 ? "" : "s"} adjusted${saved.results.length > saved.adjusted ? `, ${saved.results.length - saved.adjusted} already matched` : ""}`}>
            <ul className="mt-1 flex flex-col gap-0.5">
              {saved.results.slice(0, 30).map((r) => (
                <li key={r.product_id}>
                  <Link to={`/inventory/${r.product_id}`} className="font-medium text-blue-700 hover:underline">{r.code}</Link> {r.description}: register {r.register}, counted {r.counted}
                  {r.difference ? <b className={r.difference > 0 ? "text-in" : "text-out"}> ({r.difference > 0 ? "+" : "−"}{Math.abs(r.difference)})</b> : <span className="text-slate-500"> (matched, nothing saved)</span>}
                </li>
              ))}
              {saved.results.length > 30 && <li>and {saved.results.length - 30} more</li>}
            </ul>
          </Callout>
        )}
        {error && <Callout tone="error" title="Not saved. Nothing was changed.">{error}</Callout>}

        <Card className="overflow-hidden">
          <CardHeader title="Counted products" actions={lines.length > 0 && <span className="text-[12.5px] text-slate-500">{lines.length} product{lines.length === 1 ? "" : "s"} · {changes.length} to adjust</span>} />
          {lines.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="Nothing counted yet">Scan or search a product above to start counting.</EmptyState>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className="w-36">Product code</TH>
                  <TH>Product description</TH>
                  <TH align="right" className="w-28">Register shows</TH>
                  <TH align="center" className="w-40">Counted</TH>
                  <TH align="right" className="w-28">Adjustment</TH>
                  <TH className="w-12"><span className="sr-only">Remove</span></TH>
                </tr>
              </THead>
              <TBody>
                {lines.map((l, i) => {
                  const reg = register(l);
                  const diff = l.counted === null ? null : l.counted - reg;
                  return (
                    <TR key={l.product.id} className={cn(flash === i && "row-flash")}>
                      <TD><Code>{l.product.code}</Code></TD>
                      <TD><ProductName p={l.product} className="font-medium" /></TD>
                      <TD align="right" className={cn("tabular", reg < 0 ? "text-out" : "text-slate-600")}>{reg}</TD>
                      <TD align="center">
                        <div className={cn("inline-flex h-8 items-stretch overflow-hidden rounded-md border bg-white", l.counted === null ? "border-out" : "border-slate-200")}>
                          <button type="button" aria-label="One less" className="grid w-8 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setCounted(i, Math.max(0, (l.counted ?? 0) - 1))}><Minus className="size-3.5" /></button>
                          <input
                            type="number"
                            min={0}
                            aria-label={`Counted quantity of ${l.product.code}`}
                            value={l.counted ?? ""}
                            onChange={(e) => { const n = parseInt(e.target.value, 10); setCounted(i, Number.isNaN(n) ? null : Math.max(0, n)); }}
                            className="w-16 border-x border-slate-200 text-center text-[14px] font-semibold tabular outline-none"
                          />
                          <button type="button" aria-label="One more" className="grid w-8 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setCounted(i, (l.counted ?? 0) + 1)}><Plus className="size-3.5" /></button>
                        </div>
                      </TD>
                      <TD align="right" className={cn("font-semibold tabular", diff === null ? "text-slate-400" : diff > 0 ? "text-in" : diff < 0 ? "text-out" : "text-slate-500")}>
                        {diff === null ? "—" : diff === 0 ? "matches" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`}
                      </TD>
                      <TD>
                        <button type="button" aria-label={`Remove ${l.product.code}`} className="grid size-7 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><X className="size-4" /></button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
          {lines.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3">
              {missing.length > 0 && <span className="text-[12.5px] text-out">Enter the counted quantity for {missing.map((l) => l.product.code).join(", ")}.</span>}
              {!countedBy.trim() && <span className="text-[12.5px] text-out">Fill in Counted by.</span>}
              <Button variant="ghost" size="sm" className="ml-auto text-slate-500" onClick={() => setLines([])}>Clear list</Button>
              <Button disabled={!canSave} onClick={() => setAsk(true)}><ClipboardCheck />{busy ? "Saving…" : "Save stock count"}</Button>
            </div>
          )}
        </Card>
      </PageBody>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title="Save this stock count?" confirmLabel="Save stock count" onConfirm={save} busy={busy}>
        {lines.length} product{lines.length === 1 ? "" : "s"} counted at {branch} on {fmtDate(d)}. {changes.length > 0
          ? <>{changes.length} will be adjusted so their balance becomes the count{lines.length > changes.length ? `; ${lines.length - changes.length} already match` : ""}.</>
          : <>All counts already match the register, so nothing will be saved.</>}
      </ConfirmDialog>
    </>
  );
}
