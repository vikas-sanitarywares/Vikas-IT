import { MapPin } from "lucide-react";
import { useAuth } from "./AuthGate";
import { Button } from "./ui/button";
import { Card } from "./ui/primitives";

/** Shown to an admin viewing All branches on a screen that records stock. */
export function ChooseBranch({ what }: { what: string }) {
  const { branches, switchBranch } = useAuth();
  return (
    <Card className="mx-auto mt-8 flex w-full max-w-[460px] flex-col items-center gap-3 px-6 py-7 text-center">
      <div className="grid size-10 place-items-center rounded-full bg-slate-100"><MapPin className="size-5 text-slate-600" /></div>
      <div>
        <h2 className="text-[15px] font-semibold">Choose a branch to {what}</h2>
        <p className="mt-1 text-[13px] text-slate-500">You're viewing all branches together. Stock is kept separately for each branch, so pick the branch this is for.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {branches.map((b) => (
          <Button key={b} variant="outline" onClick={() => switchBranch(b)}><MapPin />{b}</Button>
        ))}
      </div>
    </Card>
  );
}
