"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Landmark,
  Wallet,
  HandCoins,
  PiggyBank,
  Receipt,
  ArrowLeftRight,
  ScrollText,
  BarChart3,
  Bell,
  Settings,
  CreditCard,
  ChevronsUpDown,
  Check,
  Plus,
  LogOut,
  ShieldCheck,
  Lock,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";
import { useThemeCustomization } from "./theme-provider";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/lib/supabase/client";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/auth/permissions";
import type { HouseholdSummary, UserAppearanceSettings } from "@/lib/auth/session";
import {
  DEFAULT_HOUSEHOLD_MODULES,
  getBudgetSectionLabel,
  type HouseholdModules,
} from "@/lib/household/modules";
import type { SubscriptionStatus } from "@/lib/saas/plans";
import { toast } from "sonner";

interface AppShellProps {
  children: React.ReactNode;
  householdName: string;
  activeHouseholdId: string;
  households: HouseholdSummary[];
  baseCurrency: string;
  userName: string;
  userEmail: string;
  userRole: HouseholdRole;
  unreadNotifications?: number;
  enabledModules?: HouseholdModules;
  subscription?: {
    planName: string;
    effectiveStatus: SubscriptionStatus;
    trialDaysLeft: number;
    isReadOnly: boolean;
    isUnlimited?: boolean;
  };
  userSettings?: UserAppearanceSettings;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/envelopes", label: "Envelopes", icon: Wallet },
  { href: "/custody", label: "Cash Custody", icon: HandCoins },
  { href: "/savings", label: "Savings", icon: PiggyBank },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/requests", label: "Requests", icon: ArrowLeftRight },
  { href: "/timeline", label: "Ledger", icon: ScrollText },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/notifications", label: "Alerts", icon: Bell },
  { href: "/billing", label: "Billing & Plan", icon: CreditCard },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/envelopes", label: "Envelopes", icon: Wallet },
  { href: "/custody", label: "Custody", icon: HandCoins },
  { href: "/savings", label: "Savings", icon: PiggyBank },
];

export function AppShell({
  children,
  householdName,
  activeHouseholdId,
  households,
  baseCurrency,
  userName,
  userEmail,
  userRole,
  unreadNotifications = 0,
  enabledModules = DEFAULT_HOUSEHOLD_MODULES,
  subscription,
  userSettings,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [locked, setLocked] = useState(false);
  const [switching, setSwitching] = useState(false);
  const { hydrateFromServer } = useThemeCustomization();

  useEffect(() => {
    if (userSettings) {
      hydrateFromServer({
        colorScheme: userSettings.color_scheme,
        uiRadius: userSettings.ui_radius,
        uiDensity: userSettings.ui_density,
      });
    }
  }, [userSettings, hydrateFromServer]);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  async function handleSwitchHousehold(targetId: string) {
    if (targetId === activeHouseholdId || switching) return;
    setSwitching(true);
    try {
      const res = await fetch("/api/household/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId: targetId }),
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        toast.error(d.error ?? "Could not switch household");
        return;
      }
      toast.success("Switched household workspace");
      router.refresh();
    } finally {
      setSwitching(false);
    }
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (item.href === "/envelopes") return enabledModules.envelopes || enabledModules.budgets;
    if (item.href === "/custody") return enabledModules.cash_custody || enabledModules.daily_reconciliation;
    if (item.href === "/savings") return enabledModules.savings_approvals;
    if (item.href === "/requests") return enabledModules.money_requests;
    return true;
  }).map((item) =>
    item.href === "/envelopes"
      ? { ...item, label: getBudgetSectionLabel(enabledModules) }
      : item
  );

  const visibleMobileNav = MOBILE_NAV.filter((item) => {
    if (item.href === "/envelopes") return enabledModules.envelopes || enabledModules.budgets;
    if (item.href === "/custody") return enabledModules.cash_custody || enabledModules.daily_reconciliation;
    if (item.href === "/savings") return enabledModules.savings_approvals;
    return true;
  }).map((item) =>
    item.href === "/envelopes"
      ? { ...item, label: enabledModules.envelopes && !enabledModules.budgets ? "Envelopes" : "Budgets" }
      : item
  );

  const showTrialBanner =
    subscription &&
    !subscription.isUnlimited &&
    subscription.effectiveStatus === "trialing" &&
    pathname !== "/billing";
  const showExpiredBanner =
    subscription &&
    !subscription.isUnlimited &&
    subscription.isReadOnly &&
    pathname !== "/billing";

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card">
        <div className="flex h-16 items-center gap-2 px-3 border-b border-border">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-secondary/70 transition-colors text-left cursor-pointer"
                disabled={switching}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold tracking-tight truncate">HearthLedger</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {householdName} · {baseCurrency}
                  </p>
                </div>
                <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Households
              </DropdownMenuLabel>
              {households.map((hh) => (
                <DropdownMenuItem
                  key={hh.id}
                  onClick={() => void handleSwitchHousehold(hh.id)}
                  className="justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-sm">{hh.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {hh.base_currency} · {ROLE_LABELS[hh.role]}
                    </p>
                  </div>
                  {hh.id === activeHouseholdId ? (
                    <Check className="h-4 w-4 shrink-0 text-primary" />
                  ) : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/onboarding" className="flex items-center gap-2">
                  <Plus className="h-4 w-4" />
                  Create / Join Household
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.href === "/notifications" && unreadNotifications > 0 ? (
                  <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
                    {unreadNotifications}
                  </Badge>
                ) : item.href === "/billing" && subscription?.isUnlimited ? (
                  <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                    ∞
                  </Badge>
                ) : item.href === "/billing" && subscription?.effectiveStatus === "trialing" ? (
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] border-primary/30 text-primary">
                    {subscription.trialDaysLeft}d
                  </Badge>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-3 space-y-2">
          <div className="flex items-center gap-2.5 rounded-lg bg-secondary/60 px-3 py-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
              {getInitials(userName || userEmail)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{userName}</p>
              <p className="truncate text-[11px] text-muted-foreground">{ROLE_LABELS[userRole]}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground hover:text-destructive"
            onClick={handleSignOut}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-card/90 backdrop-blur px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground lg:hidden">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold truncate">{householdName}</p>
                {households.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="lg:hidden inline-flex items-center rounded border border-border px-1.5 py-0.5 text-[10px] font-medium hover:bg-secondary"
                      >
                        Switch <ChevronsUpDown className="h-3 w-3 ml-0.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56">
                      {households.map((hh) => (
                        <DropdownMenuItem
                          key={hh.id}
                          onClick={() => void handleSwitchHousehold(hh.id)}
                          className="justify-between"
                        >
                          <span className="truncate">{hh.name}</span>
                          {hh.id === activeHouseholdId ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link href="/onboarding">+ Create / Join</Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Base currency: {baseCurrency} · {ROLE_LABELS[userRole]}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <PwaRegister />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Lock app"
              title="Lock app (if PIN enabled)"
              onClick={() => setLocked(true)}
            >
              <Lock className="h-4 w-4" />
            </Button>
            <Link
              href="/notifications"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-secondary text-foreground"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 ? (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-destructive" />
              ) : null}
            </Link>
            <ThemeToggle />
          </div>
        </header>

        {showTrialBanner ? (
          <div className="border-b border-primary/20 bg-accent/60 px-4 sm:px-6 py-2">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 font-medium text-accent-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>
                  {subscription.planName} Free Trial:{" "}
                  <strong>
                    {subscription.trialDaysLeft}{" "}
                    {subscription.trialDaysLeft === 1 ? "day" : "days"} remaining
                  </strong>
                </span>
              </span>
              <Button asChild size="sm" className="h-7 px-3 text-xs">
                <Link href="/billing">View Plans &amp; Upgrade</Link>
              </Button>
            </div>
          </div>
        ) : null}

        {showExpiredBanner ? (
          <div className="border-b border-warning/30 bg-warning/15 px-4 sm:px-6 py-2.5">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 font-medium text-foreground">
                <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
                <span>
                  Your 14-day free trial has ended. Your financial history remains viewable and
                  exportable — upgrade in Billing to resume inviting members and full updates.
                </span>
              </span>
              <Button asChild size="sm" className="h-7 px-3 text-xs">
                <Link href="/billing">Upgrade Now</Link>
              </Button>
            </div>
          </div>
        ) : null}

        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
        <AppLockGate
          lockedExternal={locked}
          onUnlock={() => setLocked(false)}
          onLockChange={setLocked}
        />
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-40 flex h-16 items-center justify-around border-t border-border bg-card/95 backdrop-blur lg:hidden px-1">
        {visibleMobileNav.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors min-w-[60px]",
                active ? "text-primary" : "text-muted-foreground"
              )}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
