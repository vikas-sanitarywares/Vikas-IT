import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ClipboardCheck, ClipboardList, Trash2 } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Code, EmptyState, ErrorState, Field, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type CountRow } from "@/lib/api";
import { useRefreshStock } from "@/lib/queries";
import { cn, fmtDate, fmtNum, fmtTime } from "@/lib/utils";

/** Every saved stock count: when, which rack, by whom, and what was counted. */
export default function CountHistoryPage() {
  const { branch, isAdmin } = useAuth();
  const refresh = useRefreshStock();
  const [text, setText] = React.useState("");
  const [q, setQ] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [open, setOpen] = React.useState<CountRow | null>(null);
  // Admins can delete a saved count; its stock entries go with it.
  const [del, setDel] = React.useState<CountRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try {
      const r = await api.deleteCount(del.id);
      done("Stock count deleted", `Count ${r.no} (${r.rack}). Stock recalculated.`);
      await refresh();
    } catch (e) { failed(e); }
    finally { setBusy(false); setDel(null); }
  };
  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  React.useEffect(() => setPage(1), [q, from, to, branch]);
  const list = useQuery({
    queryKey: ["count-history", branch, q, from, to, page],
    queryFn: () => api.countHistory({ q, from, to, page }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.rows ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / (list.data?.size ?? 50)));
  const filtered = !!(q || from || to);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Stock operations" }, { label: "Stock count", to: "/stock-count" }, { label: "History" }]}
        actions={<Button variant="outline" asChild><Link to="/stock-count"><ClipboardCheck />Stock count</Link></Button>}
      />
      <PageBody>
        <div className="flex flex-wrap items-end gap-2.5">
          <Field label="Rack, person or product" className="min-w-[240px] flex-1"><ScanInput value={text} onText={setText} placeholder="Search" /></Field>
          <Field label="From" className="w-[150px] max-sm:basis-[calc(50%-6px)]"><Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To" className="w-[150px] max-sm:basis-[calc(50%-6px)]"><Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <Card className="overflow-hidden">
          <CardHeader title="Stock counts" description={list.data ? `${fmtNum(list.data.total)} saved` : undefined} />
          {list.isPending ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : rows.length === 0 ? (
            <EmptyState icon={ClipboardList} title={filtered ? "No counts match" : "No stock counts yet"}>{filtered ? "Try another search or dates." : "Each rack you count and save is listed here."}</EmptyState>
          ) : (
            <Table stack>
              <THead>
                <tr>
                  <TH className="w-24">Count</TH>
                  <TH className="w-32">Stock-taking</TH>
                  <TH>Rack</TH>
                  <TH className="w-28">Count date</TH>
                  <TH className="w-36">Saved</TH>
                  <TH>Counted by</TH>
                  {!branch && <TH>Branch</TH>}
                  <TH align="right" className="w-24">Products</TH>
                  <TH align="right" className="w-24">Adjusted</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((c) => (
                  <TR key={c.id} className="cursor-pointer" onClick={() => setOpen(c)}>
                    <TD cell="title"><button type="button" className="cursor-pointer font-semibold text-blue-700 hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(c); }}>Count {c.no}</button></TD>
                    <TD label="Stock-taking" className="text-slate-500">No. {c.taking_no}</TD>
                    <TD label="Rack" className="font-medium">{c.rack}{c.remarks && <div className="text-[12px] font-normal text-slate-500">{c.remarks}</div>}</TD>
                    <TD label="Counted on">{fmtDate(c.count_date)}</TD>
                    <TD label="Saved" className="text-slate-500">{fmtDate(c.saved_at)} {fmtTime(c.saved_at)}</TD>
                    <TD label="By">{c.counted_by}</TD>
                    {!branch && <TD label="Branch">{c.branch}</TD>}
                    <TD align="right" label="Products" className="tabular">{c.products}</TD>
                    <TD align="right" label="Adjusted" className="tabular">{c.adjusted}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-2.5 text-[12.5px] text-slate-500">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft />Newer</Button>
              Page {page} of {pages}
              <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older<ChevronRight /></Button>
            </div>
          )}
        </Card>
      </PageBody>
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CountDialog c={open} onDelete={isAdmin ? () => { setDel(open); setOpen(null); } : undefined} />}
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} title={`Delete Count ${del?.no}, ${del?.rack}?`} confirmLabel="Delete count" tone="danger" onConfirm={remove} busy={busy}>
        This removes the count from the history and also deletes the {del?.adjusted} stock entr{del?.adjusted === 1 ? "y" : "ies"} it made at {del?.branch}, so those balances go back to what they were without it. This can't be undone.
      </ConfirmDialog>
    </>
  );
}

function CountDialog({ c, onDelete }: { c: CountRow; onDelete?: () => void }) {
  const d = useQuery({ queryKey: ["count-history", "one", c.id], queryFn: () => api.countDetail(c.id) });
  return (
    <DialogContent
      className="w-[min(820px,94vw)]"
      title={`Count ${c.no} · ${c.rack}`}
      description={`Stock-taking ${c.taking_no} · ${c.branch} · counted ${fmtDate(c.count_date)} by ${c.counted_by} · saved ${fmtDate(c.saved_at)} ${fmtTime(c.saved_at)}${c.remarks ? ` · ${c.remarks}` : ""}`}
    >
      <DialogBody className="max-h-[65vh] overflow-auto small:max-h-none">
        {d.isPending ? <Loading /> : d.isError ? <ErrorState error={d.error} onRetry={() => void d.refetch()} /> : (
          <Table stack>
            <THead>
              <tr>
                <TH>Product</TH>
                <TH align="right">Counted</TH>
                <TH align="right">Balance before</TH>
                <TH align="right">Adjustment</TH>
                <TH align="right">Balance after</TH>
              </tr>
            </THead>
            <TBody>
              {d.data.items.map((i) => {
                const diff = i.difference ?? 0;
                return (
                  <TR key={i.id}>
                    <TD cell="title">
                      {i.product_id ? <Link to={`/inventory/${i.product_id}`} className="hover:underline"><Code>{i.code}</Code></Link> : <Code>{i.code}</Code>}
                      <div className="text-[12.5px] text-slate-600">{i.description}</div>
                      {!!i.removed && <div className="text-[12px] text-amber-700">An admin later deleted this stock entry</div>}
                    </TD>
                    <TD align="right" label="Counted" className="font-semibold tabular">{i.counted}</TD>
                    <TD align="right" label="Before" className="tabular text-slate-600">{i.register}</TD>
                    <TD align="right" label="Adjustment" className={cn("tabular font-semibold", diff > 0 ? "text-in" : diff < 0 ? "text-out" : "text-slate-500")}>{diff ? `${diff > 0 ? "+" : "−"}${Math.abs(diff)}` : "matched"}</TD>
                    <TD align="right" label="After" className="tabular">{i.balance}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </DialogBody>
      {onDelete && (
        <DialogFooter>
          <Button variant="outline" size="sm" className="text-out hover:bg-out-soft hover:text-out" onClick={onDelete}><Trash2 />Delete this count</Button>
        </DialogFooter>
      )}
    </DialogContent>
  );
}
