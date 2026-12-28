import { cn } from "@/lib/utils";

/**
 * Standalone folded V monogram paired with minimal brushed brass roofline —
 * intentionally free of any enclosing container per the Vellum Brand Identity Kit.
 */
export function VellumMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0 text-[#2B211A] dark:text-[#F3EDE2]", className)}
      aria-hidden="true"
    >
      {/* Brushed brass roofline */}
      <path
        d="M27 19L41 7L57 19V38"
        stroke="#A4854D"
        strokeWidth="4.2"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* Folded V monogram */}
      <path
        d="M7 18H19L29 37L39 22H51L33 49H22L7 18Z"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinejoin="miter"
        fill="none"
      />
      <path
        d="M17 18L28 39"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="square"
      />
    </svg>
  );
}

interface VellumLogoProps {
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

export function VellumLogo({ subtitle, compact = false, className }: VellumLogoProps) {
  return (
    <div className={cn("flex items-center gap-2.5 min-w-0", className)}>
      <VellumMark className={compact ? "h-7 w-7" : "h-8 w-8"} />
      <div className="min-w-0 leading-tight">
        <p
          className={cn(
            "font-serif uppercase tracking-[0.14em] text-foreground truncate",
            compact ? "text-sm font-normal" : "text-base font-normal"
          )}
        >
          Vellum
        </p>
        {subtitle ? (
          <p className="text-[11px] text-muted-foreground truncate">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );
}
