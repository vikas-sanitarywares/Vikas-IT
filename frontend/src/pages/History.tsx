import * as React from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, History as HistoryIcon, Search } from "lucide-react";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ReasonText } from "@/components/products";
import { api } from "@/lib/api";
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

  return (
    <>
      <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Movement History" }]} />
      <PageBody>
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
            ]}
          />
          {filtered && (
            <Button variant="ghost" onClick={() => { setText(""); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</Button>
          )}
        </div>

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
                          {m.party || <span className="text-slate-400">—</span>}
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
