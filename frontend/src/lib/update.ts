import { create } from "zustand";
import { done } from "./notify";

/** Loads a new version of the website by itself, but never while work is unfinished.
 *  See specs/014-auto-refresh. */
const CHECK_EVERY = 60_000;
const IDLE = 30_000;            // nobody is using the page after this long without a key or click
const NOT_AGAIN = 5 * 60_000;   // the old version may still be served just after publishing
const MEMORY = "stock-register-updated";

/** `held`: a new version is ready but waits for the work on the page. */
export const useUpdate = create<{ held: boolean }>(() => ({ held: false }));

/** The built files a page is made of. Every new build of the screens gives them new names. */
const filesIn = (html: string) => [...new Set(html.match(/\/assets\/index-[\w-]+\.(?:js|css)/g) ?? [])].sort().join(" ");
const current = filesIn([...document.querySelectorAll("script[src], link[rel=stylesheet][href]")]
  .map((e) => e.getAttribute("src") ?? e.getAttribute("href")).join(" "));
let latest = current;

// ------------------------------------------------------------ unfinished work
let running = 0;
/** Count a request that must not be cut off by a refresh. */
export async function hold<T>(work: Promise<T>): Promise<T> {
  running++;
  try { return await work; } finally { running--; }
}

const typed = new Set<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
let lastUsed = Date.now();
let lastKey = 0;
let lastDownload = 0;

/** Text the user typed that a refresh would lose. A search kept in the page address is not lost. */
function typedText() {
  const kept = [...new URLSearchParams(location.hash.split("?")[1] ?? "").values()];
  for (const e of typed) {
    if (!e.isConnected) typed.delete(e);
    else if (e.value.trim() && !kept.includes(e.value) && !kept.includes(e.value.trim())) return true;
  }
  return false;
}

/** Work held only on this page: marked with data-keep, an open window or list, selected rows, or typed text. */
const unfinished = () => running > 0 || Date.now() - lastDownload < IDLE || typedText()
  || !!document.querySelector("[data-keep], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], "
    + "table [role=checkbox][data-state=checked], table [role=checkbox][data-state=indeterminate]");

// ------------------------------------------------------------ check and refresh
async function check() {
  try {
    const r = await fetch("/", { cache: "no-cache" });
    if (r.ok) latest = filesIn(await r.text()) || latest;
  } catch { /* no connection: tried again later */ }
  return latest !== current;
}

function triedLately() {
  try {
    const m = JSON.parse(sessionStorage.getItem(MEMORY) ?? "null");
    return m?.to === latest && Date.now() - m.at < NOT_AGAIN;
  } catch { return false; }
}

export function loadNewVersion() {
  sessionStorage.setItem(MEMORY, JSON.stringify({ to: latest, at: Date.now() }));
  location.reload();
}

/** On a screen made for scanning, a scan can follow at any moment, so there only the quiet time counts. */
const scanning = () => !!document.querySelector("[data-scan]");

/** Refresh if there is a new version and nothing would be lost; otherwise show the bar. */
async function refreshIf(free: () => boolean) {
  const isNew = latest !== current && await check();
  if (isNew && !unfinished() && !triedLately()) {
    if (free()) loadNewVersion();
    return;
  }
  useUpdate.setState({ held: isNew });
}

/** Start checking. `onOpen` calls back when another page of the app has been opened. */
export function watchForUpdates(onOpen: (opened: () => void) => void) {
  if (!current) return;   // the development server has no built files
  try {
    const m = JSON.parse(sessionStorage.getItem(MEMORY) ?? "null");
    if (m && !m.told && m.to === current) {
      sessionStorage.setItem(MEMORY, JSON.stringify({ ...m, told: true }));
      done("App updated", "You now have the newest version.");
    }
  } catch { /* nothing to tell */ }

  const used = (e: Event) => {
    lastUsed = Date.now();
    if (e.type === "keydown") lastKey = lastUsed;
    if ((e.target as Element | null)?.closest?.('a[href*="/api/"]')) lastDownload = lastUsed;
  };
  for (const type of ["pointerdown", "click", "keydown", "wheel"]) document.addEventListener(type, used, { capture: true, passive: true });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if ((t instanceof HTMLInputElement && !["checkbox", "radio", "file"].includes(t.type)) || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) typed.add(t);
  }, { capture: true });

  setInterval(() => { if (!document.hidden) void check(); }, CHECK_EVERY);
  setInterval(() => { if (!document.hidden) void refreshIf(() => Date.now() - lastUsed >= IDLE); }, 5_000);
  // Back in this tab or window: at once, unless they are typing or on a scanning screen.
  const back = async () => {
    if (document.hidden) return;
    const at = Date.now();
    if (await check()) void refreshIf(() => lastKey < at && !scanning());
  };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("focus", back);
  // The new page is drawn first, so what counts is its own work, not that of the page just left.
  onOpen(() => {
    const at = Date.now();
    setTimeout(async () => { if (await check()) void refreshIf(() => lastKey < at && !scanning()); }, 100);
  });
}
