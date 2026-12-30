// Small shadcn-style building blocks: inputs, labels, badges, cards, states.
import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { AlertTriangle, Check, Info, Loader2, Minus, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { isTouch } from "@/lib/touch";
import { Button } from "./button";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, autoFocus, ...props }, ref) => (
    <input
      ref={ref}
      autoFocus={autoFocus && !isTouch()}
      className={cn(
        "h-8.5 max-md:h-10 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-900 shadow-xs",
        "placeholder:text-slate-400 transition-[border-color,box-shadow]",
        "focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn("text-[12px] font-medium text-slate-600", className)} {...props} />;
}

/** Label above a control. On a phone it takes the full width, unless the page says `max-sm:basis-…`. */
export function Field({ label, hint, className, children }: { label: React.ReactNode; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5 max-sm:min-w-0 max-sm:basis-full", className)}>
      <span className="text-[12px] font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="text-[12px] text-slate-500">{hint}</span>}
    </label>
  );
}

export function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer relative size-4 max-md:size-5 max-md:after:absolute max-md:after:-inset-2.5 shrink-0 rounded-[4px] border border-slate-300 bg-white shadow-xs focus-visible:ring-2 focus-visible:ring-blue-500/40",
        "data-[state=checked]:border-slate-900 data-[state=checked]:bg-slate-900 data-[state=checked]:text-white cursor-pointer",
        "data-[state=indeterminate]:border-slate-900 data-[state=indeterminate]:bg-slate-900 data-[state=indeterminate]:text-white disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        {props.checked === "indeterminate" ? <Minus className="size-3" strokeWidth={3} /> : <Check className="size-3" strokeWidth={3} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

const badgeTones = {
  neutral: "bg-slate-100 text-slate-600 border-slate-200",
  in: "bg-in-soft text-in border-in-line",
  out: "bg-out-soft text-out border-out-line",
  blue: "bg-blue-50 text-blue-700 border-blue-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
};
export function Badge({ tone = "neutral", className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof badgeTones }) {
  return (
    <span
      className={cn(
        "inline-flex h-5.5 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[12px] font-medium [&_svg]:size-3",
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <section className={cn("rounded-lg border border-slate-200 bg-white", className)} {...props} />;
}

export function CardHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 max-sm:flex-wrap", className)}>
      <div className="min-w-0">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[12.5px] text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2 max-sm:max-w-full max-sm:shrink max-sm:flex-wrap">{actions}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-slate-200 bg-white px-1.5 font-mono text-[11px] text-slate-500">{children}</kbd>;
}

export function Code({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[12px] text-slate-700", className)}>{children}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin text-slate-400", className)} />;
}

export function Loading({ label = "Loading…", className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center gap-2 py-10 text-[13px] text-slate-500", className)}>
      <Spinner /> {label}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, className }: { icon?: React.ElementType; title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-12 text-center", className)}>
      {Icon && (
        <div className="mb-1 grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500">
          <Icon className="size-5" />
        </div>
      )}
      <p className="text-[14px] font-medium text-slate-900">{title}</p>
      {children && <div className="max-w-md text-[13px] text-slate-500">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-10 text-center", className)}>
      <div className="grid size-10 place-items-center rounded-full bg-out-soft text-out">
        <AlertTriangle className="size-5" />
      </div>
      <p className="text-[14px] font-medium">Couldn't load this</p>
      <p className="max-w-md text-[13px] text-slate-500">{error instanceof Error ? error.message : String(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
          <RotateCw /> Try again
        </Button>
      )}
    </div>
  );
}

const calloutTones = {
  info: { box: "bg-blue-50 border-blue-200 text-blue-900", icon: Info, ic: "text-blue-600" },
  warn: { box: "bg-amber-50 border-amber-200 text-amber-900", icon: AlertTriangle, ic: "text-amber-600" },
  error: { box: "bg-out-soft border-out-line text-red-900", icon: AlertTriangle, ic: "text-out" },
  success: { box: "bg-in-soft border-in-line text-green-900", icon: Check, ic: "text-in" },
};
export function Callout({ tone = "info", title, children, className, action }: { tone?: keyof typeof calloutTones; title?: React.ReactNode; children?: React.ReactNode; className?: string; action?: React.ReactNode }) {
  const t = calloutTones[tone];
  const Icon = t.icon;
  return (
    <div className={cn("flex gap-2.5 rounded-md border px-3 py-2.5 text-[13px]", t.box, className)} role={tone === "error" ? "alert" : "status"}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", t.ic)} />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cn(title && "mt-0.5")}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Tip({ content, children, side = "top" }: { content: React.ReactNode; children: React.ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <TooltipPrimitive.Root delayDuration={250}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-50 max-w-xs rounded-md bg-slate-900 px-2.5 py-1.5 text-[12px] leading-snug text-white shadow-md"
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export const TooltipProvider = TooltipPrimitive.Provider;

/** Pill-style switch between a few options. */
export function Segmented<T extends string>({ value, onChange, options, className, size = "default" }: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; tone?: "in" | "out" }[];
  className?: string;
  size?: "default" | "sm";
}) {
  return (
    <div role="radiogroup" className={cn("inline-flex flex-wrap gap-0.5 rounded-lg bg-slate-100 p-[3px]", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 max-md:h-10 font-medium transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-blue-500/40 [&_svg]:size-3.5",
              size === "sm" ? "h-6.5 text-[12.5px]" : "h-7.5 text-[13px]",
              on ? "bg-white text-slate-900 shadow-xs ring-1 ring-slate-200" : "text-slate-600 hover:text-slate-900",
              on && o.tone === "in" && "text-in",
              on && o.tone === "out" && "text-out",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
