import * as React from "react";
import { Navigate, NavLink, Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowDownToLine, ArrowUpFromLine, Check, ClipboardCheck, ClipboardList, ChevronRight, ChevronsUpDown, History, KeyRound, LayoutDashboard, Layers, LogOut, MapPin, Package, Settings, AlertTriangle, BookmarkCheck, FileCheck2, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfig, useReservations } from "@/lib/queries";
import { EXPECTED_API_VERSION } from "@/lib/api";
import { loadNewVersion, useUpdate } from "@/lib/update";
import { useMovementStore } from "@/lib/movement";
import { Button } from "./ui/button";
import { byPlace, KIND_LABEL } from "@/lib/branch";
import { BranchIcon } from "./BranchIcon";
import { useAuth } from "./AuthGate";
import { ConfirmDialog, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/overlays";

const NAV = [
  { title: "Main", items: [
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/inventory", label: "Inventory", icon: Package },
  ] },
  { title: "Stock operations", items: [
    { to: "/stock-in", label: "Stock In", icon: ArrowDownToLine, tone: "in" as const, dir: "IN" as const },
    { to: "/stock-out", label: "Stock Out", icon: ArrowUpFromLine, tone: "out" as const, dir: "OUT" as const },
    { to: "/reservations", label: "Reservations", icon: BookmarkCheck },
    { to: "/stock-count", label: "Stock count", icon: ClipboardCheck, end: true },
    { to: "/stock-count/history", label: "Stock count history", icon: ClipboardList },
    { to: "/history", label: "Movement History", icon: History },
  ] },
  { title: "Accounts", items: [
    { to: "/gst", label: "GST comparison", icon: FileCheck2, end: true },
    { to: "/gst/history", label: "GST history", icon: ClipboardList },
  ] },
  { title: "Administration", items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];

function Sidebar() {
  const config = useConfig();
  const drafts = useMovementStore((s) => s.drafts);
  const { isAdmin, isViewer, isAccounts } = useAuth();
  const overdue = useReservations({ state: "overdue" }, !isViewer && !isAccounts).data?.length ?? 0;
  const nav = isViewer ? [{ title: "Main", items: NAV[0].items.filter((i) => i.to === "/inventory") }]
    : isAccounts ? NAV.filter((g) => g.title === "Accounts") : NAV.filter((g) => isAdmin || g.title !== "Accounts");
  return (
    <aside className="no-print sticky top-0 flex h-screen w-[232px] shrink-0 flex-col gap-5 border-r border-slate-200 bg-white px-2.5 py-3.5">
      <Link to="/" className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
        <div className="grid size-8 place-items-center rounded-md bg-slate-900 text-[12px] font-bold text-white">VS</div>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13.5px] font-semibold">{config.data?.shop ?? "Stock Register"}</div>
          <div className="truncate text-[12px] text-slate-500">Stock register</div>
        </div>
      </Link>
      {!isAccounts && <BranchSwitch />}
      {nav.map((g) => (
        <nav key={g.title} className="flex flex-col gap-0.5" aria-label={g.title}>
          <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{g.title}</div>
          {g.items.map((it) => {
            const pending = "dir" in it && it.dir ? drafts[it.dir].lines.length : 0;
            return (
              <NavLink
                key={it.to}
                to={it.to}
                end={"end" in it ? it.end : false}
                className={({ isActive }) =>
                  cn(
                    "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900",
                    isActive && "bg-slate-100 font-semibold text-slate-900",
                  )
                }
              >
                <it.icon className={cn("size-4", "tone" in it && it.tone === "in" && "text-in", "tone" in it && it.tone === "out" && "text-out")} />
                <span className="flex-1">{it.label}</span>
                {it.to === "/reservations" && overdue > 0 && (
                  <span title={`${overdue} past the reserved date: continue or release?`} className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">
                    {overdue}
                  </span>
                )}
                {pending > 0 && (
                  <span title={`${pending} scanned, not confirmed yet`} className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">
                    {pending}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      ))}
      <UserMenu />
    </aside>
  );
}

/** Which branch the screens show. Staff see their own branch, fixed; an admin can switch. */
function BranchSwitch() {
  const { me, isAdmin, isViewer, branch, branchPlaces, switchBranch } = useAuth();
  const pending = useMovementStore((s) => s.drafts.IN.lines.length + s.drafts.OUT.lines.length);
  const [ask, setAsk] = React.useState<string | null>(null);
  const label = branch || "All branches";
  const Icon = branch ? MapPin : Layers;
  const box = "flex h-10 w-full items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-left";
  const text = (
    <span className="min-w-0 flex-1 leading-tight">
      <span className="block text-[11px] text-slate-500">{branch ? "Branch" : "Viewing"}</span>
      <span className="block truncate text-[13px] font-semibold">{label}</span>
    </span>
  );
  if (!isAdmin && (!isViewer || me.branch))
    return (
      <div className={box} title="Your account sees this branch only">
        <MapPin className="size-4 shrink-0 text-slate-500" />{text}
      </div>
    );
  const pick = (b: string) => { if (b === branch) return; if (pending) setAsk(b); else switchBranch(b); };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={cn(box, "cursor-pointer hover:bg-slate-100")} aria-label={`Branch: ${label}. Change branch`}>
            <Icon className="size-4 shrink-0 text-slate-500" />{text}
            <ChevronsUpDown className="size-3.5 text-slate-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[250px]">
          <DropdownMenuLabel>{isViewer ? "Show branch" : "Work in branch"}</DropdownMenuLabel>
          {byPlace(branchPlaces).map((g) => (
            <DropdownMenuGroup key={g.place}>
              <DropdownMenuLabel><span className="flex items-center gap-1.5 font-semibold text-slate-700"><MapPin className="size-3.5" />{g.title}</span></DropdownMenuLabel>
              {g.list.map((b) => (
                <DropdownMenuItem key={b.name} onSelect={() => pick(b.name)} className="pl-6">
                  <BranchIcon kind={b.kind} />
                  <span className="min-w-0 truncate">{b.name}</span>
                  {b.kind && <span className="ml-auto text-[11px] text-slate-500">{KIND_LABEL[b.kind]}</span>}
                  {b.name === branch && <Check className={b.kind ? "" : "ml-auto"} />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => pick("")}>
            <Layers />All branches{!isViewer && <span className="text-[11px] text-slate-500">view only</span>}{!branch && <Check className="ml-auto" />}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog open={ask !== null} onOpenChange={(v) => !v && setAsk(null)} title="Switch branch?" confirmLabel="Switch and clear" tone="danger"
        onConfirm={() => { const b = ask ?? ""; setAsk(null); switchBranch(b); }}>
        {pending} scanned product{pending === 1 ? " is" : "s are"} waiting in Stock In / Stock Out for {label}, not confirmed. Switching to {ask || "All branches"} clears {pending === 1 ? "it" : "them"}; stock does not change.
      </ConfirmDialog>
    </>
  );
}

function UserMenu() {
  const { me, isAdmin, isViewer, isAccounts, signOut } = useAuth();
  const navigate = useNavigate();
  const pending = useMovementStore((s) => s.drafts.IN.lines.length + s.drafts.OUT.lines.length);
  const [ask, setAsk] = React.useState(false);
  const initials = (me.name || me.username).split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="mt-auto">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex w-full cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-slate-100">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-200 text-[12px] font-semibold text-slate-700">{initials}</span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13px] font-medium">{me.name || me.username}</span>
              <span className="block truncate text-[12px] text-slate-500">{isAdmin ? "Admin" : isViewer ? "View only" : isAccounts ? "Accounts" : `Staff · ${me.branch}`}</span>
            </span>
            <ChevronsUpDown className="size-3.5 text-slate-400" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-[208px]">
          <DropdownMenuLabel>Signed in as {me.username}</DropdownMenuLabel>
          {!isViewer && <><DropdownMenuItem onSelect={() => navigate("/settings/account")}><KeyRound />Password and sessions</DropdownMenuItem>
          <DropdownMenuSeparator /></>}
          <DropdownMenuItem onSelect={() => (pending ? setAsk(true) : signOut())}><LogOut />Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title="Sign out?" confirmLabel="Sign out and clear" tone="danger" onConfirm={() => { setAsk(false); signOut(); }}>
        {pending} scanned product{pending === 1 ? " is" : "s are"} waiting in Stock In / Stock Out and not confirmed. Signing out clears {pending === 1 ? "it" : "them"}; stock does not change.
      </ConfirmDialog>
    </div>
  );
}

/** Shown when the server is unreachable or older than this page. */
function ServerBanner() {
  const config = useConfig();
  let text: string | null = null;
  if (config.isError) text = "Can't reach the stock register server. Check that the app window (run.bat) is open, then try again.";
  else if (config.data && (config.data.api_version ?? 0) < EXPECTED_API_VERSION)
    text = "The app window is running an older version of the server. Close the black app window and start run.bat again, then reload this page.";
  if (!text) return null;
  return (
    <div role="alert" className="no-print flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-[13px] text-amber-900">
      <AlertTriangle className="size-4 shrink-0 text-amber-600" />
      <span className="flex-1">{text}</span>
      <Button size="sm" variant="outline" onClick={() => location.reload()}>
        <RotateCw /> Reload
      </Button>
    </div>
  );
}

/** A new version waits because something on the page is unfinished (lib/update.ts). */
function UpdateBanner() {
  const held = useUpdate((s) => s.held);
  if (!held) return null;
  return (
    <div role="status" className="no-print flex items-center gap-3 border-b border-blue-200 bg-blue-50 px-6 py-2.5 text-[13px] text-blue-900">
      <RotateCw className="size-4 shrink-0 text-blue-600" />
      <span className="flex-1">A new version is ready. It loads by itself when the work on this page is finished.</span>
      <Button size="sm" variant="outline" onClick={loadNewVersion}>Load it now</Button>
    </div>
  );
}

export function AppShell() {
  const { isAdmin, isViewer, isAccounts } = useAuth();
  const { pathname } = useLocation();
  // A view-only login has the product list and product pages, an accounts login the GST
  // comparison and its own password; the server refuses the rest.
  const gst = pathname === "/gst" || pathname.startsWith("/gst/");
  const allowed = isViewer ? pathname === "/inventory" || pathname.startsWith("/inventory/")
    : isAccounts ? gst || pathname === "/settings/account" : isAdmin || !gst;
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <ServerBanner />
        <UpdateBanner />
        {allowed ? <Outlet /> : <Navigate to={isViewer ? "/inventory" : isAccounts ? "/gst" : "/"} replace />}
      </div>
    </div>
  );
}

/** Top bar of each page: breadcrumb on the left, actions on the right. */
export function PageHeader({ crumbs, actions, noBranch }: { crumbs: { label: React.ReactNode; to?: string }[]; actions?: React.ReactNode; /** The page isn't about one branch's stock. */ noBranch?: boolean }) {
  return (
    <header className="no-print sticky top-0 z-20 flex h-13 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-6 backdrop-blur">
      <div className="flex min-w-0 items-center gap-1.5 text-[14px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <React.Fragment key={i}>
              {c.to && !last ? (
                <Link to={c.to} className="text-slate-500 hover:text-slate-900">{c.label}</Link>
              ) : (
                <span className={cn("truncate", last ? "font-semibold text-slate-900" : "text-slate-500")}>{c.label}</span>
              )}
              {!last && <ChevronRight className="size-3.5 shrink-0 text-slate-400" />}
            </React.Fragment>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!noBranch && <BranchChip />}
        {actions}
      </div>
    </header>
  );
}

/** Which branch the page shows, on every page. */
function BranchChip() {
  const { branch } = useAuth();
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium",
      branch ? "border-slate-200 bg-slate-50 text-slate-700" : "border-blue-200 bg-blue-50 text-blue-800")}>
      {branch ? <MapPin className="size-3.5" /> : <Layers className="size-3.5" />}{branch || "All branches"}
    </span>
  );
}

export function PageBody({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <main className={cn("flex w-full flex-col gap-4 px-6 pb-8 pt-5", className)} {...p} />;
}
