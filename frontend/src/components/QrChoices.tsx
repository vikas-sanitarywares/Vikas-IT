// Shown when a QR label was only partly read: the products it may be.
import { QrCode, X } from "lucide-react";
import type { Product } from "@/lib/api";
import { ProductName } from "./products";
import { Button } from "./ui/button";
import { Callout, Code } from "./ui/primitives";

export function QrChoices({ items, onPick, onClose }: { items: Product[]; onPick: (p: Product) => void; onClose: () => void }) {
  return (
    <Callout tone="warn" title={items.length ? "The QR code was only partly read. Which product is it?" : "The QR code was only partly read"}
      action={<Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><X /></Button>}>
      <p>{items.length ? "Nothing was added yet. Choose the product, or scan the QR code again." : "Too little of it arrived to know the product. Scan it again, or type the product code."}</p>
      {items.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1" aria-label="Products the QR code may be">
          {items.map((p) => (
            <li key={p.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(p)}
                className="flex w-full cursor-pointer items-center gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-slate-900 hover:bg-slate-50">
                <QrCode className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <Code className="font-semibold">{p.code}</Code>
                  <ProductName p={p} className="block truncate text-[13px]" />
                </span>
                <span className="shrink-0 text-[12px] text-slate-500">{p.brand}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Callout>
  );
}
