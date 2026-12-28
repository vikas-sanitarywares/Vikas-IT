import * as React from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Choose one Excel (or CSV) file, or drop it on the box. */
export function FilePick({ file, onFile, hint, csv, xlsb }: { file: File | null; onFile: (f: File | null) => void; hint: string; csv?: boolean; xlsb?: boolean }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [drag, setDrag] = React.useState(false);
  return (
    <div
      data-keep={file ? "" : undefined}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files[0] ?? null); }}
      className={cn("flex items-center gap-3 rounded-lg border border-dashed px-4 py-4", drag ? "border-blue-500 bg-blue-50" : "border-slate-300 bg-slate-50/60")}
    >
      <FileSpreadsheet className="size-6 shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1 text-[13px]">
        {file ? <span className="font-medium">{file.name}</span> : <span className="text-slate-600">Drop an Excel {csv && "or CSV "}file here, or choose one</span>}
        <div className="text-[12px] text-slate-500">{hint}</div>
      </div>
      <Button variant="outline" size="sm" onClick={() => ref.current?.click()}><Upload />{file ? "Change file" : "Choose file"}</Button>
      <input ref={ref} type="file" accept={[".xlsx,.xlsm", xlsb && ".xlsb", csv && ".csv"].filter(Boolean).join()} className="hidden" onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
    </div>
  );
}
