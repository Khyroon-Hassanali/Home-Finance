import { formatBaseEquivalent, formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils";

interface ForeignAmountProps {
  amount: string | number;
  currency: string;
  baseCurrency: string;
  ratesToBase: Record<string, number>;
  className?: string;
  amountClassName?: string;
  signed?: boolean;
  align?: "left" | "right";
}

/**
 * Displays a monetary figure in its original currency and, when foreign,
 * renders the live base-currency equivalent & FX rate directly beneath it
 * in a small italic handwriting-style caption to 2 decimal places.
 */
export function ForeignAmount({
  amount,
  currency,
  baseCurrency,
  ratesToBase,
  className,
  amountClassName,
  signed = false,
  align = "left",
}: ForeignAmountProps) {
  const rate = ratesToBase[currency.toUpperCase()] ?? null;
  const eq = formatBaseEquivalent(amount, currency, baseCurrency, rate);

  return (
    <div className={cn("inline-flex flex-col", align === "right" ? "items-end text-right" : "items-start text-left", className)}>
      <span className={cn("tabular-nums", amountClassName)}>
        {formatMoney(amount, currency, { signed })}
      </span>
      {eq ? (
        <span className="font-handwriting text-[11px] leading-tight text-muted-foreground tabular-nums mt-0.5">
          ≈ {eq.convertedLabel} ({eq.rateLabel})
        </span>
      ) : null}
    </div>
  );
}
