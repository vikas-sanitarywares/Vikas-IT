import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/ui/overlays";
import { api } from "@/lib/api";
import { done, failed } from "@/lib/notify";

/** Asks before taking a brand without products out of the list. Open while `name` is set. */
export function RemoveBrand({ name, onClose, onRemoved }: { name: string; onClose: () => void; onRemoved?: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = React.useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      const r = await api.deleteBrand(name);
      done("Brand removed", r.removed);
      onRemoved?.();
    } catch (e) { failed(e); }
    await Promise.all(["brands", "brand-list"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    setBusy(false);
    onClose();
  };
  return (
    <ConfirmDialog open={!!name} onOpenChange={(v) => !v && !busy && onClose()} title={`Remove ${name}?`} confirmLabel="Remove brand" tone="danger" onConfirm={remove} busy={busy}>
      It has no products. It disappears from every brand list; you can add it again later.
    </ConfirmDialog>
  );
}
