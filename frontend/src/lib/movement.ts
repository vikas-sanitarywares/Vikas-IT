import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Direction, Product } from "./api";

/** The details each reason asks for. All of them are required (the server
 *  checks too, see REQUIRED in inventory/db.py). They are saved in the
 *  existing Party / Voucher No / note columns. */
export type FieldKey = "party" | "voucher" | "remarks" | "executive" | "until";
export interface ReasonConfig {
  fields: { key: FieldKey; label: string; placeholder?: string }[];
  note?: string;
  partyLabel?: string;
  /** Which names to suggest in the party field. */
  suggest?: "supplier" | "customer" | "location";
}

export const REASON_FIELDS: Record<string, ReasonConfig> = {
  "New stock received": {
    fields: [{ key: "party", label: "Supplier", placeholder: "e.g. Kohler India Corp" }, { key: "voucher", label: "Bill / reference no" }],
    suggest: "supplier",
  },
  "Customer return": {
    fields: [{ key: "party", label: "Customer" }, { key: "voucher", label: "Bill no" }],
    suggest: "customer",
    note: "Only scan items that are going back on the shelf to be sold again.",
  },
  "Transfer received": { fields: [{ key: "party", label: "Received from (location)" }], suggest: "location" },
  "Customer purchase": {
    fields: [{ key: "party", label: "Customer" }, { key: "voucher", label: "Bill no" }],
    suggest: "customer",
  },
  "Transfer to another location": { fields: [{ key: "party", label: "Sent to (location)" }], suggest: "location" },
  "Return to supplier": { fields: [{ key: "party", label: "Supplier" }, { key: "voucher", label: "Reference no" }], suggest: "supplier" },
  "Damaged stock removed": { fields: [{ key: "remarks", label: "What happened?", placeholder: "e.g. broken in transit" }] },
  /** Not a stock movement: holds the scanned products for a customer. */
  Reservation: {
    fields: [{ key: "party", label: "Customer" }, { key: "executive", label: "Sales executive" }],
    suggest: "customer",
  },
  Other: { fields: [{ key: "remarks", label: "Remarks", placeholder: "Why is stock moving?" }] },
};

/** Labels of the details still empty for a reason. */
export function missingDetails(reason: string, values: Partial<Record<FieldKey, string>>) {
  return (REASON_FIELDS[reason]?.fields ?? []).filter((f) => !(values[f.key] ?? "").trim()).map((f) => f.label);
}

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
  /** Stock Out only: a plain stock out, reserving for a customer, or handing over reserved stock. */
  mode?: "out" | "reserve" | "handover";
  /** The number of the reservation being handed over. */
  handover?: number;
}

const emptyDraft = (): Draft => ({ lines: [], reason: "", values: {}, expanded: false, date: "" });

interface MovementStore {
  drafts: Record<Direction, Draft>;
  autoSave: boolean;
  update: (dir: Direction, fn: (d: Draft) => Partial<Draft>) => void;
  /** Add `units` of a scanned product (a box of 2 adds 2). */
  addScan: (dir: Direction, p: Product, units?: number) => { index: number; qty: number };
  setAutoSave: (v: boolean) => void;
  /** Empty both pending lists (on sign-out, so the next person starts clean). */
  clearAll: () => void;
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
      addScan: (dir, p, units = 1) => {
        const lines = [...get().drafts[dir].lines];
        let index = lines.findIndex((l) => l.product.id === p.id);
        if (index >= 0) lines[index] = { product: p, qty: lines[index].qty + units };
        else {
          lines.push({ product: p, qty: units });
          index = lines.length - 1;
        }
        get().update(dir, () => ({ lines }));
        return { index, qty: lines[index].qty };
      },
      setAutoSave: (v) => set({ autoSave: v }),
      clearAll: () => set({ drafts: { IN: emptyDraft(), OUT: emptyDraft() } }),
    }),
    { name: "stock-register-drafts", storage: createJSONStorage(() => sessionStorage), version: 1 },
  ),
);
