import * as React from "react";
import { cn } from "@/lib/utils";

export function Table({ className, wrapperClassName, ...props }: React.TableHTMLAttributes<HTMLTableElement> & { wrapperClassName?: string }) {
  return (
    <div className={cn("relative w-full overflow-auto", wrapperClassName)}>
      <table className={cn("w-full caption-bottom border-separate border-spacing-0 text-[13px]", className)} {...props} />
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

export function TH({ className, align, ...p }: React.ThHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right" | "center" }) {
  return (
    <th
      scope="col"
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

export function TD({ className, align, ...p }: React.TdHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right" | "center" }) {
  return (
    <td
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
