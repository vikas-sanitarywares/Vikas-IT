import * as React from "react";
import { Input } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

/** The supplier / customer / location box: suggests names used before, most used
 *  first, as soon as it is clicked; typing narrows the list. A new name can
 *  always be typed. */
export function PartyInput({ value, onChange, kind, what, placeholder, invalid, onDone }: {
  value: string;
  onChange: (v: string) => void;
  kind?: "supplier" | "customer" | "location" | "executive";
  what: string;
  placeholder: string;
  invalid: boolean;
  onDone: () => void;
}) {
  const [items, setItems] = React.useState<string[]>([]);
  const [open, setOpen] = React.useState(false);
  const [sel, setSel] = React.useState(-1);
  const seq = React.useRef(0);
  const load = React.useCallback((q: string) => {
    const my = ++seq.current;
    api.parties(q, kind ?? "").then((r) => { if (my === seq.current) { setItems(r); setSel(-1); } }).catch(() => { /* optional */ });
  }, [kind]);
  React.useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => load(value.trim()), 150);
    return () => clearTimeout(t);
  }, [value, open, load]);
  const shown = items.filter((p) => p !== value);
  const choose = (p: string) => { onChange(p); setOpen(false); onDone(); };
  return (
    <div className="relative">
      <Input
        value={value}
        placeholder={placeholder}
        required
        aria-required
        aria-invalid={invalid}
        aria-autocomplete="list"
        aria-expanded={open && shown.length > 0}
        role="combobox"
        className={invalid ? "border-amber-400 bg-amber-50/40" : undefined}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length) {
            e.preventDefault();
            setOpen(true);
            setSel((i) => (e.key === "ArrowDown" ? (i + 1) % shown.length : (i <= 0 ? shown.length - 1 : i - 1)));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (open && sel >= 0 && shown[sel]) choose(shown[sel]);
            else { setOpen(false); onDone(); }
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && shown.length > 0 && (
        <ul role="listbox" aria-label={`Earlier ${what} names`} className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg">
          <li className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">{value.trim() ? "Matching" : "Used before"}</li>
          {shown.map((p, i) => (
            <li
              key={p}
              role="option"
              aria-selected={i === sel}
              onMouseDown={(e) => { e.preventDefault(); choose(p); }}
              onMouseMove={() => sel !== i && setSel(i)}
              title={p}
              className={cn("cursor-pointer break-words rounded px-2.5 py-1.5 text-[13px] leading-snug", i === sel && "bg-slate-100")}
            >
              {p}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
