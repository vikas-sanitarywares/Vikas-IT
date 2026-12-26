import { MapPin } from "lucide-react";
import { byPlace } from "@/lib/branch";
import { useAuth } from "./AuthGate";
import { BranchIcon } from "./BranchIcon";
import { Button } from "./ui/button";
import { Card } from "./ui/primitives";

/** Shown to an admin viewing All branches on a screen that records stock. */
export function ChooseBranch({ what }: { what: string }) {
  const { branchPlaces, switchBranch } = useAuth();
  return (
    <Card className="mx-auto mt-8 flex w-full max-w-[460px] flex-col items-center gap-3 px-6 py-7 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-slate-100"><MapPin className="size-5 text-slate-600" /></div>
      <div>
        <h2 className="text-[15px] font-semibold">Choose a branch to {what}</h2>
        <p className="mt-1 text-[13px] text-slate-500">You're viewing all branches together. Stock is kept separately for each branch, so pick the branch this is for.</p>
      </div>
      {byPlace(branchPlaces).map((g) => (
        <div key={g.place} className="w-full">
          <h3 className="mb-1.5 text-[12.5px] font-semibold text-slate-600">{g.title}</h3>
          <div className="flex flex-wrap justify-center gap-2">
            {g.list.map((b) => (
              <Button key={b.name} variant="outline" onClick={() => switchBranch(b.name)}><BranchIcon kind={b.kind} />{b.name}</Button>
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}
