import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors " +
    "focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-45 " +
    "[&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer select-none max-md:min-h-10",
  {
    variants: {
      variant: {
        default: "bg-slate-900 text-white hover:bg-slate-800 shadow-xs",
        outline: "border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 shadow-xs",
        ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        in: "bg-in text-white hover:bg-green-800 shadow-xs",
        out: "bg-out text-white hover:bg-red-800 shadow-xs",
        danger: "bg-out text-white hover:bg-red-800 shadow-xs",
        link: "text-blue-700 hover:text-blue-800 hover:underline underline-offset-2 px-0 h-auto max-md:min-h-0",
      },
      size: {
        default: "h-8.5 px-3",
        sm: "h-7.5 px-2.5 text-[12.5px]",
        lg: "h-10.5 px-4 text-[14px] font-semibold",
        icon: "size-8 max-md:size-10",
        "icon-sm": "size-7 max-md:size-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : (type ?? "button")}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
