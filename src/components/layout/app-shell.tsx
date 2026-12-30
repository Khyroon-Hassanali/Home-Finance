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
  LayoutGrid,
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
  Minus,
  Trash2,
  MessageCircle,
  Loader2,
  History,
} from "lucide-react";
import { cn, getInitials } from "@/lib/utils";
import { VellumLogo, VellumMark } from "@/components/brand/vellum-brand";
import { useThemeCustomization } from "./theme-provider";
import { COLOR_SCHEMES } from "@/lib/theme/palettes";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { AppLockGate } from "@/components/security/app-lock-gate";
import { QuickEntryDialog } from "@/components/finance/quick-entry-dialog";
import { AskVellumDialog } from "@/components/finance/ask-vellum-dialog";
import { LiveNotificationBell } from "@/components/notifications/live-notification-bell";
import { ChangelogDialog } from "@/components/layout/changelog-dialog";
import { HouseholdRegionProvider } from "@/components/layout/region-context";
import { APP_VERSION } from "@/lib/changelog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  getHiddenSectionsForRole,
  HIDEABLE_ROLES,
  HIDEABLE_SECTIONS,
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
  countryCode?: string;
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
  { href: "/reports", label: "Reports", icon: BarChart3, locked: false },
  { href: "/accounts", label: "Accounts", icon: Landmark, locked: false },
  { href: "/custody", label: "Cash Custody", icon: HandCoins, locked: false },
  { href: "/timeline", label: "Ledger", icon: ScrollText, locked: false },
  { href: "/income", label: "Income", icon: TrendingUp, locked: false },
  { href: "/expenses", label: "Expenses", icon: Receipt, locked: false },
  { href: "/bills", label: "Bills", icon: CalendarClock, locked: false },
  { href: "/envelopes", label: "Envelopes", icon: Wallet, locked: false },
  { href: "/savings", label: "Savings", icon: PiggyBank, locked: false },
  { href: "/debts", label: "Debts & IOUs", icon: Scale, locked: false },
  { href: "/requests", label: "Requests", icon: ArrowLeftRight, locked: false },
];

const DEFAULT_SIDEBAR_DIVIDERS: Record<string, string> = {
  "divider:cash_accounts": "Cash & Accounts",
  "divider:transactions": "Transactions",
  "divider:planning": "Planning",
  "divider:obligations": "Obligations",
};

const DEFAULT_SIDEBAR_ORDER: string[] = [
  "/reports",
  "divider:cash_accounts",
  "/accounts",
  "/custody",
  "divider:transactions",
  "/timeline",
  "/income",
  "/expenses",
  "/bills",
  "divider:planning",
  "/envelopes",
  "/savings",
  "divider:obligations",
  "/debts",
  "/requests",
];

export function AppShell({
  children,
  householdName,
  activeHouseholdId,
  households,
  baseCurrency,
  countryCode = "TZ",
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
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [sidebarConfig, setSidebarConfig] = useState<SidebarConfig>(() => ({
    order: userSettings?.sidebar_config?.order ?? [],
    hidden: userSettings?.sidebar_config?.hidden ?? [],
    collapsed: Boolean(userSettings?.sidebar_config?.collapsed),
    dividers: userSettings?.sidebar_config?.dividers ?? {},
  }));
  const [newDividerLabel, setNewDividerLabel] = useState("");
  const [roleVisibilityDraft, setRoleVisibilityDraft] = useState<HiddenFeatures>(hiddenFeatures);
  const [selectedRoleKey, setSelectedRoleKey] = useState<string>("__all__");
  const [savingRoleVisibility, setSavingRoleVisibility] = useState(false);

  useEffect(() => {
    setRoleVisibilityDraft(hiddenFeatures);
  }, [hiddenFeatures]);

  const canManageRoleVisibility = isSuperAdmin || userRole === "owner";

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
    setMoreOpen(false);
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
    const hiddenByAdmin = new Set(
      getHiddenSectionsForRole(hiddenFeatures, userRole, isSuperAdmin)
    );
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
    const orderIdx = new Map(sidebarConfig.order.map((key, idx) => [key, idx]));
    rest.sort((a, b) => {
      const ai = orderIdx.has(a.href) ? orderIdx.get(a.href)! : 999;
      const bi = orderIdx.has(b.href) ? orderIdx.get(b.href)! : 999;
      return ai - bi;
    });
    return [dashboard, ...rest];
  }, [enabledModules, hiddenFeatures, isSuperAdmin, userRole, sidebarConfig.order]);

  type SidebarEntry =
    | { kind: "nav"; key: string; item: (typeof availableNavItems)[number] }
    | { kind: "divider"; key: string; label: string };

  const effectiveOrder =
    sidebarConfig.order.length > 0 ? sidebarConfig.order : DEFAULT_SIDEBAR_ORDER;

  const effectiveDividers = useMemo(
    () =>
      sidebarConfig.order.length > 0
        ? (sidebarConfig.dividers ?? {})
        : DEFAULT_SIDEBAR_DIVIDERS,
    [sidebarConfig.order.length, sidebarConfig.dividers]
  );

  const customizableEntries = useMemo<SidebarEntry[]>(() => {
    const navMap = new Map(
      availableNavItems.filter((i) => !i.locked).map((i) => [i.href, i])
    );
    const entries: SidebarEntry[] = [];
    const seen = new Set<string>();

    for (const key of effectiveOrder) {
      if (seen.has(key)) continue;
      if (key.startsWith("divider:") && key in effectiveDividers) {
        entries.push({ kind: "divider", key, label: effectiveDividers[key] ?? "" });
        seen.add(key);
      } else if (navMap.has(key)) {
        entries.push({ kind: "nav", key, item: navMap.get(key)! });
        seen.add(key);
      }
    }

    for (const [href, item] of navMap.entries()) {
      if (!seen.has(href)) {
        entries.push({ kind: "nav", key: href, item });
        seen.add(href);
      }
    }

    for (const [divKey, divLabel] of Object.entries(effectiveDividers)) {
      if (!seen.has(divKey)) {
        entries.push({ kind: "divider", key: divKey, label: divLabel ?? "" });
        seen.add(divKey);
      }
    }

    return entries;
  }, [availableNavItems, effectiveDividers, effectiveOrder]);

  const userHiddenSet = useMemo(
    () => new Set(sidebarConfig.hidden.filter((h) => h !== "/dashboard")),
    [sidebarConfig.hidden]
  );

  const dashboardNavItem = availableNavItems.find((i) => i.href === "/dashboard")!;

  const visibleSidebarEntries = useMemo<SidebarEntry[]>(() => {
    const raw: SidebarEntry[] = [
      { kind: "divider", key: "divider:overview", label: "Overview" },
      { kind: "nav", key: dashboardNavItem.href, item: dashboardNavItem },
      ...customizableEntries.filter(
        (entry) => entry.kind === "divider" || !userHiddenSet.has(entry.key)
      ),
    ];
    // Collapse empty groups so no orphaned headers or trailing dividers appear
    const cleaned: SidebarEntry[] = [];
    for (const entry of raw) {
      if (entry.kind === "divider") {
        const prev = cleaned[cleaned.length - 1];
        if (prev && prev.kind === "divider") {
          cleaned[cleaned.length - 1] = entry;
          continue;
        }
      }
      cleaned.push(entry);
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1]?.kind === "divider") {
      cleaned.pop();
    }
    return cleaned;
  }, [dashboardNavItem, customizableEntries, userHiddenSet]);

  const mobilePrimaryTabs = useMemo(() => {
    const byHref = new Map(availableNavItems.map((i) => [i.href, i]));
    const thirdCandidate = byHref.has("/envelopes")
      ? byHref.get("/envelopes")!
      : byHref.get("/expenses");
    const desired = [
      byHref.get("/dashboard"),
      byHref.get("/timeline"),
      thirdCandidate,
      byHref.get("/accounts"),
    ];
    const picked: Array<{
      href: string;
      label: string;
      icon: typeof LayoutDashboard;
    }> = [];
    const seen = new Set<string>();
    for (const item of desired) {
      if (!item || seen.has(item.href)) continue;
      seen.add(item.href);
      let label = item.label;
      if (item.href === "/dashboard") label = "Overview";
      else if (item.href === "/envelopes") {
        label = !enabledModules.envelopes && enabledModules.budgets ? "Budgets" : "Envelopes";
      }
      picked.push({ href: item.href, label, icon: item.icon });
    }
    // Fill up to 4 tabs if any core route was hidden by role permissions
    if (picked.length < 4) {
      for (const item of availableNavItems) {
        if (picked.length >= 4) break;
        if (seen.has(item.href) || userHiddenSet.has(item.href)) continue;
        seen.add(item.href);
        picked.push({ href: item.href, label: item.label, icon: item.icon });
      }
    }
    return picked;
  }, [availableNavItems, enabledModules.budgets, enabledModules.envelopes, userHiddenSet]);

  const mobilePrimaryHrefSet = useMemo(
    () => new Set(mobilePrimaryTabs.map((t) => t.href)),
    [mobilePrimaryTabs]
  );

  const mobileSecondaryItems = useMemo(
    () =>
      availableNavItems.filter(
        (item) => !mobilePrimaryHrefSet.has(item.href) && !userHiddenSet.has(item.href)
      ),
    [availableNavItems, mobilePrimaryHrefSet, userHiddenSet]
  );

  const isSecondaryRouteActive = useMemo(() => {
    if (
      pathname.startsWith("/settings") ||
      pathname.startsWith("/notifications") ||
      pathname.startsWith("/billing")
    ) {
      return true;
    }
    return mobileSecondaryItems.some(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    );
  }, [mobileSecondaryItems, pathname]);

  function moveEntry(entryKey: string, delta: -1 | 1) {
    const keys = customizableEntries.map((e) => e.key);
    const idx = keys.indexOf(entryKey);
    if (idx === -1) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= keys.length) return;
    const nextOrder = [...keys];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(targetIdx, 0, moved!);
    void persistSidebarConfig({
      ...sidebarConfig,
      order: nextOrder,
      dividers: { ...effectiveDividers },
    });
  }

  function addDivider() {
    const divId = `divider:${Date.now()}`;
    const label = newDividerLabel.trim().slice(0, 24);
    const nextOrder = [...customizableEntries.map((e) => e.key), divId];
    const nextDividers = { ...effectiveDividers, [divId]: label };
    setNewDividerLabel("");
    void persistSidebarConfig({ ...sidebarConfig, order: nextOrder, dividers: nextDividers });
    toast.success(label ? `Divider "${label}" added` : "Divider added");
  }

  function renameDivider(divId: string, label: string) {
    const nextOrder = customizableEntries.map((e) => e.key);
    const nextDividers = {
      ...effectiveDividers,
      [divId]: label.slice(0, 24),
    };
    void persistSidebarConfig({ ...sidebarConfig, order: nextOrder, dividers: nextDividers });
  }

  function removeDivider(divId: string) {
    const nextOrder = customizableEntries.map((e) => e.key).filter((k) => k !== divId);
    const nextDividers = { ...effectiveDividers };
    delete nextDividers[divId];
    void persistSidebarConfig({ ...sidebarConfig, order: nextOrder, dividers: nextDividers });
  }

  function toggleNavHidden(href: string) {
    if (href === "/dashboard") return;
    const exists = sidebarConfig.hidden.includes(href);
    const nextHidden = exists
      ? sidebarConfig.hidden.filter((h) => h !== href)
      : [...sidebarConfig.hidden, href];
    void persistSidebarConfig({ ...sidebarConfig, hidden: nextHidden });
  }

  function isSectionHiddenForSelectedRole(sectionKey: string): boolean {
    if (selectedRoleKey === "__all__") {
      return roleVisibilityDraft.hidden_sections.includes(sectionKey);
    }
    return (roleVisibilityDraft.role_hidden_sections?.[selectedRoleKey] ?? []).includes(
      sectionKey
    );
  }

  function toggleSectionForSelectedRole(sectionKey: string) {
    setRoleVisibilityDraft((prev) => {
      if (selectedRoleKey === "__all__") {
        const exists = prev.hidden_sections.includes(sectionKey);
        return {
          ...prev,
          hidden_sections: exists
            ? prev.hidden_sections.filter((k) => k !== sectionKey)
            : Array.from(new Set([...prev.hidden_sections, sectionKey])),
        };
      }
      const roleMap = { ...(prev.role_hidden_sections ?? {}) };
      const current = roleMap[selectedRoleKey] ?? [];
      const exists = current.includes(sectionKey);
      const nextList = exists
        ? current.filter((k) => k !== sectionKey)
        : Array.from(new Set([...current, sectionKey]));
      if (nextList.length > 0) roleMap[selectedRoleKey] = nextList;
      else delete roleMap[selectedRoleKey];
      return { ...prev, role_hidden_sections: roleMap };
    });
  }

  async function saveRoleVisibilityRules() {
    setSavingRoleVisibility(true);
    try {
      const { error } = await createClient()
        .from("households")
        .update({
          hidden_features: roleVisibilityDraft,
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeHouseholdId);
      if (error) throw new Error(error.message);
      toast.success("Role visibility rules saved");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save role visibility rules");
    } finally {
      setSavingRoleVisibility(false);
    }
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
    <HouseholdRegionProvider
      countryCode={countryCode}
      hideCrypto={!isSuperAdmin && hiddenFeatures.hide_crypto}
    >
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

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
          {visibleSidebarEntries.map((entry, idx) => {
            if (entry.kind === "divider") {
              if (collapsed) {
                return idx === 0 ? null : (
                  <hr key={entry.key} className="my-2 mx-2 border-border/70" />
                );
              }
              return entry.label ? (
                <div key={entry.key} className="px-3 pt-4 pb-1 first:pt-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B] select-none">
                    {entry.label}
                  </p>
                </div>
              ) : (
                <div key={entry.key} className="px-3 py-2">
                  <div className="h-px bg-border/80" />
                </div>
              );
            }
            const item = entry.item;
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "relative flex items-center rounded-lg text-sm font-medium transition-colors duration-150",
                  collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2",
                  active
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                )}
              >
                {active && !collapsed ? (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary" />
                ) : null}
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

      {/* Tablet Slide-Over Sidebar Drawer (phones use bottom nav + More sheet) */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 hidden md:flex lg:hidden">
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
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
              {visibleSidebarEntries.map((entry) => {
                if (entry.kind === "divider") {
                  return entry.label ? (
                    <div key={entry.key} className="px-3 pt-4 pb-1 first:pt-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B] select-none">
                        {entry.label}
                      </p>
                    </div>
                  ) : (
                    <div key={entry.key} className="px-3 py-2">
                      <div className="h-px bg-border/80" />
                    </div>
                  );
                }
                const item = entry.item;
                const Icon = item.icon;
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                    )}
                  >
                    {active ? (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary" />
                    ) : null}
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
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-2 border-b border-border/80 bg-card/85 backdrop-blur-md px-4 md:px-6">
          {/* Left: Tablet Logo Drawer Trigger + Mobile Mark + Household name */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="hidden md:inline-flex lg:hidden items-center gap-1 rounded-lg p-1 hover:bg-secondary transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="h-4 w-4 text-muted-foreground" />
              <VellumMark className="h-7 w-7 shrink-0" />
            </button>
            <div className="md:hidden shrink-0">
              <VellumMark className="h-7 w-7" />
            </div>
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
                    "inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center bg-primary text-primary-foreground shadow-sm transition-all hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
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

            <LiveNotificationBell
              householdId={activeHouseholdId}
              userId={userId}
              initialUnread={unreadNotifications}
            />

            {/* User Avatar Logo & Account Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Open account menu"
                  title={userName || userEmail}
                  className={cn(
                    "inline-flex h-11 w-11 md:h-9 md:w-9 overflow-hidden items-center justify-center bg-primary/15 text-xs font-bold text-primary ring-1 ring-border transition-all hover:ring-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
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

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onSelect={() => setChangelogOpen(true)}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-muted-foreground focus:text-foreground"
                >
                  <span className="tabular-nums font-medium">Ver. {APP_VERSION}</span>
                  <span className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                    <History className="h-3 w-3" />
                    Changelog
                  </span>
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
            "flex-1 px-4 pt-4 pb-36 md:p-6 md:pb-24 w-full mx-auto transition-[max-width] duration-150",
            collapsed ? "max-w-none" : "max-w-7xl"
          )}
        >
          {children}
        </main>

        {/* Bottom-right floating AI chat assistant (clears 64px mobile bottom nav bar) */}
        {!askOpen ? (
          <button
            type="button"
            onClick={() => setAskOpen(true)}
            aria-label="Ask Vellum AI"
            title="Ask Vellum"
            className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 md:right-5 z-40 inline-flex h-11 min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-full border border-[#A4854D] bg-[#1C1D20] px-3.5 sm:px-4 text-[#F3EDE2] shadow-lg hover:bg-[#25262A] hover:border-[#B8985E] active:scale-[0.98] transition-[background-color,border-color,transform,box-shadow] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A4854D] focus-visible:ring-offset-2"
          >
            <MessageCircle className="h-4 w-4 text-[#A4854D] shrink-0" />
            <span className="hidden sm:inline text-sm font-medium pr-0.5 text-[#F3EDE2]">
              Ask Vellum
            </span>
          </button>
        ) : null}

        {/* Mobile Fixed Bottom Navigation Bar (< 768px) */}
        <nav
          aria-label="Primary mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 md:hidden border-t border-border bg-card dark:border-[#2A2824] dark:bg-[#141517] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid h-16 grid-cols-5 items-stretch">
            {mobilePrimaryTabs.map((tab) => {
              const Icon = tab.icon;
              const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={() => setMoreOpen(false)}
                  className={cn(
                    "relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[11px] font-medium transition-colors",
                    active
                      ? "text-primary dark:text-[#A4854D]"
                      : "text-muted-foreground dark:text-[#8C857B] hover:text-foreground"
                  )}
                >
                  {active ? (
                    <span className="absolute top-0 left-3 right-3 h-0.5 rounded-b-full bg-primary dark:bg-[#A4854D]" />
                  ) : null}
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate max-w-full">{tab.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-label="More navigation pages"
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 min-h-[44px] px-1 text-[11px] font-medium transition-colors cursor-pointer",
                moreOpen || isSecondaryRouteActive
                  ? "text-primary dark:text-[#A4854D]"
                  : "text-muted-foreground dark:text-[#8C857B] hover:text-foreground"
              )}
            >
              {moreOpen || isSecondaryRouteActive ? (
                <span className="absolute top-0 left-3 right-3 h-0.5 rounded-b-full bg-primary dark:bg-[#A4854D]" />
              ) : null}
              <LayoutGrid className="h-5 w-5 shrink-0" />
              <span className="truncate max-w-full">More</span>
            </button>
          </div>
        </nav>

        {/* Mobile "More" Bottom-Sheet Drawer (< 768px) */}
        {moreOpen ? (
          <div className="md:hidden">
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMoreOpen(false)}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="More navigation"
              className="fixed inset-x-0 bottom-0 z-50 flex max-h-[82vh] flex-col rounded-t-2xl border-t border-border bg-card dark:border-[#2A2824] dark:bg-[#141517] shadow-2xl pb-[env(safe-area-inset-bottom)]"
            >
              <div className="flex justify-center pt-2.5 pb-1">
                <div className="h-1 w-10 rounded-full bg-border dark:bg-[#2A2824]" />
              </div>
              <div className="flex items-center justify-between gap-2 border-b border-border dark:border-[#2A2824] px-4 pb-3">
                <div className="flex-1 min-w-0">{renderHouseholdSwitcher(false)}</div>
                <button
                  type="button"
                  aria-label="Close more menu"
                  onClick={() => setMoreOpen(false)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-secondary cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="overflow-y-auto px-4 py-4 space-y-5">
                {mobileSecondaryItems.length > 0 ? (
                  <div className="space-y-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B]">
                      More Sections
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      {mobileSecondaryItems.map((item) => {
                        const Icon = item.icon;
                        const active =
                          pathname === item.href || pathname.startsWith(`${item.href}/`);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setMoreOpen(false)}
                            className={cn(
                              "flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                              active
                                ? "border-primary bg-accent text-accent-foreground dark:border-[#A4854D] dark:bg-[#A4854D]/15 dark:text-[#F3EDE2]"
                                : "border-border bg-secondary/40 text-foreground dark:border-[#2A2824] dark:bg-[#1A1B1E] hover:bg-secondary"
                            )}
                          >
                            <Icon className="h-4 w-4 shrink-0 text-primary dark:text-[#A4854D]" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.10em] text-[#8C857B]">
                    Workspace &amp; Preferences
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Link
                      href="/notifications"
                      onClick={() => setMoreOpen(false)}
                      className={cn(
                        "flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                        pathname.startsWith("/notifications")
                          ? "border-primary bg-accent text-accent-foreground dark:border-[#A4854D] dark:bg-[#A4854D]/15 dark:text-[#F3EDE2]"
                          : "border-border bg-secondary/40 text-foreground dark:border-[#2A2824] dark:bg-[#1A1B1E] hover:bg-secondary"
                      )}
                    >
                      <Bell className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">Notifications</span>
                    </Link>
                    <Link
                      href="/settings"
                      onClick={() => setMoreOpen(false)}
                      className={cn(
                        "flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                        pathname.startsWith("/settings")
                          ? "border-primary bg-accent text-accent-foreground dark:border-[#A4854D] dark:bg-[#A4854D]/15 dark:text-[#F3EDE2]"
                          : "border-border bg-secondary/40 text-foreground dark:border-[#2A2824] dark:bg-[#1A1B1E] hover:bg-secondary"
                      )}
                    >
                      <Settings className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">Settings</span>
                    </Link>
                    <Link
                      href="/settings?tab=billing"
                      onClick={() => setMoreOpen(false)}
                      className={cn(
                        "flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors",
                        pathname.startsWith("/billing")
                          ? "border-primary bg-accent text-accent-foreground dark:border-[#A4854D] dark:bg-[#A4854D]/15 dark:text-[#F3EDE2]"
                          : "border-border bg-secondary/40 text-foreground dark:border-[#2A2824] dark:bg-[#1A1B1E] hover:bg-secondary"
                      )}
                    >
                      <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">Billing &amp; Plan</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        setCustomizeOpen(true);
                      }}
                      className="flex min-h-[48px] items-center gap-2.5 rounded-xl border border-border bg-secondary/40 px-3 py-2.5 text-left text-sm font-medium text-foreground dark:border-[#2A2824] dark:bg-[#1A1B1E] hover:bg-secondary transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">Customize Nav</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : null}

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

        <ChangelogDialog
          open={changelogOpen}
          onOpenChange={setChangelogOpen}
        />

        <AppLockGate
          lockedExternal={locked}
          onUnlock={() => setLocked(false)}
          onLockChange={setLocked}
        />

        {/* Customize Sidebar Dialog */}
        <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Customize Sidebar</DialogTitle>
              <DialogDescription>
                Reorder items, add movable dividers, hide options for yourself, or control what other user roles see.
              </DialogDescription>
            </DialogHeader>

            <Tabs defaultValue="personal" className="space-y-3">
              {canManageRoleVisibility ? (
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="personal">My Sidebar</TabsTrigger>
                  <TabsTrigger value="roles">Hide for Other Roles</TabsTrigger>
                </TabsList>
              ) : null}

              <TabsContent value="personal" className="space-y-3 mt-0">
                <div className="flex items-center gap-2">
                  <Input
                    placeholder="Divider label (optional, e.g. Planning)"
                    value={newDividerLabel}
                    onChange={(e) => setNewDividerLabel(e.target.value)}
                    className="h-11 md:h-9 text-base md:text-sm"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addDivider();
                      }
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" className="h-11 md:h-9 shrink-0" onClick={addDivider}>
                    <Minus className="h-3.5 w-3.5" />
                    Add Divider
                  </Button>
                </div>

                <div className="space-y-1.5 max-h-[52vh] overflow-y-auto pr-1">
                  {/* Pinned Dashboard row */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <LayoutDashboard className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm font-medium truncate">Dashboard</span>
                      <Badge variant="outline" className="text-[10px]">Pinned</Badge>
                    </div>
                  </div>

                  {customizableEntries.map((entry, pos) => {
                    if (entry.kind === "divider") {
                      return (
                        <div
                          key={entry.key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-secondary/40 px-3 py-1.5"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <Minus className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <input
                              type="text"
                              value={entry.label}
                              placeholder="Hairline divider (click to label)"
                              onChange={(e) => renameDivider(entry.key, e.target.value)}
                              className="w-full bg-transparent text-xs font-medium uppercase tracking-wider text-muted-foreground focus:outline-none focus:text-foreground"
                            />
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Move divider up"
                              disabled={pos <= 0}
                              onClick={() => moveEntry(entry.key, -1)}
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Move divider down"
                              disabled={pos === customizableEntries.length - 1}
                              onClick={() => moveEntry(entry.key, 1)}
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:text-destructive"
                              title="Remove divider"
                              onClick={() => removeDivider(entry.key)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    }

                    const item = entry.item;
                    const Icon = item.icon;
                    const isHidden = userHiddenSet.has(item.href);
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
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Move up"
                            disabled={pos <= 0}
                            onClick={() => moveEntry(entry.key, -1)}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Move down"
                            disabled={pos === customizableEntries.length - 1}
                            onClick={() => moveEntry(entry.key, 1)}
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
                      </div>
                    );
                  })}
                </div>

                <DialogFooter className="flex-row justify-between sm:justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void persistSidebarConfig({ order: [], hidden: [], collapsed: false, dividers: {} });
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
              </TabsContent>

              {canManageRoleVisibility ? (
                <TabsContent value="roles" className="space-y-3 mt-0">
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">
                      Choose which user type should not see specific sections. Owners / Super Admins always keep full access.
                    </p>
                    <Select value={selectedRoleKey} onValueChange={setSelectedRoleKey}>
                      <SelectTrigger className="h-11 md:h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {HIDEABLE_ROLES.map((r) => (
                          <SelectItem key={r.key} value={r.key}>
                            {r.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5 max-h-[48vh] overflow-y-auto pr-1">
                    {HIDEABLE_SECTIONS.map((sec) => {
                      const isHidden = isSectionHiddenForSelectedRole(sec.key);
                      return (
                        <div
                          key={sec.key}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-3 py-2",
                            isHidden ? "border-border/60 bg-secondary/30 opacity-75" : "border-border bg-card"
                          )}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{sec.label}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {isHidden ? "Hidden from selected role" : "Visible"}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            title={isHidden ? "Show for role" : "Hide for role"}
                            onClick={() => toggleSectionForSelectedRole(sec.key)}
                          >
                            {isHidden ? (
                              <EyeOff className="h-4 w-4 text-muted-foreground" />
                            ) : (
                              <Eye className="h-4 w-4 text-primary" />
                            )}
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  <DialogFooter className="flex-row justify-end gap-2 pt-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setCustomizeOpen(false)}>
                      Close
                    </Button>
                    <Button type="button" size="sm" disabled={savingRoleVisibility} onClick={() => void saveRoleVisibilityRules()}>
                      {savingRoleVisibility ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Save Role Visibility
                    </Button>
                  </DialogFooter>
                </TabsContent>
              ) : null}
            </Tabs>
          </DialogContent>
        </Dialog>
      </div>
    </div>
    </HouseholdRegionProvider>
  );
}
