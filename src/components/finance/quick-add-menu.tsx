"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarClock,
  Plus,
  Receipt,
  Scale,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface QuickAddMenuProps {
  circleShape: string;
  onOpenQuickEntry: (mode: "expense" | "income") => void;
}

interface QuickAddAction {
  id: string;
  title: string;
  subtitle: string;
  icon: typeof Receipt;
  kind: "quick" | "route";
  quickMode?: "expense" | "income";
  href?: string;
}

const QUICK_ADD_ACTIONS: QuickAddAction[] = [
  {
    id: "expense",
    title: "Record Expense",
    subtitle: "Log spending from an envelope",
    icon: Receipt,
    kind: "quick",
    quickMode: "expense",
  },
  {
    id: "income",
    title: "Record Income",
    subtitle: "Add incoming household funds",
    icon: TrendingUp,
    kind: "quick",
    quickMode: "income",
  },
  {
    id: "transfer",
    title: "Transfer Funds",
    subtitle: "Move money between accounts",
    icon: ArrowLeftRight,
    kind: "route",
    href: "/accounts?action=transfer",
  },
  {
    id: "reallocate",
    title: "Reallocate Envelope",
    subtitle: "Shift budget between categories",
    icon: Wallet,
    kind: "route",
    href: "/envelopes?action=transfer",
  },
  {
    id: "debt",
    title: "Log Debt or IOU",
    subtitle: "Track lent or borrowed money",
    icon: Scale,
    kind: "route",
    href: "/debts?action=new",
  },
  {
    id: "bill",
    title: "Add Bill or Request",
    subtitle: "Schedule renewal or household need",
    icon: CalendarClock,
    kind: "route",
    href: "/bills?action=new",
  },
];

export function QuickAddMenu({ circleShape, onOpenQuickEntry }: QuickAddMenuProps) {
  const router = useRouter();
  const pathname = usePathname();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [anchorPos, setAnchorPos] = useState<{ top: number; right: number } | null>(null);

  const measureAnchor = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    setAnchorPos({
      top: rect.bottom + 8,
      right: Math.max(16, window.innerWidth - rect.right),
    });
  }, []);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const closeMenu = useCallback(() => {
    clearTimers();
    setOpen(false);
    setVisible(false);
    closeTimerRef.current = window.setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, 150);
  }, [clearTimers]);

  const openMenu = useCallback(() => {
    clearTimers();
    measureAnchor();
    setOpen(true);
    setMounted(true);
    rafRef.current = window.requestAnimationFrame(() => {
      setVisible(true);
      rafRef.current = null;
    });
  }, [clearTimers, measureAnchor]);

  const toggleMenu = useCallback(() => {
    if (open) closeMenu();
    else openMenu();
  }, [open, openMenu, closeMenu]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (open) closeMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!mounted) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }
    function onResize() {
      measureAnchor();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [mounted, closeMenu, measureAnchor]);

  function handleSelect(action: QuickAddAction) {
    closeMenu();
    if (action.kind === "quick" && action.quickMode) {
      onOpenQuickEntry(action.quickMode);
      return;
    }
    if (action.kind === "route" && action.href) {
      router.push(action.href);
    }
  }

  const actionRows = (
    <div className="divide-y divide-[#24221F]">
      {QUICK_ADD_ACTIONS.map((action) => {
        const Icon = action.icon;
        return (
          <button
            key={action.id}
            type="button"
            role="menuitem"
            onClick={() => handleSelect(action)}
            className="flex min-h-[52px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors duration-150 hover:bg-[#1C1D20] active:bg-[#1C1D20] focus-visible:bg-[#1C1D20] focus-visible:outline-none cursor-pointer"
          >
            <Icon className="h-[18px] w-[18px] shrink-0 text-[#A4854D]" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-tight text-[#F3EDE2] truncate">
                {action.title}
              </p>
              <p className="mt-0.5 text-xs leading-snug text-[#8C857B] truncate">
                {action.subtitle}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Quick add"
        aria-expanded={open}
        aria-haspopup="menu"
        title="Quick add"
        onClick={toggleMenu}
        className={cn(
          "inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center bg-primary text-primary-foreground shadow-sm transition-all hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
          circleShape
        )}
      >
        <Plus className={cn("h-5 w-5 transition-transform duration-150", open && "rotate-45")} />
      </button>

      {mounted && typeof document !== "undefined"
        ? createPortal(
            <>
              {/* Subtle blurred backdrop */}
              <div
                aria-hidden="true"
                onClick={closeMenu}
                className={cn(
                  "fixed inset-0 z-50 bg-black/55 backdrop-blur-[3px] md:bg-black/25 md:backdrop-blur-[2px] transition-opacity duration-150",
                  visible ? "opacity-100" : "opacity-0"
                )}
              />

              {/* Mobile slide-up bottom sheet (< 768px) */}
              <div
                role="menu"
                aria-label="Quick add actions"
                className={cn(
                  "md:hidden fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 overflow-hidden rounded-[12px] border border-[#2A2824] bg-[#141517] shadow-2xl transition-[transform,opacity] duration-150 ease-out",
                  visible ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
                )}
              >
                <div className="flex justify-center pt-2.5 pb-1">
                  <div className="h-1 w-9 rounded-full bg-[#2A2824]" />
                </div>
                <div className="flex items-center justify-between border-b border-[#24221F] px-4 pb-2.5 pt-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B]">
                    Quick Add
                  </p>
                  <button
                    type="button"
                    aria-label="Close quick add menu"
                    onClick={closeMenu}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#8C857B] transition-colors hover:bg-[#1C1D20] hover:text-[#F3EDE2] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {actionRows}
              </div>

              {/* Desktop compact popover card (>= 768px) */}
              <div
                role="menu"
                aria-label="Quick add actions"
                style={{ top: anchorPos?.top ?? 64, right: anchorPos?.right ?? 24 }}
                className={cn(
                  "hidden md:block fixed z-50 w-[332px] overflow-hidden rounded-[12px] border border-[#2A2824] bg-[#141517] shadow-2xl origin-top-right transition-[transform,opacity] duration-150 ease-out",
                  visible
                    ? "opacity-100 scale-100 translate-y-0"
                    : "opacity-0 scale-95 -translate-y-1"
                )}
              >
                <div className="flex items-center justify-between border-b border-[#24221F] px-4 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B]">
                    Quick Add
                  </p>
                </div>
                {actionRows}
              </div>
            </>,
            document.body
          )
        : null}
    </>
  );
}
