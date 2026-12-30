import * as React from "react";
import { CheckCircle2, FileSpreadsheet, Printer, Search } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, Code, EmptyState, Input, Spinner } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { GstAmounts, GstEntry, GstGroup, GstOnly, GstResult, GstRow } from "@/lib/api";
import { useConfig } from "@/lib/queries";
import { cn, fmtDate, fmtNum } from "@/lib/utils";

export const GROUPS: { id: GstGroup; label: string; about: string; tone: string; none: string }[] = [
  { id: "differ", label: "Amounts differ", about: "The same bill is in both files, but an amount is off by more than ₹3.", tone: "text-out", none: "Every bill found in both files has the same amounts, within ₹3." },
  { id: "missing", label: "Not in our listing", about: "On the GST website, but not in your GST Input Listing.", tone: "text-out", none: "Your listing has every bill on the GST website." },
  { id: "check", label: "Check details", about: "Probably the same bill, but the GSTIN, number or date is not the same. Look at both and correct the wrong one.", tone: "text-amber-700", none: "No bills look mistyped." },
  { id: "extra", label: "Not on GST website", about: "In your GST Input Listing, but the supplier's bill is not on the GST website for this period.", tone: "text-amber-700", none: "Every bill in your listing is on the GST website." },
  { id: "reverse", label: "Reverse charge", about: "Reverse charge bills on the GST website that are not in your listing, such as transport.", tone: "text-slate-900", none: "No reverse charge bills are missing." },
  { id: "matched", label: "Matched", about: "The same bill with the same amounts, within ₹3.", tone: "text-in", none: "No bills matched. Check that both files are for the same month." },
];
const AMOUNTS: { id: keyof GstAmounts; label: string }[] = [
  { id: "taxable", label: "Taxable value" }, { id: "igst", label: "IGST" }, { id: "cgst", label: "CGST" }, { id: "sgst", label: "SGST" },
];
const KIND: Record<GstRow["kind"], string> = {
  invoice: "", credit: "Credit note", debit: "Debit note", amended: "Amended", "amended-credit": "Amended credit note", "amended-debit": "Amended debit note",
};
const PAGE = 100;
const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** 2026-11 -> Nov 2026 */
export const monthName = (period: string) =>
  period ? new Date(`${period}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "";

type PrintList = { group: GstGroup; rows: GstRow[] };

/** The lists of one comparison, new or from the history, with print and Excel on what they belong to. */
export function GstResultView({ result, files, excel, save, saved }: {
  result: GstResult; files: [string, string]; excel: (only?: GstOnly) => Promise<Blob>;
  /** Shown first in the header of the whole comparison. */
  save?: React.ReactNode;
  /** Who saved it and when, for the printout. */
  saved?: string;
}) {
  const [group, setGroup] = React.useState<GstGroup>(() => GROUPS.find((g) => result.groups[g.id].length > 0)?.id ?? "matched");
  const [q, setQ] = React.useState("");
  const [shown, setShown] = React.useState(PAGE);
  const [busy, setBusy] = React.useState<"" | "one" | "all">("");
  const [printing, setPrinting] = React.useState<PrintList[] | null>(null);
  const month = monthName(result.period);
  const fileName = (g?: GstGroup) => ["GST comparison", month, g && `- ${GROUPS.find((x) => x.id === g)!.label}`].filter(Boolean).join(" ");
  // The print window offers "Save as PDF" and names the file after the page title.
  React.useEffect(() => {
    if (!printing) return;
    const title = document.title;
    document.title = fileName(printing.length === 1 ? printing[0].group : undefined);
    const done = () => setPrinting(null);
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 150);
    return () => { clearTimeout(t); window.removeEventListener("afterprint", done); document.title = title; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printing]);

  const download = async (only?: GstOnly) => {
    setBusy(only ? "one" : "all");
    try {
      const url = URL.createObjectURL(await excel(only));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileName(only?.group)}.xlsx`;
      a.click();
      done("Excel downloaded", a.download);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { failed(e); }
    finally { setBusy(""); }
  };

  const g = GROUPS.find((x) => x.id === group)!;
  const all = result.groups[group];
  const rows = React.useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return words.length === 0 ? all : all.filter((r) => {
      const text = [r.official, r.own].flatMap((e) => (e ? [e.name, e.gstin, e.number, ...(e.vouchers ?? []), ...(e.branches ?? [])] : [])).join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [all, q]);
  const off = !!busy || !!printing;
  const tabs = result.official.tabs;
  const lacks = [!tabs.some((t) => t.kind === "invoices") && "B2B (invoices)", !tabs.some((t) => t.kind === "notes") && "Cr Nt (credit notes)"].filter(Boolean);

  return (
    <>
      {printing && <PrintView lists={printing} result={result} q={printing.length === 1 ? q.trim() : ""} files={files} saved={saved} />}
      <div className="no-print contents">
      {lacks.length > 0 && (
        <Callout tone="warn" title={`The GST website file has no ${lacks.join(" or ")} tab`}>
          Those bills could not be compared. Download the full GSTR-2B Excel file again if they should be there.
        </Callout>
      )}
      {result.skipped.length > 0 && (
        <Callout tone="warn" title={`${result.skipped.length} row${result.skipped.length === 1 ? "" : "s"} could not be compared`}>
          <ul className="max-h-40 list-disc overflow-auto pl-4">
            {result.skipped.map((s, i) => <li key={i}>{s.file === "official" ? "Official listing" : "Our listing"}, {s.sheet}, row {s.row}: {s.why}</li>)}
          </ul>
        </Callout>
      )}
      <Card>
        <CardHeader title={`Result${month ? ` for ${month}` : ""}: all lists`}
          description={<>
            GST website: {tabs.map((t) => `${t.name} ${fmtNum(t.count)}${t.used ? "" : " (not included)"}`).join(" · ")}. Our listing: {fmtNum(result.own.count)}.
          </>}
          actions={<>
            {save}
            <Button variant="outline" size="sm" disabled={off} onClick={() => setPrinting(GROUPS.map((x) => ({ group: x.id, rows: result.groups[x.id] })))}><Printer />Print / PDF all</Button>
            <Button variant="outline" size="sm" disabled={off} onClick={() => void download()}>{busy === "all" ? <Spinner /> : <FileSpreadsheet />}Excel all</Button>
          </>} />
        <div className="grid grid-cols-2 gap-2.5 p-4 md:grid-cols-3 xl:grid-cols-6" role="group" aria-label="Lists">
          {GROUPS.map((x) => {
            const n = result.groups[x.id].length;
            return (
              <button key={x.id} type="button" aria-pressed={group === x.id} onClick={() => { setGroup(x.id); setShown(PAGE); }}
                className={cn("cursor-pointer rounded-lg border bg-white px-3.5 py-2.5 text-left hover:border-slate-400", group === x.id ? "border-slate-900 ring-1 ring-slate-900" : "border-slate-200")}>
                <div className={cn("text-[20px] font-semibold tabular", n > 0 ? x.tone : "text-slate-400")}>{fmtNum(n)}</div>
                <div className="text-[12.5px] text-slate-600">{x.label}</div>
              </button>
            );
          })}
        </div>
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title={`${g.label} (${q.trim() ? `${fmtNum(rows.length)} of ` : ""}${fmtNum(all.length)})`} description={g.about} />
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="relative w-[250px] max-sm:w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input aria-label="Search" className="pl-8" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Supplier, bill no or voucher" />
          </div>
          <span className="ml-auto text-[12.5px] text-slate-600">Only “{g.label}”{q.trim() ? `, ${fmtNum(rows.length)} found` : ""}:</span>
          <Button variant="outline" size="sm" disabled={off || !rows.length} onClick={() => setPrinting([{ group, rows }])}><Printer />Print / PDF</Button>
          <Button variant="outline" size="sm" disabled={off || !rows.length} onClick={() => void download({ group, q })}>{busy === "one" ? <Spinner /> : <FileSpreadsheet />}Excel</Button>
        </div>
        {rows.length === 0 ? (
          q ? <EmptyState icon={Search} title="Nothing matches your search" /> : <EmptyState icon={CheckCircle2} title="None">{g.none}</EmptyState>
        ) : group === "differ" || group === "check" ? <PairTable rows={rows.slice(0, shown)} /> : <ListTable rows={rows.slice(0, shown)} group={group} />}
        {rows.length > shown && (
          <div className="flex items-center justify-center gap-3 border-t border-slate-200 py-2.5 text-[12.5px] text-slate-500">
            Showing {shown} of {fmtNum(rows.length)}
            <Button size="sm" variant="outline" onClick={() => setShown(shown + PAGE)}>Show more</Button>
          </div>
        )}
      </Card>
      <p className="text-[12.5px] text-slate-500">Credit notes and returns are shown as minus amounts.</p>
      </div>
    </>
  );
}

/** What goes on paper or into the PDF: every row of the chosen lists, landscape. */
function PrintView({ lists, result, q, files, saved }: { lists: PrintList[]; result: GstResult; q: string; files: [string, string]; saved?: string }) {
  const cell = "border border-slate-400 px-1.5 py-0.5 align-top";
  const num = `${cell} whitespace-nowrap text-right`;
  const all = lists.length > 1;
  const config = useConfig().data;
  return (
    <div className="print-only text-[10px] text-black">
      <style>{"@page { size: A4 landscape; margin: 10mm; }"}</style>
      <div className="mb-3 text-center">
        <div className="text-[15px] font-bold">{config?.shop}</div>
        <div>{config?.place}</div>
        <div className="mt-1 text-[12px] font-semibold">GST comparison {monthName(result.period)}{all ? "" : `: ${GROUPS.find((x) => x.id === lists[0].group)!.label}`}</div>
        <div>GST website: {files[0]} · Our listing: {files[1]} · {saved && `${saved} · `}Printed {fmtDate(config?.today ?? "")}{q ? ` · Search: ${q}` : ""}</div>
        {all && <div className="mt-1">{GROUPS.map((x) => `${x.label}: ${fmtNum(result.groups[x.id].length)}`).join("  ·  ")}</div>}
        {all && result.skipped.length > 0 && <div className="mt-1 font-semibold">{result.skipped.length} rows of the files could not be compared</div>}
      </div>
      {lists.map(({ group, rows }) => {
        const g = GROUPS.find((x) => x.id === group)!;
        const pairs = group === "differ" || group === "check";
        const side = (r: GstRow) => (r.official ?? r.own)!;
        const vouchers = rows.some((r) => r.own); // bills missing from our listing have none
        return (
          <section key={group} className="mb-4">
            <div className="text-[12px] font-bold" style={{ breakAfter: "avoid" }}>{g.label} ({fmtNum(rows.length)})</div>
            <div className="mb-1" style={{ breakAfter: "avoid" }}>{rows.length ? g.about : g.none}</div>
            {rows.length > 0 && (
              <table className="w-full border-collapse">
                <thead>
                  <tr className="text-left">
                    <th className={cell}>No</th><th className={cell}>Supplier</th>{pairs && <th className={cell}>From</th>}
                    <th className={cell}>GSTIN</th><th className={cell}>Bill no</th><th className={cell}>Date</th>{vouchers && <th className={cell}>Our voucher</th>}
                    {AMOUNTS.map((a) => <th key={a.id} className={num}>{a.label}</th>)}
                  </tr>
                </thead>
                {rows.map((r, i) => {
                  const tag = [KIND[r.kind], r.reverse && "Reverse charge", r.reason].filter(Boolean).join(", ");
                  const lines: [string, GstEntry][] = pairs ? [["GST website", r.official!], ["Our listing", r.own!]] : [["", side(r)]];
                  const off = pairs && AMOUNTS.some((a) => Math.abs(r.diff![a.id]) > 3);
                  return (
                    <tbody key={i} style={{ breakInside: "avoid" }}>
                      {lines.map(([from, e], n) => (
                        <tr key={from}>
                          {n === 0 && <td className={cell} rowSpan={lines.length + (off ? 1 : 0)}>{i + 1}</td>}
                          {n === 0 && <td className={cell} rowSpan={lines.length + (off ? 1 : 0)}>{e.name || "Name not given"}{tag && <div className="italic">{tag}</div>}</td>}
                          {pairs && <td className={`${cell} whitespace-nowrap`}>{from}</td>}
                          <td className={cell}>{e.gstin}</td><td className={cell}>{e.number}</td><td className={`${cell} whitespace-nowrap`}>{fmtDate(e.date)}</td>
                          {vouchers && <td className={cell}>{(pairs ? e : r.own)?.vouchers?.join(", ")}</td>}
                          {AMOUNTS.map((a) => <td key={a.id} className={num}>{money(e[a.id])}</td>)}
                        </tr>
                      ))}
                      {off && (
                        <tr className="font-bold">
                          <td className={cell} colSpan={5}>Difference</td>
                          {AMOUNTS.map((a) => <td key={a.id} className={num}>{r.diff![a.id] > 0 ? "+" : ""}{money(r.diff![a.id])}</td>)}
                        </tr>
                      )}
                    </tbody>
                  );
                })}
                {!pairs && (
                  <tbody>
                    <tr className="font-bold">
                      <td className={cell} colSpan={vouchers ? 6 : 5}>Total</td>
                      {AMOUNTS.map((a) => <td key={a.id} className={num}>{money(rows.reduce((t, r) => t + side(r)[a.id], 0))}</td>)}
                    </tr>
                  </tbody>
                )}
              </table>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Tags({ r }: { r: GstRow }) {
  return <>{KIND[r.kind] && <Badge className="ml-1.5">{KIND[r.kind]}</Badge>}{r.reverse && <Badge tone="amber" className="ml-1.5">Reverse charge</Badge>}</>;
}

const Vouchers = ({ e }: { e: GstEntry }) => (
  <div className="text-[12px] text-slate-500">{[e.vouchers?.join(", "), e.branches?.join(", ")].filter(Boolean).join(" · ")}</div>
);

/** One line per transaction: only one side has it, or both agree. */
function ListTable({ rows, group }: { rows: GstRow[]; group: GstGroup }) {
  const ours = group === "extra" || group === "matched";
  return (
    <Table scroll>
      <THead>
        <tr>
          <TH>Supplier</TH><TH>Bill no</TH><TH className="w-28">Date</TH>{ours && <TH>Our voucher</TH>}
          {AMOUNTS.map((a) => <TH key={a.id} align="right">{a.label}</TH>)}
        </tr>
      </THead>
      <TBody>
        {rows.map((r, i) => {
          const e = (r.official ?? r.own)!;
          return (
            <TR key={i}>
              <TD><div className="font-medium">{e.name || "Name not given"}</div><Code className="text-slate-500">{e.gstin}</Code></TD>
              <TD><Code>{e.number}</Code><Tags r={r} /></TD>
              <TD className="whitespace-nowrap">{fmtDate(e.date)}</TD>
              {ours && <TD>{r.own && <Vouchers e={r.own} />}</TD>}
              {AMOUNTS.map((a) => <TD key={a.id} align="right" className={cn("tabular", !e[a.id] && "text-slate-400")}>{money(e[a.id])}</TD>)}
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

/** Both sides under each other, with what isn't the same marked. */
function PairTable({ rows }: { rows: GstRow[] }) {
  return (
    <Table scroll>
      <THead>
        <tr>
          <TH>Supplier</TH><TH className="w-28">From</TH><TH>GSTIN</TH><TH>Bill no</TH><TH className="w-28">Date</TH>
          {AMOUNTS.map((a) => <TH key={a.id} align="right">{a.label}</TH>)}
        </tr>
      </THead>
      <TBody>
        {rows.map((r, i) => {
          const o = r.official!, s = r.own!, d = r.diff!;
          const off = AMOUNTS.some((a) => Math.abs(d[a.id]) > 3);
          const mark = (same: boolean) => (same ? "" : "rounded bg-amber-100 px-1 text-amber-900");
          const same = (a: string, b: string) => a.replace(/\s/g, "").toUpperCase() === b.replace(/\s/g, "").toUpperCase();
          const line = (e: GstEntry, from: string) => (
            <>
              <TD className="whitespace-nowrap text-slate-500">{from}</TD>
              <TD><Code className={mark(same(o.gstin, s.gstin))}>{e.gstin}</Code></TD>
              <TD><Code className={mark(same(o.number, s.number))}>{e.number}</Code>{e === s && <Vouchers e={s} />}</TD>
              <TD className="whitespace-nowrap"><span className={mark(o.date === s.date)}>{fmtDate(e.date)}</span></TD>
              {AMOUNTS.map((a) => <TD key={a.id} align="right" className={cn("tabular", !e[a.id] && "text-slate-400")}>{money(e[a.id])}</TD>)}
            </>
          );
          return (
            <React.Fragment key={i}>
              <TR>
                <TD rowSpan={off ? 3 : 2} className="align-top">
                  <div className="font-medium">{o.name || s.name}<Tags r={r} /></div>
                  {r.reason && <div className="text-[12.5px] text-amber-800">{r.reason}</div>}
                </TD>
                {line(o, "GST website")}
              </TR>
              <TR>{line(s, "Our listing")}</TR>
              {off && (
                <TR>
                  <TD className="whitespace-nowrap font-medium">Difference</TD><TD colSpan={3} />
                  {AMOUNTS.map((a) => (
                    <TD key={a.id} align="right" className={cn("tabular font-semibold", Math.abs(d[a.id]) > 3 ? "text-out" : "font-normal text-slate-400")}>
                      {d[a.id] > 0 ? "+" : ""}{money(d[a.id])}
                    </TD>
                  ))}
                </TR>
              )}
            </React.Fragment>
          );
        })}
      </TBody>
    </Table>
  );
}
