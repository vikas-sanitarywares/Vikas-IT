import * as React from "react";
import { ScanInput } from "@/components/ScanInput";
import { NavLink, Navigate, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Barcode, FileUp, History, KeyRound, MapPin, PackagePlus, Tag, Trash2, Users as UsersIcon, Warehouse } from "lucide-react";
import { done, failed } from "@/lib/notify";
import { PageBody, PageHeader } from "@/components/AppShell";
import { useAuth } from "@/components/AuthGate";
import { MyAccount, Users } from "./SettingsUsers";
import { Branches } from "./SettingsBranches";
import { Brands } from "./SettingsBrands";
import { ChooseBranch } from "@/components/ChooseBranch";
import { FilePick } from "@/components/FilePick";
import { ImportList } from "@/components/ImportList";
import { ProductImport } from "@/components/ProductImport";
import { Button } from "@/components/ui/button";
import { Callout, Card, CardHeader, Checkbox, Code, EmptyState, ErrorState, Field, Input, Loading } from "@/components/ui/primitives";
import { ConfirmDialog, Select } from "@/components/ui/overlays";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ProductName, ProductPicker } from "@/components/products";
import { api, ApiError, type Product } from "@/lib/api";
import { useConfig, useRefreshStock } from "@/lib/queries";
import { cn, fmtDate } from "@/lib/utils";

const SECTIONS = [
  // branch: the section changes one branch's stock, so a branch must be chosen.
  { id: "opening", label: "Opening stock", icon: Warehouse, el: OpeningStock, admin: true, branch: true },
  { id: "products", label: "Product import", icon: PackagePlus, el: ProductImport, admin: true },
  { id: "opening-import", label: "Opening stock import", icon: FileUp, el: OpeningImport, admin: true, branch: true },
  { id: "ledger-import", label: "Historical ledger import", icon: History, el: LedgerImport, admin: true, branch: true },
  { id: "barcodes", label: "Barcode mapping", icon: Barcode, el: BarcodeMapping, admin: true },
  { id: "users", label: "Users", icon: UsersIcon, el: Users, admin: true },
  { id: "branches", label: "Branches", icon: MapPin, el: Branches, admin: true },
  { id: "brands", label: "Brands", icon: Tag, el: Brands, admin: true },
  { id: "account", label: "My account", icon: KeyRound, el: MyAccount, admin: false },
];

export default function SettingsPage() {
  const navigate = useNavigate();
  const { section } = useParams();
  const { isAdmin, isAccounts, branch } = useAuth();
  const allowed = SECTIONS.filter((x) => isAdmin || !x.admin);
  const s = allowed.find((x) => x.id === section);
  if (!s) return <Navigate to={`/settings/${allowed[0].id}`} replace />;
  const El = s.el;
  return (
    <>
      <PageHeader crumbs={[{ label: "Settings", to: "/settings" }, { label: s.label }]} noBranch={isAccounts} />
      <PageBody className="flex-row items-start gap-6 max-lg:flex-col max-lg:items-stretch">
        <Select ariaLabel="Settings section" className="w-full font-medium lg:hidden" value={s.id} onValueChange={(v) => navigate(`/settings/${v}`)}
          options={allowed.map((x) => ({ value: x.id, label: x.label }))} />
        <nav className="sticky top-[72px] flex max-lg:hidden w-[220px] shrink-0 flex-col gap-0.5" aria-label="Settings">
          {allowed.map((x) => (
            <NavLink
              key={x.id}
              to={`/settings/${x.id}`}
              className={({ isActive }) =>
                cn("flex h-8.5 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium text-slate-600 hover:bg-white hover:text-slate-900",
                  isActive && "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200")
              }
            >
              <x.icon className="size-4" />{x.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex min-w-0 max-w-[880px] flex-1 flex-col gap-4">
          {"branch" in s && s.branch ? (
            branch ? (
              <>
                <div className="flex items-center gap-2 text-[13px] text-slate-600">
                  <MapPin className="size-4 shrink-0 text-slate-500" /><span>This changes stock at <b className="text-slate-900">{branch}</b> only. Switch branch in the menu for the other branch.</span>
                </div>
                <El key={branch} />
              </>
            ) : <ChooseBranch what={`set ${s.label.toLowerCase()}`} />
          ) : <El />}
        </div>
      </PageBody>
    </>
  );
}


type Outcome = { tone: "success" | "error" | "warn"; title: string; body?: React.ReactNode } | null;

// --------------------------------------------------------- opening stock
function OpeningStock() {
  const config = useConfig();
  const refresh = useRefreshStock();
  const [p, setP] = React.useState<Product | null>(null);
  const [qty, setQty] = React.useState("");
  const [date, setDate] = React.useState("");
  const [ask, setAsk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome>(null);
  const today = config.data?.today ?? "";
  const seq = React.useRef(0);

  const pick = async (x: Product) => {
    const my = ++seq.current;
    setOutcome(null);
    const fresh = await api.product(x.id).catch(() => x);
    // Keep the date of an existing opening, so replacing the figure doesn't move it.
    const openingRow = fresh.opening
      ? (await api.ledger(x.id).catch(() => null))?.rows.find((r) => r.type === "OPENING")
      : undefined;
    if (my !== seq.current) return;
    setP(fresh);
    setQty(String(fresh.opening || ""));
    setDate(openingRow?.date ?? today);
  };

  const n = parseInt(qty, 10);
  const valid = !!p && qty !== "" && !isNaN(n) && n >= 0 && !!date;
  const change = p && valid ? n - p.opening : 0;

  const save = async () => {
    if (!p) return;
    setBusy(true);
    try {
      const after = await api.setOpening(p.id, n, date);
      await refresh();
      setOutcome({ tone: "success", title: `Opening stock of ${after.code} set to ${n}`, body: `Available is now ${after.balance}.` });
      done("Opening stock saved", `${after.code}: ${n}. Available is now ${after.balance}.`);
      setP(null);
      setQty("");
    } catch (e) {
      setOutcome({ tone: "error", title: "Not saved. Nothing was changed.", body: e instanceof Error ? e.message : String(e) }); failed(e, "Not saved. Nothing was changed.");
    } finally {
      setBusy(false);
      setAsk(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Opening stock" description="Stock that was already on the shelf before you started using this register. One figure per product." />
      <div className="flex flex-col gap-4 p-4">
        <ProductPicker onPick={pick} placeholder="Scan or search the product" autoFocus />
        {p && (
          <div className="flex flex-col gap-4 rounded-lg border border-slate-200 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="font-semibold"><ProductName p={p} /></div>
                <Code className="text-slate-500">{p.code}</Code>
              </div>
              <div className="text-[13px] text-slate-600 tabular">
                Opening <b>{p.opening}</b> + in <b className="text-in">{p.stock_in}</b> − out <b className="text-out">{p.stock_out}</b> = available <b>{p.balance}</b>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Opening quantity" className="w-[160px] max-sm:basis-[calc(50%-6px)]">
                <Input type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && valid && change !== 0 && (p.opening ? setAsk(true) : save())} />
              </Field>
              <Field label="As of date" className="w-[160px] max-sm:basis-[calc(50%-6px)]">
                <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Button disabled={!valid || busy || (change === 0 && p.opening > 0)} onClick={() => (p.opening ? setAsk(true) : save())}>Save opening stock</Button>
              <Button variant="ghost" onClick={() => setP(null)}>Cancel</Button>
            </div>
            {p.opening > 0 && (
              <Callout tone="warn" title="This replaces the current opening stock">
                {p.code} already has an opening of {p.opening}. Saving replaces it (it is not added on top).
                {valid && change !== 0 && <> Available will change from {p.balance} to {p.balance + change}.</>}
              </Callout>
            )}
          </div>
        )}
        {outcome && <div data-keep><Callout tone={outcome.tone} title={outcome.title}>{outcome.body}</Callout></div>}
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title="Replace the opening stock?" confirmLabel="Replace opening" onConfirm={save} busy={busy}>
        {p && <>Opening stock of <b>{p.code}</b> goes from <b>{p.opening}</b> to <b>{n}</b>. Available changes from {p.balance} to <b>{p.balance + change}</b>.</>}
      </ConfirmDialog>
    </Card>
  );
}

// -------------------------------------------------- opening stock import
function OpeningImport() {
  const config = useConfig();
  const refresh = useRefreshStock();
  const [file, setFile] = React.useState<File | null>(null);
  const [date, setDate] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [ask, setAsk] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome>(null);
  const today = config.data?.today ?? "";
  const d = date || today;
  const run = async () => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("date", d);
    try {
      const r = await api.upload<{ set: number; unknown_codes: string[] }>("/api/import/opening", fd);
      await refresh();
      done("Opening stock imported", `Set for ${r.set} product${r.set === 1 ? "" : "s"}${r.unknown_codes.length ? `, ${r.unknown_codes.length} not found` : ""}`);
      setOutcome({
        tone: r.unknown_codes.length ? "warn" : "success",
        title: `Opening stock set for ${r.set} product${r.set === 1 ? "" : "s"}`,
        body: r.unknown_codes.length > 0 && (
          <>{r.unknown_codes.length} code{r.unknown_codes.length === 1 ? " is" : "s are"} not in the product list and {r.unknown_codes.length === 1 ? "was" : "were"} skipped: {r.unknown_codes.slice(0, 30).join(", ")}{r.unknown_codes.length > 30 && " …"}</>
        ),
      });
      setFile(null);
    } catch (e) {
      setOutcome({ tone: "error", title: "Import failed. Nothing was changed.", body: e instanceof Error ? e.message : String(e) }); failed(e, "Import failed. Nothing was changed.");
    } finally { setBusy(false); setAsk(false); }
  };
  return (
    <Card>
      <CardHeader title="Opening stock import" description="Set opening stock for many products at once from an Excel file with Code and Qty columns." />
      <div className="flex flex-col gap-4 p-4">
        <Callout tone="warn" title="Replaces existing opening stock">
          For every product in the file, its current opening stock is replaced by the quantity in the file. Products not in the file are not touched. Stock in and stock out entries are not changed.
        </Callout>
        <FilePick file={file} onFile={(f) => { setFile(f); setOutcome(null); }} format="opening" />
        <div className="flex items-end gap-3">
          <Field label="As of date" className="w-[160px] max-sm:basis-[calc(50%-6px)]">
            <Input type="date" value={d} max={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Button disabled={!file || busy} onClick={() => setAsk(true)}>{busy ? "Importing…" : "Import opening stock"}</Button>
        </div>
        {outcome && <div data-keep><Callout tone={outcome.tone} title={outcome.title}>{outcome.body}</Callout></div>}
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title="Replace opening stock from this file?" confirmLabel="Import and replace" onConfirm={run} busy={busy}>
        Opening stock of every product listed in <b>{file?.name}</b> will be replaced, dated {fmtDate(d)}. If any product would go below zero, nothing is changed.
      </ConfirmDialog>
    </Card>
  );
}

// ------------------------------------------------ historical ledger import
function LedgerImport() {
  const refresh = useRefreshStock();
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [existing, setExisting] = React.useState<string | null>(null);
  const [outcome, setOutcome] = React.useState<Outcome>(null);
  const run = async (replace: boolean) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    if (replace) fd.append("replace", "1");
    try {
      const r = await api.upload<{ code: string; description: string; entries: number; balance: number }>("/api/import/ledger", fd);
      await refresh();
      done("Ledger imported", `${r.entries} entries for ${r.code}`);
      setOutcome({ tone: "success", title: `Imported ${r.entries} entries for ${r.code}`, body: <>{r.description || "No description"}: closing balance {r.balance}.</> });
      setFile(null);
      setExisting(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // The server refuses to overwrite a product that already has entries unless asked.
      if (!replace && e instanceof ApiError && /already has \d+ entries/.test(msg)) setExisting(msg.replace(/\s*Choose .replace.*$/, "").replace(/\.$/, ""));
      else { setOutcome({ tone: "error", title: "Import failed. Nothing was changed.", body: msg }); failed(msg, "Import failed. Nothing was changed."); setExisting(null); }
    } finally { setBusy(false); }
  };
  return (
    <Card>
      <CardHeader title="Historical ledger import" description="Load one product's past movements from a Stock Ledger Excel report (as exported by your old system)." />
      <div className="flex flex-col gap-4 p-4">
        <FilePick file={file} onFile={(f) => { setFile(f); setOutcome(null); setExisting(null); }} format="ledger" />
        <div><Button disabled={!file || busy} onClick={() => run(false)}>{busy ? "Importing…" : "Import ledger"}</Button></div>
        {outcome && <div data-keep><Callout tone={outcome.tone} title={outcome.title}>{outcome.body}</Callout></div>}
      </div>
      <ConfirmDialog open={!!existing} onOpenChange={(v) => !v && setExisting(null)} title="Replace this product's entries?" tone="danger" confirmLabel="Delete and replace" onConfirm={() => run(true)} busy={busy}>
        <p>{existing}.</p>
        <p className="mt-2">Importing will <b>delete all of them</b> (including opening stock and anything recorded in this register) and replace them with the entries in <b>{file?.name}</b>. This can't be undone.</p>
      </ConfirmDialog>
    </Card>
  );
}

// ------------------------------------------------------- barcode mapping
function BarcodeMapping() {
  const refresh = useRefreshStock();
  const links = useQuery({ queryKey: ["barcodes"], queryFn: api.barcodes });
  const [barcode, setBarcode] = React.useState("");
  const [target, setTarget] = React.useState<Product | null>(null);
  const [move, setMove] = React.useState<string | null>(null);
  const [unlink, setUnlink] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState("");

  const link = async (force = false) => {
    if (!target || !barcode.trim()) return;
    try {
      await api.linkBarcode(barcode.trim(), target.id, force);
      done("Barcode added", `${barcode.trim()} now scans as ${target.code}`);
      setBarcode(""); setTarget(null); setMove(null);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.data.in_use) setMove(e.message);
      else failed(e);
    }
  };
  const doUnlink = async () => {
    if (!unlink) return;
    try { await api.unlinkBarcode(unlink); done("Barcode removed", unlink); await refresh(); }
    catch (e) { failed(e); }
    setUnlink(null);
  };
  const rows = (links.data ?? []).filter((l) => !filter || `${l.barcode} ${l.code} ${l.description}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <Card>
        <CardHeader title="Link a barcode" description="When a box's barcode isn't the product code, link it once and it scans as that product from then on." />
        <div className="flex flex-wrap items-end gap-3 p-4">
          <Field label="Barcode" className="w-[220px]">
            <ScanInput entry value={barcode} onText={setBarcode} placeholder="Scan the box" className="font-mono" spellCheck={false} />
          </Field>
          <Field label="Product" className="min-w-[280px] flex-1">
            {target ? (
              <div className="flex h-8.5 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[13px]">
                <Code>{target.code}</Code><ProductName p={target} className="truncate" />
                <button type="button" className="ml-auto cursor-pointer text-[12px] text-blue-700 hover:underline" onClick={() => setTarget(null)}>Change</button>
              </div>
            ) : (
              <ProductPicker onPick={setTarget} placeholder="Search the product" />
            )}
          </Field>
          <Button disabled={!target || !barcode.trim()} onClick={() => link(false)}>Link barcode</Button>
        </div>
      </Card>
      <BarcodeImport onSaved={refresh} />
      <Card className="overflow-hidden">
        <CardHeader title="Linked barcodes" actions={<ScanInput value={filter} onText={setFilter} placeholder="Filter" className="h-7.5 w-48 max-sm:w-full" />} />
        {links.isPending ? <Loading /> : links.isError ? <ErrorState error={links.error} onRetry={() => links.refetch()} /> : rows.length === 0 ? (
          <EmptyState icon={Barcode} title={filter ? "No linked barcode matches" : "No extra barcodes linked yet"}>Product codes always scan; only extra barcodes appear here.</EmptyState>
        ) : (
          <Table stack>
            <THead><tr><TH className="w-56">Barcode</TH><TH className="w-40">Product code</TH><TH>Product description</TH><TH className="w-12" /></tr></THead>
            <TBody>
              {rows.map((l) => (
                <TR key={l.barcode}>
                  <TD cell="title"><Code>{l.barcode}</Code></TD>
                  <TD label="Scans as"><Code>{l.code}</Code></TD>
                  <TD cell="plain"><ProductName p={l} /></TD>
                  <TD align="center" cell="corner"><Button variant="ghost" size="icon-sm" aria-label={`Remove ${l.barcode}`} onClick={() => setUnlink(l.barcode)}><Trash2 /></Button></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <ConfirmDialog open={!!move} onOpenChange={(v) => !v && setMove(null)} title="Move this barcode?" confirmLabel="Move barcode" onConfirm={() => link(true)}>
        {move}. Move it to <b>{target?.code}</b> instead? It will stop scanning as the other product.
      </ConfirmDialog>
      <ConfirmDialog open={!!unlink} onOpenChange={(v) => !v && setUnlink(null)} title="Remove this barcode?" tone="danger" confirmLabel="Remove" onConfirm={doUnlink}>
        Barcode <Code>{unlink}</Code> will no longer scan. The product and its stock are not affected.
      </ConfirmDialog>
    </>
  );
}

// ------------------------------------------------- barcode mapping import
type BcRow = { row: number; barcode: string; code: string; description?: string; why?: string; current_code?: string; current_description?: string };
type BcCheck = { new: BcRow[]; same: BcRow[]; moves: BcRow[]; unknown: BcRow[]; problems: BcRow[]; applied: boolean; added?: number; moved?: number };

function BarcodeImport({ onSaved }: { onSaved: () => Promise<unknown> }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [check, setCheck] = React.useState<BcCheck | null>(null);
  const [move, setMove] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState<Outcome>(null);

  const send = async (apply: boolean) => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    if (apply) { fd.append("apply", "1"); fd.append("move", JSON.stringify([...move])); }
    try {
      const r = await api.upload<BcCheck>("/api/import/barcodes", fd);
      if (apply) {
        await onSaved();
        done("Barcodes imported", `${r.added ?? 0} added${r.moved ? `, ${r.moved} moved` : ""}`);
        setOutcome({ tone: "success", title: `Saved ${r.added ?? 0} new link${r.added === 1 ? "" : "s"}${r.moved ? `, moved ${r.moved}` : ""}`,
          body: <>From {file.name}. {r.same.length > 0 && `${r.same.length} ${r.same.length === 1 ? "was" : "were"} already linked. `}{r.unknown.length + r.problems.length > 0 && `${r.unknown.length + r.problems.length} row${r.unknown.length + r.problems.length === 1 ? " was" : "s were"} skipped.`}</> });
        setCheck(null); setFile(null); setMove(new Set());
      } else {
        setCheck(r); setMove(new Set()); setOutcome(null);
      }
    } catch (e) {
      setOutcome({ tone: "error", title: apply ? "Import failed. Nothing was changed." : "Couldn't read the file", body: e instanceof Error ? e.message : String(e) }); failed(e, apply ? "Import failed. Nothing was changed." : "Couldn't read the file");
    } finally { setBusy(false); }
  };

  const toSave = check ? check.new.length + move.size : 0;
  const toggle = (b: string) => setMove((m) => { const n = new Set(m); if (n.has(b)) n.delete(b); else n.add(b); return n; });
  const allMoves = !!check && check.moves.length > 0 && check.moves.every((r) => move.has(r.barcode));

  return (
    <Card>
      <CardHeader title="Import barcode links from Excel" description="Link many barcodes at once from a file with Barcode and Product code columns. You check the list before anything is saved." />
      <div className="flex flex-col gap-4 p-4">
        <FilePick file={file} onFile={(f) => { setFile(f); setCheck(null); setOutcome(null); }} format="barcodes" />
        {!check && <div><Button disabled={!file || busy} onClick={() => send(false)}>{busy ? "Checking…" : "Check file"}</Button></div>}
        {check && (
          <>
            <div className="flex flex-col gap-2">
              <ImportList<BcRow> title="New links" tone="in" rows={check.new} note="will be saved">
                {(r) => (<><TD className="w-56 font-mono text-[12.5px]">{r.barcode}</TD><TD className="w-40"><Code>{r.code}</Code></TD><TD>{r.description}</TD></>)}
              </ImportList>
              <ImportList<BcRow> title="Linked to a different product" tone="amber" rows={check.moves} note="select the ones to move">
                {(r) => (
                  <>
                    <TD className="w-10"><Checkbox checked={move.has(r.barcode)} onCheckedChange={() => toggle(r.barcode)} aria-label={`Move ${r.barcode}`} /></TD>
                    <TD className="w-56 font-mono text-[12.5px]">{r.barcode}</TD>
                    <TD>now <Code>{r.current_code}</Code> {r.current_description} → <b><Code>{r.code}</Code> {r.description}</b></TD>
                  </>
                )}
              </ImportList>
              {check.moves.length > 1 && (
                <label className="flex w-fit cursor-pointer items-center gap-2 pl-1 text-[12.5px] text-slate-600">
                  <Checkbox checked={allMoves} onCheckedChange={() => setMove(allMoves ? new Set() : new Set(check.moves.map((r) => r.barcode)))} />Select all {check.moves.length}
                </label>
              )}
              <ImportList<BcRow> title="Already linked to that product" tone="neutral" rows={check.same} note="nothing to do">
                {(r) => (<><TD className="w-56 font-mono text-[12.5px]">{r.barcode}</TD><TD className="w-40"><Code>{r.code}</Code></TD><TD>{r.description}</TD></>)}
              </ImportList>
              <ImportList<BcRow> title="Product code not found" tone="out" rows={check.unknown} note="skipped; products are not created">
                {(r) => (<><TD className="w-16 text-slate-500">Row {r.row}</TD><TD className="w-56 font-mono text-[12.5px]">{r.barcode}</TD><TD><Code>{r.code}</Code></TD></>)}
              </ImportList>
              <ImportList<BcRow> title="Skipped" tone="out" rows={check.problems}>
                {(r) => (<><TD className="w-16 text-slate-500">Row {r.row}</TD><TD className="w-56 font-mono text-[12.5px]">{r.barcode || "(empty)"}</TD><TD>{r.why}</TD></>)}
              </ImportList>
              {check.new.length + check.moves.length + check.same.length + check.unknown.length + check.problems.length === 0 && (
                <Callout tone="warn" title="No rows found">The file has the right columns but no barcodes under them.</Callout>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button disabled={busy || toSave === 0} onClick={() => send(true)}>
                {busy ? "Saving…" : toSave === 0 ? "Nothing to save" : `Save ${toSave} link${toSave === 1 ? "" : "s"}`}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => { setCheck(null); setMove(new Set()); }}>Cancel</Button>
              {check.moves.length > 0 && <span className="text-[12.5px] text-slate-500">{move.size} of {check.moves.length} moves selected</span>}
            </div>
          </>
        )}
        {outcome && <div data-keep><Callout tone={outcome.tone} title={outcome.title}>{outcome.body}</Callout></div>}
      </div>
    </Card>
  );
}
