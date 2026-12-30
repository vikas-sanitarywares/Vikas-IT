import * as React from "react";
import { cn } from "@/lib/utils";

/** Choose what a phone does with the table: `stack` turns each row into a card (name every cell
 *  with `label` or `cell`), `scroll` keeps the table and lets it move sideways. See index.css. */
type Phone = { stack: boolean; scroll?: undefined } | { scroll: true; stack?: undefined };

export function Table({ className, wrapperClassName, stack, scroll: _, ...props }: React.TableHTMLAttributes<HTMLTableElement> & { wrapperClassName?: string } & Phone) {
  return (
    <div data-table className={cn("relative w-full overflow-auto", wrapperClassName)}>
      <table className={cn("w-full caption-bottom border-separate border-spacing-0 text-[13px]", stack && "stack", className)} {...props} />
    </div>
  );
}

export const THead = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <thead className={cn("[&_th]:sticky [&_th]:top-0 [&_th]:z-10", className)} {...p} />
);
export const TBody = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <tbody className={cn("[&>tr:last-child>td]:border-b-0", className)} {...p} />
);
export const TFoot = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => (
  <tfoot className={cn("[&_td]:border-t [&_td]:border-b-0 [&_td]:border-slate-200 [&_td]:bg-slate-50 [&_td]:font-semibold", className)} {...p} />
);

export function TR({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("group/row", className)} {...p} />;
}

/** `keep`: also shown above the cards on a phone (sorting, select all). */
export function TH({ className, align, keep, ...p }: React.ThHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right" | "center"; keep?: boolean }) {
  return (
    <th
      scope="col"
      data-keep={keep ? "" : undefined}
      className={cn(
        "h-9 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-3 text-left text-[12px] font-medium text-slate-500",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
      {...p}
    />
  );
}

/** On a phone's card: `label` names the value; `cell` places it. title = first line, pick = before it,
 *  corner = after it, wide = a line of its own. */
export function TD({ className, align, label, cell, ...p }: React.TdHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right" | "center"; label?: string; cell?: "title" | "pick" | "corner" | "wide" | "plain" }) {
  return (
    <td
      data-label={label}
      data-cell={cell}
      className={cn(
        "border-b border-slate-100 px-3 py-2 align-middle",
        align === "right" && "text-right tabular",
        align === "center" && "text-center",
        className,
      )}
      {...p}
    />
  );
}
