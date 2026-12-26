import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BookmarkCheck, Download, Printer, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { ProductName } from "@/components/products";
import { ReservationActions, ReservationState } from "@/components/reservations";
import { Button } from "@/components/ui/button";
import { Card, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { Table, TBody, TD, TFoot, TH, THead, TR } from "@/components/ui/table";
import { api, type Reservation } from "@/lib/api";
import { done } from "@/lib/notify";
import { useConfig, useReservations } from "@/lib/queries";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

const STATES = [
  { value: "open", label: "Reserved now" }, { value: "overdue", label: "Date passed" },
  { value: "collected", label: "Collected" }, { value: "cancelled", label: "Cancelled" }, { value: "", label: "All" },
];
const WORD = { active: "Reserved", overdue: "Date passed", collected: "Collected", cancelled: "Cancelled" };
const days = (r: Reservation) => `${r.days} day${r.days === 1 ? "" : "s"}`;

/** Stock Reservation Report: who holds what, until when; also where it is changed. */
export default function ReservationsPage() {
  const config = useConfig();
  const { branch } = useAuth();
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
          <Field label="Reserved from" className="w-[150px]"><Input type="date" value={from} max={to || undefined} onChange={(e) => set("from", e.target.value)} /></Field>
          <Field label="To" className="w-[150px]"><Input type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} /></Field>
          <Segmented value={state} onChange={(v) => set("state", v)} options={STATES} />
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" disabled={off} onClick={() => window.print()}><Printer />Print</Button>
            <Button variant="outline" asChild disabled={off}>
              <a onClick={() => done("Excel download started", "Reservations")} href={off ? undefined : api.reservationsExcelUrl({ state, from, to, q })} aria-disabled={off} className={cn(off && "pointer-events-none opacity-50")}><Download />Excel</a>
            </Button>
          </div>
        </div>
        <Card className="overflow-hidden">
          {badRange ? <ErrorState error="The From date is after the To date." />
            : list.isPending ? <Loading />
            : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
            : !rows.length ? (
              <EmptyState icon={BookmarkCheck} title={state === "open" && !q && !from && !to ? "Nothing is reserved" : "No reservations match"}>
                To reserve stock, open Stock Out and choose “Reserve for customer”.
              </EmptyState>
            ) : (
              <Table wrapperClassName="max-h-[calc(100vh-190px)]">
                <THead>
                  <tr>
                    <TH>Sales executive</TH><TH>Customer</TH><TH>Reservation period</TH><TH className="w-[26%]">Product</TH>{!branch && <TH>Branch</TH>}
                    <TH align="right">Qty</TH><TH align="right">Collected</TH><TH align="right">Still reserved</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH>
                  </tr>
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${r.product_id}`)}>
                      <TD>{r.executive}</TD>
                      <TD className="font-medium">{r.customer}{r.remarks && <div className="text-[12px] font-normal text-slate-500">{r.remarks}</div>}</TD>
                      <TD className="whitespace-nowrap tabular">{fmtDate(r.reserved_on)} to<div>{fmtDate(r.reserved_until)} <span className="text-slate-500">({days(r)})</span></div></TD>
                      <TD><ProductName p={r} /><div><Code className="text-slate-500">{r.code}</Code></div></TD>
                      {!branch && <TD>{r.branch}</TD>}
                      <TD align="right" className="tabular">{r.qty}</TD>
                      <TD align="right" className={cn("tabular", r.taken ? "text-in" : "text-slate-400")}>{r.taken}</TD>
                      <TD align="right" className={cn("font-semibold tabular", !r.remaining && "text-slate-400")}>{r.remaining}</TD>
                      <TD><ReservationState r={r} /></TD>
                      <TD><ReservationActions r={r} /></TD>
                    </TR>
                  ))}
                </TBody>
                <TFoot>
                  <tr>
                    <TD colSpan={branch ? 4 : 5} className="font-semibold">Total, {fmtNum(new Set(rows.map((r) => r.product_id)).size)} product{new Set(rows.map((r) => r.product_id)).size === 1 ? "" : "s"}</TD>
                    <TD align="right" className="font-bold tabular">{fmtNum(sum("qty"))}</TD>
                    <TD align="right" className="font-bold tabular">{fmtNum(sum("taken"))}</TD>
                    <TD align="right" className="font-bold tabular">{fmtNum(sum("remaining"))}</TD>
                    <TD colSpan={2} />
                  </tr>
                </TFoot>
              </Table>
            )}
        </Card>
      </PageBody>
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
