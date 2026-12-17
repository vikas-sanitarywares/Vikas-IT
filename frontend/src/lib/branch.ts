import { create } from "zustand";
import { persist } from "zustand/middleware";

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
