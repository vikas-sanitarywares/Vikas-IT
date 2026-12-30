import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ClipboardCheck, ClipboardList, FileClock, Minus, Plus, RotateCcw, X } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Callout, Card, CardHeader, Code, EmptyState, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ProductPicker } from "@/components/products";
import { useAuth } from "@/components/AuthGate";
import { ChooseBranch } from "@/components/ChooseBranch";
import { api, ApiError, type CountInput, type CountSaved, type Product } from "@/lib/api";
import { useConfig, useProducts, useRefreshStock } from "@/lib/queries";
import { beep, cn, fmtDate, fmtTime } from "@/lib/utils";

type CountLine = { product: Product; counted: number | null };
type SaveState = "idle" | "unsaved" | "saving" | "saved" | "error";

/** Stock count: type (or scan) what is on the shelf; saving sets each balance to the count.
 *  Done rack by rack, as numbered counts; unfinished ones are kept as drafts. */
export default function StockCountPage() {
  const { branch } = useAuth();
  if (!branch) {
    return (
      <>
        <PageHeader crumbs={[{ label: "Stock operations" }, { label: "Stock count" }]} />
        <PageBody><ChooseBranch what="count stock" /></PageBody>
      </>
    );
  }
  return <StockCount branch={branch} key={branch} />;
}

function StockCount({ branch }: { branch: string }) {
  const config = useConfig();
  const { me } = useAuth();
  const products = useProducts();
  const overview = useQuery({ queryKey: ["stock-count", branch], queryFn: api.countOverview });
  const qc = useQueryClient();
  const refresh = useRefreshStock();
  const today = config.data?.today ?? "";
  const myName = me.name || me.username || "";
  const [lines, setLines] = React.useState<CountLine[]>([]);
  const [rack, setRack] = React.useState("");
  const [date, setDate] = React.useState("");
  const [countedBy, setCountedBy] = React.useState(myName);
  const [remarks, setRemarks] = React.useState("");
  const [ask, setAsk] = React.useState<"" | "save" | "new" | "discard">("");
  const [discardId, setDiscardId] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [saved, setSaved] = React.useState<CountSaved | null>(null);
  const [flash, setFlash] = React.useState<number | null>(null);
  const d = date || today;
  const o = overview.data;

  // ---- the draft: kept on the server, so it can be finished later or on another computer
  const lastKey = `stock-count-draft:${branch}`;   // the draft this browser was working on
  const oldKey = `stock-count:${branch}`;          // a list kept in the browser by earlier versions
  const draft = React.useRef<{ id: number; version: number } | null>(null);
  const [draftId, setDraftId] = React.useState<number | null>(null);
  const [state, setState] = React.useState<SaveState>("idle");
  const [stateNote, setStateNote] = React.useState("");
  const [opening, setOpening] = React.useState(false);
  const dirty = React.useRef(false);
  const closed = React.useRef(false);              // the draft was lost to another device: stop autosaving
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const latest = React.useRef<CountInput>(null!);
  latest.current = { rack, date: d, counted_by: countedBy, remarks, items: lines.map((l) => ({ product_id: l.product.id, counted: l.counted })) };

  const setDraft = (v: { id: number; version: number } | null) => {
    draft.current = v;
    setDraftId(v?.id ?? null);
    if (v) localStorage.setItem(lastKey, String(v.id)); else localStorage.removeItem(lastKey);
  };
  /** Save the newest changes. One at a time, so versions never cross. */
  const flush = React.useCallback((keepalive = false) => {
    const run = async () => {
      if (!dirty.current || closed.current) return true;
      if (!draft.current && !latest.current.items.length) { dirty.current = false; return true; }
      dirty.current = false;
      setState("saving");
      try {
        const r = await api.saveCountDraft(latest.current, draft.current, keepalive);
        setDraft({ id: r.id, version: r.version });
        localStorage.removeItem(oldKey);
        if (!dirty.current) { setState("saved"); setStateNote(fmtTime(r.updated_at)); }
        return true;
      } catch (e) {
        dirty.current = true;
        if (e instanceof ApiError && e.status === 409) closed.current = true;
        setState("error"); setStateNote(e instanceof Error ? e.message : String(e));
        return false;
      }
    };
    const p = queue.current.then(run, run);
    queue.current = p;
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [rev, setRev] = React.useState(0);         // goes up with every change the user makes
  const touched = () => { dirty.current = true; setState("unsaved"); setRev((n) => n + 1); };
  React.useEffect(() => {
    if (!rev) return;
    const t = setTimeout(() => void flush(), 1000);
    return () => clearTimeout(t);
  }, [rev, flush]);
  React.useEffect(() => {
    const leave = () => void flush(true);
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current && latest.current.items.length) e.preventDefault(); };
    window.addEventListener("pagehide", leave);
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("pagehide", leave); window.removeEventListener("beforeunload", warn); leave(); };
  }, [flush]);

  const clear = () => {
    dirty.current = false; closed.current = false;
    setDraft(null); setLines([]); setRack(""); setRemarks(""); setDate(""); setCountedBy(myName);
    setState("idle"); setError("");
  };
  const openDraft = async (id: number) => {
    setOpening(true); setSaved(null);
    try {
      const c = await api.countDetail(id);
      if (c.status !== "draft") throw new Error(`That draft was already saved, as Count ${c.no}`);
      const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
      clear();
      setDraft({ id: c.id, version: c.version });
      setRack(c.rack); setDate(c.count_date); setCountedBy(c.counted_by); setRemarks(c.remarks);
      setLines(c.items.map((i) => ({
        product: byId.get(i.product_id!) ?? ({ id: i.product_id!, code: i.code, description: i.description, balance: 0 } as Product),
        counted: i.counted,
      })));
      setState("saved"); setStateNote(fmtTime(c.updated_at));
    } catch (e) {
      localStorage.removeItem(lastKey);
      failed(e);
      void overview.refetch();
    } finally { setOpening(false); }
  };
  // Coming back to the page: carry on with the draft this browser had open.
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current || !products.data || !o) return;
    started.current = true;
    const id = Number(localStorage.getItem(lastKey));
    if (o.drafts.some((x) => x.id === id)) { void openDraft(id); return; }
    try {
      const old: CountLine[] = JSON.parse(localStorage.getItem(oldKey) || "[]");
      if (old.length) { setLines(old); touched(); }
    } catch { /* nothing usable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products.data, o]);

  const keepDraft = async () => {
    setBusy(true);
    dirty.current = true;
    const ok = await flush();
    setBusy(false);
    if (!ok) return;
    done("Draft saved", "Open it from the drafts list to carry on");
    clear();
    await qc.invalidateQueries({ queryKey: ["stock-count"] });
  };
  const discard = async () => {
    const id = discardId ?? draftId;
    setBusy(true);
    try {
      if (id === draftId) { dirty.current = false; await queue.current; }
      if (id) await api.discardCountDraft(id);
      if (id === draftId) clear();
      done("Draft discarded");
    } catch (e) { failed(e); }
    finally { setBusy(false); setAsk(""); setDiscardId(null); await qc.invalidateQueries({ queryKey: ["stock-count"] }); }
  };
  const startNew = async () => {
    setBusy(true);
    try { await api.newStockTaking(); setSaved(null); done("New stock-taking started", "The next count is Count 1"); }
    catch (e) { failed(e); }
    finally { setBusy(false); setAsk(""); await qc.invalidateQueries({ queryKey: ["stock-count"] }); }
  };

  const live = React.useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.balance])), [products.data]);
  const register = (l: CountLine) => live.get(l.product.id) ?? l.product.balance;
  // The same product counted earlier in this stock-taking (same rule as counts.py).
  const rackKey = rack.trim().replace(/\s+/g, " ").toLowerCase();
  const earlier = (l: CountLine) => {
    const on = o?.counted[l.product.id] ?? [];
    return { here: on.find((r) => r.rack.toLowerCase() === rackKey), others: on.filter((r) => r.rack.toLowerCase() !== rackKey) };
  };
  const newBalance = (l: CountLine) => {
    const n = l.counted ?? 0, { here, others } = earlier(l);
    return others.length ? Math.max(n, register(l) + n - (here?.counted ?? 0)) : n;
  };

  // Scanning a product adds what is in its box to its count; typing a number replaces it.
  const pick = (p: Product) => {
    setSaved(null); setError("");
    const units = Math.max(1, p.scan_units ?? 1);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.product.id === p.id);
      if (i < 0) { setFlash(ls.length); return [...ls, { product: p, counted: units }]; }
      setFlash(i);
      return ls.map((l, j) => (j === i ? { ...l, counted: (l.counted ?? 0) + units } : l));
    });
    touched();
    beep(true);
  };
  const setCounted = (i: number, v: number | null) => { setLines((ls) => ls.map((l, j) => (j === i ? { ...l, counted: v } : l))); touched(); };

  const missing = lines.filter((l) => l.counted === null);
  const changes = lines.filter((l) => l.counted !== null && newBalance(l) !== register(l));
  const canSave = lines.length > 0 && !missing.length && rack.trim() !== "" && countedBy.trim() !== "" && !closed.current && !!d && !busy;

  const save = async () => {
    setBusy(true); setError("");
    try {
      dirty.current = false;
      await queue.current;                         // let an autosave in progress finish first
      const r = await api.saveCount({ ...latest.current, draft_id: draft.current?.id });
      clear();
      localStorage.removeItem(oldKey);
      setSaved(r);
      done("Stock count saved", `Count ${r.no} (${r.rack}): ${r.results.length} product${r.results.length === 1 ? "" : "s"} counted, ${r.adjusted} changed`);
      await refresh();
    } catch (e) {
      dirty.current = true;
      setError(e instanceof Error ? e.message : String(e)); failed(e);
    } finally { setBusy(false); setAsk(""); }
  };

  const no = o?.next_no ?? 1;
  const working = lines.length > 0 || draftId !== null;
  const otherDrafts = (o?.drafts ?? []).filter((x) => x.id !== draftId);
  const quietDays = o?.taking.last_saved && today
    ? Math.round((Date.parse(today) - Date.parse(o.taking.last_saved.slice(0, 10))) / 86400000) : 0;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Stock operations" }, { label: "Stock count" }]}
        actions={<Button variant="outline" asChild><Link to="/stock-count/history"><ClipboardList />Count history</Link></Button>}
      />
      <PageBody data-scan data-keep={lines.length ? "" : undefined}>
        <Callout tone="info" title="Count one rack at a time">
          Each rack you save is numbered: Count 1, Count 2, Count 3 and so on. A product on more than one rack is added up, so until every rack is counted its balance shows only the racks done so far. Earlier entries are not changed.
        </Callout>

        <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <div>
            <div className="text-[14px] font-semibold">Stock-taking {o?.taking.no ?? 1} · {working ? `now counting Count ${no}` : `next is Count ${no}`}</div>
            <div className="text-[12.5px] text-slate-500">
              {o?.done.length
                ? <>Done: {o.done.slice(-8).map((c) => `${c.no}. ${c.rack} (${fmtDate(c.count_date)} ${fmtTime(c.saved_at)})`).join(" · ")}</>
                : "No racks saved yet in this stock-taking"}
            </div>
          </div>
          <Button variant="outline" size="sm" className="ml-auto" disabled={!o?.done.length || busy} onClick={() => setAsk("new")}><RotateCcw />Start new stock-taking</Button>
        </Card>
        {quietDays >= 7 && (
          <Callout tone="warn" title={`The last count was ${quietDays} days ago`}>
            If this is a fresh full count, start a new stock-taking first. Otherwise these racks add up with the earlier ones.
          </Callout>
        )}

        {otherDrafts.length > 0 && (
          <Card className="overflow-hidden">
            <CardHeader title={`Drafts to finish (${otherDrafts.length})`} description="Not saved to stock yet" />
            <ul className="divide-y divide-slate-100">
              {otherDrafts.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <b>{x.rack || "No rack yet"}</b> · {x.products} product{x.products === 1 ? "" : "s"}
                    <div className="text-[12px] text-slate-500">{x.counted_by || "No name"} · last changed {fmtDate(x.updated_at)} {fmtTime(x.updated_at)}</div>
                  </div>
                  <Button size="sm" disabled={opening || busy} onClick={async () => { if (await flush()) await openDraft(x.id); void overview.refetch(); }}>Continue</Button>
                  <Button size="sm" variant="ghost" className="text-slate-500" disabled={busy} onClick={() => { setDiscardId(x.id); setAsk("discard"); }}>Discard</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="flex flex-wrap items-end gap-3 px-4 py-3.5">
          <Field label={<>Rack number or name <span className="text-out" aria-hidden>*</span></>} className="w-[200px]">
            <Input
              value={rack} maxLength={40} list="rack-names" placeholder="e.g. Rack 1" required
              aria-invalid={lines.length > 0 && !rack.trim()}
              className={lines.length > 0 && !rack.trim() ? "border-amber-400 bg-amber-50/40" : undefined}
              onChange={(e) => { setRack(e.target.value); setSaved(null); touched(); }}
            />
          </Field>
          <datalist id="rack-names">{o?.racks.map((r) => <option key={r} value={r} />)}</datalist>
          <Field label={<>Counted by <span className="text-out" aria-hidden>*</span></>} className="w-[200px]">
            <Input value={countedBy} onChange={(e) => { setCountedBy(e.target.value); touched(); }} placeholder="Required" />
          </Field>
          <Field label="Count date" className="w-[160px] max-sm:basis-[calc(50%-6px)]">
            <Input type="date" value={d} max={today} onChange={(e) => { setDate(e.target.value); touched(); }} />
          </Field>
          <Field label="Remarks" className="min-w-[200px] flex-1">
            <Input value={remarks} onChange={(e) => { setRemarks(e.target.value); touched(); }} placeholder="Optional" />
          </Field>
          <span className="pb-2 text-[12.5px] text-slate-500">Branch: <b className="text-slate-800">{branch}</b></span>
        </Card>

        <Card className="flex flex-col gap-2 px-3.5 py-3">
          <ProductPicker onPick={pick} autoFocus placeholder="Scan a product, or type a name or code to add it to the count" inputClassName="h-11 text-[15px]" />
          <p className="text-[12px] text-slate-500">Scanning the same product again adds to its count (a box barcode like 2P… adds 2). You can also type the counted number in the list.</p>
        </Card>

        {saved && (
          <Callout tone="success" title={`Count ${saved.no} (${saved.rack}) saved: ${saved.adjusted} product${saved.adjusted === 1 ? "" : "s"} adjusted${saved.results.length > saved.adjusted ? `, ${saved.results.length - saved.adjusted} already matched` : ""}`}>
            <ul className="mt-1 flex flex-col gap-0.5">
              {saved.results.slice(0, 30).map((r) => (
                <li key={r.product_id}>
                  <Link to={`/inventory/${r.product_id}`} className="font-medium text-blue-700 hover:underline">{r.code}</Link> {r.description}: counted {r.counted}, balance {r.register} → {r.balance}
                  {r.difference ? <b className={r.difference > 0 ? "text-in" : "text-out"}> ({r.difference > 0 ? "+" : "−"}{Math.abs(r.difference)})</b> : <span className="text-slate-500"> (matched)</span>}
                </li>
              ))}
              {saved.results.length > 30 && <li>and {saved.results.length - 30} more</li>}
            </ul>
          </Callout>
        )}
        {state === "error" && closed.current && (
          <Callout tone="error" title="This draft changed somewhere else" action={draftId ? <Button size="sm" variant="outline" onClick={() => void openDraft(draftId)}>Open the latest</Button> : undefined}>
            {stateNote} Your last changes on this screen are not saved.
          </Callout>
        )}
        {error && <Callout tone="error" title="Not saved. Nothing was changed.">{error}</Callout>}

        <Card className="overflow-hidden">
          <CardHeader title="Counted products" actions={lines.length > 0 && <span className="text-[12.5px] text-slate-500">
            <span aria-live="polite" className={cn(state === "error" && "font-medium text-out")}>
              {state === "saved" ? `Draft saved ${stateNote}` : state === "error" ? "Draft not saved" : state === "idle" ? "" : "Saving draft…"}
            </span>{state !== "idle" && " · "}{lines.length} product{lines.length === 1 ? "" : "s"} · {changes.length} to adjust</span>} />
          {lines.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="Nothing counted yet">Scan or search a product above to start counting.</EmptyState>
          ) : (
            <Table stack>
              <THead>
                <tr>
                  <TH className="w-36">Product code</TH>
                  <TH>Product description</TH>
                  <TH align="right" className="w-28">Register shows</TH>
                  <TH align="center" className="w-40">Counted</TH>
                  <TH align="right" className="w-28">Adjustment</TH>
                  <TH className="w-12"><span className="sr-only">Remove</span></TH>
                </tr>
              </THead>
              <TBody>
                {lines.map((l, i) => {
                  const reg = register(l);
                  const diff = l.counted === null ? null : newBalance(l) - reg;
                  const { here, others } = earlier(l);
                  return (
                    <TR key={l.product.id} className={cn(flash === i && "row-flash")}>
                      <TD cell="plain"><Code>{l.product.code}</Code></TD>
                      <TD cell="title">
                        <ProductName p={l.product} className="font-medium" />
                        {others.length > 0 && <div className="text-[12px] text-slate-500">Also on {others.map((r) => `${r.rack}: ${r.counted}`).join(", ")}. This rack is added.</div>}
                        {here && <div className="text-[12px] text-amber-700">Already counted {here.counted} on this rack in Count {here.no}. This replaces it.</div>}
                      </TD>
                      <TD align="right" label="Register shows" className={cn("tabular", reg < 0 ? "text-out" : "text-slate-600")}>{reg}</TD>
                      <TD align="center" label="Counted">
                        <div className={cn("inline-flex h-8 items-stretch align-middle max-md:h-[42px] overflow-hidden rounded-md border bg-white", l.counted === null ? "border-out" : "border-slate-200")}>
                          <button type="button" aria-label="One less" className="grid w-8 max-md:w-11 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setCounted(i, Math.max(0, (l.counted ?? 0) - 1))}><Minus className="size-3.5" /></button>
                          <input
                            type="number"
                            min={0}
                            aria-label={`Counted quantity of ${l.product.code}`}
                            value={l.counted ?? ""}
                            onChange={(e) => { const n = parseInt(e.target.value, 10); setCounted(i, Number.isNaN(n) ? null : Math.max(0, n)); }}
                            className="w-16 border-x border-slate-200 text-center text-[14px] font-semibold tabular outline-none"
                          />
                          <button type="button" aria-label="One more" className="grid w-8 max-md:w-11 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setCounted(i, (l.counted ?? 0) + 1)}><Plus className="size-3.5" /></button>
                        </div>
                      </TD>
                      <TD align="right" label="Adjustment" className={cn("font-semibold tabular", diff === null ? "text-slate-400" : diff > 0 ? "text-in" : diff < 0 ? "text-out" : "text-slate-500")}>
                        {diff === null ? "—" : diff === 0 ? "matches" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)}`}
                      </TD>
                      <TD cell="corner">
                        <button type="button" aria-label={`Remove ${l.product.code}`} className="grid size-7 max-md:size-10 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => { setLines((ls) => ls.filter((_, j) => j !== i)); touched(); }}><X className="size-4" /></button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
          {lines.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-4 py-3 max-sm:[&>button]:ml-0 max-sm:[&>button]:flex-1">
              {missing.length > 0 && <span className="text-[12.5px] text-out">Enter the counted quantity for {missing.map((l) => l.product.code).join(", ")}.</span>}
              {!rack.trim() && <span className="text-[12.5px] text-out">Fill in the rack.</span>}
              {!countedBy.trim() && <span className="text-[12.5px] text-out">Fill in Counted by.</span>}
              <Button variant="ghost" size="sm" className="ml-auto text-slate-500" disabled={busy} onClick={() => { setDiscardId(null); setAsk("discard"); }}>Discard</Button>
              <Button variant="outline" disabled={busy || closed.current} onClick={() => void keepDraft()}><FileClock />Save as draft</Button>
              <Button disabled={!canSave} onClick={() => setAsk("save")}><ClipboardCheck />{busy ? "Saving…" : `Save Count ${no}`}</Button>
            </div>
          )}
        </Card>
      </PageBody>
      <ConfirmDialog open={ask === "save"} onOpenChange={(v) => setAsk(v ? "save" : "")} title={`Save Count ${no}, ${rack.trim()}?`} confirmLabel={`Save Count ${no}`} onConfirm={save} busy={busy}>
        {lines.length} product{lines.length === 1 ? "" : "s"} counted on {rack.trim()} at {branch} on {fmtDate(d)}. {changes.length > 0
          ? <>{changes.length} will be adjusted{lines.length > changes.length ? `; ${lines.length - changes.length} already match` : ""}.</>
          : <>All counts already match the register, so no stock changes.</>} It is kept in the count history.
      </ConfirmDialog>
      <ConfirmDialog open={ask === "discard"} onOpenChange={(v) => { if (!v) { setAsk(""); setDiscardId(null); } }} title="Discard this draft?" confirmLabel="Discard draft" tone="danger" onConfirm={discard} busy={busy}>
        The products counted in it are removed. Stock is not affected. This can't be undone.
      </ConfirmDialog>
      <ConfirmDialog open={ask === "new"} onOpenChange={(v) => setAsk(v ? "new" : "")} title="Start a new stock-taking?" confirmLabel="Start new stock-taking" onConfirm={startNew} busy={busy}>
        The next count will be Count 1 again, and racks counted from now on no longer add up with the earlier ones. Balances and the count history stay as they are.
      </ConfirmDialog>
    </>
  );
}
