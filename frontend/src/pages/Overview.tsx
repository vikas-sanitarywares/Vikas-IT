import type * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDownToLine, ArrowUpFromLine, Boxes, Clock, History, Package, Inbox } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Code, EmptyState, ErrorState, Loading } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ProductPicker, ReasonText } from "@/components/products";
import { OverdueReservations } from "@/components/reservations";
import { useSummary } from "@/lib/queries";
import { useAuth } from "@/components/AuthGate";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

function Stat({ label, value, sub, icon: Icon, tone }: { label: string; value?: number; sub: string; icon: React.ElementType; tone?: "in" | "out" }) {
  return (
    <Card className="flex flex-col gap-1.5 px-4 py-3.5">
      <div className="flex items-center justify-between text-[12.5px] font-medium text-slate-500">
        {label}
        <Icon className={cn("size-4", tone === "in" ? "text-in" : tone === "out" ? "text-out" : "text-slate-400")} />
      </div>
      <div className={cn("text-[26px] font-semibold leading-tight tracking-tight tabular", tone === "in" && "text-in", tone === "out" && "text-out")}>
        {value === undefined ? <span className="inline-block h-7 w-16 animate-pulse rounded bg-slate-100 align-middle" /> : fmtNum(value)}
      </div>
      <div className="text-[12px] text-slate-500">{sub}</div>
    </Card>
  );
}

export default function Overview() {
  const summary = useSummary();
  const { branch } = useAuth();
  const navigate = useNavigate();
  const s = summary.data;
  return (
    <>
      <PageHeader crumbs={[{ label: "Overview" }]} />
      <PageBody>
        <OverdueReservations />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Stat label="Registered products" value={s?.products} sub="In the stock master" icon={Package} />
          <Stat label="Units in stock" value={s?.stock.units} sub={s ? `Across ${fmtNum(s.stock.products)} product${s.stock.products === 1 ? "" : "s"} with stock` : "…"} icon={Boxes} />
          <Stat label="Received today" value={s?.moved_today.in} sub="Stock in dated today" icon={ArrowDownToLine} tone="in" />
          <Stat label="Issued today" value={s?.moved_today.out} sub="Stock out dated today" icon={ArrowUpFromLine} tone="out" />
        </div>

        <Card className="flex flex-wrap items-center gap-2.5 p-3">
          <ProductPicker
            className="min-w-[280px] flex-1"
            inputClassName="h-9.5"
            placeholder="Look up a product: scan a barcode or type a name or code"
            onPick={(p) => navigate(`/inventory/${p.id}`)}
          />
          <Button variant="outline" className="h-9.5 text-in" asChild>
            <Link to="/stock-in"><ArrowDownToLine className="text-in" />Receive stock</Link>
          </Button>
          <Button variant="outline" className="h-9.5 text-out" asChild>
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
            <Table>
              <THead>
                <tr><TH>Product</TH><TH className="w-40">Code</TH>{!branch && <TH className="w-28">Branch</TH>}<TH align="right" className="w-36">Sold before stock-in</TH><TH className="w-32">Since</TH></tr>
              </THead>
              <TBody>
                {s.waiting!.map((w) => (
                  <TR key={`${w.product_id}-${w.branch}`} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${w.product_id}`)}>
                    <TD className="font-medium"><ProductName p={w} /></TD>
                    <TD><Code>{w.code}</Code></TD>
                    {!branch && <TD>{w.branch}</TD>}
                    <TD align="right" className="font-semibold text-amber-700">{w.owed}</TD>
                    <TD className="tabular text-slate-600">{fmtDate(w.since)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
        )}

        <Card className="overflow-hidden">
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
            <Table>
              <THead>
                <tr>
                  <TH className="w-28">Date</TH>
                  <TH>Product</TH>
                  <TH className="w-36">Code</TH>
                  {!branch && <TH className="w-28">Branch</TH>}
                  <TH className="w-24">Direction</TH>
                  <TH className="w-48">Reason</TH>
                  <TH align="right" className="w-20">Qty</TH>
                  <TH className="w-64">Party / reference</TH>
                </tr>
              </THead>
              <TBody>
                {s!.recent.map((m) => {
                  const out = m.type === "OUT";
                  return (
                    <TR key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/inventory/${m.product_id}`)}>
                      <TD className="whitespace-nowrap text-slate-600 tabular">{fmtDate(m.date)}</TD>
                      <TD className="font-medium"><ProductName p={m} /></TD>
                      <TD><Code>{m.code}</Code></TD>
                      {!branch && <TD>{m.branch}</TD>}
                      <TD>
                        <span className={cn("inline-flex items-center gap-1 text-[12.5px] font-medium", out ? "text-out" : "text-in")}>
                          {out ? <ArrowUpFromLine className="size-3.5" /> : <ArrowDownToLine className="size-3.5" />}
                          {out ? "Out" : "In"}
                        </span>
                      </TD>
                      <TD><ReasonText m={m} /></TD>
                      <TD align="right" className={cn("font-semibold", out ? "text-out" : "text-in")}>{out ? "−" : "+"}{m.qty}</TD>
                      <TD className="max-w-64 truncate text-slate-600" title={m.party}>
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
      </PageBody>
    </>
  );
}
