import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BookmarkCheck, Download, Printer, Search, Trash2 } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { ProductName } from "@/components/products";
import { ReservationActions, ReservationState } from "@/components/reservations";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlays";
import { Card, Checkbox, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { Table, TBody, TD, TFoot, TH, THead, TR } from "@/components/ui/table";
import { api, type Reservation } from "@/lib/api";
import { done, failed } from "@/lib/notify";
import { useConfig, useRefreshStock, useReservations } from "@/lib/queries";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

const STATES = [
  { value: "open", label: "Reserved now" }, { value: "overdue", label: "Date passed" },
  { value: "collected", label: "Collected" }, { value: "cancelled", label: "Cancelled" }, { value: "", label: "All" },
];
const WORD = { active: "Reserved", overdue: "Date passed", collected: "Collected", cancelled: "Cancelled" };
const finished = (r: Reservation) => r.state === "collected" || r.state === "cancelled";
const count = (n: number) => `${fmtNum(n)} reservation${n === 1 ? "" : "s"}`;
const days = (r: Reservation) => `${r.days} day${r.days === 1 ? "" : "s"}`;

/** Stock Reservation Report: who holds what, until when; also where it is changed. */
export default function ReservationsPage() {
  const config = useConfig();
  const { branch, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = params.has("state") ? params.get("state")! : "open";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const q = params.get("q") ?? "";
  const set = (k: string, v: string) => setParams((p) => { if (v || k === "state") p.set(k, v); else p.delete(k); return p; }, { replace: true });
  const [text, setText] = React.useState(q);
  React.useEffect(() => { const t = setTimeout(() => text !== q && set("q", text), 250); return () => clearTimeout(t); });

  const badRange = !!from && !!to && from > to;
  const list = useReservations({ state, from, to, q });
  const rows = list.data ?? [];
  const sum = (k: "qty" | "taken" | "remaining") => rows.reduce((n, r) => n + r[k], 0);

  // Admin: select finished reservations and delete them together. The box at the top selects all in this view.
  const refresh = useRefreshStock();
  const [ids, setIds] = React.useState<Set<number>>(new Set());
  const [ask, setAsk] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  React.useEffect(() => setIds(new Set()), [state, from, to, q, branch]);
  const free = rows.filter(finished);
  const picked = free.filter((r) => ids.has(r.id));
  const allPicked = free.length > 0 && picked.length === free.length;
  const toggleAll = () => setIds(allPicked ? new Set() : new Set(free.map((r) => r.id)));
  const toggle = (id: number) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const doDelete = async () => {
    setDeleting(true);
    try {
      const r = await api.deleteReservations(picked.map((x) => x.id));
      done(r.deleted === 1 ? "Reservation deleted" : "Reservations deleted", `${fmtNum(r.deleted)} deleted${r.kept ? `, ${fmtNum(r.kept)} kept because they are open again` : ""}. Stock was not changed.`);
      setAsk(false);   // before the list changes, or the window would say "Delete 0"
      await refresh();
      setIds(new Set());
    } catch (e) { failed(e); }
    finally { setDeleting(false); setAsk(false); }
  };
  const off = !rows.length || badRange;
  const cell = "border border-slate-400 px-1.5 py-0.5";

  return (
    <>
      <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Stock Reservation Report" }]} />
      <PageBody className="no-print">
        <div className="flex flex-wrap items-end gap-2.5">
          <Field label="Customer, sales executive or product" className="min-w-[240px] flex-1">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <ScanInput value={text} onText={setText} placeholder="Search" className="pl-8.5" />
            </div>
          </Field>
          <Field label="Reserved from" className="w-[150px] max-sm:basis-[calc(50%-6px)]"><Input type="date" value={from} max={to || undefined} onChange={(e) => set("from", e.target.value)} /></Field>
          <Field label="To" className="w-[150px] max-sm:basis-[calc(50%-6px)]"><Input type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} /></Field>
          <Segmented value={state} onChange={(v) => set("state", v)} options={STATES} />
          <div className="ml-auto flex items-center gap-2 max-sm:w-full max-sm:*:flex-1">
            <Button variant="outline" disabled={off} onClick={() => window.print()}><Printer />Print</Button>
            <Button variant="outline" asChild disabled={off}>
              <a onClick={() => done("Excel download started", "Reservations")} href={off ? undefined : api.reservationsExcelUrl({ state, from, to, q })} aria-disabled={off} className={cn(off && "pointer-events-none opacity-50")}><Download />Excel</a>
            </Button>
          </div>
        </div>
        {isAdmin && picked.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-out-line bg-out-soft px-3 py-2 text-[13px]">
            <b>{count(picked.length)} selected</b>
            <Button variant="danger" size="sm" className="ml-auto" onClick={() => setAsk(true)}><Trash2 />Delete {count(picked.length)}</Button>
          </div>
        )}
        <Card className="overflow-hidden">
          {badRange ? <ErrorState error="The From date is after the To date." />
            : list.isPending ? <Loading />
            : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
            : !rows.length ? (
              <EmptyState icon={BookmarkCheck} title={state === "open" && !q && !from && !to ? "Nothing is reserved" : "No reservations match"}>
                To reserve stock, open Stock Out and choose “Reserve for customer”.
              </EmptyState>
            ) : (
              <Table stack className="md:max-2xl:[&_td]:px-2 md:max-2xl:[&_th]:px-2" wrapperClassName="max-h-[calc(100vh-190px)]">
                <THead>
                  <tr>
                    {isAdmin && (
                      <TH keep className="w-10">
                        <Checkbox checked={allPicked ? true : picked.length > 0 ? "indeterminate" : false} disabled={!free.length} onCheckedChange={toggleAll}
                          aria-label="Select all finished reservations in this view" title="Select all collected or cancelled reservations in this view" />
                        <span className="md:hidden">Select all</span>
                      </TH>
                    )}
                    <TH>Sales executive</TH><TH>Customer</TH><TH>Reservation period</TH><TH className="w-[26%]">Product</TH>{!branch && <TH>Branch</TH>}
                    <TH align="right">Qty</TH><TH align="right">Collected</TH><TH align="right" className="md:max-2xl:whitespace-normal">Still reserved</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH>
                  </tr>
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.id} className={cn("cursor-pointer hover:bg-slate-50", ids.has(r.id) && finished(r) && "bg-out-soft/60")} onClick={() => navigate(`/inventory/${r.product_id}`)}>
                      {isAdmin && (
                        <TD cell="pick" onClick={(e) => e.stopPropagation()}>
                          {finished(r) ? <Checkbox checked={ids.has(r.id)} onCheckedChange={() => toggle(r.id)} aria-label={`Select reservation of ${r.customer}, ${r.code}`} />
                            : <span title="Still reserved. Cancel it first to delete it."><Checkbox disabled aria-label={`Reservation of ${r.customer}, ${r.code} is still open and can't be deleted`} /></span>}
                        </TD>
                      )}
                      <TD label="Sales executive">{r.executive}</TD>
                      <TD cell="title" className="font-medium">{r.customer}{r.remarks && <div className="text-[12px] font-normal text-slate-500">{r.remarks}</div>}</TD>
                      <TD label="Period" className="whitespace-nowrap tabular">{fmtDate(r.reserved_on)} to <div className="max-md:inline">{fmtDate(r.reserved_until)} <span className="text-slate-500">({days(r)})</span></div></TD>
                      <TD cell="wide" className="md:min-w-[200px]"><ProductName p={r} /><div><Code className="text-slate-500">{r.code}</Code></div></TD>
                      {!branch && <TD label="Branch">{r.branch}</TD>}
                      <TD align="right" label="Qty" className="tabular">{r.qty}</TD>
                      <TD align="right" label="Collected" className={cn("tabular", r.taken ? "text-in" : "text-slate-400")}>{r.taken}</TD>
                      <TD align="right" label="Still reserved" className={cn("font-semibold tabular", !r.remaining && "text-slate-400")}>{r.remaining}</TD>
                      <TD cell="plain"><ReservationState r={r} /></TD>
                      <TD cell="wide"><ReservationActions r={r} /></TD>
                    </TR>
                  ))}
                </TBody>
                <TFoot>
                  <tr>
                    <TD colSpan={(branch ? 4 : 5) + (isAdmin ? 1 : 0)} className="font-semibold">Total, {fmtNum(new Set(rows.map((r) => r.product_id)).size)} product{new Set(rows.map((r) => r.product_id)).size === 1 ? "" : "s"}</TD>
                    <TD align="right" label="Qty" className="font-bold tabular">{fmtNum(sum("qty"))}</TD>
                    <TD align="right" label="Collected" className="font-bold tabular">{fmtNum(sum("taken"))}</TD>
                    <TD align="right" label="Still reserved" className="font-bold tabular">{fmtNum(sum("remaining"))}</TD>
                    <TD colSpan={2} className="max-md:hidden" />
                  </tr>
                </TFoot>
              </Table>
            )}
        </Card>
      </PageBody>
      <ConfirmDialog open={ask} onOpenChange={(v) => !deleting && setAsk(v)} tone="danger" title={`Delete ${count(picked.length)}?`}
        confirmLabel={deleting ? "Deleting…" : `Delete ${fmtNum(picked.length)}`} onConfirm={doDelete} busy={deleting} mustType={picked.length > 25 ? "DELETE" : undefined}>
        <p>
          For <b>{[...new Set(picked.map((r) => r.customer))].slice(0, 10).join(", ")}{new Set(picked.map((r) => r.customer)).size > 10 && " and others"}</b>. They are removed from this report and from Movement History. This can't be undone.
        </p>
        <p className="mt-2 text-slate-600">Stock does not change: the stock out entries of collected reservations stay in Movement History.</p>
      </ConfirmDialog>
      <div className="print-only p-2 text-[11px] text-black">
        <div className="mb-2 text-center">
          <div className="text-[15px] font-bold">{config.data?.shop}</div>
          <div>{config.data?.place} · Branch: {branch || "All branches"}</div>
          <div className="mt-1 font-semibold">Stock Reservation Report</div>
          <div>Reserved from: {from ? fmtDate(from) : "-"} To: {to ? fmtDate(to) : "-"} · {STATES.find((s) => s.value === state)?.label}{q ? ` · Search: ${q}` : ""}</div>
        </div>
        <table className="w-full border-collapse">
          <thead><tr className="bg-slate-100 text-left">{["SNo", "Sales Executive", "Customer", "Reservation Period", "Product", "Branch", "Qty", "Collected", "Still Reserved", "Status"].map((h) => <th key={h} className={cell}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="break-inside-avoid">
                <td className={cell}>{i + 1}</td><td className={cell}>{r.executive}</td><td className={cell}>{r.customer}</td>
                <td className={cell}>{fmtDate(r.reserved_on)} to {fmtDate(r.reserved_until)} ({days(r)})</td>
                <td className={cell}>{r.description} [{r.code}]</td><td className={cell}>{r.branch}</td>
                <td className={cn(cell, "text-right")}>{r.qty}</td><td className={cn(cell, "text-right")}>{r.taken}</td><td className={cn(cell, "text-right")}>{r.remaining}</td>
                <td className={cell}>{WORD[r.state]}{r.short ? ` (short ${r.short})` : ""}</td>
              </tr>
            ))}
            <tr className="font-bold"><td className={cell} colSpan={6} align="right">Total</td>
              <td className={cn(cell, "text-right")}>{sum("qty")}</td><td className={cn(cell, "text-right")}>{sum("taken")}</td><td className={cn(cell, "text-right")}>{sum("remaining")}</td><td className={cell} /></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
