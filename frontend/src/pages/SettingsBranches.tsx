// Settings → Branches (admin): add, rename and remove the shop's branches.
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, ErrorState, Field, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, Dialog, DialogBody, DialogClose, DialogContent, DialogFooter } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, type BranchRow } from "@/lib/api";
import { useBranchStore } from "@/lib/branch";
import { fmtNum } from "@/lib/utils";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Branches() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["branches"], queryFn: api.branchList });
  const [adding, setAdding] = React.useState(false);
  const [renaming, setRenaming] = React.useState<BranchRow | null>(null);
  const [removing, setRemoving] = React.useState<BranchRow | null>(null);
  // The branch list is part of the sign-in status and the config: refresh all of it.
  const refresh = () => Promise.all([["branches"], ["auth"], ["config"]].map((k) => qc.invalidateQueries({ queryKey: k })));

  const remove = async () => {
    if (!removing) return;
    try {
      await api.deleteBranch(removing.id);
      if (useBranchStore.getState().branch === removing.name) useBranchStore.getState().setBranch("");
      toast.success(`Removed ${removing.name}`);
      await refresh();
    } catch (e) {
      toast.error(errText(e));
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
          <Table>
            <THead>
              <tr><TH>Branch</TH><TH align="right" className="w-32">Stock entries</TH><TH align="right" className="w-32">Staff accounts</TH><TH className="w-48" /></tr>
            </THead>
            <TBody>
              {list.data.map((b) => (
                <TR key={b.id}>
                  <TD className="font-medium">
                    <span className="inline-flex items-center gap-2"><MapPin className="size-4 text-slate-500" />{b.name}</span>
                    {b.is_default && <Badge className="ml-2" tone="blue">Default</Badge>}
                  </TD>
                  <TD align="right" className="tabular">{fmtNum(b.entries)}</TD>
                  <TD align="right" className="tabular">{fmtNum(b.staff)}</TD>
                  <TD align="right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setRenaming(b)}><Pencil />Rename</Button>
                      {!b.is_default && (
                        <Button variant="ghost" size="sm" disabled={b.entries > 0 || b.staff > 0}
                          title={b.entries || b.staff ? "Only a branch with no stock entries and no staff can be removed" : undefined}
                          onClick={() => setRemoving(b)}><Trash2 />Remove</Button>
                      )}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="border-t border-slate-200 px-4 py-3 text-[12.5px] text-slate-500">
          The default branch also holds entries saved before branches existed. A branch can be removed only while it has no stock entries and no staff.
        </div>
      </Card>
      <NameDialog
        open={adding}
        title="Add branch"
        description="The new branch starts with no stock. Add staff for it in Settings → Users."
        confirm="Add branch"
        onClose={() => setAdding(false)}
        onSave={async (name) => {
          const r = await api.addBranch(name);
          toast.success(`Added ${r.name}`);
          await refresh();
        }}
      />
      <NameDialog
        open={!!renaming}
        title={renaming ? `Rename ${renaming.name}` : ""}
        initial={renaming?.name}
        confirm="Rename"
        warning={renaming && renaming.entries + renaming.staff > 0
          ? `Its ${fmtNum(renaming.entries)} stock entries and ${fmtNum(renaming.staff)} staff accounts will show the new name. Quantities, dates and everything else stay the same.`
          : undefined}
        onClose={() => setRenaming(null)}
        onSave={async (name) => {
          const r = await api.renameBranch(renaming!.id, name);
          const store = useBranchStore.getState();
          if (store.branch === r.old) store.setBranch(r.name);
          toast.success(`Renamed ${r.old} to ${r.name}`);
          await refresh();
        }}
      />
      <ConfirmDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)} title={`Remove ${removing?.name ?? ""}?`} confirmLabel="Remove branch" tone="danger" onConfirm={remove}>
        It has no stock entries and no staff. It disappears from the branch lists; you can add it again later.
      </ConfirmDialog>
    </>
  );
}

function NameDialog({ open, title, description, initial = "", confirm, warning, onClose, onSave }: {
  open: boolean; title: string; description?: string; initial?: string; confirm: string; warning?: string;
  onClose: () => void; onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (open) { setName(initial); setError(""); } }, [open, initial]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(name.trim());
      onClose();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={title} description={description}>
        <form onSubmit={submit}>
          <DialogBody>
            <Field label="Branch name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} placeholder="e.g. Aluva" /></Field>
            {warning && <Callout tone="warn">{warning}</Callout>}
            {error && <Callout tone="error">{error}</Callout>}
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
            <Button type="submit" disabled={busy || !name.trim() || name.trim() === initial}>{confirm}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
