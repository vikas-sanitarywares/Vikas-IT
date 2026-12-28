// Product import (admin), in Settings and on the Inventory page: a brand's product list, checked before it is saved.
import * as React from "react";
import { BrandSelect } from "@/components/BrandSelect";
import { FilePick } from "@/components/FilePick";
import { ImportList } from "@/components/ImportList";
import { Button } from "@/components/ui/button";
import { Callout, Card, CardHeader, Code } from "@/components/ui/primitives";
import { Dialog, DialogBody, DialogContent } from "@/components/ui/overlays";
import { TD } from "@/components/ui/table";
import { api, type ProductCheck, type ProductImportRow } from "@/lib/api";
import { done, failed } from "@/lib/notify";
import { useRefreshStock } from "@/lib/queries";
import { fmtNum } from "@/lib/utils";

const products = (n: number) => `${fmtNum(n)} product${n === 1 ? "" : "s"}`;

const ABOUT = "Add a brand's products from its Excel or CSV file. You see what will change before anything is saved.";

/** The import on its own page in Settings. */
export function ProductImport() {
  return (
    <Card>
      <CardHeader title="Product import" description={ABOUT} />
      <div className="p-4"><ImportSteps /></div>
    </Card>
  );
}

/** The same import in a window. It closes when the products are saved. */
export function ProductImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A click beside the window must not throw away a checked file. */}
      <DialogContent title="Import products" description={ABOUT} className="top-[6vh] w-[min(820px,94vw)]" onInteractOutside={(e) => e.preventDefault()}>
        <DialogBody className="max-h-[74vh] overflow-y-auto"><ImportSteps onImported={() => onOpenChange(false)} /></DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function ImportSteps({ onImported }: { onImported?: () => void }) {
  const refresh = useRefreshStock();
  const [brand, setBrand] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [check, setCheck] = React.useState<ProductCheck | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState<{ tone: "success" | "error"; title: string; body: React.ReactNode } | null>(null);
  const clear = () => { setCheck(null); setOutcome(null); };

  const send = async (apply: boolean) => {
    if (!file || !brand) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("brand", brand);
    if (apply) fd.append("apply", "1");
    try {
      const r = await api.upload<ProductCheck>("/api/import/master", fd);
      if (!apply) { setCheck(r); setOutcome(null); return; }
      await refresh();
      done("Products imported", `${r.brand}: ${products(r.new.length)} added, ${products(r.renamed.length)} renamed`);
      setOutcome({
        tone: "success", title: `Imported ${r.brand} from ${file.name}`,
        body: `${products(r.new.length)} added, ${products(r.renamed.length)} renamed. Stock was not changed.`,
      });
      setCheck(null); setFile(null);
      onImported?.();
    } catch (e) {
      setCheck(null);
      setOutcome({ tone: "error", title: apply ? "Import failed. Nothing was changed." : "This file can't be used", body: e instanceof Error ? e.message : String(e) }); failed(e, apply ? "Import failed. Nothing was changed." : "This file can't be used");
    } finally { setBusy(false); }
  };

  const save = check ? check.new.length + check.renamed.length : 0;
  const plain = (r: ProductImportRow) => <><TD className="w-52"><Code>{r.code}</Code></TD><TD>{r.description}</TD></>;
  const left = (r: ProductImportRow) => <><TD className="w-20 text-slate-500">Row {r.row}</TD><TD className="w-52"><Code>{r.code || "(empty)"}</Code></TD><TD>{r.description}{r.why && <span className="block text-[12px] text-slate-500">{r.why}</span>}</TD></>;
  return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-slate-600">Which brand is this file for?</span>
          <BrandSelect value={brand} onChange={(b) => { setBrand(b); clear(); }} />
        </div>
        <FilePick file={file} csv xlsb onFile={(f) => { setFile(f); clear(); }} hint="Any price list or product list with a code column and a description column. Other columns, such as MRP, are ignored." />
        {!check && (
          <div className="flex items-center gap-3">
            <Button disabled={!file || !brand || busy} onClick={() => send(false)}>{busy ? "Checking…" : "Check file"}</Button>
            {file && !brand && <span className="text-[12.5px] text-slate-500">Choose the brand first</span>}
          </div>
        )}
        {check && (
          <>
            <p className="text-[12.5px] text-slate-600">
              Read from {check.read.sheet && <>sheet <b>{check.read.sheet}</b>, </>}code column <b>{check.read.code}</b> and description column <b>{check.read.description}</b>.
              {check.read.more_sheets.length > 0 && ` Other sheets were not read: ${check.read.more_sheets.join(", ")}.`}
            </p>
            {check.others.length > 0 && (
              <Callout tone="info" title="This file also has other brands">
                {check.others.map((o) => `${o.brand}: ${products(o.count)}`).join(" · ")}. They are left out now. To add them, choose that brand above and check the same file again.
              </Callout>
            )}
            <div className="flex flex-col gap-2">
              <ImportList title={`New ${check.brand} products`} tone="in" rows={check.new} note="will be added">{plain}</ImportList>
              <ImportList title="Name will change" tone="amber" rows={check.renamed}>
                {(r) => <><TD className="w-52"><Code>{r.code}</Code></TD><TD><span className="text-slate-500">{r.was || "No description"}</span> → <b>{r.description}</b></TD></>}
              </ImportList>
              <ImportList title="Already in the list" tone="neutral" rows={check.same} note="nothing to do">{plain}</ImportList>
              <ImportList title="Listed twice in the file" tone="amber" rows={check.repeated} note="the first one is used">{left}</ImportList>
              <ImportList title="Code already in use" tone="out" rows={check.clashes} note="left out; the existing product is not changed">{left}</ImportList>
              <ImportList title="Left out" tone="out" rows={check.problems}>{left}</ImportList>
              {!save && !check.same.length && !check.clashes.length && !check.problems.length && <Callout tone="warn" title="No products found">The file has the right columns but no products under them.</Callout>}
            </div>
            <div className="flex items-center gap-2">
              <Button disabled={busy || !save} onClick={() => send(true)}>{busy ? "Importing…" : save ? `Import ${products(save)} as ${check.brand}` : "Nothing to import"}</Button>
              <Button variant="outline" disabled={busy} onClick={() => setCheck(null)}>Cancel</Button>
            </div>
          </>
        )}
        {outcome && <div data-keep><Callout tone={outcome.tone} title={outcome.title}>{outcome.body}</Callout></div>}
      </div>
  );
}
