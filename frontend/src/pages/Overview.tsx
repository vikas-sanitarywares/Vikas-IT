import type * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDownToLine, ArrowUpFromLine, BookmarkCheck, Boxes, ChevronRight, Clock, FileCheck2, History, Package, Inbox } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Code, EmptyState, ErrorState, Loading } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { isReservation, MovementDirection, MovementQty, ProductName, ProductPicker, ReasonText } from "@/components/products";
import { monthName } from "@/components/GstResult";
import { OverdueReservations } from "@/components/reservations";
import { api } from "@/lib/api";
import { useReservations, useSummary } from "@/lib/queries";
import { useAuth } from "@/components/AuthGate";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

function Stat({ label, value, sub, icon: Icon, tone, to }: { label: string; value?: number; sub: string; icon: React.ElementType; tone?: "in" | "out" | "held"; to?: string }) {
  const card = (
    <Card className={cn("flex h-full flex-col gap-1.5 px-4 py-3.5", to && "hover:border-slate-300 hover:bg-slate-50")}>
      <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
        {label}
        <Icon className={cn("size-4", tone === "in" ? "text-in" : tone === "out" ? "text-out" : tone === "held" ? "text-amber-600" : "text-slate-400")} />
      </div>
      <div className={cn("text-[26px] font-semibold leading-tight tracking-tight tabular", tone === "in" && "text-in", tone === "out" && "text-out", tone === "held" && "text-amber-700")}>
        {value === undefined ? <span className="inline-block h-7 w-16 animate-pulse rounded bg-slate-100 align-middle" /> : fmtNum(value)}
      </div>
      <div className="text-[12px] text-slate-500">{sub}</div>
    </Card>
  );
  return to ? <Link to={to} className="rounded-lg">{card}</Link> : card;
}

const SHOWN = 6;

/** The next reservations to end, soonest first. Those already past are asked about at the top of the page. */
function EndingSoon({ today }: { today?: string }) {
  const { branch } = useAuth();
  const list = useReservations({ state: "active" });
  const rows = [...(list.data ?? [])].sort((a, b) => a.reserved_until.localeCompare(b.reserved_until) || a.id - b.id);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Reservations ending soon" description="The next to end come first" />
      {list.isPending || !today ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !rows.length ? (
        <p className="px-4 py-5 text-[13px] text-slate-500">No stock is reserved with a date still to come.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.slice(0, SHOWN).map((r) => {
            const left = Math.round((Date.parse(r.reserved_until) - Date.parse(today)) / 86_400_000);
            const [dot, text] = left <= 0 ? ["bg-red-500", "text-red-700"] : left <= 2 ? ["bg-amber-500", "text-amber-800"] : ["bg-emerald-500", "text-slate-600"];
            return (
              <li key={r.id}>
                <Link to={`/inventory/${r.product_id}`} className="flex gap-2.5 px-4 py-2.5 hover:bg-slate-50">
                  <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium" title={r.description}><ProductName p={r} /></span>
                    <span className="block truncate text-[12px] text-slate-500">{r.remaining} for {r.customer}{!branch && ` · ${r.branch}`}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={cn("block text-[12.5px] font-medium", text)}>{left <= 0 ? "Ends today" : left === 1 ? "1 day left" : `${left} days left`}</span>
                    <span className="block text-[12px] text-slate-500 tabular">{fmtDate(r.reserved_until)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!!list.data?.length && (
        <Link to="/reservations" className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5 text-[12.5px] font-medium text-blue-700 hover:bg-slate-50">
          {rows.length > SHOWN ? `${fmtNum(rows.length - SHOWN)} more. See all reservations` : "See all reservations"}<ChevronRight className="size-4" />
        </Link>
      )}
    </Card>
  );
}

/** Admin: start a GST comparison, or open the last one saved. */
function GstCard() {
  const list = useQuery({ queryKey: ["gst-history"], queryFn: api.gstHistory });
  const last = list.data?.[0];
  return (
    <Card className="overflow-hidden">
      <CardHeader title="GST comparison" description="Check the GST website's list against our own purchase bills" />
      {last && (
        <Link to={`/gst/history/${last.id}`} className="flex items-center gap-2 border-b border-slate-200 px-4 py-2.5 hover:bg-slate-50">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">Last saved: {monthName(last.period) || fmtDate(last.saved_at)}</span>
            <span className="block text-[12px] text-slate-500">{fmtNum(last.counts.missing)} missing · {fmtNum(last.counts.differ)} with different amounts</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-slate-400" />
        </Link>
      )}
      <div className="flex flex-wrap gap-2 p-3">
        <Button size="sm" asChild><Link to="/gst"><FileCheck2 />Compare GST files</Link></Button>
        <Button size="sm" variant="outline" asChild><Link to="/gst/history"><History />History</Link></Button>
      </div>
    </Card>
  );
}

export default function Overview() {
  const summary = useSummary();
  const { branch, isAdmin } = useAuth();
  const navigate = useNavigate();
  const s = summary.data;
  return (
    <>
      <PageHeader crumbs={[{ label: "Overview" }]} />
      <PageBody>
        <OverdueReservations />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Stat label="Registered products" value={s?.products} sub="In the stock master" icon={Package} />
          <Stat label="Units in stock" value={s?.stock.units} sub={s ? `Across ${fmtNum(s.stock.products)} product${s.stock.products === 1 ? "" : "s"} with stock` : "…"} icon={Boxes} />
          <Stat label="Reserved" value={s?.reserved.units} sub={s ? `Units held, of ${fmtNum(s.reserved.products)} product${s.reserved.products === 1 ? "" : "s"}` : "…"} icon={BookmarkCheck} tone="held" to="/reservations" />
          <Stat label="Received today" value={s?.moved_today.in} sub="Stock in dated today" icon={ArrowDownToLine} tone="in" />
          <Stat label="Issued today" value={s?.moved_today.out} sub="Stock out dated today" icon={ArrowUpFromLine} tone="out" />
        </div>

        <Card className="flex flex-wrap items-center gap-2.5 p-3">
          <ProductPicker
            className="min-w-[280px] flex-1 max-sm:min-w-full"
            inputClassName="h-9.5"
            placeholder="Look up a product: scan a barcode or type a name or code"
            onPick={(p) => navigate(`/inventory/${p.id}`)}
          />
          <Button variant="outline" className="h-9.5 text-in max-sm:flex-1" asChild>
            <Link to="/stock-in"><ArrowDownToLine className="text-in" />Receive stock</Link>
          </Button>
          <Button variant="outline" className="h-9.5 text-out max-sm:flex-1" asChild>
            <Link to="/stock-out"><ArrowUpFromLine className="text-out" />Issue stock</Link>
          </Button>
        </Card>

        {!!s?.waiting?.length && (
          <Card className="overflow-hidden border-amber-300">
            <CardHeader
              className="bg-amber-50"
              title={<span className="flex items-center gap-2"><Clock className="size-4 text-amber-600" />Waiting for stock in</span>}
              description="Sold before their stock was entered. Enter the Stock In for these to bring them back to normal."
              actions={<Button size="sm" variant="outline" asChild><Link to="/stock-in"><ArrowDownToLine className="text-in" />Stock In</Link></Button>}
            />
            <Table stack>
              <THead>
                <tr><TH>Product</TH><TH className="w-40">Code</TH>{!branch && <TH className="w-28">Branch</TH>}<TH align="right" className="w-36">Sold before stock-in</TH><TH className="w-32">Since</TH></tr>
              </THead>
              <TBody>
                {s.waiting!.map((w) => (
                  <TR key={`${w.product_id}-${w.branch}`} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${w.product_id}`)}>
                    <TD cell="title" className="font-medium"><ProductName p={w} /></TD>
                    <TD cell="plain"><Code>{w.code}</Code></TD>
                    {!branch && <TD label="Branch">{w.branch}</TD>}
                    <TD align="right" label="Sold before stock-in" className="font-semibold text-amber-700">{w.owed}</TD>
                    <TD label="Since" className="tabular text-slate-600">{fmtDate(w.since)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        )}

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden xl:order-first">
          <CardHeader
            title="Recent movements"
            description={branch ? `Latest stock in and stock out at ${branch}` : "Latest stock in and stock out in all branches"}
            actions={<Button variant="ghost" size="sm" asChild><Link to="/history"><History />View all</Link></Button>}
          />
          {summary.isPending ? (
            <Loading />
          ) : summary.isError ? (
            <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
          ) : s!.recent.length === 0 ? (
            <EmptyState icon={Inbox} title="No stock movements yet">
              Use <Link to="/stock-in" className="text-blue-700 hover:underline">Stock In</Link> or <Link to="/stock-out" className="text-blue-700 hover:underline">Stock Out</Link> to record the first one.
            </EmptyState>
          ) : (
            <Table stack>
              <THead>
                <tr>
                  <TH className="w-26">Date</TH>
                  <TH className="w-[45%]">Product</TH>
                  <TH>Direction / reason</TH>
                  <TH align="right" className="w-14">Qty</TH>
                  <TH>Party / reference</TH>
                </tr>
              </THead>
              <TBody>
                {s!.recent.map((m) => {
                  return (
                    <TR key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${m.product_id}`)}>
                      <TD cell="plain" className="whitespace-nowrap text-slate-600 tabular">{fmtDate(m.date)}</TD>
                      <TD cell="title" className="py-1.5">
                        <ProductName p={m} className="block font-medium" />
                        <span className="block text-[12px] text-slate-500"><Code className="text-slate-500">{m.code}</Code>{!branch && ` · ${m.branch}`}</span>
                      </TD>
                      <TD cell="plain" className="py-1.5">
                        <span className="flex flex-col items-start gap-0.5 max-md:flex-row max-md:items-center max-md:gap-2"><MovementDirection m={m} />{!isReservation(m) && <ReasonText m={m} />}</span>
                      </TD>
                      <TD align="right" label="Qty"><MovementQty m={m} /></TD>
                      <TD cell="wide" className="max-w-44 truncate text-slate-600" title={m.party}>
                        {m.party || <span className="text-slate-400">—</span>}
                        {m.voucher_no && <span className="text-slate-400"> · {m.voucher_no}</span>}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </Card>
        <aside className={cn("order-first grid gap-4", isAdmin && "md:max-xl:grid-cols-2")}>
          <EndingSoon today={s?.today} />
          {isAdmin && <GstCard />}
        </aside>
        </div>
      </PageBody>
    </>
  );
}
