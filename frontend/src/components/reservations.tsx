// Stock reserved for customers: the list behind a reserved number, and the
// dialogs that change, continue or release a reservation.
import * as React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpFromLine, Pencil } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { useAuth } from "@/components/AuthGate";
import { PartyInput } from "@/components/PartyInput";
import { ProductName } from "@/components/products";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Code, ErrorState, Field, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type Product, type Reservation } from "@/lib/api";
import { useMovementStore } from "@/lib/movement";
import { useConfig, useRefreshStock, useReservations } from "@/lib/queries";
import { addDays, fmtDate } from "@/lib/utils";

export const RESERVE_DAYS = 3;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ReservationState({ r }: { r: Reservation }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {r.state === "active" && <Badge tone="blue">Reserved</Badge>}
      {r.state === "overdue" && <Badge tone="amber" title="The reserved until date has passed. Continue or release it.">Date passed</Badge>}
      {r.state === "collected" && <Badge tone="in">Collected</Badge>}
      {r.state === "cancelled" && <Badge>Cancelled</Badge>}
      {r.short > 0 && <Badge tone="out" title="Some of this reserved stock was given to another customer. New stock fills it again.">Short by {r.short}</Badge>}
    </span>
  );
}

/** Stock as total/reserved, e.g. 10/2. The reserved number opens who it is for. */
export function StockWithReserved({ p, onOpen }: { p: Product; onOpen?: (p: Product) => void }) {
  if (!p.reserved) return <>{p.balance}</>;
  const tip = `${p.balance} in stock, ${p.reserved} reserved`;
  return (
    <span title={tip} className="whitespace-nowrap">
      {p.balance}<span className="px-0.5 font-normal text-slate-400">/</span>
      {onOpen ? (
        <button type="button" aria-label={`${p.reserved} reserved. Show who for`}
          className="max-md:relative max-md:after:absolute max-md:after:-inset-2.5 cursor-pointer rounded bg-amber-100 px-1.5 font-semibold text-amber-800 hover:bg-amber-200"
          onClick={(e) => { e.stopPropagation(); onOpen(p); }}>{p.reserved}</button>
      ) : <span className="rounded bg-amber-100 px-1.5 text-amber-800">{p.reserved}</span>}
    </span>
  );
}

/** Hand over / Change / Release for one open reservation. */
export function ReservationActions({ r, onLeave }: { r: Reservation; onLeave?: () => void }) {
  const { branch } = useAuth();
  const navigate = useNavigate();
  const refresh = useRefreshStock();
  const update = useMovementStore((s) => s.update);
  const [editing, setEditing] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  if (!r.remaining) return null;
  const release = async () => {
    setBusy(true);
    try {
      await api.cancelReservation(r.id);
      done("Reservation released", `${r.remaining} of ${r.code} for ${r.customer}. Free to sell again.`);
      setAsking(false);
      await refresh();
    } catch (e) { failed(message(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex justify-end gap-1.5 md:max-2xl:flex-col" onClick={(e) => e.stopPropagation()}>
      {branch && (
        <Button size="sm" variant="outline" onClick={() => {
          update("OUT", () => ({ mode: "handover", handover: r.no, values: { party: r.customer } }));
          onLeave?.();
          navigate("/stock-out");
        }}><ArrowUpFromLine className="text-out" />Hand over</Button>
      )}
      <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil />Change</Button>
      <Button size="sm" variant="ghost" className="text-out" onClick={() => setAsking(true)}>Cancel</Button>
      {editing && <EditReservation r={r} onClose={() => setEditing(false)} />}
      <ConfirmDialog open={asking} onOpenChange={setAsking} tone="danger" title="Cancel this reservation?" confirmLabel={`Release ${r.remaining}`} onConfirm={release} busy={busy}>
        <b>{r.remaining}</b> of {r.description || r.code} ({r.code}) held for <b>{r.customer}</b> will be free to sell again.
        {r.taken > 0 && <> The {r.taken} already collected stay recorded.</>}
      </ConfirmDialog>
    </div>
  );
}

function EditReservation({ r, onClose }: { r: Reservation; onClose: () => void }) {
  const today = useConfig().data?.today ?? "";
  const refresh = useRefreshStock();
  const [qty, setQty] = React.useState(String(r.qty));
  const [until, setUntil] = React.useState(r.reserved_until);
  const [customer, setCustomer] = React.useState(r.customer);
  const [executive, setExecutive] = React.useState(r.executive);
  const [remarks, setRemarks] = React.useState(r.remarks);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const n = Number(qty);
  const qtyRef = React.useRef<HTMLInputElement>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.editReservation(r.id, { qty: n, reserved_until: until, customer, executive, remarks });
      done("Reservation updated", `${r.code} · ${customer}`);
      await refresh();
      onClose();
    } catch (err) { setError(message(err)); failed(message(err)); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Change reservation" onOpenAutoFocus={(e) => { e.preventDefault(); qtyRef.current?.select(); }} description={<><Code>{r.code}</Code> {r.description}</>}>
        <form onSubmit={save}>
          <DialogBody>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity reserved">
                <Input type="number" min={Math.max(1, r.taken)} value={qty} ref={qtyRef} onChange={(e) => setQty(e.target.value)} />
              </Field>
              <Field label="Reserved until">
                <Input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} />
              </Field>
              <Field label="Customer"><PartyInput value={customer} onChange={setCustomer} kind="customer" what="customer" placeholder="Required" invalid={!customer.trim()} onDone={() => {}} /></Field>
              <Field label="Sales executive"><PartyInput value={executive} onChange={setExecutive} kind="executive" what="sales executive" placeholder="Required" invalid={!executive.trim()} onDone={() => {}} /></Field>
            </div>
            <Field label="Remarks"><Input value={remarks} placeholder="Optional" onChange={(e) => setRemarks(e.target.value)} /></Field>
            {r.taken > 0 && <p className="text-[12.5px] text-slate-600">{r.taken} already collected.</p>}
            {n > 0 && n < r.qty && n >= r.taken && <Callout tone="info">{r.qty - n} will be free to sell again.</Callout>}
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline">Close</Button></DialogClose>
            <Button type="submit" disabled={busy || !(n >= 1) || !until || !customer.trim() || !executive.trim()}>{busy ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Who one product is reserved for. */
export function ProductReservationsDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const { branch } = useAuth();
  const list = useReservations({ state: "open", product_id: product.id });
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[min(1000px,96vw)]" title={<>Reserved: <ProductName p={product} /></>} description={<Code>{product.code}</Code>}>
        {list.isPending ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
          : list.data.length === 0 ? <DialogBody>Nothing is reserved any more.</DialogBody> : (
          <Table stack wrapperClassName="max-h-[60vh] small:max-h-none">
            <THead><tr><TH>Customer</TH><TH>Sales executive</TH>{!branch && <TH>Branch</TH>}<TH align="right">Qty</TH><TH>Reserved until</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></tr></THead>
            <TBody>
              {list.data.map((r) => (
                <TR key={r.id}>
                  <TD cell="title" className="font-medium">{r.customer}{r.remarks && <div className="text-[12px] font-normal text-slate-500">{r.remarks}</div>}</TD>
                  <TD label="Sales executive">{r.executive}</TD>
                  {!branch && <TD label="Branch">{r.branch}</TD>}
                  <TD align="right" label="Qty" className="font-semibold tabular">{r.remaining}</TD>
                  <TD label="Reserved until" className="whitespace-nowrap tabular">{fmtDate(r.reserved_until)}</TD>
                  <TD cell="plain"><ReservationState r={r} /></TD>
                  <TD cell="wide"><ReservationActions r={r} onLeave={onClose} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Reservations whose date has passed: the stock is held until staff answer. */
export function OverdueReservations() {
  const { branch } = useAuth();
  const list = useReservations({ state: "overdue" });
  const today = useConfig().data?.today ?? "";
  const refresh = useRefreshStock();
  const [busy, setBusy] = React.useState<number | null>(null);
  if (!list.data?.length || !today) return null;
  const act = async (r: Reservation, keep: boolean) => {
    setBusy(r.id);
    try {
      if (keep) await api.editReservation(r.id, { reserved_until: addDays(today, RESERVE_DAYS) });
      else await api.cancelReservation(r.id);
      if (keep) done("Reservation extended", `${r.code} is kept for ${r.customer} until ${fmtDate(addDays(today, RESERVE_DAYS))}`);
      else done("Reservation released", `${r.remaining} of ${r.code} for ${r.customer}. Free to sell again.`);
      await refresh();
    } catch (e) { failed(message(e)); }
    finally { setBusy(null); }
  };
  return (
    <div className="overflow-hidden rounded-lg border border-amber-300 bg-white shadow-xs">
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-3">
        <h2 className="text-[14px] font-semibold">Does the customer still want these?</h2>
        <p className="text-[12.5px] text-slate-600">The reserved date has passed. The stock stays held until you continue or release it.</p>
      </div>
      <Table stack wrapperClassName="max-h-[50vh]">
        <THead><tr><TH>Customer</TH><TH>Sales executive</TH><TH>Product</TH>{!branch && <TH>Branch</TH>}<TH align="right">Qty</TH><TH>Reserved until</TH><TH><span className="sr-only">Answer</span></TH></tr></THead>
        <TBody>
          {list.data.map((r) => (
            <TR key={r.id}>
              <TD cell="title" className="font-medium">{r.customer}</TD>
              <TD label="Sales executive">{r.executive}</TD>
              <TD cell="wide"><ProductName p={r} /> <Code className="text-slate-500">{r.code}</Code></TD>
              {!branch && <TD label="Branch">{r.branch}</TD>}
              <TD align="right" label="Qty" className="font-semibold tabular">{r.remaining}</TD>
              <TD label="Reserved until" className="whitespace-nowrap tabular">{fmtDate(r.reserved_until)}</TD>
              <TD cell="wide">
                <div className="flex justify-end gap-1.5">
                  <Button size="sm" disabled={busy !== null} onClick={() => act(r, true)}>Continue {RESERVE_DAYS} days</Button>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act(r, false)}>Release stock</Button>
                </div>
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}
