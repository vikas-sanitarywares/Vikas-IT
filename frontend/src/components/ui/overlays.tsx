// Dialog, Select and DropdownMenu, styled like shadcn/ui.
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import * as SelectPrimitive from "@radix-ui/react-select";
import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./primitives";

// ------------------------------------------------------------------ Dialog
export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ className, children, title, description, ...props }: Omit<React.ComponentProps<typeof DialogPrimitive.Content>, "title"> & { title: React.ReactNode; description?: React.ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-slate-950/40 data-[state=open]:animate-in" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-[12vh] z-50 w-[min(520px,94vw)] -translate-x-1/2 rounded-lg border border-slate-200 bg-white shadow-xl focus:outline-none",
          // A small screen: use its full height, scroll inside, keep the title and buttons in sight.
          "small:top-2 small:max-h-[calc(100dvh-1rem)] small:overflow-y-auto small:overscroll-contain",
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 small:sticky small:top-0 small:z-20 small:rounded-t-lg small:bg-white small:py-3">
          <div className="min-w-0">
            <DialogPrimitive.Title className="text-[15px] font-semibold">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-1 text-[13px] text-slate-500">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{String(title)}</DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </DialogPrimitive.Close>
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-4 px-5 py-4", className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 rounded-b-lg small:sticky small:bottom-0 small:z-20 small:bg-slate-50 max-sm:flex-wrap max-sm:*:flex-1", className)} {...props} />;
}

/** A yes / no question in a dialog, used before anything that can't be undone. */
/** `mustType`: a word to type before the button works, for deleting a lot at once. */
export function ConfirmDialog({ open, onOpenChange, title, children, confirmLabel, tone = "default", onConfirm, busy, mustType }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel: string;
  tone?: "default" | "danger";
  onConfirm: () => void;
  busy?: boolean;
  mustType?: string;
}) {
  const [word, setWord] = React.useState("");
  React.useEffect(() => { if (open) setWord(""); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title}>
        {children && (
          <DialogBody className="text-[13.5px] leading-relaxed text-slate-700">
            <div>{children}</div>
            {mustType && (
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px]">Type <b>{mustType}</b> to confirm</span>
                <Input value={word} onChange={(e) => setWord(e.target.value)} autoFocus autoComplete="off" spellCheck={false} />
              </label>
            )}
          </DialogBody>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button variant={tone === "danger" ? "danger" : "default"} onClick={onConfirm}
            disabled={busy || (!!mustType && word.trim().toLowerCase() !== mustType.toLowerCase())}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Select
export function Select({ value, onValueChange, options, className, prefix, ariaLabel, placeholder }: {
  value: string;
  onValueChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  prefix?: string;
  ariaLabel?: string;
  /** Shown while nothing is chosen (value ""), when "" is not one of the options. */
  placeholder?: string;
}) {
  // Radix Select can't hold an empty value, so "" is stored as "__all".
  const enc = (v: string) => (v === "" && !placeholder ? "__all" : v);
  return (
    <SelectPrimitive.Root value={enc(value)} onValueChange={(v) => onValueChange(v === "__all" ? "" : v)}>
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          "inline-flex h-8.5 max-md:h-10 items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] shadow-xs cursor-pointer",
          "focus:border-blue-500 focus:ring-3 focus:ring-blue-500/15 data-[placeholder]:text-slate-400",
          className,
        )}
      >
        <span className="truncate">
          {prefix && <span className="text-slate-500">{prefix} </span>}
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon>
          <ChevronDown className="size-3.5 text-slate-500" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4} className="z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-1rem)] overflow-hidden rounded-md border border-slate-200 bg-white p-1 shadow-lg">
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={enc(o.value)}
                className="relative flex h-8 max-md:h-10 cursor-pointer select-none items-center rounded px-2 pr-7 text-[13px] outline-none data-[highlighted]:bg-slate-100"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2">
                  <Check className="size-3.5" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

// ------------------------------------------------------------ DropdownMenu
export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;
export const DropdownMenuGroup = DropdownPrimitive.Group;

export function DropdownMenuContent({ className, ...props }: React.ComponentProps<typeof DropdownPrimitive.Content>) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        sideOffset={4}
        align="end"
        className={cn("z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg", className)}
        {...props}
      />
    </DropdownPrimitive.Portal>
  );
}

export function DropdownMenuLabel({ children }: { children: React.ReactNode }) {
  return <DropdownPrimitive.Label className="px-2 py-1.5 text-[12px] font-medium text-slate-500">{children}</DropdownPrimitive.Label>;
}

export function DropdownMenuCheckboxItem({ checked, onCheckedChange, children, disabled }: { checked: boolean; onCheckedChange: (v: boolean) => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <DropdownPrimitive.CheckboxItem
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      onSelect={(e) => e.preventDefault()}
      className="relative flex h-8 max-md:h-10 cursor-pointer select-none items-center rounded pl-7 pr-2 text-[13px] outline-none data-[highlighted]:bg-slate-100 data-[disabled]:opacity-50"
    >
      <DropdownPrimitive.ItemIndicator className="absolute left-2">
        <Check className="size-3.5" />
      </DropdownPrimitive.ItemIndicator>
      {children}
    </DropdownPrimitive.CheckboxItem>
  );
}

export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof DropdownPrimitive.Item>) {
  return (
    <DropdownPrimitive.Item
      className={cn(
        "flex h-8 max-lg:h-10 cursor-pointer select-none items-center gap-2 rounded px-2 text-[13px] outline-none data-[highlighted]:bg-slate-100 [&_svg]:size-4 [&_svg]:text-slate-500",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuSeparator() {
  return <DropdownPrimitive.Separator className="my-1 h-px bg-slate-200" />;
}
