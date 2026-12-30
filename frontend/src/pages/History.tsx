import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, ClipboardCheck, Download, Trash2, History as HistoryIcon, Printer, Search } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, Checkbox, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EditLines, isReservation, MovementDirection, MovementQty, ProductName, ReasonText } from "@/components/products";
import { api, type History } from "@/lib/api";
import { useConfig, useRefreshStock } from "@/lib/queries";
import { useAuth } from "@/components/AuthGate";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

const PAGE = 50;

/** Every stock movement across all products. Read-only. */
export default function HistoryPage() {
  const config = useConfig();
  const { branch, isAdmin } = useAuth();
  const refresh = useRefreshStock();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const type = ["IN", "OUT", "RESERVE", "COUNT"].find((t) => t === params.get("type")) ?? "";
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

  // Admin: select entries (or every entry matching the filters) and delete them together.
  const [picked, setPicked] = React.useState<Map<number, { code?: string; type: string; qty: number }>>(new Map());
  const [askDelete, setAskDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [selectingAll, setSelectingAll] = React.useState(false);
  React.useEffect(() => { setPicked(new Map()); setAllOf(0); }, [from, to, type, q, branch]);
  const toggle = (m: History["rows"][number]) => setPicked((s) => {
    const n = new Map(s);
    if (n.has(m.id)) n.delete(m.id); else n.set(m.id, { code: m.code, type: m.type, qty: m.qty });
    return n;
  });
  // Reservation rows are a log, not stock entries: they go with their reservation, on the Reservations page.
  const pageRows = (history.data?.rows ?? []).filter((m) => !isReservation(m));
  // The box at the top selects every entry matching the filters, on all pages.
  const [allOf, setAllOf] = React.useState(0);   // how many entries that was
  const allPicked = picked.size > 0 && (picked.size === allOf || picked.size === total);
  const toggleAll = async () => {
    if (allPicked) { setPicked(new Map()); return; }
    setSelectingAll(true);
    try {
      const n = new Map<number, { code?: string; type: string; qty: number }>();
      let read = 0;
      for (let offset = 0; ; offset += 5000) {
        const r = await api.history({ from, to, type, q, limit: 5000, offset });
        for (const m of r.rows) if (!isReservation(m)) n.set(m.id, { code: m.code, type: m.type, qty: m.qty });
        read += r.rows.length;
        if (read >= r.total || !r.rows.length) break;
      }
      setPicked(n);
      setAllOf(n.size);
    } catch (e) { failed(e); }
    finally { setSelectingAll(false); }
  };
  const pickedCodes = [...new Set([...picked.values()].map((v) => v.code ?? ""))].sort();
  const doDelete = async () => {
    setDeleting(true);
    try {
      const r = await api.deleteMovements([...picked.keys()]);
      done(r.deleted === 1 ? "Stock entry deleted" : "Stock entries deleted", `${r.deleted} entr${r.deleted === 1 ? "y" : "ies"} of ${r.products} product${r.products === 1 ? "" : "s"}. Stock recalculated.`);
      setAskDelete(false);   // before the list changes, or the window would say "Delete 0"
      await refresh();
      setPicked(new Map());
    } catch (e) { failed(e); }
    finally { setDeleting(false); setAskDelete(false); }
  };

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
      failed(e);
    } finally { setPreparing(false); }
  };
  React.useEffect(() => {
    if (!printRows) return;
    const done = () => setPrintRows(null);
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", done); };
  }, [printRows]);
  const shown = type === "IN" ? "Stock in only" : type === "OUT" ? "Stock out only" : type === "COUNT" ? "Stock counts only" : type === "RESERVE" ? "Reservations only" : "All movements";

  return (
    <>
      <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Movement History" }]} />
      {printRows && <PrintView rows={printRows} shop={config.data?.shop} place={config.data?.place} branch={branch} from={from} to={to} shown={shown} q={q} />}
      <PageBody className={cn(printRows && "no-print")}>
        <div className="flex flex-wrap items-end gap-2.5">
          <Field label="Product, party or bill no" className="min-w-[260px] flex-1">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <ScanInput value={text} onText={setText} placeholder="Search" className="pl-8.5" />
            </div>
          </Field>
          <Field label="From" className="w-[150px] max-sm:basis-[calc(50%-6px)]">
            <Input type="date" value={from} max={to || config.data?.today} onChange={(e) => set("from", e.target.value)} />
          </Field>
          <Field label="To" className="w-[150px] max-sm:basis-[calc(50%-6px)]">
            <Input type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} />
          </Field>
          <Segmented
            value={type}
            onChange={(v) => set("type", v)}
            options={[
              { value: "", label: "All" },
              { value: "IN", label: <><ArrowDownToLine />In</>, tone: "in" },
              { value: "OUT", label: <><ArrowUpFromLine />Out</>, tone: "out" },
              { value: "RESERVE", label: "Reservations" },
              { value: "COUNT", label: "Stock count" },
            ]}
          />
          {filtered && (
            <Button variant="ghost" onClick={() => { setText(""); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</Button>
          )}
          <div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:flex-wrap max-sm:*:flex-1">
            <Button variant="outline" asChild><Link to="/stock-count"><ClipboardCheck />Stock count</Link></Button>
            <Button variant="outline" disabled={!total || badRange || preparing} onClick={print}><Printer />{preparing ? "Preparing…" : "Print"}</Button>
            <Button variant="outline" asChild disabled={!total || badRange}>
              <a onClick={() => done("Excel download started", "Movement History")} href={!total || badRange ? undefined : api.historyExcelUrl({ from, to, type, q })} aria-disabled={!total || badRange} className={cn((!total || badRange) && "pointer-events-none opacity-50")}><Download />Excel</a>
            </Button>
          </div>
        </div>
        {total > 0 && !badRange && (
          <p className="-mt-1 text-[12px] text-slate-500">Print and Excel include all {fmtNum(total)} movement{total === 1 ? "" : "s"} matching these filters, oldest first.</p>
        )}
        {isAdmin && picked.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-out-line bg-out-soft px-3 py-2 text-[13px]">
            <b>{fmtNum(picked.size)} entr{picked.size === 1 ? "y" : "ies"} selected</b>
            <Button variant="danger" size="sm" className="ml-auto" onClick={() => setAskDelete(true)}><Trash2 />Delete {fmtNum(picked.size)} entr{picked.size === 1 ? "y" : "ies"}</Button>
          </div>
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
              <Table stack wrapperClassName={cn("max-h-[calc(100vh-215px)]", history.isFetching && "opacity-70")}>
                <THead>
                  <tr>
                    {isAdmin && (
                      <TH keep className="w-10">
                        <Checkbox checked={allPicked ? true : picked.size > 0 ? "indeterminate" : false} disabled={selectingAll || (!pageRows.length && pages === 1)} onCheckedChange={toggleAll}
                          aria-label="Select all entries matching these filters" title="Select all entries matching these filters" />
                        <span className="md:hidden">Select all</span>
                      </TH>
                    )}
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
                    return (
                      <React.Fragment key={m.id}>
                      <TR className={cn("cursor-pointer hover:bg-slate-50", picked.has(m.id) && "bg-out-soft/60")} onClick={() => navigate(`/inventory/${m.product_id}`)}>
                        {isAdmin && (
                          <TD cell="pick" onClick={(e) => e.stopPropagation()}>
                            {!isReservation(m) && <Checkbox checked={picked.has(m.id)} onCheckedChange={() => toggle(m)} aria-label={`Select entry ${m.code} ${fmtDate(m.date)}`} />}
                          </TD>
                        )}
                        <TD cell="plain" className="whitespace-nowrap tabular text-slate-600">{fmtDate(m.date)}</TD>
                        <TD cell="title">
                          <ProductName p={m} className="font-medium" />
                          <Code className="ml-2 text-slate-500">{m.code}</Code>
                        </TD>
                        {!branch && <TD label="Branch">{m.branch}</TD>}
                        <TD cell="plain">
                          <MovementDirection m={m} />
                        </TD>
                        <TD cell="plain"><ReasonText m={m} /></TD>
                        <TD align="right" label="Qty"><MovementQty m={m} /></TD>
                        <TD cell="wide" className="text-slate-600">
                          {m.counted !== undefined ? <>Counted by {m.party} · register showed {m.register}</> : m.party || <span className="text-slate-400">—</span>}
                          {m.executive && <span className="text-slate-400"> · Sales executive {m.executive}</span>}
                          {m.voucher_no && <span className="text-slate-400"> · {m.voucher_no}</span>}
                          {m.remarks && <span className="text-slate-400"> · {m.remarks}</span>}
                        </TD>
                      </TR>
                      {!!m.edits?.length && (
                        <tr className="cursor-pointer bg-amber-50/60" onClick={() => navigate(`/inventory/${m.product_id}`)}>
                          <td colSpan={6 + (isAdmin ? 1 : 0) + (branch ? 0 : 1)} className="border-b border-slate-100 px-3 pb-2 pt-1"><EditLines m={m} /></td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })}
                </TBody>
              </Table>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-[12.5px] text-slate-500">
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
      <ConfirmDialog open={askDelete} onOpenChange={setAskDelete} tone="danger" title={`Delete ${fmtNum(picked.size)} entr${picked.size === 1 ? "y" : "ies"}?`}
        confirmLabel={`Delete ${fmtNum(picked.size)}`} onConfirm={doDelete} busy={deleting} mustType={picked.size > 25 ? "DELETE" : undefined}>
        <p>These stock entries will be removed for good, and stock balances will change to match. This can't be undone.</p>
        <p className="mt-2">Products: <b>{pickedCodes.slice(0, 15).join(", ")}{pickedCodes.length > 15 && ` and ${pickedCodes.length - 15} more`}</b></p>
        <p className="mt-2 text-slate-600">If deleting a stock in would leave stock below zero (because it was later sold), nothing is deleted.</p>
      </ConfirmDialog>
    </>
  );
}

/** The printed register: shop heading, filters, every matching movement, totals. */
function PrintView({ rows, shop, place, branch, from, to, shown, q }: {
  rows: History["rows"]; shop?: string; place?: string; branch: string | null; from: string; to: string; shown: string; q: string;
}) {
  let rec = 0, iss = 0;
  for (const m of rows) { if (m.type === "OUT") iss += m.qty; else if (!isReservation(m)) rec += m.qty; }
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
            const out = m.type === "OUT", held = isReservation(m);
            return (
              <tr key={m.id} className="break-inside-avoid">
                <td className={cell}>{i + 1}</td>
                <td className={cn(cell, "whitespace-nowrap")}>{fmtDate(m.date)}</td>
                <td className={cell}>{m.voucher_no}</td>
                <td className={cell}>{m.branch}</td>
                <td className={cell}>{m.party}{m.remarks ? ` · ${m.remarks}` : ""}<EditLines m={m} /></td>
                <td className={cell}>{m.description} [{m.code}]</td>
                <td className={cell}>{m.type === "OPENING" ? "Opening stock" : m.reason}{held ? ` (${m.qty})` : ""}{m.handed_over ? " (reserved stock)" : ""}{m.early ? " (sold before stock-in)" : ""}{m.counted !== undefined ? ` (counted ${m.counted}, register ${m.register})` : ""}</td>
                <td className={cn(cell, "text-right")}>{out || held ? "" : m.qty}</td>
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
