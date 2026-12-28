import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ConfirmDialog } from "@/components/ui/overlays";
import { api } from "@/lib/api";
import { done, failed } from "@/lib/notify";
import { fmtNum } from "@/lib/utils";

/** Asks before taking a brand out of the list. One that has products can't go yet: it leads to them instead.
 *  Open while `name` is set. */
export function RemoveBrand({ name, products = 0, onClose, onRemoved }: { name: string; products?: number; onClose: () => void; onRemoved?: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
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
  if (products > 0) return (
    <ConfirmDialog open={!!name} onOpenChange={(v) => !v && onClose()} title={`${name} still has products`} confirmLabel="Show its products"
      onConfirm={() => { onClose(); navigate(`/inventory?brand=${encodeURIComponent(name)}`); }}>
      {name} has {fmtNum(products)} {products === 1 ? "product" : "products"}. Delete them in Inventory with Delete all, then remove the brand here.
      Products with stock entries or reservations are kept, and the brand stays as long as it has any.
    </ConfirmDialog>
  );
  return (
    <ConfirmDialog open={!!name} onOpenChange={(v) => !v && !busy && onClose()} title={`Remove ${name}?`} confirmLabel="Remove brand" tone="danger" onConfirm={remove} busy={busy}>
      It has no products. It disappears from every brand list; you can add it again later.
    </ConfirmDialog>
  );
}
