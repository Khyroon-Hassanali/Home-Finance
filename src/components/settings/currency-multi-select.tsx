"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CURRENCIES } from "@/lib/finance/money";

interface SearchResultItem {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  is_crypto: boolean;
}

interface CurrencyMultiSelectProps {
  kind: "fiat" | "crypto";
  selected: string[];
  onChange: (next: string[]) => void;
  lockedCodes?: string[];
  baseCurrency?: string;
  liveRatesToBase?: Record<string, number>;
  disabled?: boolean;
  placeholder?: string;
  label: string;
  description: string;
}

export function CurrencyMultiSelect({
  kind,
  selected,
  onChange,
  lockedCodes = [],
  baseCurrency,
  liveRatesToBase = {},
  disabled = false,
  placeholder,
  label,
  description,
}: CurrencyMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalizedSelected = Array.from(
    new Set([...lockedCodes.map((c) => c.toUpperCase()), ...selected.map((c) => c.toUpperCase())])
  );

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    function handleMouseDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Focus search input when opening
  useEffect(() => {
    if (open) {
      window.setTimeout(() => searchInputRef.current?.focus(), 30);
    }
  }, [open]);

  // Debounced AJAX search
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          kind,
          q: query.trim(),
          limit: "40",
        });
        const res = await fetch(`/api/currencies/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as { items?: SearchResultItem[] };
        if (Array.isArray(data.items)) {
          setItems(data.items);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setItems([]);
        }
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, kind, query]);

  function toggleCode(code: string, checked: boolean) {
    const upper = code.toUpperCase();
    if (lockedCodes.map((c) => c.toUpperCase()).includes(upper)) return;
    if (checked) {
      onChange(Array.from(new Set([...normalizedSelected, upper])));
    } else {
      onChange(normalizedSelected.filter((c) => c !== upper));
    }
  }

  return (
    <div ref={containerRef} className="space-y-2.5">
      <div>
        <Label className="text-sm font-semibold">{label}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>

      {/* Dropdown Trigger */}
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-secondary/40 focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        >
          <span className="truncate text-foreground">
            {normalizedSelected.length > 0
              ? `${normalizedSelected.length} ${kind === "crypto" ? "crypto" : "currency"} ${
                  normalizedSelected.length === 1 ? "option" : "options"
                } selected`
              : placeholder ?? `Search & select ${kind === "crypto" ? "crypto assets" : "currencies"}...`}
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>

        {/* AJAX Search Dropdown Panel */}
        {open ? (
          <div className="absolute left-0 right-0 z-40 mt-1.5 rounded-xl border border-border bg-popover shadow-xl overflow-hidden">
            <div className="flex items-center gap-2 border-b border-border bg-card px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  kind === "crypto"
                    ? "Search BTC, SOL, USDC, Solana..."
                    : "Search USD, EUR, QAR, Shilling..."
                }
                className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
              />
              {loading ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
              ) : query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
              {items.length === 0 && !loading ? (
                <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                  No matching {kind === "crypto" ? "crypto assets" : "currencies"} found.
                </p>
              ) : (
                items.map((item) => {
                  const isLocked = lockedCodes.map((c) => c.toUpperCase()).includes(item.code);
                  const checked = isLocked || normalizedSelected.includes(item.code);
                  const rate =
                    kind === "fiat" && baseCurrency && item.code !== baseCurrency
                      ? liveRatesToBase[item.code]
                      : null;
                  const rateText =
                    rate && Number.isFinite(rate)
                      ? rate >= 0.01
                        ? `1 ${item.code} = ${rate.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} ${baseCurrency}`
                        : `1 ${baseCurrency} = ${(1 / rate).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} ${item.code}`
                      : null;

                  return (
                    <label
                      key={item.code}
                      className={`flex items-start gap-3 rounded-lg px-2.5 py-2.5 text-xs transition-colors ${
                        isLocked ? "opacity-80" : "cursor-pointer hover:bg-secondary/70"
                      } ${checked ? "bg-accent/35" : ""}`}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={isLocked || disabled}
                        onCheckedChange={(val) => toggleCode(item.code, val === true)}
                        className="mt-0.5"
                      />
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-medium text-foreground">
                            {item.code} — {item.name}{" "}
                            <span className="text-muted-foreground">({item.symbol})</span>
                          </p>
                          {isLocked ? (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                              Base
                            </Badge>
                          ) : null}
                        </div>
                        {rateText ? (
                          <p className="font-handwriting text-[11px] text-muted-foreground tabular-nums mt-0.5">
                            {rateText}
                          </p>
                        ) : null}
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Selected Chips */}
      {normalizedSelected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {normalizedSelected.map((code) => {
            const isLocked = lockedCodes.map((c) => c.toUpperCase()).includes(code);
            const info = CURRENCIES[code];
            return (
              <Badge
                key={code}
                variant={isLocked ? "default" : "secondary"}
                className="gap-1.5 py-1 pl-2.5 pr-1.5 text-xs font-medium"
              >
                <span>
                  {code}
                  {info?.symbol && info.symbol !== code ? ` (${info.symbol})` : ""}
                </span>
                {isLocked ? (
                  <span className="text-[10px] opacity-80 pr-1">Base</span>
                ) : !disabled ? (
                  <button
                    type="button"
                    aria-label={`Remove ${code}`}
                    onClick={() => toggleCode(code, false)}
                    className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
              </Badge>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
