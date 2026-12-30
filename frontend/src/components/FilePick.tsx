import * as React from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import formats from "@/lib/fileFormats.json";
import { cn } from "@/lib/utils";

type Format = {
  types: string[]; layout: string; top?: { about: string; example: string };
  columns: { name: string; required: boolean; about: string; example: string | number }[]; notes: string[];
};

/** Choose one Excel (or CSV) file, or drop it on the box. Below it: the columns the file must have. */
export function FilePick({ file, onFile, format }: { file: File | null; onFile: (f: File | null) => void; format: keyof typeof formats }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [drag, setDrag] = React.useState(false);
  const f: Format = formats[format];
  const kind = f.types.includes(".csv") ? "Excel or CSV" : "Excel";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        data-keep={file ? "" : undefined}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files[0] ?? null); }}
        className={cn("flex items-center gap-3 rounded-lg border border-dashed px-4 py-4 max-sm:flex-wrap", drag ? "border-blue-500 bg-blue-50" : "border-slate-300 bg-slate-50/60")}
      >
        <FileSpreadsheet className="size-6 shrink-0 text-slate-400" />
        <div className="min-w-0 flex-1 text-[13px]">
          {file ? <span className="break-words font-medium">{file.name}</span> : <span className="text-slate-600">Drop an {kind} file here, or choose one</span>}
          <div className="text-[12px] text-slate-500">{kind} file ({f.types.join(", ")})</div>
        </div>
        <Button variant="outline" size="sm" className="max-sm:w-full" onClick={() => ref.current?.click()}><Upload />{file ? "Change file" : "Choose file"}</Button>
        <input ref={ref} type="file" accept={f.types.join()} className="hidden" onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      </div>
      {/* Open until a file is chosen; it can be opened again. */}
      <details open={!file} className="min-w-0 rounded-lg border border-slate-200 text-[12.5px]">
        <summary className="cursor-pointer px-3 py-2 font-medium max-md:py-3">How the file should look</summary>
        <div className="flex flex-col gap-2 border-t border-slate-200 px-3 py-2.5 text-slate-600">
          <p>{f.layout}</p>
          {f.top && <p>{f.top.about} <b className="font-mono text-[12px] font-medium text-slate-900">{f.top.example}</b></p>}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="text-[11.5px] text-slate-500">
                  {["Column name", "What to fill in", "Example"].map((h) => <th key={h} className="border-b border-slate-200 py-1 pr-3 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {f.columns.map((c) => (
                  <tr key={c.name} className="border-b border-slate-100 align-top last:border-0">
                    <td className="py-1 pr-3 font-medium text-slate-900">{c.name}{c.required && <span className="text-out">{"\u00a0*"}</span>}</td>
                    <td className="py-1 pr-3">{c.about}{!c.required && <span className="text-slate-400">{c.about && " "}(optional)</span>}</td>
                    <td className="whitespace-nowrap py-1 font-mono text-[12px]">{c.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>Columns marked <span className="text-out">*</span> must be in the file. They can be in any order, and capital letters don't matter. The column names must be within the first 20 rows. {f.notes.join(" ")}</p>
        </div>
      </details>
    </div>
  );
}
