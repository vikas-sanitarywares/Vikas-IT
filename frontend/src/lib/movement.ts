import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Direction, Product } from "./api";

/** Which optional details each reason asks for. They are saved in the
 *  existing Party / Voucher No / note columns; none are required. */
export type FieldKey = "party" | "voucher" | "remarks";
export interface ReasonConfig {
  fields: { key: FieldKey; label: string; placeholder?: string }[];
  /** Fields start folded away behind this link. */
  collapsed?: string;
  note?: string;
  partyLabel?: string;
}

export const REASON_FIELDS: Record<string, ReasonConfig> = {
  "New stock received": {
    fields: [{ key: "party", label: "Supplier", placeholder: "e.g. Kohler India Corp" }, { key: "voucher", label: "Bill / reference no" }],
  },
  "Customer return": {
    fields: [{ key: "party", label: "Customer" }, { key: "voucher", label: "Bill no" }],
    note: "Only scan items that are going back on the shelf to be sold again.",
  },
  "Transfer received": { fields: [{ key: "party", label: "Received from (location)" }] },
  "Customer purchase": {
    fields: [{ key: "party", label: "Customer" }, { key: "voucher", label: "Bill no" }],
    collapsed: "Add customer / bill no",
  },
  "Transfer to another location": { fields: [{ key: "party", label: "Sent to (location)" }] },
  "Return to supplier": { fields: [{ key: "party", label: "Supplier" }, { key: "voucher", label: "Reference no" }] },
  "Damaged stock removed": { fields: [{ key: "remarks", label: "What happened?", placeholder: "e.g. broken in transit" }] },
  Other: { fields: [{ key: "remarks", label: "Remarks", placeholder: "Why is stock moving?" }] },
};

export interface Line {
  product: Product;
  qty: number;
}

export interface Draft {
  lines: Line[];
  reason: string;
  values: Partial<Record<FieldKey, string>>;
  expanded: boolean;
  date: string;
  branch: string;
}

const emptyDraft = (): Draft => ({ lines: [], reason: "", values: {}, expanded: false, date: "", branch: "" });

interface MovementStore {
  drafts: Record<Direction, Draft>;
  autoSave: boolean;
  update: (dir: Direction, fn: (d: Draft) => Partial<Draft>) => void;
  addScan: (dir: Direction, p: Product) => { index: number; qty: number };
  setAutoSave: (v: boolean) => void;
}

/** The pending Stock In and Stock Out lists. They survive moving between
 *  pages (and a page refresh in the same tab) and are never mixed. */
export const useMovementStore = create<MovementStore>()(
  persist(
    (set, get) => ({
      drafts: { IN: emptyDraft(), OUT: emptyDraft() },
      autoSave: false,
      update: (dir, fn) =>
        set((s) => ({ drafts: { ...s.drafts, [dir]: { ...s.drafts[dir], ...fn(s.drafts[dir]) } } })),
      addScan: (dir, p) => {
        const lines = [...get().drafts[dir].lines];
        let index = lines.findIndex((l) => l.product.id === p.id);
        if (index >= 0) lines[index] = { product: p, qty: lines[index].qty + 1 };
        else {
          lines.push({ product: p, qty: 1 });
          index = lines.length - 1;
        }
        get().update(dir, () => ({ lines }));
        return { index, qty: lines[index].qty };
      },
      setAutoSave: (v) => set({ autoSave: v }),
    }),
    { name: "stock-register-drafts", storage: createJSONStorage(() => sessionStorage), version: 1 },
  ),
);
