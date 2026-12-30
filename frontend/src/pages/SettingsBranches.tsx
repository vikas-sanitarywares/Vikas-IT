// Settings → Branches (admin): the shop's branches under their place; add, edit and remove them.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, ErrorState, Field, Input, Loading, Segmented } from "@/components/ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { BranchIcon } from "@/components/BranchIcon";
import { api, type BranchInput, type BranchPlace, type BranchRow } from "@/lib/api";
import { byPlace, KIND_LABEL, useBranchStore } from "@/lib/branch";
import { fmtNum } from "@/lib/utils";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Branches() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["branches"], queryFn: api.branchList });
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<BranchRow | null>(null);
  const [removing, setRemoving] = React.useState<BranchRow | null>(null);
  // The branch list is part of the sign-in status and the config: refresh all of it.
  const refresh = () => Promise.all([["branches"], ["auth"], ["config"]].map((k) => qc.invalidateQueries({ queryKey: k })));

  const groups = byPlace(list.data ?? []);
  const places = groups.map((g) => g.place).filter(Boolean);

  const remove = async () => {
    if (!removing) return;
    try {
      await api.deleteBranch(removing.id);
      if (useBranchStore.getState().branch === removing.name) useBranchStore.getState().setBranch("");
      done("Branch removed", removing.name);
      await refresh();
    } catch (e) {
      failed(errText(e));
    }
    setRemoving(null);
  };

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader
          title="Branches"
          description="Each branch keeps its own stock with the same screens. Products and barcodes are shared by all branches."
          actions={<Button size="sm" onClick={() => setAdding(true)}><Plus />Add branch</Button>}
        />
        {list.isPending ? <Loading /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : (
          <Table stack>
            <THead>
              <tr><TH>Branch</TH><TH className="w-28">Type</TH><TH align="right" className="w-32">Stock entries</TH><TH align="right" className="w-32">Staff accounts</TH><TH className="w-48" /></tr>
            </THead>
            <TBody>
              {groups.map((g) => (
                <React.Fragment key={g.place}>
                  <TR className="bg-slate-50">
                    <TD colSpan={5} className="font-semibold text-slate-700">
                      <span className="inline-flex items-center gap-2"><MapPin className="size-4 text-slate-500" />{g.title}</span>
                    </TD>
                  </TR>
                  {g.list.map((b) => (
                    <TR key={b.id}>
                      <TD cell="title" className="pl-10 font-medium">
                        <span className="inline-flex items-center gap-2"><BranchIcon kind={b.kind} className="size-4 text-slate-500" />{b.name}</span>
                        {b.is_default && <Badge className="ml-2" tone="blue">Default</Badge>}
                      </TD>
                      <TD label="Type">{b.kind ? KIND_LABEL[b.kind] : <span className="text-slate-500">Not set</span>}</TD>
                      <TD align="right" label="Stock entries" className="tabular">{fmtNum(b.entries)}</TD>
                      <TD align="right" label="Staff accounts" className="tabular">{fmtNum(b.staff)}</TD>
                      <TD align="right" cell="wide">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setEditing(b)}><Pencil />Edit</Button>
                          {!b.is_default && (
                            <Button variant="ghost" size="sm" disabled={b.entries > 0 || b.staff > 0}
                              title={b.entries || b.staff ? "Only a branch with no stock entries and no staff can be removed" : undefined}
                              onClick={() => setRemoving(b)}><Trash2 />Remove</Button>
                          )}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </React.Fragment>
              ))}
            </TBody>
          </Table>
        )}
        <div className="border-t border-slate-200 px-4 py-3 text-[12.5px] text-slate-500">
          The default branch also holds entries saved before branches existed. A branch can be removed only while it has no stock entries and no staff.
        </div>
      </Card>
      <BranchDialog
        open={adding}
        places={places}
        onClose={() => setAdding(false)}
        onSave={async (b) => {
          const r = await api.addBranch(b);
          done("Branch added", r.name);
          await refresh();
        }}
      />
      <BranchDialog
        key={editing?.id}
        open={!!editing}
        branch={editing ?? undefined}
        places={places}
        warning={editing && editing.entries + editing.staff > 0
          ? `Its ${fmtNum(editing.entries)} stock entries and ${fmtNum(editing.staff)} staff accounts will show the new name. Quantities, dates and everything else stay the same.`
          : undefined}
        onClose={() => setEditing(null)}
        onSave={async (b) => {
          const r = await api.updateBranch(editing!.id, b);
          const store = useBranchStore.getState();
          if (store.branch === r.old) store.setBranch(r.name);
          done("Branch updated", r.old === r.name ? r.name : `${r.old} is now ${r.name}`);
          await refresh();
        }}
      />
      <ConfirmDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)} title={`Remove ${removing?.name ?? ""}?`} confirmLabel="Remove branch" tone="danger" onConfirm={remove}>
        It has no stock entries and no staff. It disappears from the branch lists; you can add it again later.
      </ConfirmDialog>
    </>
  );
}

const NEW = "+new";

function BranchDialog({ open, branch, places, warning, onClose, onSave }: {
  open: boolean; branch?: BranchRow; places: string[]; warning?: string;
  onClose: () => void; onSave: (b: BranchInput) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [pick, setPick] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [kind, setKind] = React.useState<BranchPlace["kind"]>("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setName(branch?.name ?? ""); setPick(branch?.place || (places.length ? "" : NEW)); setTyped(""); setKind(branch?.kind ?? ""); setError("");
    // Only when it opens: the lists are loaded again behind it while saving.
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = (pick === NEW ? typed : pick).trim();
  const same = !!branch && name.trim() === branch.name && place === branch.place && kind === branch.kind;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kind) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ name: name.trim(), place, kind });
      onClose();
    } catch (err) {
      setError(errText(err)); failed(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={branch ? `Edit ${branch.name}` : "Add branch"}
        description={branch ? undefined : "The new branch starts with no stock. Add staff for it in Settings → Users."}>
        <form onSubmit={submit}>
          <DialogBody>
            <Field label="Branch name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} placeholder="e.g. Aluva Showroom" /></Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-slate-600">Is this a warehouse or a store?</span>
              <Segmented value={kind} onChange={setKind} className="self-start" options={(["warehouse", "store"] as const).map((k) => ({ value: k as BranchPlace["kind"], label: <><BranchIcon kind={k} />{KIND_LABEL[k]}</> }))} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-slate-600">Place</span>
              <Segmented value={pick} onChange={setPick} className="self-start" options={[...places.map((p) => ({ value: p, label: p })), { value: NEW, label: <><Plus />New place</> }]} />
              {pick === NEW && <Input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={40} aria-label="New place" placeholder="e.g. Aluva" />}
            </div>
            {warning && name.trim() !== branch?.name && <Callout tone="warn">{warning}</Callout>}
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !name.trim() || !place || !kind || same}>{branch ? "Save" : "Add branch"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
