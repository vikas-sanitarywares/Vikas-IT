import * as React from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, ClipboardCheck, Download, History as HistoryIcon, Printer, Search } from "lucide-react";
import { toast } from "sonner";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ReasonText } from "@/components/products";
import { api, type History } from "@/lib/api";
import { useConfig } from "@/lib/queries";
import { useAuth } from "@/components/AuthGate";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

const PAGE = 50;

/** Every stock movement across all products. Read-only. */
export default function HistoryPage() {
  const config = useConfig();
  const { branch } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const type = params.get("type") ?? "";
  const q = params.get("q") ?? "";
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10));
  const set = (k: string, v: string) =>
    setParams((p) => { if (v) p.set(k, v); else p.delete(k); if (k !== "page") p.delete("page"); return p; }, { replace: true });

  // Debounce the text search so each keystroke isn't a request.
  const [text, setText] = React.useState(q);
  React.useEffect(() => { const t = setTimeout(() => text !== q && set("q", text), 250); return () => clearTimeout(t); });

  const badRange = !!from && !!to && from > to;
  const history = useQuery({
    queryKey: ["history", from, to, type, q, page],
    queryFn: () => api.history({ from, to, type, q, limit: PAGE, offset: (page - 1) * PAGE }),
    enabled: !badRange,
    placeholderData: keepPreviousData,
  });
  const total = history.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const filtered = !!(from || to || type || q);

  // Print every matching movement (not only this page of 50), oldest first.
  const [printRows, setPrintRows] = React.useState<History["rows"] | null>(null);
  const [preparing, setPreparing] = React.useState(false);
  const print = async () => {
    setPreparing(true);
    try {
      const all: History["rows"] = [];
      for (let offset = 0; ; offset += 5000) {
        const r = await api.history({ from, to, type, q, limit: 5000, offset });
        all.push(...r.rows);
        if (all.length >= r.total || !r.rows.length) break;
      }
      setPrintRows(all.reverse());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally { setPreparing(false); }
  };
  React.useEffect(() => {
    if (!printRows) return;
    const done = () => setPrintRows(null);
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", done); };
  }, [printRows]);
  const shown = type === "IN" ? "Stock in only" : type === "OUT" ? "Stock out only" : type === "EARLY" ? "Sold before stock-in only" : type === "COUNT" ? "Stock counts only" : "All movements";

  return (
    <>
      <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Movement History" }]} />
      {printRows && <PrintView rows={printRows} shop={config.data?.shop} place={config.data?.place} branch={branch} from={from} to={to} shown={shown} q={q} />}
      <PageBody className={cn(printRows && "no-print")}>
        <div className="flex flex-wrap items-end gap-2.5">
          <Field label="Product, party or bill no" className="min-w-[260px] flex-1">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search" className="pl-8.5" />
            </div>
          </Field>
          <Field label="From" className="w-[150px]">
            <Input type="date" value={from} max={to || config.data?.today} onChange={(e) => set("from", e.target.value)} />
          </Field>
          <Field label="To" className="w-[150px]">
            <Input type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} />
          </Field>
          <Segmented
            value={type}
            onChange={(v) => set("type", v)}
            options={[
              { value: "", label: "All" },
              { value: "IN", label: <><ArrowDownToLine />In</>, tone: "in" },
              { value: "OUT", label: <><ArrowUpFromLine />Out</>, tone: "out" },
              { value: "EARLY", label: "Sold before stock-in" },
              { value: "COUNT", label: "Stock count" },
            ]}
          />
          {filtered && (
            <Button variant="ghost" onClick={() => { setText(""); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" asChild><Link to="/stock-count"><ClipboardCheck />Stock count</Link></Button>
            <Button variant="outline" disabled={!total || badRange || preparing} onClick={print}><Printer />{preparing ? "Preparing…" : "Print"}</Button>
            <Button variant="outline" asChild disabled={!total || badRange}>
              <a href={!total || badRange ? undefined : api.historyExcelUrl({ from, to, type, q })} aria-disabled={!total || badRange} className={cn((!total || badRange) && "pointer-events-none opacity-50")}><Download />Excel</a>
            </Button>
          </div>
        </div>
        {total > 0 && !badRange && (
          <p className="-mt-1 text-[12px] text-slate-500">Print and Excel include all {fmtNum(total)} movement{total === 1 ? "" : "s"} matching these filters, oldest first.</p>
        )}

        <Card className="overflow-hidden">
          {badRange ? (
            <ErrorState error="The From date is after the To date." />
          ) : history.isPending ? (
            <Loading />
          ) : history.isError ? (
            <ErrorState error={history.error} onRetry={() => history.refetch()} />
          ) : total === 0 ? (
            <EmptyState icon={HistoryIcon} title={filtered ? "No movements match these filters" : "No stock movements yet"} />
          ) : (
            <>
              <Table wrapperClassName={cn("max-h-[calc(100vh-215px)]", history.isFetching && "opacity-70")}>
                <THead>
                  <tr>
                    <TH className="w-28">Date</TH>
                    <TH>Product</TH>
                    {!branch && <TH className="w-28">Branch</TH>}
                    <TH className="w-24">Direction</TH>
                    <TH className="w-52">Reason</TH>
                    <TH align="right" className="w-20">Qty</TH>
                    <TH className="w-[24%]">Party / reference</TH>
                  </tr>
                </THead>
                <TBody>
                  {history.data!.rows.map((m) => {
                    const out = m.type === "OUT";
                    return (
                      <TR key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${m.product_id}`)}>
                        <TD className="whitespace-nowrap tabular text-slate-600">{fmtDate(m.date)}</TD>
                        <TD>
                          <ProductName p={m} className="font-medium" />
                          <Code className="ml-2 text-slate-500">{m.code}</Code>
                        </TD>
                        {!branch && <TD>{m.branch}</TD>}
                        <TD>
                          <span className={cn("inline-flex items-center gap-1 text-[12.5px] font-medium", out ? "text-out" : "text-in")}>
                            {out ? <ArrowUpFromLine className="size-3.5" /> : <ArrowDownToLine className="size-3.5" />}
                            {out ? "Out" : "In"}
                          </span>
                        </TD>
                        <TD><ReasonText m={m} /></TD>
                        <TD align="right" className={cn("font-semibold", out ? "text-out" : "text-in")}>{out ? "−" : "+"}{m.qty}</TD>
                        <TD className="text-slate-600">
                          {m.counted !== undefined ? <>Counted by {m.party} · register showed {m.register}</> : m.party || <span className="text-slate-400">—</span>}
                          {m.voucher_no && <span className="text-slate-400"> · {m.voucher_no}</span>}
                          {m.remarks && <span className="text-slate-400"> · {m.remarks}</span>}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-[12.5px] text-slate-500">
                <span>
                  Showing <b className="text-slate-900">{fmtNum((page - 1) * PAGE + 1)}–{fmtNum(Math.min(page * PAGE, total))}</b> of <b className="text-slate-900">{fmtNum(total)}</b> movements
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => set("page", String(page - 1))}><ChevronLeft /></Button>
                  <span className="text-slate-900">Page {page} of {pages}</span>
                  <Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => set("page", String(page + 1))}><ChevronRight /></Button>
                </div>
              </div>
            </>
          )}
        </Card>
      </PageBody>
    </>
  );
}

/** The printed register: shop heading, filters, every matching movement, totals. */
function PrintView({ rows, shop, place, branch, from, to, shown, q }: {
  rows: History["rows"]; shop?: string; place?: string; branch: string | null; from: string; to: string; shown: string; q: string;
}) {
  let rec = 0, iss = 0;
  for (const m of rows) { if (m.type === "OUT") iss += m.qty; else rec += m.qty; }
  const cell = "border border-slate-400 px-1.5 py-0.5";
  return (
    <div className="print-only p-2 text-[11px] text-black">
      <div className="mb-2 text-center">
        <div className="text-[15px] font-bold">{shop}</div>
        <div>{place} · Branch: {branch || "All branches"}</div>
        <div className="mt-1 font-semibold">Movement History</div>
        <div>From: {from ? fmtDate(from) : "-"} To: {to ? fmtDate(to) : "-"} · {shown}{q ? ` · Search: ${q}` : ""}</div>
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-slate-100 text-left">
            {["SNo", "Date", "Voucher No", "Branch", "Party", "Product", "Reason", "Receipts", "Issues"].map((h) => <th key={h} className={cell}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((m, i) => {
            const out = m.type === "OUT";
            return (
              <tr key={m.id} className="break-inside-avoid">
                <td className={cell}>{i + 1}</td>
                <td className={cn(cell, "whitespace-nowrap")}>{fmtDate(m.date)}</td>
                <td className={cell}>{m.voucher_no}</td>
                <td className={cell}>{m.branch}</td>
                <td className={cell}>{m.party}{m.remarks ? ` · ${m.remarks}` : ""}</td>
                <td className={cell}>{m.description} [{m.code}]</td>
                <td className={cell}>{m.type === "OPENING" ? "Opening stock" : m.reason}{m.early ? " (sold before stock-in)" : ""}{m.counted !== undefined ? ` (counted ${m.counted}, register ${m.register})` : ""}</td>
                <td className={cn(cell, "text-right")}>{out ? "" : m.qty}</td>
                <td className={cn(cell, "text-right")}>{out ? m.qty : ""}</td>
              </tr>
            );
          })}
          <tr className="font-bold">
            <td className={cell} colSpan={7} align="right">Total</td>
            <td className={cn(cell, "text-right")}>{rec}</td>
            <td className={cn(cell, "text-right")}>{iss}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
