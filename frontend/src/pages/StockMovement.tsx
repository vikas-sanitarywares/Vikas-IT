import * as React from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, CalendarDays, Check, ChevronDown, Minus, Plus, ScanBarcode, Settings2, X, Info } from "lucide-react";
import { toast } from "sonner";
import { PageBody, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Badge, Callout, Card, CardHeader, Checkbox, Code, EmptyState, Field, Input, Kbd, Segmented } from "@/components/ui/primitives";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, UnknownBarcodeDialog } from "@/components/products";
import { api, type Direction, type Product } from "@/lib/api";
import { REASON_FIELDS, useMovementStore, type Draft, type FieldKey, type Line } from "@/lib/movement";
import { useConfig, useProducts, useRefreshStock } from "@/lib/queries";
import { beep, cn, fmtDate } from "@/lib/utils";

type Feedback = { kind: "ok" | "warn" | "err"; text: React.ReactNode } | null;
type Result = { ok: boolean; title: string; lines: string[] } | null;

const COPY = {
  IN: { word: "Stock In", verb: "in", party: "Supplier", icon: ArrowDownToLine, other: { to: "/stock-out", label: "Stock Out", dir: "OUT" as Direction } },
  OUT: { word: "Stock Out", verb: "out", party: "Customer", icon: ArrowUpFromLine, other: { to: "/stock-in", label: "Stock In", dir: "IN" as Direction } },
};

export default function StockMovement({ direction }: { direction: Direction }) {
  const dir = direction;
  const copy = COPY[dir];
  const config = useConfig();
  const products = useProducts();
  const refresh = useRefreshStock();
  const draft = useMovementStore((s) => s.drafts[dir]);
  const otherCount = useMovementStore((s) => s.drafts[copy.other.dir].lines.length);
  const update = useMovementStore((s) => s.update);
  const addScan = useMovementStore((s) => s.addScan);
  const autoSave = useMovementStore((s) => s.autoSave);
  const setAutoSave = useMovementStore((s) => s.setAutoSave);

  const reasons = config.data?.reasons?.[dir] ?? [];
  const reason = draft.reason && reasons.includes(draft.reason) ? draft.reason : reasons[0] ?? "";
  const rc = REASON_FIELDS[reason];
  const today = config.data?.today ?? "";
  const date = draft.date || today;
  const branch = draft.branch || config.data?.branch || "";

  const scanRef = React.useRef<HTMLInputElement>(null);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const [feedback, setFeedback] = React.useState<Feedback>(null);
  const [result, setResult] = React.useState<Result>(null);
  const [saving, setSaving] = React.useState(false);
  const [flash, setFlash] = React.useState<{ i: number; n: number } | null>(null);
  const [unknown, setUnknown] = React.useState<string | null>(null);
  const unknownResolve = React.useRef<(p: Product | null) => void>(() => {});
  const [showMore, setShowMore] = React.useState(false);
  const [parties, setParties] = React.useState<string[]>([]);
  const [clearAsk, setClearAsk] = React.useState(false);

  const focusScan = React.useCallback(() => setTimeout(() => scanRef.current?.focus(), 0), []);
  React.useEffect(() => { focusScan(); setFeedback(null); setResult(null); }, [dir, focusScan]);

  // Latest stock for each product, so a list kept from earlier shows today's numbers.
  const live = React.useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.balance])), [products.data]);
  const available = (l: Line) => live.get(l.product.id) ?? l.product.balance;
  const sign = dir === "OUT" ? -1 : 1;
  const lines = draft.lines;
  const units = lines.reduce((s, l) => s + (l.qty || 0), 0);
  const badQty = lines.some((l) => !l.qty || l.qty < 1);
  const overStock = dir === "OUT" ? lines.filter((l) => l.qty > available(l)) : [];
  const blocked = !lines.length || badQty || overStock.length > 0 || !reason || saving;

  const set = (fn: (d: Draft) => Partial<Draft>) => update(dir, fn);
  const value = (k: FieldKey) => draft.values[k] ?? "";
  const setValue = (k: FieldKey, v: string) => set((d) => ({ values: { ...d.values, [k]: v } }));

  const details = () => ({
    reason,
    party: (rc?.fields.some((f) => f.key === "party") ? value("party") : "").trim(),
    voucher_no: (rc?.fields.some((f) => f.key === "voucher") ? value("voucher") : "").trim(),
    remarks: (rc?.fields.some((f) => f.key === "remarks") ? value("remarks") : "").trim(),
    date,
    branch,
  });

  const askUnknown = (code: string) =>
    new Promise<Product | null>((resolve) => { unknownResolve.current = resolve; setUnknown(code); });

  async function post(items: { product: Product; qty: number }[]) {
    const d = details();
    setSaving(true);
    try {
      await api.saveMovement({ type: dir, ...d, items: items.map((i) => ({ product_id: i.product.id, qty: i.qty })) });
      const total = items.reduce((s, i) => s + i.qty, 0);
      const title = `Saved ${total} unit${total === 1 ? "" : "s"} ${copy.verb} · ${d.reason}${d.party ? ` · ${d.party}` : ""}`;
      setResult({
        ok: true,
        title,
        lines: items.map((i) => {
          const now = (live.get(i.product.id) ?? i.product.balance) + sign * i.qty;
          return `${i.product.description || i.product.code} (${i.product.code}) now has ${now}`;
        }),
      });
      beep(true);
      await refresh();
      return true;
    } catch (e) {
      beep(false);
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
      }
    } catch (e) {
      beep(false);
      setFeedback({ kind: "err", text: e instanceof Error ? e.message : String(e) });
      return;
    } finally {
      focusScan();
    }
    if (autoSave) {
      if (await post([{ product: p, qty: 1 }])) setFeedback({ kind: "ok", text: <>Saved 1 × <ProductName p={p} /> ({p.code})</> });
      return;
    }
    const { index, qty } = addScan(dir, p);
    setFlash({ i: index, n: Date.now() });
    const have = live.get(p.id) ?? p.balance;
    if (dir === "OUT" && qty > have) {
      beep(false);
      setFeedback({ kind: "warn", text: have > 0 ? <>Only {have} of {p.code} in stock, you've scanned {qty}.</> : <>{p.code} is out of stock.</> });
    } else {
      beep(true);
      setFeedback({ kind: "ok", text: <>Added <ProductName p={p} /> ({p.code}){qty > 1 ? <> · now ×{qty}</> : null}</> });
    }
  }

  async function confirm() {
    // Read the list fresh: scans queued before this confirm have been added by now.
    const current = useMovementStore.getState().drafts[dir].lines;
    const invalid =
      !current.length || !reason || current.some((l) => !l.qty || l.qty < 1) ||
      (dir === "OUT" && current.some((l) => l.qty > available(l)));
    if (invalid) {
      if (current.length) beep(false);
      return;
    }
    // Save what's in the list now; anything scanned meanwhile stays in the list.
    const snapshot = current.map((l) => ({ product: l.product, qty: l.qty }));
    if (await post(snapshot)) {
      set((d) => ({
        lines: d.lines
          .map((l) => {
            const s = snapshot.find((x) => x.product.id === l.product.id);
            return s ? { ...l, qty: l.qty - s.qty } : l;
          })
          .filter((l) => l.qty > 0),
        values: {},
        expanded: false,
      }));
      setFeedback(null);
    }
  }

  const enqueue = (fn: () => Promise<unknown>) => {
    queue.current = queue.current.then(fn).catch((e) => toast.error(String(e)));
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

  const onPartyInput = async (v: string) => {
    setValue("party", v);
    try { setParties(await api.parties(v)); } catch { /* suggestions are optional */ }
  };

  const tone = dir === "IN" ? "in" : "out";
  const Icon = copy.icon;
  const fieldsShown = rc && (!rc.collapsed || draft.expanded);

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
        onMouseDown={(e) => {
          const t = e.target as HTMLElement;
          if (!t.closest("input, textarea, select, button, a, label, [role=radiogroup], [role=dialog], [data-radix-popper-content-wrapper]")) focusScan();
        }}
      >
        {/* Reason and details */}
        <Card className="flex flex-col gap-3 px-4 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[12px] font-medium text-slate-600">Reason</span>
            {reasons.length ? (
              <Segmented
                value={reason}
                onChange={(r) => { set(() => ({ reason: r })); focusScan(); }}
                options={reasons.map((r) => ({ value: r, label: r, tone }))}
              />
            ) : (
              <span className="text-[13px] text-slate-500">{config.isError ? "Couldn't load reasons." : "Loading…"}</span>
            )}
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-slate-600 hover:bg-slate-100"
              aria-expanded={showMore}
            >
              <CalendarDays className="size-3.5" />
              {fmtDate(date)}{date !== today && <Badge tone="amber">not today</Badge>} · {branch}
              <ChevronDown className={cn("size-3.5 transition-transform", showMore && "rotate-180")} />
            </button>
          </div>
          {rc?.note && <Callout tone="warn">{rc.note}</Callout>}
          {(fieldsShown || showMore || rc?.collapsed) && (
            <div className="flex flex-wrap items-end gap-3">
              {rc && rc.collapsed && !draft.expanded && (
                <button type="button" onClick={() => set(() => ({ expanded: true }))} className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 text-[13px] font-medium text-blue-700 hover:underline">
                  <Plus className="size-3.5" />{rc.collapsed} <span className="font-normal text-slate-500">(optional)</span>
                </button>
              )}
              {fieldsShown &&
                rc!.fields.map((f) => (
                  <Field key={f.key} label={f.label} className={f.key === "remarks" ? "w-[420px]" : f.key === "party" ? "w-[300px]" : "w-[200px]"}>
                    <Input
                      value={value(f.key)}
                      placeholder={f.placeholder ?? "Optional"}
                      list={f.key === "party" ? "party-suggestions" : undefined}
                      onChange={(e) => (f.key === "party" ? onPartyInput(e.target.value) : setValue(f.key, e.target.value))}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                    />
                  </Field>
                ))}
              {showMore && (
                <>
                  <Field label="Date" className="w-[160px]">
                    <Input type="date" value={date} max={today} onChange={(e) => set(() => ({ date: e.target.value }))} />
                  </Field>
                  <Field label="Branch" className="w-[160px]">
                    <Input value={branch} onChange={(e) => set(() => ({ branch: e.target.value }))} />
                  </Field>
                </>
              )}
              <datalist id="party-suggestions">{parties.map((p) => <option key={p} value={p} />)}</datalist>
            </div>
          )}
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
              autoFocus
              aria-label="Scan barcode or type product code"
              placeholder="Scan barcode or type product code and press Enter"
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] placeholder:text-slate-400"
              spellCheck={false}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const code = e.currentTarget.value.trim();
                e.currentTarget.value = "";
                if (code) enqueue(() => scan(code));
              }}
            />
            <span className="hidden shrink-0 items-center gap-1.5 text-[12px] text-slate-500 sm:inline-flex">
              <span className={cn("size-1.5 rounded-full", saving ? "bg-amber-500" : dir === "IN" ? "bg-in" : "bg-out")} />
              {saving ? "Saving…" : autoSave ? "Each scan saves at once" : "Ready to scan"}
            </span>
          </div>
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

        {result && (
          <Callout tone={result.ok ? "success" : "error"} title={result.title}
            action={<Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => setResult(null)}><X /></Button>}>
            <ul className="list-disc pl-4">{result.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          </Callout>
        )}

        <div className="flex flex-wrap items-start gap-4">
          {/* Scanned products */}
          <Card className="min-w-0 flex-[999_1_560px] overflow-hidden">
            <CardHeader
              title="Scanned products"
              actions={lines.length > 0 && <span className="text-[12.5px] text-slate-500">{lines.length} product{lines.length === 1 ? "" : "s"} · {units} unit{units === 1 ? "" : "s"}</span>}
            />
            {lines.length === 0 ? (
              <EmptyState icon={ScanBarcode} title="Nothing scanned yet">
                Scan a barcode to start. Scanning the same product again adds 1 to its quantity.
              </EmptyState>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className="w-36">Product code</TH>
                    <TH>Product description</TH>
                    <TH align="right" className="w-20">Available</TH>
                    <TH align="center" className="w-36">Quantity</TH>
                    <TH align="right" className="w-16">After</TH>
                    <TH className="w-12"><span className="sr-only">Remove</span></TH>
                  </tr>
                </THead>
                <TBody>
                  {lines.map((l, i) => {
                    const have = available(l);
                    const after = have + sign * (l.qty || 0);
                    const over = dir === "OUT" && l.qty > have;
                    return (
                      <TR key={l.product.id} className={cn(flash?.i === i && "row-flash")} data-flash={flash?.i === i ? flash.n : undefined}>
                        <TD><Code>{l.product.code}</Code></TD>
                        <TD>
                          <ProductName p={l.product} className="font-medium" />
                          {over && <div className="mt-0.5 text-[12px] text-out">{have > 0 ? `Only ${have} in stock. Lower the quantity or remove it.` : "Out of stock. Remove it, or record stock in first."}</div>}
                        </TD>
                        <TD align="right" className="text-slate-600">{have}</TD>
                        <TD align="center">
                          <div className={cn("inline-flex h-8 items-stretch overflow-hidden rounded-md border bg-white", over || !l.qty ? "border-out" : "border-slate-200")}>
                            <button type="button" aria-label="One less" className="grid w-8 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setQty(i, Math.max(1, l.qty - 1))}><Minus className="size-3.5" /></button>
                            <input
                              type="number"
                              min={1}
                              aria-label={`Quantity of ${l.product.code}`}
                              value={l.qty || ""}
                              onChange={(e) => setQty(i, Math.max(0, parseInt(e.target.value, 10) || 0))}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); focusScan(); } }}
                              className="w-12 border-x border-slate-200 text-center text-[13px] font-semibold tabular focus:bg-blue-50"
                            />
                            <button type="button" aria-label="One more" className="grid w-8 cursor-pointer place-items-center text-slate-600 hover:bg-slate-50" onClick={() => setQty(i, l.qty + 1)}><Plus className="size-3.5" /></button>
                          </div>
                        </TD>
                        <TD align="right" className={cn("font-semibold", after < 0 && "text-out")}>{after}</TD>
                        <TD align="center">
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
          <Card className="sticky top-[68px] flex w-[300px] flex-[1_1_260px] flex-col gap-2.5 p-4">
            <h2 className="text-[14px] font-semibold">Summary</h2>
            <Row k="Reason" v={reason || "—"} />
            {rc?.fields.some((f) => f.key === "party") && <Row k={rc.fields.find((f) => f.key === "party")!.label} v={value("party") || "—"} />}
            <Row k="Products" v={String(lines.length)} />
            <div className="mt-1 flex items-baseline justify-between border-t border-slate-200 pt-3">
              <span className="text-[13px] text-slate-500">Total quantity</span>
              <span className={cn("text-[26px] font-semibold tabular", dir === "IN" ? "text-in" : "text-out")}>{units ? `${sign > 0 ? "+" : "−"}${units}` : "0"}</span>
            </div>
            {overStock.length > 0 && (
              <Callout tone="error">{overStock.length} item{overStock.length > 1 ? "s ask" : " asks"} for more than is in stock. Fix {overStock.length > 1 ? "them" : "it"} to continue.</Callout>
            )}
            {badQty && <Callout tone="error">Every quantity must be at least 1.</Callout>}
            <Button variant={tone} size="lg" className="h-11 w-full" disabled={blocked} onClick={() => enqueue(confirm)}>
              <Check className="size-4.5" />{saving ? "Saving…" : `Confirm ${copy.word}${units ? ` (${units})` : ""}`}
            </Button>
            {lines.length > 0 && (
              <Button variant="ghost" size="sm" className="self-center text-slate-500" onClick={() => setClearAsk(true)}>
                Clear list
              </Button>
            )}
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
              <Info className="size-3.5 shrink-0" />Stock changes only when you confirm
            </p>
            <p className="-mt-1.5 text-center text-[12px] text-slate-500">Shortcut: <Kbd>F2</Kbd></p>
          </Card>
        </div>
      </PageBody>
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
