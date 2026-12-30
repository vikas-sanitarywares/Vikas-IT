import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { Link } from "react-router-dom";
import { AlertTriangle, BookmarkCheck, BookmarkPlus, ArrowDownToLine, ArrowUpFromLine, CalendarDays, Check, ChevronDown, Minus, Plus, ScanBarcode, Search, Settings2, X, Info } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, Checkbox, Code, EmptyState, Field, Input, Kbd, Loading, Segmented } from "@/components/ui/primitives";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, UnknownBarcodeDialog } from "@/components/products";
import { PartyInput } from "@/components/PartyInput";
import { RESERVE_DAYS, ReservationState, StockWithReserved } from "@/components/reservations";
import { useAuth } from "@/components/AuthGate";
import { ChooseBranch } from "@/components/ChooseBranch";
import { isTouch } from "@/lib/touch";
import { api, ApiError, type Direction, type Product, type Reservation, type ReservedConflict } from "@/lib/api";
import { missingDetails, REASON_FIELDS, useMovementStore, type Draft, type FieldKey, type Line } from "@/lib/movement";
import { useConfig, useProducts, useRefreshStock, useReservations, useWaiting } from "@/lib/queries";
import { addDays, beep, cn, fmtDate } from "@/lib/utils";
import { isLabel, NO_ENTER, useQr } from "@/lib/qr";
import { QrChoices } from "@/components/QrChoices";

/** `details`: the message is about empty required details; it goes once they're filled. */
type Feedback = { kind: "ok" | "warn" | "err"; text: React.ReactNode; details?: boolean } | null;
type Result = { ok: boolean; title: string; lines: string[] } | null;

/** Does a scanned line match the list search (code, name or brand; any word order)? */
function inList(l: Line, q: string) {
  const hay = `${l.product.code} ${l.product.description ?? ""} ${l.product.brand ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

const COPY = {
  IN: { word: "Stock In", verb: "in", party: "Supplier", icon: ArrowDownToLine, other: { to: "/stock-out", label: "Stock Out", dir: "OUT" as Direction } },
  OUT: { word: "Stock Out", verb: "out", party: "Customer", icon: ArrowUpFromLine, other: { to: "/stock-in", label: "Stock In", dir: "IN" as Direction } },
};

export default function StockMovement({ direction }: { direction: Direction }) {
  const { branch } = useAuth();
  // Stock is kept per branch: an admin viewing all branches picks one first.
  if (!branch)
    return (
      <>
        <PageHeader crumbs={[{ label: COPY[direction].word }]} />
        <PageBody><ChooseBranch what={direction === "IN" ? "receive stock" : "issue stock"} /></PageBody>
      </>
    );
  return <StockMovementScreen key={branch} direction={direction} branch={branch} />;
}

function StockMovementScreen({ direction, branch }: { direction: Direction; branch: string }) {
  const dir = direction;
  const copy = COPY[dir];
  const config = useConfig();
  const products = useProducts();
  const refresh = useRefreshStock();
  const draft = useMovementStore((s) => s.drafts[dir]);
  const otherCount = useMovementStore((s) => s.drafts[copy.other.dir].lines.length);
  const update = useMovementStore((s) => s.update);
  const addScan = useMovementStore((s) => s.addScan);
  // Stock Out has three jobs: a plain stock out, holding stock for a customer, and
  // handing over what was held (scanned again to confirm it is really going).
  const mode = dir === "OUT" ? draft.mode ?? "out" : "out";
  const autoSaveOn = useMovementStore((s) => s.autoSave);
  const autoSave = autoSaveOn && mode === "out";
  const setAutoSave = useMovementStore((s) => s.setAutoSave);

  const reasons = config.data?.reasons?.[dir] ?? [];
  const reason = mode === "reserve" ? "Reservation" : mode === "handover" ? "Customer purchase" : draft.reason && reasons.includes(draft.reason) ? draft.reason : reasons[0] ?? "";
  const rc = REASON_FIELDS[reason];
  const today = config.data?.today ?? "";
  const date = draft.date || today;
  const until = draft.values.until || (today && addDays(today, RESERVE_DAYS));
  const open = useReservations({ state: "open" }, mode === "handover");
  const held = (open.data ?? []).filter((r) => r.no === draft.handover);

  const scanRef = React.useRef<HTMLInputElement>(null);
  // Typing a name or code in the scan box lists matching products. A barcode
  // scanner types and presses Enter faster than the list appears, so scans
  // are unaffected.
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<Product[]>([]);
  const [hitSel, setHitSel] = React.useState(0);
  const [hitsOpen, setHitsOpen] = React.useState(false);
  const [picking, setPicking] = React.useState(false);   // the user moved through the list
  const searchSeq = React.useRef(0);
  React.useEffect(() => {
    const term = q.trim();
    const my = ++searchSeq.current;
    if (term.length < 2) { setHits([]); setHitsOpen(false); return; }
    if (isLabel(term)) {
      setHits([]); setHitsOpen(false);
      const t = setTimeout(() => readLabel(term), NO_ENTER);
      return () => clearTimeout(t);
    }
    const t = setTimeout(async () => {
      try {
        const rows = await api.search(term, 12);
        if (my === searchSeq.current) { setHits(rows); setHitSel(0); setPicking(false); setHitsOpen(true); }
      } catch { /* no list */ }
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  // Search inside the scanned list: "is this product already on it?"
  const [listQ, setListQ] = React.useState("");
  const clearSearch = () => { searchSeq.current++; setQ(""); setHits([]); setHitsOpen(false); setPicking(false); };
  const pickHit = (p: Product) => { clearSearch(); enqueue(() => add(p)); focusScan(); };
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [result, setResult] = React.useState<Result>(null);
  const [saving, setSaving] = React.useState(false);
  const [flash, setFlash] = React.useState<{ i: number; n: number } | null>(null);
  const [unknown, setUnknown] = React.useState<string | null>(null);
  const unknownResolve = React.useRef<(p: Product | null) => void>(() => {});
  const [showMore, setShowMore] = React.useState(false);
  const [clearAsk, setClearAsk] = React.useState(false);
  const [earlyAsk, setEarlyAsk] = React.useState(false);
  const [shelf, setShelf] = React.useState<Record<number, string>>({});
  const waiting = useWaiting();
  const owedMap = React.useMemo(() => new Map((waiting.data ?? []).map((w) => [w.product_id, w])), [waiting.data]);

  // On a phone this would open the keyboard; there the box keeps the focus once it was touched.
  const focusScan = React.useCallback(() => { if (!isTouch()) setTimeout(() => scanRef.current?.focus(), 0); }, []);
  React.useEffect(() => { focusScan(); setFeedback(null); setResult(null); }, [dir, focusScan]);

  // Latest stock for each product, so a list kept from earlier shows today's numbers.
  const live = React.useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p])), [products.data]);
  const now = (p: Product) => live.get(p.id) ?? p;
  // Reserving can only use what isn't reserved yet.
  const stockOf = (p: Product) => { const n = now(p); return mode === "reserve" ? n.balance - (n.reserved ?? 0) : n.balance; };
  const available = (l: Line) => stockOf(l.product);
  const sign = dir === "OUT" ? -1 : 1;
  const lines = draft.lines;
  const units = lines.reduce((s, l) => s + (l.qty || 0), 0);
  const badQty = lines.some((l) => !l.qty || l.qty < 1);
  const overStock = dir === "OUT" ? lines.filter((l) => l.qty > available(l)) : [];
  const gaps = (d: Draft) => [...(mode === "handover" && !d.handover ? ["the reservation"] : []), ...missingDetails(reason, d.values)];
  const missing = gaps(draft);
  React.useEffect(() => {
    if (!missing.length) setFeedback((f) => (f?.details ? null : f));
  }, [missing.length]);
  const blocked = !lines.length || badQty || overStock.length > 0 || !reason || missing.length > 0 || saving;

  const set = (fn: (d: Draft) => Partial<Draft>) => update(dir, fn);
  const value = (k: FieldKey) => draft.values[k] ?? "";
  const setValue = (k: FieldKey, v: string) => set((d) => ({ values: { ...d.values, [k]: v } }));

  const details = () => ({
    reason,
    party: (rc?.fields.some((f) => f.key === "party") ? value("party") : "").trim(),
    voucher_no: (rc?.fields.some((f) => f.key === "voucher") ? value("voucher") : "").trim(),
    remarks: value("remarks").trim(),
    date,
  });

  const askUnknown = (code: string) =>
    new Promise<Product | null>((resolve) => { unknownResolve.current = resolve; setUnknown(code); });

  // Set when a stock out would use stock held for other customers.
  const [conflict, setConflict] = React.useState<{ items: Line[]; early: boolean; held: ReservedConflict[] } | null>(null);
  async function post(items: Line[], early = false, useReserved = false) {
    const d = details();
    setSaving(true);
    try {
      if (mode === "reserve") {
        await api.reserve({ customer: d.party, executive: value("executive").trim(), reserved_until: until, remarks: d.remarks,
          items: items.map((i) => ({ product_id: i.product.id, qty: i.qty })) });
        const n = items.reduce((s, i) => s + i.qty, 0);
        setResult({ ok: true, title: `Reserved ${n} unit${n === 1 ? "" : "s"} for ${d.party} until ${fmtDate(until)}`,
          lines: items.map((i) => `${i.product.description || i.product.code} (${i.product.code}): ${i.qty} reserved, ${stockOf(i.product) - i.qty} left free`) });
        done("Reservation added", `${n} unit${n === 1 ? "" : "s"} for ${d.party} until ${fmtDate(until)}`, "stock");
        beep(true);
        await refresh();
        return true;
      }
      await api.saveMovement({ type: dir, ...d, early, use_reserved: useReserved, reservation: mode === "handover" ? draft.handover : undefined, items: items.map((i) => ({ product_id: i.product.id, qty: i.qty })) });
      const total = items.reduce((s, i) => s + i.qty, 0);
      const title = `Saved ${total} unit${total === 1 ? "" : "s"} ${copy.verb} · ${d.reason}${d.party ? ` · ${d.party}` : ""}`;
      setResult({
        ok: true,
        title,
        lines: items.map((i) => {
          return `${i.product.description || i.product.code} (${i.product.code}) now has ${now(i.product).balance + sign * i.qty}`;
        }),
      });
      // One pop-up that is replaced when every scan is saved on its own.
      done(mode === "handover" ? "Reservation handed over" : dir === "IN" ? "Stock added" : "Stock out saved",
        `${total} unit${total === 1 ? "" : "s"}${items.length === 1 ? ` of ${items[0].product.code}` : ` of ${items.length} products`} · ${d.reason}${d.party ? ` · ${d.party}` : ""}`, "stock");
      beep(true);
      await refresh();
      return true;
    } catch (e) {
      beep(false);
      if (e instanceof ApiError && Array.isArray(e.data.reserved)) {
        setConflict({ items, early, held: e.data.reserved as ReservedConflict[] });
        return false;
      }
      failed(e, "Not saved. Nothing was changed.");
      setResult({ ok: false, title: "Not saved. Nothing was changed.", lines: [e instanceof Error ? e.message : String(e)] });
      return false;
    } finally {
      setSaving(false);
      focusScan();
    }
  }

  async function scan(code: string) {
    setResult(null);
    let p: Product | null;
    try {
      p = await api.lookup(code);
      if (!p) {
        beep(false);
        setFeedback({ kind: "err", text: <>Barcode <Code>{code}</Code> is not recognised.</> });
        p = await askUnknown(code);
        if (!p) { setFeedback({ kind: "err", text: <>Skipped <Code>{code}</Code>. Nothing was added.</> }); return; }
        // Read the code again now that it's linked, for the units in its box.
        p = (await api.lookup(code).catch(() => null)) ?? p;
      }
    } catch (e) {
      beep(false);
      setFeedback({ kind: "err", text: e instanceof Error ? e.message : String(e) });
      return;
    } finally {
      focusScan();
    }
    await add(p);
  }

  /** A QR label: the product code is inside the text. A damaged one is never added by itself. */
  const qr = useQr();
  const [choices, setChoices] = React.useState<Product[] | null>(null);
  function readLabel(text: string) {
    clearSearch();
    const read = qr.read(text);   // now, not in the queue: it notes when the label was typed
    enqueue(async () => {
      let r;
      try { r = await read; } catch (e) {
        beep(false);
        setFeedback({ kind: "err", text: e instanceof Error ? e.message : String(e) });
        return;
      }
      if (r.kind === "repeat") return;
      setResult(null);
      if (r.kind === "choose") { beep(false); setFeedback(null); setChoices(r.suggestions); return; }
      setChoices(null);
      if (r.kind === "unknown") return scan(r.code);
      await add(r.product);
    });
  }
  const choose = (p: Product) => { qr.chosen(p); setChoices(null); enqueue(() => add(p)); focusScan(); };

  /** Put a product on the list (or save it at once in "save each scan" mode). */
  async function add(p: Product) {
    setResult(null);
    setListQ("");   // show the whole list again, so the added row is visible
    const units = Math.max(1, p.scan_units ?? 1);
    const box = units > 1 ? <> · box of {units}</> : null;
    if (autoSave) {
      const gap = gaps(useMovementStore.getState().drafts[dir]);
      if (gap.length) {
        beep(false);
        setFeedback({ kind: "err", text: <>Not saved: fill in {gap.join(" and ")} first, then scan again.</>, details: true });
        return;
      }
      if (await post([{ product: p, qty: units }])) setFeedback({ kind: "ok", text: <>Saved {units} × <ProductName p={p} /> ({p.code}){box}</> });
      return;
    }
    const { index, qty } = addScan(dir, p, units);
    setFlash({ i: index, n: Date.now() });
    const have = stockOf(p);
    if (dir === "OUT" && qty > have) {
      beep(false);
      setFeedback({ kind: "warn", text: have > 0 ? <>Only {have} of {p.code} {mode === "reserve" ? "free to reserve" : "in stock"}, you've scanned {qty}.</> : <>{p.code} {mode === "reserve" ? "has none free to reserve" : "is out of stock"}.</> });
    } else {
      beep(true);
      setFeedback({ kind: "ok", text: <>Added {units > 1 ? `${units} × ` : ""}<ProductName p={p} /> ({p.code}){box}{qty > units ? <> · now ×{qty}</> : null}</> });
    }
  }

  async function confirm(early = false) {
    // Read the list fresh: scans queued before this confirm have been added by now.
    const current = useMovementStore.getState().drafts[dir].lines;
    const gap = gaps(useMovementStore.getState().drafts[dir]);
    if (current.length && gap.length) {
      beep(false);
      setFeedback({ kind: "err", text: <>Fill in {gap.join(" and ")} before confirming.</>, details: true });
      return;
    }
    const invalid =
      !current.length || !reason || current.some((l) => !l.qty || l.qty < 1) ||
      (dir === "OUT" && !early && current.some((l) => l.qty > available(l)));
    if (invalid) {
      if (current.length) beep(false);
      return;
    }
    // Save what's in the list now; anything scanned meanwhile stays in the list.
    const snapshot = current.map((l) => ({ product: l.product, qty: l.qty }));
    if (await post(snapshot, early)) clearSaved(snapshot);
  }

  /** Take what was saved off the list; anything scanned meanwhile stays. */
  function clearSaved(snapshot: Line[]) {
      set((d) => ({
        lines: d.lines
          .map((l) => {
            const s = snapshot.find((x) => x.product.id === l.product.id);
            return s ? { ...l, qty: l.qty - s.qty } : l;
          })
          .filter((l) => l.qty > 0),
        values: {},
        expanded: false,
        mode: "out",
        handover: undefined,
      }));
      setFeedback(null);
  }

  const enqueue = (fn: () => Promise<unknown>) => {
    queue.current = queue.current.then(() => fn()).catch((e) => failed(e));
  };

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); enqueue(confirm); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const setQty = (i: number, q: number) => set((d) => ({ lines: d.lines.map((l, j) => (j === i ? { ...l, qty: q } : l)) }));
  const remove = (i: number) => { set((d) => ({ lines: d.lines.filter((_, j) => j !== i) })); focusScan(); };


  const tone = dir === "IN" ? "in" : "out";
  const Icon = copy.icon;
  const fieldsShown = !!rc;
  const summaryRef = React.useRef<HTMLHeadingElement>(null);
  const total = units ? `${mode === "reserve" ? "" : sign > 0 ? "+" : "−"}${units}` : "0";
  const confirmLabel = saving ? "Saving…" : mode === "reserve" ? "Reserve" : mode === "handover" ? "Confirm hand over" : `Confirm ${copy.word}`;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Stock operations" }, { label: <span className={cn("inline-flex items-center gap-1.5", dir === "IN" ? "text-in" : "text-out")}><Icon className="size-4" />{copy.word}</span> }]}
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to={copy.other.to}>
              {dir === "IN" ? <ArrowUpFromLine className="text-out" /> : <ArrowDownToLine className="text-in" />}
              Switch to {copy.other.label}
              {otherCount > 0 && <Badge tone="amber" className="ml-0.5">{otherCount} waiting</Badge>}
            </Link>
          </Button>
        }
      />
      <PageBody
        className={cn(lines.length > 0 && "max-lg:pb-28")}
        data-scan data-keep={lines.length ? "" : undefined}
        onMouseDown={(e) => {
          const t = e.target as HTMLElement;
          if (!t.closest("input, textarea, select, button, a, label, [role=radiogroup], [role=dialog], [data-radix-popper-content-wrapper]")) focusScan();
        }}
      >
        {/* Reason and details */}
        <Card className="flex flex-col gap-3 px-4 py-3.5">
          {dir === "OUT" && (
            <Segmented
              className="self-start"
              value={mode}
              onChange={(m) => {
                set((d) => ({ mode: m as Draft["mode"], handover: undefined, values: mode === "handover" ? {} : d.values }));
                setFeedback(null);
                focusScan();
              }}
              options={[
                { value: "out", label: <><ArrowUpFromLine />Stock out now</>, tone: "out" },
                { value: "reserve", label: <><BookmarkPlus />Reserve for customer</> },
                { value: "handover", label: <><BookmarkCheck />Hand over reserved stock</> },
              ]}
            />
          )}
          {mode === "reserve" && <p className="text-[13px] text-slate-600">Scan what the customer wants. The stock is held for them; it goes out only when you scan it again with “Hand over reserved stock”.</p>}
          {mode === "handover" && !draft.handover && (
            open.isPending ? <Loading /> : open.isError ? <Callout tone="error">{open.error.message}</Callout>
              : <ChooseReservation rows={open.data} onPick={(r) => { set(() => ({ handover: r.no, values: { party: r.customer } })); focusScan(); }} />
          )}
          {mode === "handover" && draft.handover && open.data && (
            <div className="rounded-md border border-slate-200">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[13px]">
                <span>Scan the products <b>{held[0]?.customer ?? "the customer"}</b> is taking{held[0] && <> · Sales executive {held[0].executive} · until {fmtDate(held[0].reserved_until)}</>}</span>
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => set(() => ({ handover: undefined, values: {} }))}>Choose another</Button>
              </div>
              {held.length === 0 ? <p className="px-3 py-2 text-[13px] text-out">This reservation is already collected or cancelled. Choose another.</p> : (
                <ul className="divide-y divide-slate-100">
                  {held.map((r) => {
                    const got = lines.find((l) => l.product.id === r.product_id)?.qty ?? 0;
                    return (
                      <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-1.5 text-[13px]">
                        <Code className="w-32">{r.code}</Code>
                        <ProductName p={r} className="min-w-0 flex-1" />
                        {r.short > 0 && <ReservationState r={r} />}
                        <span className={cn("inline-flex items-center gap-1 font-medium tabular", got >= r.remaining ? "text-in" : got ? "text-amber-700" : "text-slate-500")}>
                          {got >= r.remaining && <Check className="size-4" />}{got} of {r.remaining} scanned
                          {got > 0 && got < r.remaining && <> · {r.remaining - got} stay reserved</>}
                          {got > r.remaining && <> · {got - r.remaining} extra</>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
          {!(mode === "handover" && !draft.handover) && <>
          <div className={cn("flex flex-wrap items-center gap-3", mode === "reserve" && "hidden")}>
            {mode === "out" && <span className="text-[12px] font-medium text-slate-600">Reason</span>}
            {mode !== "out" ? null : reasons.length ? (
              <Segmented
                value={reason}
                onChange={(r) => { set(() => ({ reason: r })); focusScan(); }}
                options={reasons.map((r) => ({ value: r, label: r, tone }))}
              />
            ) : (
              <span className="text-[13px] text-slate-500">{config.isError ? "Couldn't load reasons." : "Loading…"}</span>
            )}
            {mode !== "reserve" && <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 max-md:min-h-10 text-[12.5px] text-slate-600 hover:bg-slate-100"
              aria-expanded={showMore}
            >
              <CalendarDays className="size-3.5" />
              {fmtDate(date)}{date !== today && <Badge tone="amber">not today</Badge>} · {branch}
              <ChevronDown className={cn("size-3.5 transition-transform", showMore && "rotate-180")} />
            </button>}
          </div>
          {rc?.note && <Callout tone="warn">{rc.note}</Callout>}
          {(() => {
            if (dir !== "IN") return null;
            const firstSince = lines.map((l) => owedMap.get(l.product.id)?.since).filter(Boolean).sort()[0];
            if (!firstSince || firstSince === date) return null;
            return (
              <Callout tone="warn" action={<Button size="sm" variant="outline" onClick={() => { set(() => ({ date: firstSince })); focusScan(); }}>Use {fmtDate(firstSince)}</Button>}>
                Some of these were sold on {fmtDate(firstSince)} before their stock was entered. If the stock arrived that day, date this Stock In {fmtDate(firstSince)} so the ledger reads in the right order.
              </Callout>
            );
          })()}
          {(fieldsShown || showMore) && (
            <div className="flex flex-wrap items-end gap-3">
              {fieldsShown &&
                rc!.fields.map((f) => (
                  <Field key={f.key} label={<>{f.label} <span className="text-out" aria-hidden>*</span></>} className={f.key === "remarks" ? "w-[420px]" : f.key === "party" ? "w-[300px]" : "w-[200px]"}>
                    {f.key === "party" || f.key === "executive" ? (
                      <PartyInput
                        value={value(f.key)}
                        onChange={(v) => setValue(f.key, v)}
                        kind={f.key === "executive" ? "executive" : rc!.suggest}
                        what={f.label.toLowerCase()}
                        placeholder={f.placeholder ?? "Required"}
                        invalid={lines.length > 0 && !value(f.key).trim()}
                        onDone={focusScan}
                      />
                    ) : (
                    <Input
                      value={value(f.key)}
                      placeholder={f.placeholder ?? "Required"}
                      required
                      aria-required
                      aria-invalid={lines.length > 0 && !value(f.key).trim()}
                      className={lines.length > 0 && !value(f.key).trim() ? "border-amber-400 bg-amber-50/40" : undefined}
                      onChange={(e) => setValue(f.key, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                    />
                    )}
                  </Field>
                ))}
              {mode === "reserve" && (
                <Field label="Reserved until" className="w-[200px]">
                  <Input type="date" min={today} value={until} onChange={(e) => setValue("until", e.target.value)} />
                </Field>
              )}
              {/* Reasons that don't already require a remark: an optional one. */}
              {fieldsShown && !rc!.fields.some((f) => f.key === "remarks") && (
                <Field label="Remarks" className="w-[300px]">
                  <Input
                    value={value("remarks")}
                    placeholder="Optional"
                    onChange={(e) => setValue("remarks", e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                  />
                </Field>
              )}
              {showMore && mode !== "reserve" && (
                <>
                  <Field label="Date" className="w-[160px] max-sm:basis-[calc(50%-6px)]">
                    <Input type="date" value={date} max={today} onChange={(e) => set(() => ({ date: e.target.value }))} />
                  </Field>
                </>
              )}
            </div>
          )}
          </>}
        </Card>

        {/* Scanner */}
        <Card className="flex flex-col gap-2 px-3.5 py-3">
          <div
            className={cn(
              "flex h-12 items-center gap-3 rounded-lg border-2 bg-white px-3.5 transition-shadow",
              dir === "IN" ? "border-in/60 focus-within:border-in focus-within:shadow-[0_0_0_3px_#dcfce7]" : "border-out/60 focus-within:border-out focus-within:shadow-[0_0_0_3px_#fee2e2]",
            )}
          >
            <ScanBarcode className={cn("size-5.5 shrink-0", dir === "IN" ? "text-in" : "text-out")} />
            <input
              ref={scanRef}
              autoFocus={!isTouch()}
              aria-label="Scan a barcode, or search by product name or code"
              placeholder="Scan a barcode, or type a product name or code to search"
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] placeholder:text-slate-400"
              spellCheck={false}
              autoComplete="off"
              role="combobox"
              aria-expanded={hitsOpen}
              aria-controls="scan-hits"
              value={q}
              onChange={(e) => { qr.typed(q); setQ(e.target.value); }}
              onBlur={() => setTimeout(() => setHitsOpen(false), 150)}
              onFocus={() => hits.length && q.trim() && setHitsOpen(true)}
              onKeyDown={async (e) => {
                if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hitsOpen && hits.length) {
                  e.preventDefault();
                  setPicking(true);
                  setHitSel((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
                  return;
                }
                if (e.key === "Escape") { clearSearch(); return; }
                if (e.key !== "Enter") return;
                e.preventDefault();
                const code = q.trim();
                if (!code) return;
                if (isLabel(code)) return readLabel(code);
                if (hitsOpen && picking && hits[hitSel]) return pickHit(hits[hitSel]);
                if (hitsOpen && hits.length) {
                  // Typed by hand while the list is showing: an exact code or
                  // barcode is added; otherwise choose from the list.
                  const exact = await api.lookup(code).catch(() => null);
                  if (exact) { clearSearch(); enqueue(() => add(exact)); return; }
                  setPicking(true);
                  setFeedback({ kind: "warn", text: <>No product has the exact code <Code>{code}</Code>. Choose one from the list (↑ ↓ then Enter, or click).</> });
                  return;
                }
                clearSearch();
                setChoices(null);
                enqueue(() => scan(code));
              }}
            />
            <span className="hidden shrink-0 items-center gap-1.5 text-[12px] text-slate-500 sm:inline-flex">
              <span className={cn("size-1.5 rounded-full", saving ? "bg-amber-500" : dir === "IN" ? "bg-in" : "bg-out")} />
              {saving ? "Saving…" : autoSave ? "Each scan saves at once" : "Ready to scan"}
            </span>
          </div>
          {hitsOpen && q.trim().length >= 2 && !isLabel(q) && (
            <div className="relative">
              <ul id="scan-hits" role="listbox" aria-label="Matching products" className="absolute inset-x-0 top-0 z-30 max-h-80 overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg">
                {hits.length === 0 && <li className="px-2.5 py-2 text-[13px] text-slate-500">No product matches “{q.trim()}”</li>}
                {hits.map((p, i) => {
                  const have = stockOf(p);
                  const listed = lines.find((l) => l.product.id === p.id);
                  return (
                    <li
                      key={p.id}
                      role="option"
                      aria-selected={i === hitSel}
                      onMouseDown={(e) => { e.preventDefault(); pickHit(p); }}
                      onMouseMove={() => { if (hitSel !== i || !picking) { setHitSel(i); setPicking(true); } }}
                      className={cn("flex cursor-pointer items-center gap-3 rounded px-2.5 py-1.5 max-md:flex-wrap max-md:gap-y-0.5 max-md:py-2.5", i === hitSel && "bg-slate-100")}
                    >
                      <Code className="w-36 shrink-0 truncate max-md:w-auto">{p.code}</Code>
                      <ProductName p={p} className="min-w-0 flex-1 truncate text-[13px] max-md:order-first max-md:basis-full max-md:whitespace-normal" />
                      <span className="shrink-0 text-[12px] text-slate-500">{p.brand}</span>
                      {listed && <Badge tone="blue">on list ×{listed.qty}</Badge>}
                      <span className={cn("w-24 shrink-0 text-right max-md:ml-auto max-md:w-auto text-[12px] font-medium tabular", have > 0 ? "text-in" : "text-slate-400")}>
                        {have > 0 ? `${have} ${mode === "reserve" ? "free" : "in stock"}` : mode === "reserve" ? "None free" : "Out of stock"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <div className="flex min-h-6 flex-wrap items-center gap-2 text-[13px]">
            {feedback && (
              <span role="status" className={cn("inline-flex items-center gap-1.5 font-medium", feedback.kind === "ok" ? "text-in" : feedback.kind === "warn" ? "text-amber-700" : "text-out")}>
                {feedback.kind === "ok" ? <Check className="size-4" /> : <AlertTriangle className="size-4" />}
                <span>{feedback.text}</span>
              </span>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="ml-auto text-slate-500"><Settings2 />Advanced<ChevronDown /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-80 p-3" onCloseAutoFocus={(e) => { e.preventDefault(); focusScan(); }}>
                <label className="flex cursor-pointer items-start gap-2.5">
                  <Checkbox checked={autoSave} onCheckedChange={(v) => setAutoSave(v === true)} className="mt-0.5" />
                  <span>
                    <span className="block text-[13px] font-medium">Save each scan immediately</span>
                    <span className="block text-[12px] text-slate-500">Every scan is saved at once with quantity 1, without pressing Confirm. Applies to Stock In and Stock Out.</span>
                  </span>
                </label>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </Card>

        {choices && <QrChoices items={choices} onPick={choose} onClose={() => { setChoices(null); focusScan(); }} />}

        {result && (
          <Callout tone={result.ok ? "success" : "error"} title={result.title}
            action={<Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => setResult(null)}><X /></Button>}>
            <ul className="list-disc pl-4">{result.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          </Callout>
        )}

        <div className="flex flex-wrap items-start gap-4">
          {/* Scanned products */}
          <Card className="min-w-0 flex-[999_1_560px] max-md:basis-full overflow-hidden">
            <CardHeader
              title="Scanned products"
              actions={lines.length > 0 && (
                <div className="flex items-center gap-3 max-sm:flex-wrap">
                  <span className="text-[12.5px] text-slate-500">{lines.length} product{lines.length === 1 ? "" : "s"} · {units} unit{units === 1 ? "" : "s"}</span>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
                    <ScanInput
                      value={listQ}
                      onText={setListQ}
                      onKeyDown={(e) => { if (e.key === "Escape") { setListQ(""); focusScan(); } }}
                      placeholder="Search this list"
                      aria-label="Search the scanned products"
                      className="h-7.5 w-52 pl-7 pr-7"
                      spellCheck={false}
                      autoComplete="off"
                    />
                    {listQ && (
                      <button type="button" aria-label="Clear the list search" className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => { setListQ(""); focusScan(); }}>
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            />
            {lines.length > 0 && listQ.trim() && (() => {
              const n = lines.filter((l) => inList(l, listQ)).length;
              return (
                <div className={cn("border-b px-4 py-2 text-[13px] font-medium", n ? "border-in-line bg-in-soft text-in" : "border-amber-200 bg-amber-50 text-amber-800")} role="status">
                  {n ? <>Yes, on the list: {n} matching product{n === 1 ? "" : "s"} shown below.</> : <>Not on the list. No scanned product matches “{listQ.trim()}”.</>}
                </div>
              );
            })()}
            {lines.length === 0 ? (
              <EmptyState icon={ScanBarcode} title="Nothing scanned yet">
                Scan a barcode or QR code to start. Scanning the same product again adds 1 to its quantity. A box barcode like 2P… adds the 2 in the box.
              </EmptyState>
            ) : (
              <Table stack>
                <THead>
                  <tr>
                    <TH className="w-36">Product code</TH>
                    <TH>Product description</TH>
                    <TH align="right" className="w-24">{mode === "reserve" ? "Free" : dir === "OUT" ? "Stock / reserved" : "Available"}</TH>
                    <TH align="center" className="w-36">Quantity</TH>
                    <TH align="right" className="w-16">After</TH>
                    <TH className="w-12"><span className="sr-only">Remove</span></TH>
                  </tr>
                </THead>
                <TBody>
                  {lines.map((l, i) => {
                    if (listQ.trim() && !inList(l, listQ)) return null;
                    const have = available(l);
                    const after = have + sign * (l.qty || 0);
                    const over = dir === "OUT" && l.qty > have;
                    return (
                      <TR key={l.product.id} className={cn(flash?.i === i && "row-flash")} data-flash={flash?.i === i ? flash.n : undefined}>
                        <TD cell="plain"><Code>{l.product.code}</Code></TD>
                        <TD cell="title">
                          <ProductName p={l.product} className="font-medium" />
                          {over && mode === "reserve" && <div className="mt-0.5 text-[12px] text-out">{have > 0 ? `Only ${have} free to reserve.` : "None free to reserve."} {now(l.product).balance} in stock, {now(l.product).reserved} already reserved.</div>}
                          {over && mode !== "reserve" && <div className="mt-0.5 text-[12px] text-out">{have > 0 ? `Only ${have} in stock.` : "Not in stock in the register."} Lower the quantity, or use “Sell anyway” if the stock has arrived but isn't entered yet.</div>}
                          {dir === "IN" && have < 0 && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-2 py-1.5 text-[12px] text-amber-900">
                              <span><b>{-have}</b> already sold before this stock was entered{owedMap.get(l.product.id)?.since ? ` (on ${fmtDate(owedMap.get(l.product.id)!.since)})` : ""}. Enter everything that arrived, or count the shelf:</span>
                              <span className="inline-flex items-center gap-1.5">
                                On shelf now
                                <input
                                  type="number"
                                  min={0}
                                  aria-label={`On shelf now for ${l.product.code}`}
                                  value={shelf[l.product.id] ?? ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setShelf((m) => ({ ...m, [l.product.id]: v }));
                                    const n = parseInt(v, 10);
                                    if (!isNaN(n) && n >= 0) setQty(i, n - have);
                                  }}
                                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                                  className="h-6.5 w-14 rounded border border-amber-300 bg-white text-center font-semibold tabular"
                                />
                                {shelf[l.product.id] && !isNaN(parseInt(shelf[l.product.id], 10)) && (
                                  <span>→ received = {parseInt(shelf[l.product.id], 10)} + {-have} = <b>{parseInt(shelf[l.product.id], 10) - have}</b></span>
                                )}
                              </span>
                            </div>
                          )}
                        </TD>
                        <TD align="right" label={mode === "reserve" ? "Free" : dir === "OUT" ? "Stock / reserved" : "Available"} className="text-slate-600">{dir === "OUT" && mode !== "reserve" ? <StockWithReserved p={now(l.product)} /> : have}</TD>
                        <TD align="center" label="Quantity">
                          <div className={cn("inline-flex h-8 items-stretch align-middle max-md:h-[42px] overflow-hidden rounded-md border bg-white", over || !l.qty ? "border-out" : "border-slate-200")}>
                            <button type="button" aria-label="One less" className="grid w-8 max-md:w-11 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setQty(i, Math.max(1, l.qty - 1))}><Minus className="size-3.5" /></button>
                            <input
                              type="number"
                              min={1}
                              aria-label={`Quantity of ${l.product.code}`}
                              value={l.qty || ""}
                              onChange={(e) => setQty(i, Math.max(0, parseInt(e.target.value, 10) || 0))}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                              className="w-12 border-x border-slate-200 text-center text-[13px] font-semibold tabular focus:bg-blue-50"
                            />
                            <button type="button" aria-label="One more" className="grid w-8 max-md:w-11 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setQty(i, l.qty + 1)}><Plus className="size-3.5" /></button>
                          </div>
                        </TD>
                        <TD align="right" label="After" className={cn("font-semibold", after < 0 && "text-out")}>{after}</TD>
                        <TD align="center" cell="corner">
                          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.product.code}`} onClick={() => remove(i)}><X /></Button>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </Card>

          {/* Summary */}
          <Card className="flex w-[300px] lg:sticky lg:top-[68px] flex-[1_1_260px] flex-col gap-2.5 p-4">
            <h2 ref={summaryRef} className="scroll-mt-16 text-[14px] font-semibold">Summary</h2>
            <Row k="Reason" v={reason || "—"} />
            {rc?.fields.some((f) => f.key === "party") && <Row k={rc.fields.find((f) => f.key === "party")!.label} v={value("party") || "—"} />}
            {mode === "reserve" && <><Row k="Sales executive" v={value("executive") || "—"} /><Row k="Reserved until" v={fmtDate(until)} /></>}
            <Row k="Products" v={String(lines.length)} />
            <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-3">
              <span className="text-[13px] text-slate-500">Total quantity</span>
              <span className={cn("text-[26px] font-semibold tabular", dir === "IN" ? "text-in" : "text-out")}>{total}</span>
            </div>
            {overStock.length > 0 && (
              <>
                <Callout tone="error">{overStock.length} item{overStock.length > 1 ? "s ask" : " asks"} for more than {mode === "reserve" ? "is free. Lower the quantity" : "the register shows in stock"}.</Callout>
                {mode !== "reserve" && <div className="flex flex-col gap-1.5">
                  <Button size="lg" className="h-11 w-full bg-amber-600 text-white shadow-xs hover:bg-amber-700 disabled:bg-slate-300 disabled:text-slate-600" disabled={saving || badQty || !reason || missing.length > 0} onClick={() => setEarlyAsk(true)}>
                    <AlertTriangle className="size-4.5" />{saving ? "Saving…" : `Sell anyway${units ? ` (${units})` : ""}`}
                  </Button>
                  <p className="text-center text-[12px] leading-snug text-slate-600">Use this only if the stock has arrived but isn't entered yet. Otherwise lower the quantity.</p>
                </div>}
              </>
            )}
            {badQty && <Callout tone="error">Every quantity must be at least 1.</Callout>}
            {lines.length > 0 && missing.length > 0 && <Callout tone="warn">Fill in {missing.join(" and ")} to confirm.</Callout>}
            {overStock.length === 0 && (
              <Button variant={tone} size="lg" className="h-11 w-full max-lg:hidden" disabled={blocked} onClick={() => enqueue(confirm)}>
                <Check className="size-4.5" />{confirmLabel}{!saving && units ? ` (${units})` : ""}
              </Button>
            )}
            {lines.length > 0 && (
              <Button variant="ghost" size="sm" className="self-center text-slate-500" onClick={() => setClearAsk(true)}>
                Clear list
              </Button>
            )}
            <ConfirmDialog
              open={earlyAsk}
              onOpenChange={(v) => { setEarlyAsk(v); if (!v) focusScan(); }}
              title="Sell before the stock is entered?"
              confirmLabel={`Sell ${units} now`}
              onConfirm={() => { setEarlyAsk(false); enqueue(() => confirm(true)); }}
            >
              <p>Use this only when the goods are here but haven't been entered with Stock In yet.</p>
              <ul className="my-2 list-disc pl-5">
                {overStock.map((l) => (
                  <li key={l.product.id}><b>{l.product.code}</b>: selling {l.qty}, register shows {Math.max(available(l), 0)}, so <b>{l.qty - Math.max(available(l), 0)}</b> will be waiting for stock in.</li>
                ))}
              </ul>
              <p>The sale is saved now and marked “Sold before stock was entered”. The products appear under <b>Waiting for stock in</b> on the Overview until their Stock In is entered.</p>
            </ConfirmDialog>
            <ConfirmDialog
              open={!!conflict}
              onOpenChange={(v) => { if (!v) { setConflict(null); focusScan(); } }}
              title="This stock is reserved. Use it anyway?"
              confirmLabel="Use reserved stock"
              onConfirm={() => {
                const c = conflict!;
                setConflict(null);
                enqueue(async () => { if (await post(c.items, c.early, true) && !autoSave) clearSaved(c.items); });
              }}
            >
              {conflict?.held.map((h) => (
                <div key={h.product_id} className="mb-2">
                  <b>{h.code}</b>: taking {h.qty}, but only {Math.max(h.free, 0)} of {h.balance} {Math.max(h.free, 0) === 1 ? "is" : "are"} free. Reserved for:
                  <ul className="list-disc pl-5">
                    {h.held_for.map((r) => <li key={r.no}><b>{r.customer}</b>, {r.remaining} until {fmtDate(r.reserved_until)} (sales executive {r.executive})</li>)}
                  </ul>
                </div>
              ))}
              <p>Their reservation stays as it is and shows “Short” until new stock arrives. Nothing has been saved yet.</p>
            </ConfirmDialog>
            <ConfirmDialog
              open={clearAsk}
              onOpenChange={(v) => { setClearAsk(v); if (!v) focusScan(); }}
              title="Clear the scanned list?"
              confirmLabel="Clear list"
              tone="danger"
              onConfirm={() => { set(() => ({ lines: [] })); setClearAsk(false); focusScan(); }}
            >
              The {lines.length} scanned product{lines.length === 1 ? "" : "s"} will be removed from this list. Nothing has been saved, so stock does not change.
            </ConfirmDialog>
            <p className="flex items-center justify-center gap-1.5 text-center text-[12px] text-slate-500">
              <Info className="size-3.5 shrink-0" />{mode === "reserve" ? "Reserving holds stock; the total doesn't change" : "Stock changes only when you confirm"}
            </p>
            {overStock.length === 0 && <p className="-mt-1.5 max-lg:hidden text-center text-[12px] text-slate-500">Shortcut: <Kbd>F2</Kbd></p>}
          </Card>
        </div>
      </PageBody>
      {/* Where the summary is below the list, the total and the button stay in sight. */}
      {lines.length > 0 && (
        <div className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-slate-200 bg-white px-4 py-2.5 shadow-[0_-4px_12px_rgb(15_23_42/0.08)] lg:hidden" role="region" aria-label="Confirm">
          <div className="min-w-0 flex-1 leading-tight">
            <div className={cn("text-[20px] font-semibold tabular", dir === "IN" ? "text-in" : "text-out")}>{total}</div>
            <div className={cn("text-[12px]", blocked && !saving ? "text-amber-800" : "text-slate-600")}>
              {overStock.length > 0 ? `${overStock.length} not enough in stock` : badQty ? "A quantity is missing" : !reason ? "Choose a reason" : missing.length ? `Fill in ${missing.join(" and ")}` : `${lines.length} product${lines.length === 1 ? "" : "s"}`}
            </div>
          </div>
          {overStock.length > 0
            ? <Button variant="outline" size="lg" className="h-11" onClick={() => summaryRef.current?.scrollIntoView({ block: "start" })}>See options</Button>
            : <Button variant={tone} size="lg" className="h-11" disabled={blocked} onClick={() => enqueue(confirm)}><Check className="size-4.5" />{confirmLabel}</Button>}
        </div>
      )}
      <UnknownBarcodeDialog
        code={unknown}
        onDone={(p) => { setUnknown(null); unknownResolve.current(p); focusScan(); }}
      />
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3 text-[13px]">
      <span className="shrink-0 text-slate-500">{k}</span>
      <span className="truncate text-right font-medium" title={v}>{v}</span>
    </div>
  );
}

/** The open reservations, one row per customer visit, to choose which one is being collected. */
function ChooseReservation({ rows, onPick }: { rows: Reservation[]; onPick: (r: Reservation) => void }) {
  const [q, setQ] = React.useState("");
  const groups = [...new Map(rows.map((r) => [r.no, rows.filter((x) => x.no === r.no)])).values()];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = groups.filter((g) => {
    const hay = g.map((r) => `${r.customer} ${r.executive} ${r.code} ${r.description}`).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  if (!rows.length) return <p className="text-[13px] text-slate-600">Nothing is reserved in this branch.</p>;
  return (
    <div className="flex flex-col gap-2">
      <ScanInput autoFocus value={q} onText={setQ} placeholder="Which customer has come? Search name, sales executive or product" aria-label="Search reservations" />
      <ul className="max-h-72 divide-y divide-slate-100 overflow-auto rounded-md border border-slate-200">
        {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-slate-500">No reservation matches “{q}”</li>}
        {shown.map((g) => (
          <li key={g[0].no} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[13px]">
            <span className="min-w-0 flex-1">
              <b>{g[0].customer}</b> <span className="text-slate-500">· {g[0].executive} · until {fmtDate(g[0].reserved_until)}</span>
              <span className="block text-slate-600">{g.map((r) => `${r.remaining} × ${r.description || r.code} (${r.code})`).join(", ")}</span>
            </span>
            <Button size="sm" variant="outline" onClick={() => onPick(g[0])}>Choose</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
