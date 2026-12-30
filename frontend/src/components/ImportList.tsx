import * as React from "react";
import { Badge } from "@/components/ui/primitives";
import { Table, TBody, TR } from "@/components/ui/table";
import { fmtNum } from "@/lib/utils";

const SHOW = 50;   // rows listed per group; the rest are counted

/** One group of a checked import file, folded unless it needs attention. */
export function ImportList<T extends { row: number }>({ title, tone, rows, children, note }: {
  title: string; tone: "in" | "neutral" | "amber" | "out"; rows: T[]; note?: string; children: (r: T) => React.ReactNode;
}) {
  const [open, setOpen] = React.useState(tone === "amber" || tone === "out");
  if (!rows.length) return null;
  return (
    <div className="rounded-md border border-slate-200">
      <button type="button" className="flex w-full cursor-pointer flex-wrap items-center gap-2 px-3 py-2 max-md:min-h-10 text-left text-[13px] hover:bg-slate-50" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Badge tone={tone}>{fmtNum(rows.length)}</Badge><span className="font-medium">{title}</span>
        {note && <span className="text-slate-500">· {note}</span>}
        <span className="ml-auto text-[12px] text-blue-700">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="max-h-72 overflow-auto border-t border-slate-200">
          <Table stack>
            <TBody>{rows.slice(0, SHOW).map((r) => <TR key={r.row}>{children(r)}</TR>)}</TBody>
          </Table>
          {rows.length > SHOW && <div className="px-3 py-2 text-[12px] text-slate-500">and {fmtNum(rows.length - SHOW)} more</div>}
        </div>
      )}
    </div>
  );
}
