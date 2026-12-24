import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronRight, Download, FileSpreadsheet, Info, Pencil, Printer, Trash2, Inbox } from "lucide-react";
import { toast } from "sonner";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader, Code, EmptyState, ErrorState, Field, Input, Loading, Segmented, Tip } from "@/components/ui/primitives";
import { ConfirmDialog, Select } from "@/components/ui/overlays";
import { Table, TBody, TD, TFoot, TH, THead, TR } from "@/components/ui/table";
import { EarlyBadge, ProductFormDialog, ProductName, ReasonText, StockBadge } from "@/components/products";
import { ProductReservationsDialog } from "@/components/reservations";
import { api, type Movement } from "@/lib/api";
import { useConfig, useProduct, useRefreshStock } from "@/lib/queries";
import { cn, fmtDate, fmtNum, fmtTime, matchPreset, presetRange, PRESETS, type Preset } from "@/lib/utils";

type Row = Movement & { balance: number };

function Figure({ label, value, tone, big }: { label: string; value?: number; tone?: "in" | "out"; big?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[12px] text-slate-500">{label}</span>
      <span className={cn("font-semibold tabular", big ? "text-[30px] font-bold tracking-tight leading-none mt-1" : "text-[19px]", tone === "in" && "text-in", tone === "out" && "text-out")}>
        {value === undefined ? "–" : fmtNum(value)}
      </span>
    </div>
  );
}

const HeadTip = ({ label, tip, right }: { label: string; tip: string; right?: boolean }) => (
  <Tip content={tip}><span className={cn("cursor-help border-b border-dotted border-slate-300", right && "ml-auto")}>{label}</span></Tip>
);

export default function ProductPage() {
  const id = Number(useParams().id);
  const { isAdmin, isViewer } = useAuth();
  const config = useConfig();
  const product = useProduct(id);
  const refresh = useRefreshStock();
  const today = config.data?.today ?? "";
  const [params, setParams] = useSearchParams();

  // Default range: this financial year. Kept in the address so Back / refresh keep it.
  const [defFrom, defTo] = today ? presetRange("fy", today) : ["", ""];
  const from = params.has("from") ? params.get("from")! : defFrom;
  const to = params.has("to") ? params.get("to")! : defTo;
  const show = params.get("show") ?? "";
  const view = (params.get("view") ?? "simple") as "simple" | "detailed";
  const setP = (kv: Record<string, string>) => setParams((p) => { for (const [k, v] of Object.entries(kv)) p.set(k, v); return p; }, { replace: true });
  const preset = today ? matchPreset(from, to, today) : null;
  const badRange = !!from && !!to && from > to;

  const ledger = useQuery({
    queryKey: ["ledger", id, from, to, show],
    queryFn: () => api.ledger(id, from, to, show),
    enabled: id > 0 && !!today && !badRange && !isViewer,
  });
  const [open, setOpen] = React.useState<number | null>(null);
  const [del, setDel] = React.useState<Row | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [showReserved, setShowReserved] = React.useState(false);
  // Admin: a product with no stock entries in any branch can be deleted.
  const navigate = useNavigate();
  const used = useQuery({ queryKey: ["products", "with-entries"], queryFn: api.productsWithEntries, enabled: isAdmin });
  const canDeleteProduct = isAdmin && !!used.data && !used.data.includes(id);
  const [askDeleteProduct, setAskDeleteProduct] = React.useState(false);
  const deleteProduct = async () => {
    try {
      const r = await api.deleteProducts([id]);
      if (!r.deleted.length) throw new Error("This product has stock entries, so it was kept.");
      toast.success(`Deleted product ${r.deleted[0]}`);
      await refresh();
      navigate("/inventory");
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
    finally { setAskDeleteProduct(false); }
  };

  const p = product.data;
  const L = ledger.data;
  const showBf = !!from && !!L && !(L.balance_bf === 0 && L.rows[0]?.type === "OPENING");

  const doDelete = async () => {
    if (!del) return;
    try {
      await api.deleteMovement(del.id);
      toast.success("Entry deleted. Stock recalculated.");
      setDel(null);
      setOpen(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setDel(null);
    }
  };

  if (product.isError)
    return (
      <>
        <PageHeader crumbs={[{ label: "Inventory", to: "/inventory" }, { label: "Product" }]} />
        <PageBody><Card><ErrorState error={product.error} onRetry={() => product.refetch()} /></Card></PageBody>
      </>
    );

  const detailed = view === "detailed";
  // Simple view: details, date, reason, party, balance b/f, receipts, issues, balance.
  const colCount = detailed ? 9 : 8;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Inventory", to: "/inventory" }, { label: p ? <ProductName p={p} /> : "…" }]}
        actions={p && !isViewer && (
          <>
            <Button variant="outline" size="sm" asChild><Link to="/stock-in"><ArrowDownToLine className="text-in" />Stock In</Link></Button>
            <Button variant="outline" size="sm" asChild><Link to="/stock-out"><ArrowUpFromLine className="text-out" />Stock Out</Link></Button>
          </>
        )}
      />
      <PageBody>
        {!p ? (
          <Loading />
        ) : (
          <>
            <div className="print-only mb-2 text-center">
              <div className="text-[15px] font-bold">{config.data?.shop}</div>
              <div>{config.data?.place}</div>
              <div className="mt-1 font-semibold">Stock Ledger</div>
            </div>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1.5">
                <h1 className="text-[22px] font-semibold tracking-tight"><ProductName p={p} /></h1>
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
                  <Badge><Code className="text-[11.5px]">{p.code}</Code></Badge>
                  <span>{p.brand}</span><span className="text-slate-300">·</span><span>Unit: {p.unit}</span>
                  {!!p.barcodes?.length && (<><span className="text-slate-300">·</span><span>Also scans as {p.barcodes.map((b) => <Code key={b} className="mx-0.5">{b}</Code>)}</span></>)}
                  <StockBadge balance={p.balance} />
                </div>
              </div>
              <div className="no-print flex items-center gap-2">
                {!isViewer && <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil />Edit product details</Button>}
                {canDeleteProduct && <Button variant="outline" size="sm" className="text-out hover:bg-out-soft hover:text-out" onClick={() => setAskDeleteProduct(true)}><Trash2 />Delete product</Button>}
              </div>
            </div>

            <Card className="print-plain flex flex-wrap items-center gap-x-7 gap-y-3 px-5 py-4">
              <div className="border-r border-slate-200 pr-7"><Figure label={p.reserved ? "In stock now" : "Available now"} value={p.balance} big /></div>
              {p.reserved > 0 && (
                <div className="flex gap-7 border-r border-slate-200 pr-7">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[12px] text-slate-500">Reserved</span>
                    {isViewer ? <span className="text-[19px] font-semibold tabular text-amber-700">{fmtNum(p.reserved)}</span> : (
                      <button type="button" className="cursor-pointer rounded bg-amber-100 px-2 text-[19px] font-semibold tabular text-amber-800 hover:bg-amber-200" aria-label={`${p.reserved} reserved. Show who for`} onClick={() => setShowReserved(true)}>{fmtNum(p.reserved)}</button>
                    )}
                  </div>
                  <Figure label="Free to sell" value={Math.max(p.balance - p.reserved, 0)} />
                </div>
              )}
              <Figure label="Opening stock" value={p.opening} />
              <span className="text-[18px] text-slate-400">+</span>
              <Figure label="Total stock in" value={p.stock_in} tone="in" />
              <span className="text-[18px] text-slate-400">−</span>
              <Figure label="Total stock out" value={p.stock_out} tone="out" />
              <span className="text-[18px] text-slate-400">=</span>
              <Figure label="In stock" value={p.balance} />
            </Card>

            {showReserved && <ProductReservationsDialog product={p} onClose={() => setShowReserved(false)} />}
            {p.by_branch && (
              <Card className="print-plain overflow-hidden">
                <CardHeader title="Stock in each branch" />
                <Table>
                  <THead>
                    <tr><TH>Branch</TH><TH align="right" className="w-44">In (with opening)</TH><TH align="right" className="w-28">Out</TH><TH align="right" className="w-28">Reserved</TH><TH align="right" className="w-32">In stock now</TH></tr>
                  </THead>
                  <TBody>
                    {p.by_branch.map((b) => (
                      <TR key={b.branch}>
                        <TD className="font-medium">{b.branch}</TD>
                        <TD align="right" className="tabular text-slate-600">{fmtNum(b.stock_in)}</TD>
                        <TD align="right" className="tabular text-slate-600">{fmtNum(b.stock_out)}</TD>
                        <TD align="right" className={cn("tabular", b.reserved ? "font-semibold text-amber-700" : "text-slate-400")}>{fmtNum(b.reserved)}</TD>
                        <TD align="right" className={cn("font-semibold tabular", b.balance < 0 ? "text-out" : b.balance === 0 && "text-slate-400")}>{fmtNum(b.balance)}</TD>
                      </TR>
                    ))}
                  </TBody>
                  <TFoot>
                    <tr>
                      <TD className="font-semibold">All branches</TD>
                      <TD align="right" className="tabular">{fmtNum(p.by_branch.reduce((n, b) => n + b.stock_in, 0))}</TD>
                      <TD align="right" className="tabular">{fmtNum(p.by_branch.reduce((n, b) => n + b.stock_out, 0))}</TD>
                      <TD align="right" className="tabular">{fmtNum(p.reserved)}</TD>
                      <TD align="right" className="font-bold tabular">{fmtNum(p.balance)}</TD>
                    </tr>
                  </TFoot>
                </Table>
              </Card>
            )}

            {!isViewer && <Card className="print-plain overflow-hidden">
              <CardHeader
                title="Stock ledger"
                actions={
                  <div className="no-print flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!L}><Printer />Print</Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={api.ledgerExcelUrl(id, from, to, show)}><Download />Excel</a>
                    </Button>
                  </div>
                }
              />
              <div className="no-print flex flex-wrap items-end gap-2.5 border-b border-slate-200 px-4 py-3">
                <Field label="From" className="w-[150px]">
                  <Input type="date" value={from} max={to || undefined} onChange={(e) => setP({ from: e.target.value })} />
                </Field>
                <Field label="To" className="w-[150px]">
                  <Input type="date" value={to} min={from || undefined} onChange={(e) => setP({ to: e.target.value })} />
                </Field>
                <Segmented<Preset | "custom">
                  value={preset ?? "custom"}
                  onChange={(v) => { if (v !== "custom") { const [f, t] = presetRange(v, today); setP({ from: f, to: t }); } }}
                  options={[...PRESETS.map((x) => ({ value: x.id as Preset | "custom", label: x.label })), ...(preset ? [] : [{ value: "custom" as const, label: "Custom" }])]}
                />
                <Field label="Show" className="w-[160px]">
                  <Select ariaLabel="Show movements" value={show} onValueChange={(v) => setP({ show: v })}
                    options={[{ value: "", label: "All movements" }, { value: "IN", label: "Only receipts (in)" }, { value: "OUT", label: "Only issues (out)" }]} />
                </Field>
                <Segmented
                  className="ml-auto"
                  value={view}
                  onChange={(v) => setP({ view: v })}
                  options={[{ value: "simple", label: "Simple" }, { value: "detailed", label: <><FileSpreadsheet />Detailed (as Excel report)</> }]}
                />
              </div>
              {badRange ? (
                <ErrorState error="The From date is after the To date." />
              ) : ledger.isPending ? (
                <Loading label="Loading ledger…" />
              ) : ledger.isError ? (
                <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-[13px]">
                    <span className="text-slate-500">{from ? fmtDate(from) : "Beginning"} → {to ? fmtDate(to) : "today"}</span>
                    <span>Balance b/f <b className="tabular">{L!.balance_bf}</b></span>
                    <span className="text-in">Receipts <b className="tabular">+{L!.total_receipts}</b></span>
                    <span className="text-out">Issues <b className="tabular">−{L!.total_issues}</b></span>
                    <span>Closing balance <b className="tabular">{L!.closing}</b></span>
                    {L!.closing !== p.balance && <span className="font-medium">Available now <b className="tabular">{p.balance}</b></span>}
                    <span className="no-print ml-auto inline-flex items-center gap-1.5 text-slate-500"><Info className="size-3.5" />Dates only filter this view; stock is not changed</span>
                  </div>
                  <Table>
                    <THead>
                      <tr>
                        {detailed && <TH align="right" className="w-12">SNo</TH>}
                        {!detailed && <TH className="w-8 no-print"><span className="sr-only">Details</span></TH>}
                        <TH className="w-28">Date</TH>
                        {detailed ? (
                          <>
                            <TH className="w-28">Voucher No</TH>
                            <TH className="w-28">Branch</TH>
                            <TH>Party</TH>
                            <TH className="w-24"><HeadTip label="SKU" tip="Unit of measure (Nos = pieces)" /></TH>
                          </>
                        ) : (
                          <>
                            <TH className="w-52">Reason</TH>
                            <TH>Party / reference</TH>
                          </>
                        )}
                        {!detailed && <TH align="right" className="w-28"><HeadTip label="Balance b/f" tip="Stock there was just before this entry" /></TH>}
                        <TH align="right" className="w-24"><HeadTip label="Receipts" tip="Quantity that came in" /></TH>
                        <TH align="right" className="w-24"><HeadTip label="Issues" tip="Quantity that went out" /></TH>
                        <TH align="right" className="w-24"><HeadTip label="Balance" tip="Stock left after this entry" /></TH>
                      </tr>
                    </THead>
                    <TBody>
                      {showBf && (
                        <TR className="bg-slate-50/70 text-slate-600 italic">
                          {detailed ? <TD align="right">1</TD> : <TD className="no-print" />}
                          <TD className="tabular">{fmtDate(from)}</TD>
                          {detailed ? (<><TD /><TD /><TD /><TD className="whitespace-nowrap">Balance b/f</TD></>) : (<><TD>Balance b/f</TD><TD>Stock at the start of the period</TD><TD /></>)}
                          <TD align="right">{detailed && L!.balance_bf ? L!.balance_bf : ""}</TD>
                          <TD />
                          <TD align="right" className="font-semibold not-italic text-slate-900">{L!.balance_bf}</TD>
                        </TR>
                      )}
                      {L!.rows.length === 0 && (
                        <tr><td colSpan={colCount}><EmptyState icon={Inbox} title="No movements between these dates" /></td></tr>
                      )}
                      {L!.rows.map((r, i) => {
                        const out = r.type === "OUT";
                        const isOpen = open === r.id;
                        const sno = i + 1 + (showBf ? 1 : 0);
                        const before = out ? r.balance + r.qty : r.balance - r.qty;   // stock just before this entry
                        return (
                          <React.Fragment key={r.id}>
                            <TR className={cn("cursor-pointer hover:bg-slate-50", r.counted !== undefined && "bg-amber-50/50", isOpen && "bg-slate-50")} onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>
                              {detailed ? <TD align="right" className="text-slate-500">{sno}</TD> : (
                                <TD className="no-print text-slate-400">{isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</TD>
                              )}
                              <TD className="whitespace-nowrap tabular">{fmtDate(r.date)}</TD>
                              {detailed ? (
                                <>
                                  <TD>{r.voucher_no}</TD>
                                  <TD>{r.branch}</TD>
                                  <TD>{r.type === "OPENING" ? "Opening stock" : r.counted !== undefined ? `Stock count by ${r.party}: counted ${r.counted}` : r.party}{r.early && <span className="ml-1.5"><EarlyBadge /></span>}</TD>
                                  <TD>{p.unit}</TD>
                                </>
                              ) : (
                                <>
                                  <TD><ReasonText m={r} /></TD>
                                  <TD className="text-slate-700">
                                    {r.counted !== undefined && r.party ? <>Counted by {r.party}</> : r.party || (r.type === "OPENING" ? "" : <span className="text-slate-400">—</span>)}
                                    {r.counted !== undefined && <span className="text-slate-500"> · register showed {r.register}</span>}
                                    {r.voucher_no && <span className="text-slate-500"> · {r.voucher_no}</span>}
                                    {r.remarks && <span className="text-slate-500"> · {r.remarks}</span>}
                                  </TD>
                                </>
                              )}
                              {!detailed && <TD align="right" className={cn("tabular text-slate-500", before < 0 && "text-out")}>{before}</TD>}
                              <TD align="right" className="font-semibold text-in">{out ? "" : `+${r.qty}`}</TD>
                              <TD align="right" className="font-semibold text-out">{out ? `−${r.qty}` : ""}</TD>
                              <TD align="right" className={cn("font-bold text-slate-900", r.balance < 0 && "text-out")}>{r.balance}</TD>
                            </TR>
                            {isOpen && (
                              <tr className="no-print">
                                <td colSpan={colCount} className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-x-7 gap-y-1.5 pl-6 text-[12.5px]">
                                    <Detail k="Reason" v={r.type === "OPENING" ? "Opening stock" : r.reason || "Not specified"} />
                                    <Detail k="Stock" v={`Balance b/f ${before} ${out ? "−" : "+"} ${r.qty} = Balance ${r.balance}`} />
                                    {r.early && <Detail k="Note" v="Sold before this stock was entered with Stock In" />}
                                    {r.counted !== undefined && <Detail k="Stock count" v={`Register showed ${r.register}, counted ${r.counted}, so ${out ? "−" : "+"}${r.qty} was adjusted`} />}
                                    {r.remarks && <Detail k="Remarks" v={r.remarks} />}
                                    {r.party && <Detail k="Party" v={r.party} />}
                                    {r.voucher_no && <Detail k="Voucher / bill no" v={r.voucher_no} />}
                                    {r.branch && <Detail k="Branch" v={r.branch} />}
                                    <Detail k="Entered" v={`${fmtDate(r.created_at)} ${fmtTime(r.created_at)}`} />
                                    {isAdmin && <Button variant="ghost" size="sm" className="ml-auto text-out hover:bg-out-soft hover:text-out" onClick={(e) => { e.stopPropagation(); setDel(r); }}>
                                      <Trash2 />Delete this entry
                                    </Button>}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </TBody>
                    <TFoot>
                      <tr>
                        <TD colSpan={colCount - (detailed ? 3 : 4)}>Total · closing balance {L!.closing}</TD>
                        {!detailed && <TD align="right" className="text-slate-600">{L!.balance_bf}</TD>}
                        <TD align="right" className="text-in">{L!.total_receipts}</TD>
                        <TD align="right" className="text-out">{L!.total_issues}</TD>
                        <TD align="right">{L!.closing}</TD>
                      </tr>
                    </TFoot>
                  </Table>
                </>
              )}
            </Card>}
          </>
        )}
      </PageBody>
      <ConfirmDialog open={askDeleteProduct} onOpenChange={setAskDeleteProduct} tone="danger" title="Delete this product?" confirmLabel="Delete product" onConfirm={deleteProduct}>
        <b>{p?.code}</b> {p?.description} has no stock entries. It will be removed from the product list, with any barcodes linked to it. This can't be undone.
      </ConfirmDialog>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(v) => !v && setDel(null)}
        title="Delete this entry?"
        tone="danger"
        confirmLabel="Delete entry"
        onConfirm={doDelete}
      >
        {del && (
          <>
            {del.type === "OUT" ? "Stock out" : del.type === "IN" ? "Stock in" : "Opening stock"} of <b>{del.qty}</b> on {fmtDate(del.date)}
            {del.party && <> ({del.party})</>} will be removed and the stock recalculated. This can't be undone.
          </>
        )}
      </ConfirmDialog>
      <ProductFormDialog open={editing} onOpenChange={setEditing} product={p} />
    </>
  );
}

function Detail({ k, v }: { k: string; v: string }) {
  return <span><span className="text-slate-500">{k}:</span> <span className="font-medium">{v}</span></span>;
}
