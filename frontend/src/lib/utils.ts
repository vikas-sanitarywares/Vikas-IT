import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 2026-12-16 → 16-12-2026 (the shop's date format). */
export function fmtDate(iso?: string | null) {
  if (!iso) return "";
  return iso.slice(0, 10).split("-").reverse().join("-");
}

export function fmtTime(ts?: string | null) {
  return ts ? ts.slice(11, 16) : "";
}

export function isoDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 2026-12-24 plus 3 → 2026-12-27. */
export function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export const fmtNum = (n: number) => n.toLocaleString("en-IN");

export type Preset = "today" | "week" | "month" | "lastmonth" | "fy" | "all";
export const PRESETS: { id: Preset; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "lastmonth", label: "Last month" },
  { id: "fy", label: "This FY" },
  { id: "all", label: "All" },
];

/** Date range for a quick preset; the Indian financial year starts on 1 April. */
export function presetRange(p: Preset, today: string): [string, string] {
  const t = new Date(today + "T00:00:00");
  const y = t.getFullYear(), m = t.getMonth();
  const d = (yy: number, mm: number, dd: number) => isoDate(new Date(yy, mm, dd));
  switch (p) {
    case "today": return [today, today];
    case "week": return [d(y, m, t.getDate() - 6), today];
    case "month": return [d(y, m, 1), today];
    case "lastmonth": return [d(y, m - 1, 1), d(y, m, 0)];
    case "fy": return [d(m >= 3 ? y : y - 1, 3, 1), today];
    case "all": return ["", ""];
  }
}

export function matchPreset(from: string, to: string, today: string): Preset | null {
  for (const p of PRESETS) {
    const [f, t] = presetRange(p.id, today);
    if (f === from && t === to) return p.id;
  }
  return null;
}

let audio: AudioContext | null = null;
/** Short beep so the person scanning hears the result without looking. */
export function beep(ok = true) {
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1150 : 220;
    o.type = ok ? "sine" : "square";
    g.gain.value = 0.07;
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (ok ? 0.08 : 0.3));
  } catch {
    /* sound is optional */
  }
}
