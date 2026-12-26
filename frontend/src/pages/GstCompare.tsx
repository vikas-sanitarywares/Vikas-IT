import * as React from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Check, FileCheck2, History, Save } from "lucide-react";
import { done as notify, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { FilePick } from "@/components/FilePick";
import { GstResultView } from "@/components/GstResult";
import { Button } from "@/components/ui/button";
import { Callout, Card, CardHeader, Spinner } from "@/components/ui/primitives";
import { api, type GstFiles, type GstResult, type GstSaved } from "@/lib/api";

/** Vercel refuses larger uploads before they reach the server. */
const MAX_UPLOAD = 4.4 * 1024 * 1024;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Official GST listing against the shop's own, for all branches. Kept only when saved to the history. */
export default function GstComparePage() {
  const qc = useQueryClient();
  const [official, setOfficial] = React.useState<File | null>(null);
  const [own, setOwn] = React.useState<File | null>(null);
  const [amended, setAmended] = React.useState(false);
  /** The result with exactly the files it was made from. */
  const [done, setDone] = React.useState<{ files: GstFiles; result: GstResult; n: number } | null>(null);
  const [saved, setSaved] = React.useState<GstSaved | null>(null);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState<"" | "compare" | "save">("");

  const clear = () => { setDone(null); setSaved(null); setError(""); };
  // Another file means the result on screen no longer belongs to the files.
  const pick = (set: (f: File | null) => void) => (f: File | null) => { if (f) { set(f); clear(); } };
  const compare = async (withAmended = amended) => {
    if (!official || !own) return;
    if (official.size + own.size > MAX_UPLOAD) return setError("The two files are larger than 4.4 MB together. Remove tabs that aren't needed and try again.");
    setBusy("compare");
    setError("");
    try {
      const files = { official, own, amended: withAmended };
      const result = await api.compareGst(files);
      setDone((d) => ({ files, result, n: (d?.n ?? 0) + 1 }));
      setSaved(null);
      notify("GST comparison ready", `${official.name} and ${own.name}`);
    } catch (e) { clear(); setError(errText(e)); failed(errText(e)); }
    finally { setBusy(""); }
  };
  const save = async () => {
    if (!done) return;
    setBusy("save");
    try {
      setSaved(await api.saveGst(done.files));
      notify("GST comparison saved", "Open it any time in GST history");
      await qc.invalidateQueries({ queryKey: ["gst-history"] });
    } catch (e) { failed(errText(e)); }
    finally { setBusy(""); }
  };

  return (
    <>
      <PageHeader noBranch crumbs={[{ label: "GST comparison" }]}
        actions={<Button variant="outline" size="sm" asChild><Link to="/gst/history"><History />GST history</Link></Button>} />
      <PageBody className="print:p-0">
        <Card className="no-print">
          <CardHeader title="Choose the two files" description="Both for the same month, with all branches. The Excel files themselves are never kept." />
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="text-[13px] font-medium">1. Official GST listing</div>
              <FilePick file={official} onFile={pick(setOfficial)} hint="The GSTR-2B Excel file from the GST website" />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="text-[13px] font-medium">2. Our GST Input Listing</div>
              <FilePick file={own} onFile={pick(setOwn)} hint="Vikas Sanitary Stores, Branch: All" />
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 px-4 pb-4 text-[13px]">
            <input type="checkbox" className="mt-0.5 size-4 accent-slate-900" checked={amended} disabled={!!busy}
              onChange={(e) => { setAmended(e.target.checked); if (done) void compare(e.target.checked); }} />
            <span>
              <span className="font-medium">Also compare the B2B A tab (amended bills)</span>
              <span className="block text-[12.5px] text-slate-500">B2B and Cr Nt are always compared. Select this only when the B2B A tab is up to date.</span>
            </span>
          </label>
          <div className="flex items-center gap-3 border-t border-slate-200 px-4 py-3">
            <Button onClick={() => void compare()} disabled={!official || !own || !!busy}>{busy === "compare" ? <Spinner /> : <FileCheck2 />}{busy === "compare" ? "Comparing…" : "Compare"}</Button>
            <span className="text-[12.5px] text-slate-500">Bills are matched by supplier GSTIN, invoice number and date. Differences up to ₹3 are accepted.</span>
          </div>
        </Card>
        {error && <Callout tone="error" title="Couldn't compare the files">{error}</Callout>}
        {done && (
          <GstResultView key={done.n} result={done.result} files={[done.files.official.name, done.files.own.name]} excel={(only) => api.gstExcel(done.files, only)}
            save={saved ? (
              <Button variant="outline" size="sm" asChild><Link to={`/gst/history/${saved.id}`}><Check className="text-in" />Saved. Open</Link></Button>
            ) : (
              <>
                <span className="text-[12.5px] text-amber-700">Not saved yet</span>
                <Button size="sm" onClick={save} disabled={!!busy}>{busy === "save" ? <Spinner /> : <Save />}Save to history</Button>
              </>
            )} />
        )}
      </PageBody>
    </>
  );
}
