// QR labels typed by the scanner: a long text with the product code inside
// (inventory/labels.py reads it). One press can type the label many times, and
// letters can be lost, so reads that follow each other at once belong together.
import * as React from "react";
import { api, type Product } from "./api";

/** Reads closer together than this (ms) come from the same press of the scanner. */
const SAME_PRESS = 800;
/** No Enter at the end of the label: read it after this pause (ms). */
export const NO_ENTER = 700;

/** Same rule as is_label() in inventory/labels.py. */
export const isLabel = (text: string) =>
  text.trim().length >= 20 && (text.includes("://") || (text.match(/[,;:|=\t]/g) ?? []).length >= 2);

export type QrRead =
  | { kind: "found"; product: Product }
  | { kind: "repeat"; product: Product }           // the same label again: already counted
  | { kind: "choose"; suggestions: Product[] }     // damaged: staff choose, or scan again
  | { kind: "unknown"; code: string };             // read well, but no product has this code

/** For a search kept in the page address: the box holds its own text and passes it on
 *  after a short pause. Writing the address on every letter loses letters at scanner speed. */
export function useTyped(value: string, commit: (v: string) => void) {
  const [text, setText] = React.useState(value);
  const sent = React.useRef(value);
  const save = React.useRef(commit);
  save.current = commit;
  // Changed from outside (a link, Back, a cleared filter).
  React.useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  React.useEffect(() => {
    if (text === sent.current || isLabel(text)) return;
    const t = setTimeout(() => { sent.current = text; save.current(text); }, 150);
    return () => clearTimeout(t);
  }, [text]);
  return [text, setText] as const;
}

export function useQr() {
  const typing = React.useRef({ start: 0, end: 0 });
  const last = React.useRef<{ end: number; text: string; product: Product | null }>({ end: -Infinity, text: "", product: null });
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());

  return React.useMemo(() => ({
    /** Call on every change of the box, to know when a label began and ended. */
    typed(before: string) {
      const now = performance.now();
      if (!before) typing.current.start = now;
      typing.current.end = now;
    },
    /** Staff chose a product: more reads of that same press must not add another. */
    chosen(p: Product) { last.current.product = p; },
    read(text: string): Promise<QrRead> {
      const { start, end } = typing.current;
      const run = async (): Promise<QrRead> => {
        const prev = last.current;
        const again = start - prev.end < SAME_PRESS;
        const all = again && !prev.product ? `${prev.text}\n${text}`.slice(-3000) : text;
        last.current = { end, text: all, product: again ? prev.product : null };
        const r = await api.readLabel(all);
        const p = last.current.product;
        if (p && (r.product ? r.product.id === p.id : !r.suggestions.length || r.suggestions.some((s) => s.id === p.id)))
          return { kind: "repeat", product: p };
        last.current.product = r.product;
        if (r.product) return { kind: "found", product: r.product };
        if (r.code && !r.suggestions.length) return { kind: "unknown", code: r.code };
        return { kind: "choose", suggestions: r.suggestions };
      };
      const result = queue.current.then(run);
      queue.current = result.catch(() => {});
      return result;
    },
  }), []);
}
