// A text box that also takes a QR label: the long text is replaced by the product code in it.
import * as React from "react";
import { flushSync } from "react-dom";
import { failed } from "@/lib/notify";
import { isLabel, NO_ENTER, useQr } from "@/lib/qr";
import { Input } from "./ui/primitives";

type Props = Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  onText: (v: string) => void;
  /** The box gives a code that will be saved: never fill in a guess from a damaged label. */
  entry?: boolean;
};

export function ScanInput({ value, onText, entry, onKeyDown, ...props }: Props) {
  const qr = useQr();
  const ref = React.useRef<HTMLInputElement>(null);
  const [label, setLabel] = React.useState<string | null>(null);   // a label being typed; not passed on
  const filled = React.useRef(false);                              // the next read replaces the text
  const typed = React.useRef(0);                                   // counts changes made by typing
  const shown = label ?? value;

  const show = (v: string) => {
    flushSync(() => { setLabel(null); onText(v); });
    ref.current?.select();
    filled.current = true;
  };
  const read = async (text: string) => {
    show("");
    const before = typed.current;
    try {
      const r = await qr.read(text);
      if (typed.current !== before) return;   // the label is being typed again; that read gives the answer
      if (r.kind === "found" || r.kind === "repeat") return show(r.product.code);
      if (r.kind === "unknown") return show(r.code);
      const guess = entry ? undefined : r.suggestions[0]?.code;
      if (guess) show(guess);
      failed(guess ? `Showing the closest match, ${guess}. Scan again if it is not the one.` : "Scan it again, or type the product code.", "The QR code was only partly read");
    } catch (e) { failed(e); }
  };
  React.useEffect(() => {   // no Enter at the end of the label
    if (label === null) return;
    const t = setTimeout(() => read(label), NO_ENTER);
    return () => clearTimeout(t);
  }, [label]);

  return (
    <Input
      {...props}
      ref={ref}
      value={shown}
      onChange={(e) => {
        const v = e.target.value;
        qr.typed(filled.current ? "" : shown);
        filled.current = false;
        typed.current++;
        if (isLabel(v)) setLabel(v);
        else { setLabel(null); onText(v); }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && label !== null) { e.preventDefault(); read(label); return; }
        onKeyDown?.(e);
      }}
    />
  );
}
