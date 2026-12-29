"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { startRegistration } from "@simplewebauthn/browser";
import { toast } from "sonner";
import {
  Bell,
  Camera,
  Check,
  Coins,
  Copy,
  CreditCard,
  EyeOff,
  Fingerprint,
  Gem,
  Home,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Send,
  Shield,
  Sun,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { useThemeCustomization } from "@/components/layout/theme-provider";
import { COLOR_SCHEMES, UI_DENSITIES, UI_RADII } from "@/lib/theme/palettes";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DEFAULT_HOUSEHOLD_MODULES,
  HOUSEHOLD_MODULE_OPTIONS,
  MODULE_PRESETS,
  type HouseholdModuleKey,
  type HouseholdModules,
} from "@/lib/household/modules";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CurrencyMultiSelect } from "@/components/settings/currency-multi-select";
import { MfaTotpCard } from "@/components/settings/mfa-totp-card";
import {
  NotificationsSettingsCard,
  type FullNotificationPrefs,
} from "@/components/settings/notifications-settings-card";
import {
  UsersRolesManager,
  type ManagedMember,
} from "@/components/settings/users-roles-manager";
import { BillingClient, type BillingInvoiceItem } from "@/components/billing/billing-client";
import { createClient } from "@/lib/supabase/client";
import { ASSET_CATALOG, DEFAULT_DECLARED_ASSETS } from "@/lib/finance/assets";
import { FIAT_CURRENCY_CODES, CURRENCIES } from "@/lib/finance/money";
import { COUNTRIES, getCountryConfig } from "@/lib/finance/countries";
import type { CustomRoleRecord } from "@/lib/auth/custom-roles";
import {
  DEFAULT_HIDDEN_FEATURES,
  HIDEABLE_SECTIONS,
  type HiddenFeatures,
} from "@/lib/household/visibility";
import {
  DATA_RETENTION_OPTIONS,
  normalizeRetentionPolicy,
  type DataRetentionPolicy,
} from "@/lib/household/retention";
import { type HouseholdRole } from "@/lib/auth/permissions";
import type { ComputedSubscription, SubscriptionPlan } from "@/lib/saas/plans";
import { formatShortDate, getInitials } from "@/lib/utils";

interface InvitationItem {
  id: string;
  email: string;
  role: HouseholdRole;
  token: string;
  expires_at: string;
  accepted_at: string | null;
}

export interface EmbeddedBillingProps {
  householdId: string;
  householdName: string;
  baseCurrency: string;
  canManageHousehold: boolean;
  isFounder?: boolean;
  subscription: ComputedSubscription;
  plans: SubscriptionPlan[];
  usage: {
    members: number;
    accounts: number;
    envelopes: number;
  };
  stripeConfigured: boolean;
  pesapalConfigured?: boolean;
  invoices?: BillingInvoiceItem[];
  upgradeRequests: Array<{
    id: string;
    plan_code: string;
    billing_interval: string;
    billing_currency: string;
    payment_method_preference: string;
    status: string;
    notes: string | null;
    created_at: string;
    requested_members?: number | null;
    requested_accounts?: number | null;
    requested_envelopes?: number | null;
    quoted_amount?: number | null;
  }>;
  unlimitedAccounts?: Array<{
    email: string;
    is_founder: boolean;
    note: string | null;
    created_at: string;
  }>;
  founderUpgradeRequests?: Array<{
    id: string;
    household_id: string;
    household_name: string;
    plan_code: string;
    plan_name: string;
    billing_interval: string;
    billing_currency: string;
    payment_method_preference: string;
    contact_email: string;
    notes: string | null;
    status: string;
    created_at: string;
    requested_members?: number | null;
    requested_accounts?: number | null;
    requested_envelopes?: number | null;
    quoted_amount?: number | null;
  }>;
}

interface SettingsClientProps {
  household: {
    id: string;
    name: string;
    base_currency: string;
    country_code?: string;
    require_bank_charges?: boolean;
    data_retention_policy?: string;
    hidden_features?: HiddenFeatures;
    budget_start_day: number;
    expected_salary_day: number;
    shared_savings_approvals: number;
    daily_reconciliation_time: string;
    enabled_modules?: HouseholdModules;
    declared_currencies?: string[];
    declared_cryptos?: string[];
    declared_assets?: string[];
  };
  isSuperAdmin?: boolean;
  superAdminAccounts?: Array<{
    id: string;
    name: string;
    account_type: string;
    currency: string;
    is_hidden_by_super_admin: boolean;
  }>;
  liveRatesToBase?: Record<string, number>;
  currentUserId: string;
  userProfile: {
    fullName: string;
    email: string;
    avatarUrl?: string | null;
    dateOfBirth?: string | null;
  };
  notificationPrefs?: FullNotificationPrefs;
  canManageHousehold: boolean;
  canManageMembers: boolean;
  inviteEmailProvider?: "resend" | "supabase_admin" | null;
  appUrl?: string;
  members: ManagedMember[];
  customRoles?: CustomRoleRecord[];
  invitations: InvitationItem[];
  initialAppearance?: {
    theme: string;
    color_scheme: string;
    ui_radius: string;
    ui_density: string;
  };
  billingProps: EmbeddedBillingProps;
}

type SettingsTabId =
  | "household"
  | "currencies"
  | "members"
  | "notifications"
  | "billing"
  | "appearance"
  | "visibility"
  | "account";

function normalizeTab(raw: string | null, isSuperAdmin: boolean): SettingsTabId {
  switch (raw) {
    case "currencies":
      return "currencies";
    case "members":
    case "users":
      return "members";
    case "notifications":
      return "notifications";
    case "billing":
      return "billing";
    case "appearance":
      return "appearance";
    case "visibility":
      return isSuperAdmin ? "visibility" : "household";
    case "account":
    case "security":
      return "account";
    case "household":
    default:
      return "household";
  }
}

export function SettingsClient({
  household,
  isSuperAdmin = false,
  superAdminAccounts = [],
  liveRatesToBase = {},
  currentUserId,
  userProfile,
  notificationPrefs,
  canManageHousehold,
  canManageMembers,
  inviteEmailProvider = null,
  appUrl = "",
  members,
  customRoles = [],
  invitations,
  initialAppearance,
  billingProps,
}: SettingsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme, setTheme, resolvedTheme } = useTheme();
  const {
    colorScheme,
    uiRadius,
    uiDensity,
    setColorScheme,
    setUiRadius,
    setUiDensity,
    hydrateFromServer,
    persistThemeMode,
  } = useThemeCustomization();
  const [busy, setBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<SettingsTabId>(() =>
    normalizeTab(searchParams.get("tab"), isSuperAdmin)
  );

  useEffect(() => {
    const requested = searchParams.get("tab");
    if (requested) {
      setActiveTab(normalizeTab(requested, isSuperAdmin));
    }
  }, [searchParams, isSuperAdmin]);

  function handleTabChange(next: string) {
    const valid = normalizeTab(next, isSuperAdmin);
    setActiveTab(valid);
    router.replace(`/settings?tab=${valid}`, { scroll: false });
  }

  useEffect(() => {
    if (initialAppearance) {
      hydrateFromServer({
        colorScheme: initialAppearance.color_scheme,
        uiRadius: initialAppearance.ui_radius,
        uiDensity: initialAppearance.ui_density,
      });
    }
  }, [initialAppearance, hydrateFromServer]);

  // Household form
  const [hhName, setHhName] = useState(household.name);
  const [baseCcy, setBaseCcy] = useState(household.base_currency);
  const [startDay, setStartDay] = useState(String(household.budget_start_day));
  const [salaryDay, setSalaryDay] = useState(String(household.expected_salary_day));
  const [reconTime, setReconTime] = useState(household.daily_reconciliation_time);
  const [modules, setModules] = useState<HouseholdModules>(
    household.enabled_modules ?? { ...DEFAULT_HOUSEHOLD_MODULES }
  );
  const [declaredCurrencies, setDeclaredCurrencies] = useState<string[]>(
    household.declared_currencies ?? [household.base_currency, "USD"]
  );
  const [declaredCryptos, setDeclaredCryptos] = useState<string[]>(
    household.declared_cryptos ?? ["BTC", "ETH", "USDT"]
  );
  const [declaredAssets, setDeclaredAssets] = useState<string[]>(
    household.declared_assets ?? DEFAULT_DECLARED_ASSETS
  );
  const [customAssetInput, setCustomAssetInput] = useState("");
  const [countryCode, setCountryCode] = useState(household.country_code ?? "TZ");
  const [requireBankCharges, setRequireBankCharges] = useState(
    Boolean(household.require_bank_charges)
  );
  const [retentionPolicy, setRetentionPolicy] = useState<DataRetentionPolicy>(
    normalizeRetentionPolicy(household.data_retention_policy)
  );
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [hiddenFeatures, setHiddenFeatures] = useState<HiddenFeatures>(
    household.hidden_features ?? { ...DEFAULT_HIDDEN_FEATURES }
  );
  const [acctHiddenMap, setAcctHiddenMap] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(superAdminAccounts.map((a) => [a.id, a.is_hidden_by_super_admin]))
  );
  const hideCryptoForViewer = !isSuperAdmin && Boolean(household.hidden_features?.hide_crypto);
  const hideFxForViewer = !isSuperAdmin && Boolean(household.hidden_features?.hide_fx);

  // Account profile form
  const [profileName, setProfileName] = useState(userProfile.fullName);
  const [profileDob, setProfileDob] = useState(userProfile.dateOfBirth ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(userProfile.avatarUrl ?? null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  // Invite form
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<HouseholdRole>("member");
  const [resendingId, setResendingId] = useState<string | null>(null);

  function getInviteUrl(token: string) {
    const base =
      appUrl || (typeof window !== "undefined" ? window.location.origin : "");
    return `${base.replace(/\/+$/, "")}/invite/${token}`;
  }

  // Security (PIN + WebAuthn)
  const [pinEnabled, setPinEnabled] = useState(false);
  const [hasWebAuthn, setHasWebAuthn] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState("5");
  const [lockOnBg, setLockOnBg] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");

  useEffect(() => {
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setPinEnabled(Boolean(d.pinEnabled));
        setHasWebAuthn(Boolean(d.hasWebAuthn));
        setAutoLockMinutes(String(d.autoLockMinutes ?? 5));
        setLockOnBg(Boolean(d.lockOnBackground));
      })
      .catch(() => undefined);
  }, []);

  async function saveHousehold(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (!Object.values(modules).some(Boolean)) {
        toast.error("Keep at least one module enabled.");
        return;
      }
      const { error } = await createClient()
        .from("households")
        .update({
          name: hhName.trim(),
          country_code: countryCode,
          require_bank_charges: requireBankCharges,
          data_retention_policy: retentionPolicy,
          budget_start_day: Number(startDay),
          expected_salary_day: Number(salaryDay),
          daily_reconciliation_time: reconTime,
          enabled_modules: modules,
          updated_at: new Date().toISOString(),
        })
        .eq("id", household.id);
      if (error) throw new Error(error.message);
      toast.success("Household settings updated");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setBusy(false);
    }
  }

  async function runRetentionCleanup() {
    setCleanupBusy(true);
    try {
      const { data, error } = await createClient().rpc("rpc_enforce_data_retention", {
        p_household_id: household.id,
      });
      if (error) throw new Error(error.message);
      const res = (data ?? {}) as { skipped?: boolean; deleted_count?: number };
      if (res.skipped) {
        toast.info("Retention policy is set to Permanent — nothing was removed.");
      } else {
        toast.success(`Cleanup complete — ${res.deleted_count ?? 0} expired operational record(s) removed.`);
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to run data cleanup");
    } finally {
      setCleanupBusy(false);
    }
  }

  async function saveVisibility(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("households")
        .update({
          hidden_features: hiddenFeatures,
          updated_at: new Date().toISOString(),
        })
        .eq("id", household.id);
      if (error) throw new Error(error.message);
      toast.success("Visibility rules saved");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save visibility settings");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAccountHidden(accountId: string, hide: boolean) {
    setAcctHiddenMap((prev) => ({ ...prev, [accountId]: hide }));
    const { error } = await createClient()
      .from("financial_accounts")
      .update({ is_hidden_by_super_admin: hide, updated_at: new Date().toISOString() })
      .eq("id", accountId);
    if (error) {
      setAcctHiddenMap((prev) => ({ ...prev, [accountId]: !hide }));
      toast.error(error.message);
    } else {
      toast.success(hide ? "Account hidden from other users & admins" : "Account visible again");
      router.refresh();
    }
  }

  async function saveCurrencies(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const finalCurrencies = Array.from(new Set([baseCcy, ...declaredCurrencies]));
      const finalCryptos = Array.from(new Set(declaredCryptos));
      const finalAssets = Array.from(new Set(declaredAssets));
      const { error } = await createClient()
        .from("households")
        .update({
          base_currency: baseCcy,
          declared_currencies: finalCurrencies,
          declared_cryptos: finalCryptos,
          declared_assets: finalAssets,
          updated_at: new Date().toISOString(),
        })
        .eq("id", household.id);
      if (error) throw new Error(error.message);
      toast.success("Currencies, crypto & assets updated");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save currencies");
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profileName.trim()) {
      toast.error("Enter your display name.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("profiles")
        .update({
          full_name: profileName.trim(),
          date_of_birth: profileDob.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", currentUserId);
      if (error) throw new Error(error.message);
      toast.success("Account profile updated");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setBusy(false);
    }
  }

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdId: household.id,
          email: invEmail.trim().toLowerCase(),
          role: invRole,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        invitation?: { email: string };
        emailSent?: boolean;
        emailError?: string | null;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to create invitation");
      }
      if (data.emailSent) {
        toast.success(`Invitation email sent to ${data.invitation?.email ?? invEmail.trim()}`);
      } else {
        toast.warning(
          data.emailError || "Invitation link created — copy or share it below."
        );
      }
      setInvEmail("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create invitation");
    } finally {
      setBusy(false);
    }
  }

  async function resendInvite(invitationId: string, email: string) {
    setResendingId(invitationId);
    try {
      const res = await fetch("/api/invitations/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdId: household.id,
          invitationId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        emailSent?: boolean;
        emailError?: string | null;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Failed to resend invitation");
      }
      if (data.emailSent) {
        toast.success(`Invitation email resent to ${email}`);
      } else {
        toast.warning(
          data.emailError || "Email provider not configured — use Copy Link or WhatsApp below."
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to resend invitation");
    } finally {
      setResendingId(null);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/profile/avatar", { method: "POST", body: fd });
      const data = (await res.json()) as { ok?: boolean; avatarUrl?: string; error?: string };
      if (!res.ok || !data.ok || !data.avatarUrl) {
        throw new Error(data.error ?? "Failed to upload avatar");
      }
      setAvatarUrl(data.avatarUrl);
      toast.success("Avatar updated!");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload avatar");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleAvatarRemove() {
    setAvatarBusy(true);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to remove avatar");
      setAvatarUrl(null);
      toast.success("Avatar removed");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove avatar");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function deleteInvite(id: string) {
    const { error } = await createClient().from("household_invitations").delete().eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("Invitation revoked");
      router.refresh();
    }
  }

  async function handleSetupPin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          pinEnabled
            ? { action: "change", currentPin, newPin }
            : { action: "setup", pin: newPin }
        ),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "Failed to update PIN");
        return;
      }
      setPinEnabled(true);
      setNewPin("");
      setCurrentPin("");
      toast.success(pinEnabled ? "PIN changed" : "App PIN enabled");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisablePin() {
    setBusy(true);
    try {
      const res = await fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disable", currentPin }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        toast.error(data.error ?? "Failed to disable PIN");
        return;
      }
      setPinEnabled(false);
      setCurrentPin("");
      toast.success("App PIN disabled");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveLockConfig() {
    const res = await fetch("/api/auth/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "config",
        autoLockMinutes: Number(autoLockMinutes || 0),
        lockOnBackground: lockOnBg,
      }),
    });
    if (res.ok) toast.success("Lock timing saved");
    else toast.error("Failed to save lock settings");
  }

  async function handleRegisterPasskey() {
    setBusy(true);
    try {
      const optRes = await fetch("/api/auth/webauthn/register");
      const options = await optRes.json();
      if (!optRes.ok) {
        toast.error(options.error ?? "Failed to start passkey registration");
        return;
      }
      const attestation = await startRegistration({ optionsJSON: options });
      const verRes = await fetch("/api/auth/webauthn/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attestation),
      });
      const ver = (await verRes.json()) as { verified?: boolean; error?: string };
      if (!verRes.ok || !ver.verified) {
        toast.error(ver.error ?? "Passkey verification failed");
        return;
      }
      setHasWebAuthn(true);
      toast.success("Biometric passkey registered");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Passkey registration cancelled");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure household rules, currencies &amp; crypto, users, billing, appearance, and account security.
        </p>
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="w-full justify-start overflow-x-auto flex-nowrap">
          <TabsTrigger value="household" className="shrink-0">
            <Home className="h-4 w-4 mr-1.5" />Household
          </TabsTrigger>
          <TabsTrigger value="currencies" className="shrink-0">
            <Coins className="h-4 w-4 mr-1.5" />Currencies
          </TabsTrigger>
          <TabsTrigger value="members" className="shrink-0">
            <Users className="h-4 w-4 mr-1.5" />Users
          </TabsTrigger>
          <TabsTrigger value="notifications" className="shrink-0">
            <Bell className="h-4 w-4 mr-1.5" />Notifications
          </TabsTrigger>
          <TabsTrigger value="billing" className="shrink-0">
            <CreditCard className="h-4 w-4 mr-1.5" />Billing &amp; Plan
          </TabsTrigger>
          <TabsTrigger value="appearance" className="shrink-0">
            <Palette className="h-4 w-4 mr-1.5" />Appearance
          </TabsTrigger>
          {isSuperAdmin ? (
            <TabsTrigger value="visibility" className="shrink-0">
              <EyeOff className="h-4 w-4 mr-1.5" />Visibility
            </TabsTrigger>
          ) : null}
          <TabsTrigger value="account" className="shrink-0">
            <User className="h-4 w-4 mr-1.5" />Account
          </TabsTrigger>
        </TabsList>

        {/* 1. HOUSEHOLD */}
        <TabsContent value="household">
          <Card>
            <CardHeader>
              <CardTitle>Household &amp; Budget Settings</CardTitle>
              <CardDescription>Changes apply across your entire shared household workspace.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveHousehold} className="space-y-4 max-w-lg">
                <div className="space-y-1.5">
                  <Label>Household name</Label>
                  <Input
                    value={hhName}
                    onChange={(e) => setHhName(e.target.value)}
                    disabled={!canManageHousehold}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>Budget start day</Label>
                    <Input
                      type="number"
                      min={1}
                      max={28}
                      value={startDay}
                      onChange={(e) => setStartDay(e.target.value)}
                      disabled={!canManageHousehold}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Salary day</Label>
                    <Input
                      type="number"
                      min={1}
                      max={31}
                      value={salaryDay}
                      onChange={(e) => setSalaryDay(e.target.value)}
                      disabled={!canManageHousehold}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Reconcile time</Label>
                    <Input
                      type="time"
                      value={reconTime}
                      onChange={(e) => setReconTime(e.target.value)}
                      disabled={!canManageHousehold}
                    />
                  </div>
                </div>

                {/* Country & Mandatory Bank Charges */}
                <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
                  <div className="space-y-1.5">
                    <Label>Country</Label>
                    <Select
                      value={countryCode}
                      onValueChange={setCountryCode}
                      disabled={!canManageHousehold}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {COUNTRIES.map((c) => (
                          <SelectItem key={c.code} value={c.code}>
                            {c.name} ({c.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {getCountryConfig(countryCode).hasMobileMoney ? (
                        <Badge variant="info" className="text-[10px]">Mobile Money enabled</Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] opacity-70">No Mobile Money</Badge>
                      )}
                      {getCountryConfig(countryCode).hasTopupCard ? (
                        <Badge variant="info" className="text-[10px]">Topup Cards enabled</Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] opacity-70">No Topup Cards</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-border/60">
                    <div>
                      <Label className="text-sm font-medium">Require bank charges on account payments &amp; withdrawals</Label>
                      <p className="text-xs text-muted-foreground">
                        Makes the Bank Charges field mandatory whenever money leaves an account (enter 0 if none).
                      </p>
                    </div>
                    <Switch
                      checked={requireBankCharges}
                      disabled={!canManageHousehold}
                      onCheckedChange={setRequireBankCharges}
                    />
                  </div>
                </div>

                {/* Data Retention Policy */}
                <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm font-semibold">Data Retention</Label>
                    <p className="text-xs text-muted-foreground">
                      Choose how far back to keep activity logs and operational history. Account, envelope, and savings balances are always preserved accurately.
                    </p>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                      <Select
                        value={retentionPolicy}
                        onValueChange={(v) => setRetentionPolicy(v as DataRetentionPolicy)}
                        disabled={!canManageHousehold}
                      >
                        <SelectTrigger className="sm:w-64">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DATA_RETENTION_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {canManageHousehold && retentionPolicy !== "permanent" ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={cleanupBusy}
                          onClick={() => void runRetentionCleanup()}
                        >
                          {cleanupBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                          Run Cleanup Now
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
                  <div>
                    <Label className="text-sm font-semibold">Workspace Modules</Label>
                    <p className="text-xs text-muted-foreground">
                      Check any combination of budgeting and tracking modules for this household.
                    </p>
                  </div>
                  {canManageHousehold ? (
                    <div className="flex flex-wrap gap-1.5">
                      {MODULE_PRESETS.map((preset) => (
                        <Button
                          key={preset.id}
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-[11px]"
                          onClick={() => setModules({ ...preset.modules })}
                        >
                          {preset.label}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 gap-2">
                    {HOUSEHOLD_MODULE_OPTIONS.map((opt) => {
                      const checked = modules[opt.key];
                      const checkboxId = `settings-mod-${opt.key}`;
                      return (
                        <label
                          key={opt.key}
                          htmlFor={checkboxId}
                          className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
                            canManageHousehold ? "cursor-pointer" : "opacity-75"
                          } ${checked ? "border-primary/50 bg-accent/40" : "border-border bg-card"}`}
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={checked}
                            disabled={!canManageHousehold}
                            onCheckedChange={(val) =>
                              setModules((prev) => ({
                                ...prev,
                                [opt.key as HouseholdModuleKey]: val === true,
                              }))
                            }
                            className="mt-0.5"
                          />
                          <div className="space-y-0.5 leading-tight">
                            <p className="text-sm font-medium">{opt.label}</p>
                            <p className="text-xs text-muted-foreground">{opt.description}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
                {canManageHousehold ? (
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Household Changes
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Only household owners can modify these settings.
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. CURRENCIES & CRYPTO */}
        <TabsContent value="currencies">
          <Card>
            <CardHeader>
              <CardTitle>Currencies &amp; Crypto Assets</CardTitle>
              <CardDescription>
                Choose your base currency, search and tick any foreign fiat currencies, and declare
                the crypto assets your household tracks separately.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveCurrencies} className="space-y-6 max-w-2xl">
                <div className="space-y-1.5 max-w-xs">
                  <Label>Base currency</Label>
                  <Select value={baseCcy} onValueChange={setBaseCcy} disabled={!canManageHousehold}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIAT_CURRENCY_CODES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c} — {CURRENCIES[c]?.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Live exchange rates convert foreign balances into {baseCcy} beneath each amount.
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-secondary/20 p-4 space-y-5">
                  {!hideFxForViewer ? (
                    <CurrencyMultiSelect
                      kind="fiat"
                      label="Declared Foreign Currencies"
                      description={`Search and tick additional fiat currencies your household uses for income and expenses. Live rates to ${baseCcy} appear automatically.`}
                      selected={declaredCurrencies}
                      onChange={setDeclaredCurrencies}
                      lockedCodes={[baseCcy]}
                      baseCurrency={baseCcy}
                      liveRatesToBase={liveRatesToBase}
                      disabled={!canManageHousehold}
                      placeholder="Search & tick foreign currencies..."
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Foreign currencies &amp; FX options are currently hidden by the Super Admin.
                    </p>
                  )}

                  {!hideCryptoForViewer ? (
                    <div className="border-t border-border/70 pt-5">
                      <CurrencyMultiSelect
                        kind="crypto"
                        label="Declared Crypto Assets"
                        description="Search and tick crypto assets (e.g. BTC, ETH, USDT, USDC, SOL) tracked strictly separately from fiat totals."
                        selected={declaredCryptos}
                        onChange={setDeclaredCryptos}
                        disabled={!canManageHousehold}
                        placeholder="Search & tick crypto assets..."
                      />
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground border-t border-border/70 pt-4">
                      Crypto options are currently hidden by the Super Admin.
                    </p>
                  )}

                  {/* Declared Assets (Gold, Silver, Land, etc.) */}
                  <div className="border-t border-border/70 pt-5 space-y-3">
                    <div>
                      <Label className="text-sm font-semibold flex items-center gap-1.5">
                        <Gem className="h-4 w-4 text-primary" />
                        Declared Assets (Gold, Silver, Land &amp; Investments)
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Select asset types tracked under Savings. Worth is automatically estimated in {baseCcy}.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {ASSET_CATALOG.map((asset) => {
                        const checked = declaredAssets.includes(asset.code);
                        return (
                          <label
                            key={asset.code}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                              canManageHousehold ? "cursor-pointer" : "opacity-75"
                            } ${checked ? "border-primary/50 bg-accent/40 font-medium" : "border-border bg-card"}`}
                          >
                            <Checkbox
                              checked={checked}
                              disabled={!canManageHousehold}
                              onCheckedChange={(val) =>
                                setDeclaredAssets((prev) =>
                                  val === true
                                    ? Array.from(new Set([...prev, asset.code]))
                                    : prev.filter((c) => c !== asset.code)
                                )
                              }
                            />
                            <span className="truncate">{asset.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    {canManageHousehold ? (
                      <div className="flex gap-2 max-w-sm">
                        <Input
                          placeholder="Custom asset (e.g. Coffee Farm)"
                          value={customAssetInput}
                          onChange={(e) => setCustomAssetInput(e.target.value)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const code = customAssetInput
                              .trim()
                              .toUpperCase()
                              .replace(/[^A-Z0-9]+/g, "_")
                              .replace(/^_|_$/g, "");
                            if (!code) return;
                            setDeclaredAssets((prev) => Array.from(new Set([...prev, code])));
                            setCustomAssetInput("");
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>

                {canManageHousehold ? (
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Currencies, Crypto &amp; Assets
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Only household owners can modify declared currencies and crypto assets.
                  </p>
                )}
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. USERS (MEMBERS, CUSTOM ROLES & INVITATIONS) */}
        <TabsContent value="members" className="space-y-6">
          <UsersRolesManager
            householdId={household.id}
            currentUserId={currentUserId}
            canManageMembers={canManageMembers}
            members={members}
            customRoles={customRoles}
          />

          {canManageMembers ? (
            <Card>
              <CardHeader>
                <CardTitle>Invitations</CardTitle>
                <CardDescription>
                  Invite a partner or family member by email. They can accept via the email link,
                  a shared one-click invite link, or automatically after signing up with their
                  invited email.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!inviteEmailProvider ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-foreground">
                    <p className="font-medium">Automatic email sending is not configured yet</p>
                    <p className="mt-0.5 text-muted-foreground">
                      Add <code className="font-mono">RESEND_API_KEY</code> (recommended) in Vercel
                      Environment Variables to send invite emails automatically. Right now you can
                      share the one-click invite link using <strong>Copy Link</strong>,{" "}
                      <strong>WhatsApp</strong>, or <strong>Email App</strong> — or your invitee can
                      simply sign up with their invited email and click <strong>Accept &amp; Join</strong>{" "}
                      on onboarding.
                    </p>
                  </div>
                ) : null}

                <form
                  onSubmit={createInvite}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <div className="flex-1 space-y-1.5">
                    <Label>Email</Label>
                    <Input
                      type="email"
                      required
                      placeholder="partner@example.com"
                      value={invEmail}
                      onChange={(e) => setInvEmail(e.target.value)}
                    />
                  </div>
                  <div className="w-full sm:w-44 space-y-1.5">
                    <Label>Role</Label>
                    <Select value={invRole} onValueChange={(v) => setInvRole(v as HouseholdRole)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="approver">Approver</SelectItem>
                        <SelectItem value="member">Member</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" disabled={busy}>
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send Invite
                  </Button>
                </form>

                {invitations.length > 0 ? (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Email</TableHead>
                          <TableHead>Role</TableHead>
                          <TableHead>Status / Link</TableHead>
                          <TableHead>Expires</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {invitations.map((inv) => {
                          const url = getInviteUrl(inv.token);
                          const shareText = `You're invited to join ${household.name} on Vellum as a ${inv.role}. Accept here: ${url}`;
                          const mailtoHref = `mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent(
                            `Join ${household.name} on Vellum`
                          )}&body=${encodeURIComponent(shareText)}`;
                          const waHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
                          return (
                            <TableRow key={inv.id}>
                              <TableCell>{inv.email}</TableCell>
                              <TableCell>
                                <Badge variant="secondary">{inv.role}</Badge>
                              </TableCell>
                              <TableCell>
                                {inv.accepted_at ? (
                                  <Badge variant="success">Accepted</Badge>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      onClick={() => {
                                        navigator.clipboard.writeText(url);
                                        toast.success("Invite link copied");
                                      }}
                                    >
                                      <Link2 className="h-3 w-3" />
                                      Copy Link
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      asChild
                                    >
                                      <a href={waHref} target="_blank" rel="noopener noreferrer">
                                        <MessageCircle className="h-3 w-3" />
                                        WhatsApp
                                      </a>
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 px-2 text-xs"
                                      asChild
                                    >
                                      <a href={mailtoHref}>
                                        <Mail className="h-3 w-3" />
                                        Email App
                                      </a>
                                    </Button>
                                    <button
                                      type="button"
                                      title="Copy raw invite code"
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-primary cursor-pointer px-1"
                                      onClick={() => {
                                        navigator.clipboard.writeText(inv.token);
                                        toast.success("Invite code copied");
                                      }}
                                    >
                                      {inv.token.slice(0, 8)}… <Copy className="h-3 w-3" />
                                    </button>
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {formatShortDate(inv.expires_at)}
                              </TableCell>
                              <TableCell className="text-right">
                                {!inv.accepted_at ? (
                                  <div className="inline-flex items-center gap-1">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 px-2 text-xs"
                                      disabled={resendingId === inv.id}
                                      onClick={() => resendInvite(inv.id, inv.email)}
                                    >
                                      {resendingId === inv.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <RefreshCw className="h-3.5 w-3.5" />
                                      )}
                                      Resend
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      title="Revoke invitation"
                                      onClick={() => deleteInvite(inv.id)}
                                    >
                                      <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                  </div>
                                ) : null}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        {/* 3b. NOTIFICATIONS */}
        <TabsContent value="notifications">
          <NotificationsSettingsCard
            householdId={household.id}
            userId={currentUserId}
            initialPrefs={
              notificationPrefs ?? {
                in_app_enabled: true,
                push_enabled: false,
                email_enabled: false,
                daily_reconciliation_reminder: true,
                weekly_summary: true,
                enabled_categories: {},
              }
            }
          />
        </TabsContent>

        {/* 4. BILLING & PLAN */}
        <TabsContent value="billing">
          <BillingClient {...billingProps} embedded />
        </TabsContent>

        {/* 5. APPEARANCE */}
        <TabsContent value="appearance" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Appearance &amp; Theme Customizer</CardTitle>
              <CardDescription>
                Personalize your display mode, accent color scheme, corner style, and layout density.
                Preferences sync automatically across devices.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8">
              {/* Display Mode */}
              <div className="space-y-3">
                <Label className="text-sm font-semibold">Display Mode</Label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
                  {(
                    [
                      { id: "light", label: "Light", desc: "Clean daytime canvas", icon: Sun },
                      { id: "dark", label: "Dark", desc: "Low-glare night mode", icon: Moon },
                      { id: "system", label: "System", desc: "Follow device setting", icon: Monitor },
                    ] as const
                  ).map(({ id, label, desc, icon: Icon }) => {
                    const active = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setTheme(id);
                          void persistThemeMode(id);
                          toast.success(`Switched to ${label} mode`);
                        }}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                          active
                            ? "border-primary bg-accent/60 ring-1 ring-primary"
                            : "border-border hover:bg-secondary/60"
                        }`}
                      >
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-background border border-border">
                          <Icon className="h-4 w-4 text-primary" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold">{label}</p>
                            {active ? <Check className="h-4 w-4 text-primary" /> : null}
                          </div>
                          <p className="text-xs text-muted-foreground">{desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Schemes */}
              <div className="space-y-3">
                <Label className="text-sm font-semibold">Color Scheme</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {COLOR_SCHEMES.map((scheme) => {
                    const active = colorScheme === scheme.id;
                    const primaryHex =
                      resolvedTheme === "dark" ? scheme.darkSwatch : scheme.lightSwatch;
                    return (
                      <button
                        key={scheme.id}
                        type="button"
                        onClick={() => {
                          setColorScheme(scheme.id);
                          toast.success(`Color scheme set to ${scheme.name}`);
                        }}
                        className={`group flex flex-col gap-2 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                          active
                            ? "border-primary bg-accent/50 ring-1 ring-primary"
                            : "border-border hover:bg-secondary/50"
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-5 w-5 rounded-full border border-black/10 shadow-xs"
                              style={{ backgroundColor: scheme.lightSwatch }}
                            />
                            <span
                              className="h-5 w-5 rounded-full border border-black/10 shadow-xs -ml-2"
                              style={{ backgroundColor: scheme.darkSwatch }}
                            />
                            <span
                              className="h-5 w-5 rounded-full border border-black/10 shadow-xs -ml-2"
                              style={{ backgroundColor: scheme.accentSwatch }}
                            />
                          </div>
                          {active ? (
                            <span
                              className="flex h-5 w-5 items-center justify-center rounded-full text-white"
                              style={{ backgroundColor: primaryHex }}
                            >
                              <Check className="h-3 w-3" />
                            </span>
                          ) : null}
                        </div>
                        <div>
                          <p className="text-sm font-semibold">{scheme.name}</p>
                          <p className="text-[11px] text-muted-foreground">{scheme.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Corner Style & Density */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <Label className="text-sm font-semibold">Corner Style</Label>
                  <div className="grid grid-cols-3 gap-2.5">
                    {UI_RADII.map((r) => {
                      const active = uiRadius === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setUiRadius(r.id);
                            toast.success(`Corners set to ${r.label}`);
                          }}
                          className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition-all cursor-pointer ${
                            active
                              ? "border-primary bg-accent/50 ring-1 ring-primary"
                              : "border-border hover:bg-secondary/50"
                          }`}
                        >
                          <div
                            className={`h-8 w-12 border-2 border-primary bg-accent/70 ${r.preview}`}
                          />
                          <p className="text-xs font-semibold">{r.label}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-3">
                  <Label className="text-sm font-semibold">Layout Density</Label>
                  <div className="grid grid-cols-2 gap-2.5">
                    {UI_DENSITIES.map((d) => {
                      const active = uiDensity === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            setUiDensity(d.id);
                            toast.success(`Layout set to ${d.label}`);
                          }}
                          className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                            active
                              ? "border-primary bg-accent/50 ring-1 ring-primary"
                              : "border-border hover:bg-secondary/50"
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <p className="text-xs font-semibold">{d.label}</p>
                            {active ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                          </div>
                          <p className="text-[11px] text-muted-foreground">{d.description}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Preview */}
              <div className="space-y-2.5">
                <Label className="text-sm font-semibold">Live Preview</Label>
                <div className="rounded-xl border border-border bg-background p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-base font-bold">Groceries Envelope</p>
                      <p className="text-xs text-muted-foreground">Monthly Spending · Essential</p>
                    </div>
                    <Badge className="bg-accent text-accent-foreground border border-primary/20">
                      On Track
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs tabular-nums">
                      <span className="text-muted-foreground">Spent: 68% of monthly target</span>
                      <span className="font-semibold">TSh 136,000 / 200,000</span>
                    </div>
                    <Progress value={68} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm">Record Expense</Button>
                    <Button type="button" size="sm" variant="secondary">Transfer Funds</Button>
                    <Button type="button" size="sm" variant="outline">View Ledger</Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* SUPER ADMIN VISIBILITY */}
        {isSuperAdmin ? (
          <TabsContent value="visibility" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <EyeOff className="h-4 w-4 text-primary" />
                  Super Admin Visibility Controls
                </CardTitle>
                <CardDescription>
                  Hide crypto, FX rates, navigation options, or individual accounts from all other
                  users and regular admins. Enforced inside PostgreSQL Row Level Security.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={saveVisibility} className="space-y-6 max-w-2xl">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                      <div>
                        <p className="text-sm font-medium">Hide Crypto from other users &amp; admins</p>
                        <p className="text-xs text-muted-foreground">
                          Blocks crypto wallets, holdings, and crypto currency pickers for non-Super Admins.
                        </p>
                      </div>
                      <Switch
                        checked={hiddenFeatures.hide_crypto}
                        onCheckedChange={(v) =>
                          setHiddenFeatures((prev) => ({ ...prev, hide_crypto: v }))
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
                      <div>
                        <p className="text-sm font-medium">Hide FX &amp; Exchange Rates from other users &amp; admins</p>
                        <p className="text-xs text-muted-foreground">
                          Hides exchange rates tab and foreign currency declarations for non-Super Admins.
                        </p>
                      </div>
                      <Switch
                        checked={hiddenFeatures.hide_fx}
                        onCheckedChange={(v) =>
                          setHiddenFeatures((prev) => ({ ...prev, hide_fx: v }))
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <Label className="text-sm font-semibold">Hide Navigation Sections</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {HIDEABLE_SECTIONS.map((sec) => {
                        const isHidden = hiddenFeatures.hidden_sections.includes(sec.key);
                        const id = `hide-sec-${sec.key}`;
                        return (
                          <label
                            key={sec.key}
                            htmlFor={id}
                            className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition-colors ${
                              isHidden ? "border-warning/40 bg-warning/10" : "border-border bg-card"
                            }`}
                          >
                            <Checkbox
                              id={id}
                              checked={isHidden}
                              onCheckedChange={(val) => {
                                setHiddenFeatures((prev) => ({
                                  ...prev,
                                  hidden_sections:
                                    val === true
                                      ? Array.from(new Set([...prev.hidden_sections, sec.key]))
                                      : prev.hidden_sections.filter((k) => k !== sec.key),
                                }));
                              }}
                              className="mt-0.5"
                            />
                            <div className="leading-tight">
                              <p className="text-xs font-semibold">{sec.label}</p>
                              <p className="text-[11px] text-muted-foreground">{sec.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Visibility Rules
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Per-Account Visibility</CardTitle>
                <CardDescription className="text-xs">
                  Toggle individual accounts to hide them from other household users and admins via RLS.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {superAdminAccounts.map((acc) => {
                  const isHidden = Boolean(acctHiddenMap[acc.id]);
                  return (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{acc.name}</p>
                        <p className="text-[11px] text-muted-foreground capitalize">
                          {acc.account_type.replace(/_/g, " ")} · {acc.currency}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-muted-foreground">
                          {isHidden ? "Hidden" : "Visible"}
                        </span>
                        <Switch
                          checked={isHidden}
                          onCheckedChange={(v) => void toggleAccountHidden(acc.id, v)}
                        />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </TabsContent>
        ) : null}

        {/* 6. ACCOUNT & SECURITY */}
        <TabsContent value="account" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="h-4 w-4 text-primary" />
                Account Profile
              </CardTitle>
              <CardDescription>
                Update how your name appears across household transactions, approvals, and custody.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveProfile} className="space-y-4 max-w-md">
                {/* Avatar Upload */}
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 shrink-0 overflow-hidden items-center justify-center rounded-full bg-primary/15 text-lg font-bold text-primary ring-1 ring-border">
                    {avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={avatarUrl} alt={profileName} className="h-full w-full object-cover" />
                    ) : (
                      getInitials(profileName || userProfile.email)
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-2">
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-secondary">
                        {avatarBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Camera className="h-3.5 w-3.5" />
                        )}
                        Upload Avatar
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          disabled={avatarBusy}
                          onChange={(e) => void handleAvatarUpload(e)}
                        />
                      </label>
                      {avatarUrl ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs text-destructive"
                          disabled={avatarBusy}
                          onClick={() => void handleAvatarRemove()}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      JPEG, PNG, or WebP · Max 2 MB.
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="acct-name">Display name</Label>
                  <Input
                    id="acct-name"
                    required
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acct-dob">Date of Birth</Label>
                  <Input
                    id="acct-dob"
                    type="date"
                    value={profileDob}
                    onChange={(e) => setProfileDob(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Optional — we&apos;ll send you a warm birthday wish from Vellum every year!
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="acct-email">Email address</Label>
                  <Input id="acct-email" value={userProfile.email} disabled />
                  <p className="text-[11px] text-muted-foreground">
                    Managed via your sign-in provider (email, Google, or Microsoft).
                  </p>
                </div>
                <Button type="submit" disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save Profile
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-primary" />
                App Lock PIN &amp; Passkey Security
              </CardTitle>
              <CardDescription>
                PINs are salted and hashed with scrypt on the server and never stored in plaintext or
                local storage.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 max-w-md">
              <div className="flex items-center gap-2">
                <Badge variant={pinEnabled ? "success" : "secondary"}>
                  {pinEnabled ? "PIN Enabled" : "PIN Not Set"}
                </Badge>
                <Badge variant={hasWebAuthn ? "info" : "outline"}>
                  {hasWebAuthn ? "Passkey Registered" : "No Passkey"}
                </Badge>
              </div>

              <form onSubmit={handleSetupPin} className="space-y-3">
                {pinEnabled ? (
                  <div className="space-y-1.5">
                    <Label>Current PIN</Label>
                    <Input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      required
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value)}
                    />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label>{pinEnabled ? "New PIN (4–8 digits)" : "Set PIN (4–8 digits)"}</Label>
                  <Input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    {pinEnabled ? "Change PIN" : "Enable PIN"}
                  </Button>
                  {pinEnabled ? (
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy || !currentPin}
                      onClick={handleDisablePin}
                    >
                      Disable PIN
                    </Button>
                  ) : null}
                </div>
              </form>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="grid grid-cols-2 gap-3 items-center">
                  <Label>Auto-lock after (minutes, 0 = off)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={120}
                    value={autoLockMinutes}
                    onChange={(e) => setAutoLockMinutes(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Lock when returning from background</Label>
                  <Switch checked={lockOnBg} onCheckedChange={setLockOnBg} />
                </div>
                <Button variant="outline" size="sm" onClick={handleSaveLockConfig}>
                  Save Lock Behavior
                </Button>
              </div>

              <div className="pt-4 border-t border-border space-y-2">
                <p className="text-sm font-medium">Biometric / Passkey Unlock (WebAuthn)</p>
                <p className="text-xs text-muted-foreground">
                  Uses real platform WebAuthn cryptographic verification — no simulated fingerprint
                  unlock.
                </p>
                <Button variant="outline" disabled={busy} onClick={handleRegisterPasskey}>
                  <Fingerprint className="h-4 w-4" />
                  Register Device Passkey
                </Button>
              </div>
            </CardContent>
          </Card>

          <MfaTotpCard />
        </TabsContent>
      </Tabs>
    </div>
  );
}
