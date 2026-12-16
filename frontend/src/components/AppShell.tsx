import * as React from "react";
import { NavLink, Outlet, Link } from "react-router-dom";
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, History, LayoutDashboard, Package, Settings, AlertTriangle, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useConfig } from "@/lib/queries";
import { EXPECTED_API_VERSION } from "@/lib/api";
import { useMovementStore } from "@/lib/movement";
import { Button } from "./ui/button";

const NAV = [
  { title: "Main", items: [
    { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/inventory", label: "Inventory", icon: Package },
  ] },
  { title: "Stock operations", items: [
    { to: "/stock-in", label: "Stock In", icon: ArrowDownToLine, tone: "in" as const, dir: "IN" as const },
    { to: "/stock-out", label: "Stock Out", icon: ArrowUpFromLine, tone: "out" as const, dir: "OUT" as const },
    { to: "/history", label: "Movement History", icon: History },
  ] },
  { title: "Administration", items: [{ to: "/settings", label: "Settings", icon: Settings }] },
];

function Sidebar() {
  const config = useConfig();
  const drafts = useMovementStore((s) => s.drafts);
  return (
    <aside className="no-print sticky top-0 flex h-screen w-[232px] shrink-0 flex-col gap-5 border-r border-slate-200 bg-white px-2.5 py-3.5">
      <Link to="/" className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
        <div className="grid size-8 place-items-center rounded-md bg-slate-900 text-[12px] font-bold text-white">VS</div>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13.5px] font-semibold">{config.data?.shop ?? "Stock Register"}</div>
          <div className="truncate text-[12px] text-slate-500">Stock register · {config.data?.branch ?? "…"}</div>
        </div>
      </Link>
      {NAV.map((g) => (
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
      <div className="mt-auto px-2.5 text-[11.5px] text-slate-400">{config.data?.place}</div>
    </aside>
  );
}

/** Shown when the server is unreachable or older than this page. */
function ServerBanner() {
  const config = useConfig();
  let text: string | null = null;
  if (config.isError) text = "Can't reach the stock register server. Check that the app window (run.bat) is open, then try again.";
  else if (config.data && config.data.api_version !== EXPECTED_API_VERSION)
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

export function AppShell() {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <ServerBanner />
        <Outlet />
      </div>
    </div>
  );
}

/** Top bar of each page: breadcrumb on the left, actions on the right. */
export function PageHeader({ crumbs, actions }: { crumbs: { label: React.ReactNode; to?: string }[]; actions?: React.ReactNode }) {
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
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export function PageBody({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <main className={cn("flex w-full flex-col gap-4 px-6 pb-8 pt-5", className)} {...p} />;
}
