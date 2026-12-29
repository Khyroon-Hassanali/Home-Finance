"use client";

import { useEffect, useMemo, useState } from "react";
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
  CalendarClock,
  Scale,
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
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  RotateCcw,
  X,
  Menu,
} from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { VellumLogo, VellumMark } from "@/components/brand/vellum-brand";
import { useThemeCustomization } from "./theme-provider";
import { COLOR_SCHEMES } from "@/lib/theme/palettes";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { QuickEntryDialog } from "@/components/finance/quick-entry-dialog";
import { AskVellumDialog } from "@/components/finance/ask-vellum-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import type {
  HouseholdSummary,
  SidebarConfig,
  UserAppearanceSettings,
} from "@/lib/auth/session";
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
  userAvatarUrl?: string | null;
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

const DEFAULT_NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, locked: true },
  { href: "/accounts", label: "Accounts", icon: Landmark, locked: false },
  { href: "/income", label: "Income", icon: TrendingUp, locked: false },
  { href: "/envelopes", label: "Envelopes", icon: Wallet, locked: false },
  { href: "/custody", label: "Cash Custody", icon: HandCoins, locked: false },
  { href: "/savings", label: "Savings", icon: PiggyBank, locked: false },
  { href: "/expenses", label: "Expenses", icon: Receipt, locked: false },
  { href: "/bills", label: "Bills", icon: CalendarClock, locked: false },
  { href: "/debts", label: "Debts & IOUs", icon: Scale, locked: false },
  { href: "/requests", label: "Requests", icon: ArrowLeftRight, locked: false },
  { href: "/timeline", label: "Ledger", icon: ScrollText, locked: false },
  { href: "/reports", label: "Reports", icon: BarChart3, locked: false },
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
  userAvatarUrl = null,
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
  const [askOpen, setAskOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [sidebarConfig, setSidebarConfig] = useState<SidebarConfig>(() => ({
    order: userSettings?.sidebar_config?.order ?? [],
    hidden: userSettings?.sidebar_config?.hidden ?? [],
    collapsed: Boolean(userSettings?.sidebar_config?.collapsed),
  }));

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

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  async function persistSidebarConfig(next: SidebarConfig) {
    setSidebarConfig(next);
    const supabase = createClient();
    await supabase
      .from("user_settings")
      .upsert(
        {
          user_id: userId,
          sidebar_config: next,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .then(() => undefined, () => undefined);
  }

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

  const availableNavItems = useMemo(() => {
    const hiddenByAdmin = new Set(isSuperAdmin ? [] : hiddenFeatures.hidden_sections);
    const filtered = DEFAULT_NAV_ITEMS.filter((item) => {
      const sectionKey = item.href.replace(/^\//, "");
      if (hiddenByAdmin.has(sectionKey)) return false;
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

    const dashboard = filtered.find((i) => i.href === "/dashboard")!;
    const rest = filtered.filter((i) => i.href !== "/dashboard");
    const orderIdx = new Map(sidebarConfig.order.map((href, idx) => [href, idx]));
    rest.sort((a, b) => {
      const ai = orderIdx.has(a.href) ? orderIdx.get(a.href)! : 999;
      const bi = orderIdx.has(b.href) ? orderIdx.get(b.href)! : 999;
      return ai - bi;
    });
    return [dashboard, ...rest];
  }, [enabledModules, hiddenFeatures.hidden_sections, isSuperAdmin, sidebarConfig.order]);

  const userHiddenSet = useMemo(
    () => new Set(sidebarConfig.hidden.filter((h) => h !== "/dashboard")),
    [sidebarConfig.hidden]
  );

  const visibleNavItems = availableNavItems.filter((item) => !userHiddenSet.has(item.href));

  function moveNavItem(href: string, delta: -1 | 1) {
    const customizable = availableNavItems.filter((i) => !i.locked).map((i) => i.href);
    const idx = customizable.indexOf(href);
    if (idx === -1) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= customizable.length) return;
    const nextOrder = [...customizable];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved!);
    void persistSidebarConfig({ ...sidebarConfig, order: nextOrder });
  }

  function toggleNavHidden(href: string) {
    if (href === "/dashboard") return;
    const exists = sidebarConfig.hidden.includes(href);
    const nextHidden = exists
      ? sidebarConfig.hidden.filter((h) => h !== href)
      : [...sidebarConfig.hidden, href];
    void persistSidebarConfig({ ...sidebarConfig, hidden: nextHidden });
  }

  const collapsed = sidebarConfig.collapsed;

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

  const renderHouseholdSwitcher = (compactMode: boolean) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex items-center gap-2 rounded-lg hover:bg-secondary/70 transition-colors text-left cursor-pointer",
            compactMode ? "justify-center p-1.5" : "w-full px-2 py-1.5"
          )}
          disabled={switching}
          title={householdName}
        >
          {compactMode ? (
            <VellumMark className="h-8 w-8 shrink-0" />
          ) : (
            <>
              <VellumLogo
                compact
                subtitle={`${householdName} · ${baseCurrency}`}
                className="flex-1 min-w-0"
              />
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </>
          )}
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
  );

  return (
    <div className="flex min-h-screen bg-background">
      {/* Desktop Sidebar (collapsible & customizable; Billing, Alerts, Settings live in top bar / avatar menu) */}
      <aside
        className={cn(
          "hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 border-r border-border bg-card transition-all duration-200 z-40",
          collapsed ? "lg:w-16" : "lg:w-64"
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center border-b border-border gap-1",
            collapsed ? "justify-center px-2" : "px-3"
          )}
        >
          <div className={cn("min-w-0", collapsed ? "flex justify-center" : "flex-1")}>
            {renderHouseholdSwitcher(collapsed)}
          </div>
          {!collapsed ? (
            <button
              type="button"
              onClick={() => void persistSidebarConfig({ ...sidebarConfig, collapsed: true })}
              title="Minimize sidebar"
              aria-label="Minimize sidebar"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-4 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center rounded-lg text-sm font-medium transition-colors",
                  collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2.5",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? <span className="truncate">{item.label}</span> : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-2 space-y-1">
          {collapsed ? (
            <button
              type="button"
              onClick={() => void persistSidebarConfig({ ...sidebarConfig, collapsed: false })}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="flex w-full items-center justify-center rounded-lg px-2 py-2 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setCustomizeOpen(true)}
            title="Customize sidebar"
            className={cn(
              "flex w-full items-center rounded-lg text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer",
              collapsed ? "justify-center px-2 py-2" : "gap-2.5 px-3 py-2"
            )}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            {!collapsed ? <span>Customize Sidebar</span> : null}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer (triggered by tapping top-left Vellum logo) */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-card border-r border-border shadow-xl">
            <div className="flex h-14 items-center justify-between gap-2 border-b border-border px-3">
              <div className="flex-1 min-w-0">{renderHouseholdSwitcher(false)}</div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-secondary cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-border p-3 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setCustomizeOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" />
                <span>Customize Navigation</span>
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main content area */}
      <div
        className={cn(
          "flex flex-1 flex-col min-w-0 transition-all duration-200",
          collapsed ? "lg:pl-16" : "lg:pl-64"
        )}
      >
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-2 border-b border-border bg-card/95 backdrop-blur px-3 sm:px-6">
          {/* Left: Mobile Logo Drawer Trigger + Household name */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden inline-flex items-center gap-1 rounded-lg p-1 hover:bg-secondary transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="h-4 w-4 text-muted-foreground" />
              <VellumMark className="h-7 w-7 shrink-0" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{householdName}</p>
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

            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label="Ask Vellum AI"
              title="Ask Vellum"
              onClick={() => setAskOpen(true)}
            >
              <Sparkles className="h-4 w-4 text-primary" />
            </Button>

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
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 ? (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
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
                    "inline-flex h-9 w-9 overflow-hidden items-center justify-center bg-primary/15 text-xs font-bold text-primary ring-1 ring-border transition-all hover:ring-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                    circleShape
                  )}
                >
                  {userAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={userAvatarUrl}
                      alt={firstName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    getInitials(userName || userEmail)
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 p-1.5">
                <div className="px-2.5 py-2">
                  <p className="text-sm font-semibold text-foreground truncate">
                    Hi, {firstName}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {userEmail} · {ROLE_LABELS[userRole]}
                  </p>
                </div>

                <DropdownMenuSeparator />

                <DropdownMenuItem asChild>
                  <Link href="/settings?tab=account" className="flex items-center gap-2.5">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span>Account</span>
                  </Link>
                </DropdownMenuItem>

                <div>
                  <DropdownMenuItem asChild>
                    <Link href="/settings?tab=household" className="flex items-center gap-2.5">
                      <Settings className="h-4 w-4 text-muted-foreground" />
                      <span>Settings</span>
                    </Link>
                  </DropdownMenuItem>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pl-9 pr-2 pb-1.5 text-[11px] text-muted-foreground">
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
                    <span className="opacity-40">·</span>
                    <DropdownMenuItem asChild className="px-1 py-0.5 text-[11px] text-muted-foreground focus:text-foreground">
                      <Link href="/settings?tab=notifications">Notifications</Link>
                    </DropdownMenuItem>
                  </div>
                </div>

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

                <DropdownMenuItem
                  className="sm:hidden"
                  onClick={() => setLocked(true)}
                >
                  <Lock className="h-4 w-4 text-muted-foreground" />
                  <span>Lock App</span>
                </DropdownMenuItem>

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
            <div className={cn("mx-auto flex flex-wrap items-center justify-between gap-2 text-xs", collapsed ? "max-w-none" : "max-w-7xl")}>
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
            <div className={cn("mx-auto flex flex-wrap items-center justify-between gap-2 text-xs", collapsed ? "max-w-none" : "max-w-7xl")}>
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

        <main
          className={cn(
            "flex-1 p-4 sm:p-6 pb-8 w-full mx-auto transition-all",
            collapsed ? "max-w-none" : "max-w-7xl"
          )}
        >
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

        <AskVellumDialog
          open={askOpen}
          onOpenChange={setAskOpen}
          householdId={activeHouseholdId}
          baseCurrency={baseCurrency}
        />

        <AppLockGate
          lockedExternal={locked}
          onUnlock={() => setLocked(false)}
          onLockChange={setLocked}
        />

        {/* Customize Sidebar Dialog */}
        <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Customize Sidebar</DialogTitle>
              <DialogDescription>
                Reorder or hide navigation items. Dashboard stays pinned at the top.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5 max-h-[60vh] overflow-y-auto pr-1">
              {availableNavItems.map((item) => {
                const Icon = item.icon;
                const isHidden = userHiddenSet.has(item.href);
                const customizable = availableNavItems.filter((i) => !i.locked);
                const pos = customizable.findIndex((i) => i.href === item.href);
                return (
                  <div
                    key={item.href}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-3 py-2",
                      isHidden ? "border-border/60 bg-secondary/30 opacity-65" : "border-border bg-card"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm font-medium truncate">{item.label}</span>
                      {item.locked ? (
                        <Badge variant="outline" className="text-[10px]">Pinned</Badge>
                      ) : null}
                    </div>
                    {!item.locked ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Move up"
                          disabled={pos <= 0}
                          onClick={() => moveNavItem(item.href, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Move down"
                          disabled={pos === customizable.length - 1}
                          onClick={() => moveNavItem(item.href, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={isHidden ? "Show item" : "Hide item"}
                          onClick={() => toggleNavHidden(item.href)}
                        >
                          {isHidden ? (
                            <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
                          ) : (
                            <Eye className="h-3.5 w-3.5 text-primary" />
                          )}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <DialogFooter className="flex-row justify-between sm:justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void persistSidebarConfig({ order: [], hidden: [], collapsed: false });
                  toast.success("Sidebar reset to defaults");
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
              <Button type="button" size="sm" onClick={() => setCustomizeOpen(false)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
