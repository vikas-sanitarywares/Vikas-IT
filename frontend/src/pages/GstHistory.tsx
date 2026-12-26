import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, History, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { GROUPS, GstResultView, monthName } from "@/components/GstResult";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, ErrorState, Loading } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type GstSaved } from "@/lib/api";
import { cn, fmtDate, fmtNum, fmtTime } from "@/lib/utils";

/** Asks first, then deletes one comparison for everyone. Admins only; the server refuses others. */
function DeleteDialog({ c, onClose, onDeleted }: { c: GstSaved | null; onClose: () => void; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const remove = async () => {
    if (!c) return;
    setBusy(true);
    try {
      await api.deleteGst(c.id);
      toast.success("Comparison deleted from the history");
      onDeleted?.();
      await qc.invalidateQueries({ queryKey: ["gst-history"], exact: true });
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e), { duration: 10000 }); }
    finally { setBusy(false); onClose(); }
  };
  return (
    <ConfirmDialog open={!!c} onOpenChange={(v) => !v && onClose()} title="Delete this comparison?" confirmLabel="Delete" tone="danger" onConfirm={remove} busy={busy}>
      {c && `${monthName(c.period) || "The comparison"}, saved ${fmtDate(c.saved_at)} ${fmtTime(c.saved_at)} by ${c.saved_by}, is deleted from the history for everyone.`} This can't be undone. Stock does not change.
    </ConfirmDialog>
  );
}

/** Every saved GST comparison, newest first. */
export function GstHistoryPage() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [del, setDel] = React.useState<GstSaved | null>(null);
  const list = useQuery({ queryKey: ["gst-history"], queryFn: api.gstHistory });
  return (
    <>
      <PageHeader noBranch crumbs={[{ label: "GST comparison", to: "/gst" }, { label: "History" }]}
        actions={<Button variant="outline" size="sm" asChild><Link to="/gst"><FileCheck2 />New comparison</Link></Button>} />
      <PageBody>
        <Card className="overflow-hidden">
          <CardHeader title="Saved comparisons" description="Open one to see its lists, print them or download Excel." />
          {list.isPending ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : list.data.length === 0 ? (
            <EmptyState icon={History} title="Nothing saved yet">Compare two files and press Save to history.</EmptyState>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className="w-24">Month</TH><TH>Saved</TH><TH>Files</TH>
                  <TH>Result</TH>{isAdmin && <TH className="w-24"><span className="sr-only">Delete</span></TH>}
                </tr>
              </THead>
              <TBody>
                {list.data.map((c) => (
                  <TR key={c.id} className="cursor-pointer" onClick={() => navigate(`/gst/history/${c.id}`)}>
                    <TD><Link to={`/gst/history/${c.id}`} onClick={(e) => e.stopPropagation()} className="whitespace-nowrap font-semibold text-blue-700 hover:underline">{monthName(c.period) || "Open"}</Link></TD>
                    <TD className="whitespace-nowrap">{fmtDate(c.saved_at)} {fmtTime(c.saved_at)}<div className="text-[12px] text-slate-500">{c.saved_by}</div></TD>
                    <TD className="text-[12.5px]">{c.official_name}<div className="text-slate-500">{c.own_name}</div>{c.amended && <div className="text-slate-500">B2B A included</div>}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px]">
                        {GROUPS.map((g) => (
                          <span key={g.id} className={cn("whitespace-nowrap", c.counts[g.id] ? "text-slate-600" : "text-slate-400")}>
                            <span className={cn("font-semibold tabular", c.counts[g.id] > 0 && g.tone)}>{fmtNum(c.counts[g.id])}</span> {g.label}
                          </span>
                        ))}
                      </div>
                    </TD>
                    {isAdmin && (
                      <TD align="right" onClick={(e) => e.stopPropagation()}>
                        <Button variant="outline" size="sm" onClick={() => setDel(c)}><Trash2 />Delete</Button>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      </PageBody>
      <DeleteDialog c={del} onClose={() => setDel(null)} />
    </>
  );
}

/** One saved comparison, with the same lists as on the day it was saved. */
export function GstSavedPage() {
  const id = Number(useParams().id);
  const { isAdmin } = useAuth();
  const navigate = useNavigate();
  const [ask, setAsk] = React.useState(false);
  const one = useQuery({ queryKey: ["gst-history", id], queryFn: () => api.gstSaved(id), staleTime: Infinity });
  const c = one.data;
  const saved = c && `Saved ${fmtDate(c.saved_at)} ${fmtTime(c.saved_at)} by ${c.saved_by}`;
  return (
    <>
      <PageHeader noBranch crumbs={[{ label: "GST comparison", to: "/gst" }, { label: "History", to: "/gst/history" }, { label: c ? monthName(c.period) || "Comparison" : "Comparison" }]}
        actions={isAdmin && c && <Button variant="outline" size="sm" onClick={() => setAsk(true)}><Trash2 />Delete</Button>} />
      <PageBody className="print:p-0">
        {one.isPending ? <Loading /> : one.isError ? <ErrorState error={one.error} onRetry={() => void one.refetch()} /> : (
          <>
            <p className="no-print text-[13px] text-slate-600">{saved}. Files: {one.data.official_name} and {one.data.own_name}.</p>
            <GstResultView key={id} result={one.data.result} files={[one.data.official_name, one.data.own_name]} saved={saved} excel={(only) => api.gstSavedExcel(id, only)} />
          </>
        )}
      </PageBody>
      <DeleteDialog c={ask && c ? c : null} onClose={() => setAsk(false)} onDeleted={() => navigate("/gst/history", { replace: true })} />
    </>
  );
}
