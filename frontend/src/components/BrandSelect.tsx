import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { useAuth } from "@/components/AuthGate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/primitives";
import { Select } from "@/components/ui/overlays";
import { api } from "@/lib/api";
import { RemoveBrand } from "@/components/RemoveBrand";
import { useBrandList, useBrands } from "@/lib/queries";

const OTHER = "+other";

/** Choose a brand from the shop's list. An admin can also save a new one to it.
 *  The value is "" until a brand is chosen (also while a new one is being typed). */
export function BrandSelect({ value, onChange }: { value: string; onChange: (brand: string) => void }) {
  const { isAdmin } = useAuth();
  const qc = useQueryClient();
  const brands = useBrands();
  const chosen = useBrandList(isAdmin).data?.find((b) => b.name === value);
  const [removing, setRemoving] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const list = brands.data ?? [];
  const names = value && !list.includes(value) ? [value, ...list] : list;

  const save = async () => {
    if (!typed.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.saveBrand(typed.trim());
      qc.setQueryData(["brands"], r.brands);
      void qc.invalidateQueries({ queryKey: ["brand-list"] });
      if (list.includes(r.name)) done("Brand chosen", `${r.name} is already in the list`);
      else done("Brand added", r.name);
      setAdding(false); setTyped(""); onChange(r.name);
    } catch (e) { failed(e); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
      <Select ariaLabel="Brand" className="w-64" placeholder="Choose the brand" value={adding ? OTHER : value}
        onValueChange={(v) => { setAdding(v === OTHER); onChange(v === OTHER ? "" : v); }}
        options={[...names.map((b) => ({ value: b, label: b })), ...(isAdmin ? [{ value: OTHER, label: "Other brand…" }] : [])]} />
      {chosen && !chosen.fixed && chosen.products === 0 && (
        <Button type="button" variant="ghost" size="sm" onClick={() => setRemoving(true)}><Trash2 />Remove brand</Button>
      )}
      </div>
      <RemoveBrand name={removing ? value : ""} onClose={() => setRemoving(false)} onRemoved={() => onChange("")} />
      {adding && (
        // Not a <form>: this is also used inside the product form.
        <div className="flex items-center gap-2">
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={40} aria-label="New brand name" placeholder="New brand name" className="w-64" autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void save(); } }} />
          <Button type="button" disabled={!typed.trim() || busy} onClick={save}>Save brand</Button>
        </div>
      )}
    </div>
  );
}
