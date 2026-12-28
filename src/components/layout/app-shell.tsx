"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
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
  Lock,
  Sparkles,
  AlertTriangle,
  TrendingUp,
  User,
  Sun,
  Moon,
  Monitor,
} from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { VellumLogo, VellumMark } from "@/components/brand/vellum-brand";
import { useThemeCustomization } from "./theme-provider";
import { COLOR_SCHEMES } from "@/lib/theme/palettes";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { QuickEntryDialog } from "@/components/finance/quick-entry-dialog";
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
import {
  DEFAULT_HIDDEN_FEATURES,
  type HiddenFeatures,
} from "@/lib/household/visibility";
import type { SubscriptionStatus } from "@/lib/saas/plans";
import { toast } from "sonner";

interface AppShellProps {
  children: React.ReactNode;
  householdName: string;
  activeHouseholdId: string;
  households: HouseholdSummary[];
  baseCurrency: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: HouseholdRole;
  unreadNotifications?: number;
  enabledModules?: HouseholdModules;
  isSuperAdmin?: boolean;
  hiddenFeatures?: HiddenFeatures;
  subscription?: {
    planName: string;
    effectiveStatus: SubscriptionStatus;
    trialDaysLeft: number;
    daysLeft: number | null;
    isReadOnly: boolean;
    isUnlimited?: boolean;
  };
  userSettings?: UserAppearanceSettings;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/income", label: "Income", icon: TrendingUp },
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
  userId,
  userName,
  userEmail,
  userRole,
  unreadNotifications = 0,
  enabledModules = DEFAULT_HOUSEHOLD_MODULES,
  isSuperAdmin = false,
  hiddenFeatures = DEFAULT_HIDDEN_FEATURES,
  subscription,
  userSettings,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [locked, setLocked] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickMode, setQuickMode] = useState<"expense" | "income">("expense");
  const {
    colorScheme,
    uiRadius,
    setColorScheme,
    hydrateFromServer,
    persistThemeMode,
  } = useThemeCustomization();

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

  const hiddenSet = new Set(isSuperAdmin ? [] : hiddenFeatures.hidden_sections);

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    const sectionKey = item.href.replace(/^\//, "");
    if (hiddenSet.has(sectionKey)) return false;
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
    const sectionKey = item.href.replace(/^\//, "");
    if (hiddenSet.has(sectionKey)) return false;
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

  const firstName = (userName || userEmail.split("@")[0] || "User").trim().split(/\s+/)[0] ?? "User";
  const circleShape = uiRadius === "sharp" ? "rounded-md" : "rounded-full";
  const activeSchemeObj = COLOR_SCHEMES.find((s) => s.id === colorScheme);

  const billingBadgeLabel = subscription?.isUnlimited
    ? "∞"
    : subscription?.effectiveStatus === "expired"
      ? "Expired"
      : subscription?.daysLeft != null
        ? `${subscription.daysLeft}d left`
        : "Active";

  const billingBadgeVariant =
    subscription?.isUnlimited || subscription?.effectiveStatus === "active"
      ? "success"
      : subscription?.effectiveStatus === "trialing"
        ? "info"
        : subscription?.effectiveStatus === "expired"
          ? "destructive"
          : "warning";

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar (Avatar & Log out moved to top-right header) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card">
        <div className="flex h-16 items-center gap-2 px-3 border-b border-border">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-secondary/70 transition-colors text-left cursor-pointer"
                disabled={switching}
              >
                <VellumLogo
                  compact
                  subtitle={`${householdName} · ${baseCurrency}`}
                  className="flex-1"
                />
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
                <Link href="/onboarding" className="flex items-start gap-2">
                  <Plus className="h-4 w-4 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="leading-tight">Create / Join Household</p>
                    <p className="text-[10px] text-muted-foreground leading-tight mt-0.5">
                      New household requires separate license
                    </p>
                  </div>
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
      </aside>

      {/* Main content area */}
      <div className="flex flex-1 flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-2 border-b border-border bg-card/95 backdrop-blur px-3 sm:px-6">
          {/* Left: Brand mark (mobile) + Household name */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <VellumMark className="h-7 w-7 lg:hidden shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-sm font-semibold truncate">{householdName}</p>
                {households.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="lg:hidden inline-flex shrink-0 items-center rounded border border-border px-1.5 py-0.5 text-[10px] font-medium hover:bg-secondary cursor-pointer"
                      >
                        <ChevronsUpDown className="h-3 w-3" />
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
                          {hh.id === activeHouseholdId ? (
                            <Check className="h-3.5 w-3.5 text-primary" />
                          ) : null}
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
              <p className="hidden sm:block text-[11px] text-muted-foreground truncate">
                Base currency: {baseCurrency} · {ROLE_LABELS[userRole]}
              </p>
              <p className="sm:hidden text-[10px] text-muted-foreground truncate">
                {baseCurrency}
              </p>
            </div>
          </div>

          {/* Right: Quick Add "+", PWA, Lock, Alerts, Avatar Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Quick Add (+) Button */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Quick add expense or income"
                  title="Quick add expense or income"
                  className={cn(
                    "inline-flex h-9 w-9 items-center justify-center bg-primary text-primary-foreground shadow-sm transition-all hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    circleShape
                  )}
                >
                  <Plus className="h-5 w-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Quick Add
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => {
                    setQuickMode("expense");
                    setQuickOpen(true);
                  }}
                  className="py-2.5"
                >
                  <Receipt className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <p className="font-medium text-sm leading-tight">Add Expense</p>
                    <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                      Record purchase or bill
                    </p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setQuickMode("income");
                    setQuickOpen(true);
                  }}
                  className="py-2.5"
                >
                  <TrendingUp className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <p className="font-medium text-sm leading-tight">Add Income</p>
                    <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
                      Household or side income
                    </p>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <PwaRegister />

            <Button
              variant="ghost"
              size="icon"
              className="hidden sm:inline-flex h-9 w-9"
              aria-label="Lock app"
              title="Lock app (if PIN enabled)"
              onClick={() => setLocked(true)}
            >
              <Lock className="h-4 w-4" />
            </Button>

            <Link
              href="/notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-secondary text-foreground transition-colors"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 ? (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-destructive" />
              ) : null}
            </Link>

            {/* User Avatar Logo & Account Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Open account menu"
                  title={userName || userEmail}
                  className={cn(
                    "inline-flex h-9 w-9 items-center justify-center bg-primary/15 text-xs font-bold text-primary ring-1 ring-border transition-all hover:ring-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    circleShape
                  )}
                >
                  {getInitials(userName || userEmail)}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 p-1.5">
                {/* Greeting */}
                <div className="px-2.5 py-2">
                  <p className="text-sm font-semibold text-foreground truncate">
                    Hi, {firstName}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {userEmail} · {ROLE_LABELS[userRole]}
                  </p>
                </div>

                <DropdownMenuSeparator />

                {/* Account */}
                <DropdownMenuItem asChild>
                  <Link href="/settings?tab=account" className="flex items-center gap-2.5">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span>Account</span>
                  </Link>
                </DropdownMenuItem>

                {/* Settings + Sub-links */}
                <div>
                  <DropdownMenuItem asChild>
                    <Link href="/settings?tab=household" className="flex items-center gap-2.5">
                      <Settings className="h-4 w-4 text-muted-foreground" />
                      <span>Settings</span>
                    </Link>
                  </DropdownMenuItem>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-9 pr-2 pb-1.5 text-[11px] text-muted-foreground">
                    <DropdownMenuItem asChild className="px-1 py-0.5 text-[11px] text-muted-foreground focus:text-foreground">
                      <Link href="/settings?tab=members">Users</Link>
                    </DropdownMenuItem>
                    <span className="opacity-40">·</span>
                    <DropdownMenuItem asChild className="px-1 py-0.5 text-[11px] text-muted-foreground focus:text-foreground">
                      <Link href="/settings?tab=appearance">Appearance</Link>
                    </DropdownMenuItem>
                    <span className="opacity-40">·</span>
                    <DropdownMenuItem asChild className="px-1 py-0.5 text-[11px] text-muted-foreground focus:text-foreground">
                      <Link href="/settings?tab=currencies">Currencies</Link>
                    </DropdownMenuItem>
                  </div>
                </div>

                {/* Billing and Plan */}
                <DropdownMenuItem asChild className="justify-between">
                  <Link href="/settings?tab=billing" className="flex items-center justify-between w-full gap-2">
                    <span className="flex items-center gap-2.5">
                      <CreditCard className="h-4 w-4 text-muted-foreground" />
                      <span>Billing and Plan</span>
                    </span>
                    <Badge variant={billingBadgeVariant} className="px-1.5 py-0 text-[10px] tabular-nums">
                      {billingBadgeLabel}
                    </Badge>
                  </Link>
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                {/* Colour Scheme inline selector */}
                <div className="px-2.5 py-2 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-foreground">Colour Scheme</span>
                    <span className="text-muted-foreground truncate max-w-[130px]">
                      {activeSchemeObj?.name ?? colorScheme}
                    </span>
                  </div>
                  <div className="grid grid-cols-9 gap-1.5">
                    {COLOR_SCHEMES.map((scheme) => {
                      const active = colorScheme === scheme.id;
                      const swatchColor =
                        resolvedTheme === "dark" ? scheme.darkSwatch : scheme.lightSwatch;
                      return (
                        <button
                          key={scheme.id}
                          type="button"
                          title={scheme.name}
                          aria-label={`Set colour scheme to ${scheme.name}`}
                          onClick={() => {
                            setColorScheme(scheme.id, true);
                            toast.success(`Colour scheme: ${scheme.name}`);
                          }}
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer",
                            active ? "ring-2 ring-ring ring-offset-1 ring-offset-popover" : ""
                          )}
                          style={{ backgroundColor: swatchColor }}
                        >
                          {active ? <Check className="h-3 w-3 text-white drop-shadow" /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Theme Mode Toggle */}
                <div className="px-2.5 pb-2 pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-foreground">Theme</span>
                  <div className="inline-flex items-center rounded-lg border border-border bg-secondary/60 p-0.5">
                    {(
                      [
                        { id: "light", label: "Light", icon: Sun },
                        { id: "dark", label: "Dark", icon: Moon },
                        { id: "system", label: "System", icon: Monitor },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => {
                      const active = theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          title={`${label} mode`}
                          aria-label={`${label} mode`}
                          onClick={() => {
                            setTheme(id);
                            void persistThemeMode(id);
                          }}
                          className={cn(
                            "inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors cursor-pointer",
                            active
                              ? "bg-card text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <DropdownMenuSeparator />

                {/* Lock (mobile shortcut) */}
                <DropdownMenuItem
                  className="sm:hidden"
                  onClick={() => setLocked(true)}
                >
                  <Lock className="h-4 w-4 text-muted-foreground" />
                  <span>Lock App</span>
                </DropdownMenuItem>

                {/* Log out */}
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Log out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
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
                <Link href="/settings?tab=billing">View Plans &amp; Upgrade</Link>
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
                <Link href="/settings?tab=billing">Upgrade Now</Link>
              </Button>
            </div>
          </div>
        ) : null}

        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>

        <QuickEntryDialog
          open={quickOpen}
          onOpenChange={setQuickOpen}
          mode={quickMode}
          onModeChange={setQuickMode}
          householdId={activeHouseholdId}
          userId={userId}
          baseCurrency={baseCurrency}
        />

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
