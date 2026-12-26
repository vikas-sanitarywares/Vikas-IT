import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BranchKind, BranchPlace } from "./api";

/** The branch an admin is working in, chosen in the sidebar ("" = all branches,
 *  view only). Staff always work in the branch on their account; the server
 *  ignores this for them. Kept in this browser between visits. */
interface BranchStore {
  branch: string;
  setBranch: (b: string) => void;
}

export const useBranchStore = create<BranchStore>()(
  persist((set) => ({ branch: "", setBranch: (branch) => set({ branch }) }), { name: "stock-register-branch" }),
);

/** Fired when the server doesn't know the chosen branch (renamed or removed). */
export const BAD_BRANCH_EVENT = "stock-register:bad-branch";

export const KIND_LABEL: Record<BranchKind, string> = { warehouse: "Warehouse", store: "Store" };

/** Branches under their place, in the order given, warehouses first. Those without a place come last. */
export function byPlace<T extends BranchPlace>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const r of rows) groups.set(r.place, [...(groups.get(r.place) ?? []), r]);
  return [...groups]
    .map(([place, list]) => ({ place, title: place || "Place not set", list: list.sort((a, b) => Number(b.kind === "warehouse") - Number(a.kind === "warehouse")) }))
    .sort((a, b) => Number(!a.place) - Number(!b.place));
}
