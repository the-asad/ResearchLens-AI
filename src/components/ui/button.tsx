import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "evidence";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-action text-surface bg-linear-to-b from-white/14 to-white/0 shadow-action hover:bg-action-hover",
  secondary: "bg-surface text-foreground shadow-raised hover:bg-white hover:shadow-raised-hover",
  ghost: "text-muted hover:text-foreground hover:bg-foreground/6",
  danger: "text-danger hover:bg-danger-soft",
  /** Leads to a source: a page, a passage, a file. */
  evidence: "bg-accent-soft text-accent-ink hover:bg-accent hover:text-accent-foreground",
};
const sizes: Record<Size, string> = {
  sm: "h-11 px-3.5 text-sm gap-1.5 md:h-9",
  md: "h-11 px-4 text-[15px] gap-2",
  lg: "h-12 px-6 text-base gap-2",
};

export function buttonClasses(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex items-center justify-center rounded-[11px] font-medium whitespace-nowrap transition-[background-color,box-shadow,color,transform] duration-[160ms] ease-[var(--ease-out)] active:scale-[0.98] disabled:pointer-events-none disabled:bg-surface-muted disabled:text-muted disabled:bg-none disabled:shadow-none",
    variants[variant],
    sizes[size],
    className,
  );
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }
>(function Button({ variant, size, className, ...props }, ref) {
  return <button ref={ref} className={buttonClasses(variant, size, className)} {...props} />;
});
