// A stock entry of the product ledger as a card: its details, what was changed
// later, and (admin) a form to correct it.
import * as React from "react";
import { Pencil, Trash2, TriangleAlert } from "lucide-react";
import { EDIT_LABELS, editValue } from "@/components/products";
import { PartyInput } from "@/components/PartyInput";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogContent, DialogFooter, Select } from "@/components/ui/overlays";
import { Field, Input } from "@/components/ui/primitives";
import { api, type Movement, type MovementDetails, type Product } from "@/lib/api";
import { REASON_FIELDS } from "@/lib/movement";
import { done, failed } from "@/lib/notify";
import { useConfig, useRefreshStock } from "@/lib/queries";
import { cn, fmtDate, fmtNum, fmtTime } from "@/lib/utils";

export type EntryRow = Movement & { balance: number };

export function Figure({ label, value, tone, big }: { label: string; value?: number; tone?: "in" | "out"; big?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[12px] text-slate-500">{label}</span>
      <span className={cn("font-semibold tabular", big ? "text-[30px] font-bold tracking-tight leading-none mt-1" : "text-[19px]", tone === "in" && "text-in", tone === "out" && "text-out")}>
        {value === undefined ? "–" : fmtNum(value)}
      </span>
    </div>
  );
}

const title = (r: EntryRow) => (r.type === "OPENING" ? "Opening stock" : r.type === "OUT" ? "Stock out" : "Stock in");
const signed = (r: EntryRow, qty: number) => (r.type === "OUT" ? -qty : qty);

interface Props { r: EntryRow; product: Product; branch: string | null; isAdmin: boolean; onDelete: () => void }

export function EntryCard(props: Props) {
  const [editing, setEditing] = React.useState(false);
  return editing ? <EditForm {...props} onClose={() => setEditing(false)} /> : <Details {...props} onEdit={() => setEditing(true)} />;
}

function Details({ r, product, branch, isAdmin, onDelete, onEdit }: Props & { onEdit: () => void }) {
  const out = r.type === "OUT";
  const isCount = r.reason === "Stock count";
  return (
    <DialogContent title={title(r)} description={fmtDate(r.date)}>
      <DialogBody className="max-h-[65vh] overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-[12px] text-slate-500">Branch</span>
            <span className="text-[17px] font-semibold">{r.branch}</span>
          </div>
          <span className={cn("text-[26px] font-bold tabular", out ? "text-out" : "text-in")}>{out ? "−" : "+"}{fmtNum(r.qty)} <span className="text-[13px] font-medium text-slate-500">{product.unit}</span></span>
        </div>
        <div className="grid grid-cols-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
          <Figure label="Balance b/f" value={r.balance - signed(r, r.qty)} />
          <Figure label={out ? "Issued" : "Received"} value={r.qty} tone={out ? "out" : "in"} />
          <Figure label="Balance" value={r.balance} />
          <span className="col-span-3 mt-1 text-[12px] text-slate-500">{branch ? `Balance at ${branch}` : "Balance of all branches together"}</span>
        </div>
        <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-2.5 text-[13.5px]">
          <Detail k="Reason" v={r.type === "OPENING" ? "Opening stock" : r.reason || "Not specified"} />
          {r.handed_over && <Detail k="Reservation" v="Reserved stock handed over to the customer" />}
          {r.early && <Detail k="Note" v="Sold before this stock was entered with Stock In" />}
          {r.counted !== undefined && <Detail k="Stock count" v={`Register showed ${r.register}, counted ${r.counted}, so ${out ? "−" : "+"}${r.qty} was adjusted`} />}
          {r.party && <Detail k={isCount ? "Counted by" : "Party"} v={r.party} />}
          {r.voucher_no && <Detail k="Voucher / bill no" v={r.voucher_no} />}
          {r.remarks && <Detail k="Remarks" v={r.remarks} />}
          <Detail k="Entered" v={`${fmtDate(r.created_at)} ${fmtTime(r.created_at)}`} />
        </dl>
        {!!r.edits?.length && <Changes r={r} />}
        {isAdmin && isCount && <p className="text-[12.5px] text-slate-500">A stock count can't be edited. Count the product again, or delete this entry.</p>}
      </DialogBody>
      {isAdmin && (
        <DialogFooter>
          <Button variant="outline" size="sm" className="mr-auto text-out hover:bg-out-soft hover:text-out" onClick={onDelete}><Trash2 />Delete this entry</Button>
          {!isCount && <Button variant="outline" size="sm" onClick={onEdit}><Pencil />Edit details</Button>}
        </DialogFooter>
      )}
    </DialogContent>
  );
}

function Changes({ r }: { r: EntryRow }) {
  return (
    <section className="flex flex-col gap-2 border-t border-slate-200 pt-3 text-[13px]">
      <h3 className="font-semibold">Changes</h3>
      {r.edits!.map((e, i) => (
        <div key={i} className="rounded-md border border-slate-200 px-3 py-2">
          <div className="text-[12px] text-slate-500">{fmtDate(e.at)} {fmtTime(e.at)} · {e.by}</div>
          {(Object.keys(EDIT_LABELS) as (keyof MovementDetails)[]).filter((k) => e.changes[k]).map((k) => (
            <div key={k} className="break-words">{EDIT_LABELS[k]}: <span className="text-slate-500">{editValue(k, e.changes[k]![0])}</span> → <b className="font-medium">{editValue(k, e.changes[k]![1])}</b></div>
          ))}
        </div>
      ))}
    </section>
  );
}

function EditForm({ r, product, onClose }: Props & { onClose: () => void }) {
  const config = useConfig();
  const refresh = useRefreshStock();
  const [busy, setBusy] = React.useState(false);
  /** Showing the changes, to be confirmed before anything is saved. */
  const [asking, setAsking] = React.useState(false);
  const was = { date: r.date, qty: String(r.qty), reason: r.reason, party: r.party, voucher_no: r.voucher_no, remarks: r.remarks };
  const [v, setV] = React.useState(was);
  const set = (k: keyof typeof was) => (x: string) => setV((o) => ({ ...o, [k]: x }));

  const opening = r.type === "OPENING";
  const rc = opening ? undefined : REASON_FIELDS[v.reason];
  /** The label this reason gives a detail in Stock In / Stock Out, if it requires it. */
  const asked = (key: "party" | "voucher" | "remarks") => rc?.fields.find((f) => f.key === key)?.label;
  const empty = !!(asked("party") && !v.party.trim()) || !!(asked("voucher") && !v.voucher_no.trim()) || !!(asked("remarks") && !v.remarks.trim());
  const qtyOk = /^\d+$/.test(v.qty.trim()) && Number(v.qty) > 0;
  const keys = Object.keys(was) as (keyof typeof was)[];
  const changed = keys.filter((k) => (k === "qty" ? Number(v.qty) !== r.qty : v[k].trim() !== was[k]));
  const ok = qtyOk && !!v.date && !empty && changed.length > 0;
  // The stock of this entry's branch, also while all branches are shown.
  const now = product.by_branch?.find((b) => b.branch === r.branch)?.balance ?? product.balance;
  const then = qtyOk ? now + signed(r, Number(v.qty) - r.qty) : now;

  const ask = (e: React.FormEvent) => { e.preventDefault(); if (ok) setAsking(true); };
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      await api.editMovement(r.id, Object.fromEntries(changed.map((k) => [k, v[k].trim()])));
      done("Stock entry updated", changed.map((k) => EDIT_LABELS[k]).join(", "));
      await refresh();
      onClose();
    } catch (err) { failed(err); setBusy(false); setAsking(false); }
  };
  const label = (text: string, required: boolean) => <>{text}{required && <span className="text-out" aria-hidden> *</span>}</>;
  const reasons = config.data?.reasons?.[r.type === "OUT" ? "OUT" : "IN"] ?? [];

  if (asking) {
    const qtyChanged = changed.includes("qty"), dateChanged = changed.includes("date");
    return (
      <DialogContent title="Confirm these changes" description={`${title(r)} of ${fmtDate(r.date)} · ${r.branch} · ${product.code}`}>
        <DialogBody className="max-h-[65vh] overflow-y-auto text-[13.5px]">
          {(qtyChanged || dateChanged) && (
            <div role="alert" className="flex gap-2.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <div className="flex flex-col gap-1">
                {qtyChanged && <>
                  <b>You are changing the stock quantity of {fmtDate(r.date)}.</b>
                  <span>This {title(r).toLowerCase()} at {r.branch}, entered {fmtDate(r.created_at)} {fmtTime(r.created_at)}, was {fmtNum(r.qty)} and becomes {fmtNum(Number(v.qty))}. Every balance after it changes too: stock at {r.branch} now goes from <b>{fmtNum(now)}</b> to <b>{fmtNum(then)}</b>.</span>
                </>}
                {dateChanged && <span>The entry moves from <b>{fmtDate(r.date)}</b> to <b>{fmtDate(v.date)}</b>, so the balances between those dates change.</span>}
              </div>
            </div>
          )}
          <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-2.5">
            {changed.map((k) => (
              <React.Fragment key={k}>
                <dt className="text-slate-500">{EDIT_LABELS[k]}</dt>
                <dd className="min-w-0 break-words"><span className="text-slate-500">{editValue(k, was[k])}</span> → <b>{editValue(k, k === "qty" ? Number(v.qty) : v[k].trim())}</b></dd>
              </React.Fragment>
            ))}
          </dl>
          <p className="text-[12.5px] text-slate-500">The change is saved with your name and the time, and shown in Movement History.</p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setAsking(false)}>Back</Button>
          <Button type="button" size="sm" disabled={busy} onClick={save}>{qtyChanged ? "Yes, change the stock" : "Yes, save"}</Button>
        </DialogFooter>
      </DialogContent>
    );
  }
  return (
    <DialogContent title={`Edit ${title(r).toLowerCase()}`} description={`${r.branch} · ${product.code}`}>
      <form onSubmit={ask}>
        <DialogBody className="max-h-[65vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <Field label={label("Date", true)}><Input type="date" value={v.date} max={config.data?.today} onChange={(e) => set("date")(e.target.value)} /></Field>
            <Field label={label("Quantity", true)}><Input inputMode="numeric" value={v.qty} disabled={r.handed_over} aria-invalid={!qtyOk} onChange={(e) => set("qty")(e.target.value)} /></Field>
          </div>
          {!qtyOk && <p className="text-[12.5px] text-out">Quantity must be a whole number, 1 or more.</p>}
          {then !== now && <p className="rounded-md bg-blue-50 px-3 py-2 text-[13px] text-blue-900">Stock at {r.branch} changes from <b>{fmtNum(now)}</b> to <b>{fmtNum(then)}</b>.</p>}
          {r.handed_over && <p className="text-[12.5px] text-slate-500">This stock was reserved and handed over, so its quantity and reason can't be changed.</p>}
          {!opening && (
            <>
              {!r.handed_over && (
                <Field label="Reason">
                  <Select ariaLabel="Reason" value={v.reason} onValueChange={set("reason")}
                    options={[...(was.reason ? [] : [{ value: "", label: "Not specified" }]), ...reasons.map((x) => ({ value: x, label: x }))]} />
                </Field>
              )}
              <Field label={label(asked("party") ?? "Party", !!asked("party"))}>
                <PartyInput value={v.party} onChange={set("party")} kind={rc?.suggest} what="party" placeholder="" invalid={!!asked("party") && !v.party.trim()} onDone={() => { /* stay */ }} />
              </Field>
              <Field label={label(asked("voucher") ?? "Voucher / bill no", !!asked("voucher"))}>
                <Input value={v.voucher_no} aria-invalid={!!asked("voucher") && !v.voucher_no.trim()} onChange={(e) => set("voucher_no")(e.target.value)} />
              </Field>
            </>
          )}
          <Field label={label(asked("remarks") ?? "Remarks", !!asked("remarks"))}>
            <Input value={v.remarks} aria-invalid={!!asked("remarks") && !v.remarks.trim()} onChange={(e) => set("remarks")(e.target.value)} />
          </Field>
          {empty && <p className="text-[12.5px] text-out">Fill in the boxes marked *.</p>}
          <p className="text-[12.5px] text-slate-500">You can check the changes before they are saved. The old details stay visible, with your name and the time.</p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>Back</Button>
          <Button type="submit" size="sm" disabled={!ok || busy}>Save changes</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function Detail({ k, v }: { k: string; v: string }) {
  return <><dt className="text-slate-500">{k}</dt><dd className="min-w-0 break-words font-medium">{v}</dd></>;
}
