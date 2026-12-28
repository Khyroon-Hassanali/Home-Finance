"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  ExternalLink,
  FileText,
  Infinity as InfinityIcon,
  Landmark,
  Loader2,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PricingGrid } from "@/components/marketing/pricing-grid";
import {
  formatMoneyAmount,
  type BillingInterval,
  type ComputedSubscription,
  type CustomPlanSelection,
  type SubscriptionPlan,
} from "@/lib/saas/plans";
import { formatShortDate } from "@/lib/utils";

interface UpgradeRequestItem {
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
}

interface UnlimitedAccountItem {
  email: string;
  is_founder: boolean;
  note: string | null;
  created_at: string;
}

interface FounderUpgradeRequestItem {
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
}

export interface BillingInvoiceItem {
  id: string;
  invoice_number: string;
  plan_code: string;
  billing_interval: string;
  currency: string;
  amount: number;
  provider: string;
  hosted_invoice_url: string | null;
  status: string;
  paid_at: string | null;
  created_at: string;
}

interface BillingClientProps {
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
  upgradeRequests: UpgradeRequestItem[];
  unlimitedAccounts?: UnlimitedAccountItem[];
  founderUpgradeRequests?: FounderUpgradeRequestItem[];
  embedded?: boolean;
}

export function BillingClient({
  householdId,
  householdName,
  baseCurrency,
  canManageHousehold,
  isFounder = false,
  subscription,
  plans,
  usage,
  stripeConfigured,
  pesapalConfigured = false,
  invoices = [],
  upgradeRequests,
  unlimitedAccounts = [],
  founderUpgradeRequests = [],
  embedded = false,
}: BillingClientProps) {
  const router = useRouter();
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [vipEmail, setVipEmail] = useState("");
  const [vipNote, setVipNote] = useState("");
  const [vipBusy, setVipBusy] = useState(false);
  const [reqBusyId, setReqBusyId] = useState<string | null>(null);
  const [portalBusy, setPortalBusy] = useState(false);
  const [paymentPreference, setPaymentPreference] = useState<"card" | "mobile_money" | "bank_transfer">(
    baseCurrency === "TZS" ? "mobile_money" : "card"
  );
  const [notes, setNotes] = useState("");

  async function handleSelectPlan(
    plan: SubscriptionPlan,
    interval: BillingInterval,
    currency: "USD" | "TZS",
    customSelection?: CustomPlanSelection
  ) {
    if (!canManageHousehold) {
      toast.error("Only household owners can manage billing and upgrades.");
      return;
    }

    setBusyPlan(plan.code);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdId,
          planCode: plan.code,
          billingInterval: interval,
          billingCurrency: currency,
          paymentMethodPreference: paymentPreference,
          notes: notes.trim() || undefined,
          ...(customSelection
            ? {
                customMembers: customSelection.members,
                customAccounts: customSelection.accounts,
                customEnvelopes: customSelection.envelopes,
              }
            : {}),
        }),
      });

      const data = (await res.json()) as {
        mode?: string;
        url?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok) {
        toast.error(data.error ?? "Failed to initiate upgrade");
        return;
      }

      if ((data.mode === "stripe" || data.mode === "pesapal") && data.url) {
        window.location.href = data.url;
        return;
      }

      toast.success(
        data.message ??
          "Upgrade request submitted! We will confirm activation for your household shortly."
      );
      setNotes("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusyPlan(null);
    }
  }

  const isUnlimited =
    subscription.plan.code === "founder_unlimited" ||
    subscription.plan.max_members >= 999999;

  async function handleGrantVip(e: React.FormEvent) {
    e.preventDefault();
    if (!vipEmail.trim()) return;
    setVipBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("rpc_manage_unlimited_account", {
        p_email: vipEmail.trim(),
        p_action: "grant",
        p_note: vipNote.trim() || null,
      });
      if (error) throw new Error(error.message);
      toast.success(`Lifetime unlimited access granted to ${vipEmail.trim()}`);
      setVipEmail("");
      setVipNote("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to grant access");
    } finally {
      setVipBusy(false);
    }
  }

  async function handleRevokeVip(email: string) {
    setVipBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("rpc_manage_unlimited_account", {
        p_email: email,
        p_action: "revoke",
        p_note: null,
      });
      if (error) throw new Error(error.message);
      toast.success(`Revoked unlimited access for ${email}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke access");
    } finally {
      setVipBusy(false);
    }
  }

  async function handleOpenPortal() {
    setPortalBusy(true);
    try {
      const res = await fetch("/api/billing/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        toast.error(data.error ?? "Unable to open billing portal.");
        return;
      }
      window.location.href = data.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Network error");
    } finally {
      setPortalBusy(false);
    }
  }

  async function handleDecideUpgradeRequest(requestId: string, action: "activate" | "cancel") {
    setReqBusyId(requestId);
    try {
      const res = await fetch("/api/billing/founder/decide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      const data = (await res.json()) as { ok?: boolean; emailSent?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Action failed");
      }
      if (action === "activate") {
        toast.success(
          data.emailSent
            ? "Subscription activated and receipt emailed to customer!"
            : "Customer subscription activated!"
        );
      } else {
        toast.success("Upgrade request declined.");
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setReqBusyId(null);
    }
  }

  const statusBadgeVariant =
    isUnlimited || subscription.effectiveStatus === "active"
      ? "success"
      : subscription.effectiveStatus === "trialing"
        ? "info"
        : subscription.effectiveStatus === "past_due"
          ? "warning"
          : "destructive";

  const memberPct = Math.min(100, Math.round((usage.members / Math.max(1, subscription.plan.max_members)) * 100));
  const accountPct = Math.min(
    100,
    Math.round((usage.accounts / Math.max(1, subscription.plan.max_accounts)) * 100)
  );
  const envelopePct = Math.min(
    100,
    Math.round((usage.envelopes / Math.max(1, subscription.plan.max_envelopes)) * 100)
  );

  return (
    <div className="space-y-6">
      {!embedded ? (
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Billing &amp; Subscription</h1>
          <p className="text-sm text-muted-foreground">
            Manage the subscription plan, 14-day trial status, and workspace limits for{" "}
            <strong>{householdName}</strong>.
          </p>
        </div>
      ) : null}

      {/* Current Plan Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <CardDescription>Current Subscription</CardDescription>
                <CardTitle className="text-2xl flex items-center gap-2">
                  {subscription.plan.name}
                  <Badge variant={statusBadgeVariant} className="capitalize gap-1">
                    {isUnlimited ? (
                      <>
                        <InfinityIcon className="h-3.5 w-3.5" />
                        Lifetime Unlimited
                      </>
                    ) : subscription.effectiveStatus === "trialing" ? (
                      "14-Day Free Trial"
                    ) : (
                      subscription.effectiveStatus
                    )}
                  </Badge>
                </CardTitle>
              </div>
              {isUnlimited ? (
                <div className="text-right">
                  <p className="text-2xl font-bold text-success flex items-center justify-end gap-1">
                    <Crown className="h-5 w-5" />
                    ∞
                  </p>
                  <p className="text-xs text-muted-foreground">never expires</p>
                </div>
              ) : subscription.effectiveStatus === "trialing" ? (
                <div className="text-right tabular-nums">
                  <p className="text-2xl font-bold text-primary">
                    {subscription.trialDaysLeft}d
                  </p>
                  <p className="text-xs text-muted-foreground">remaining</p>
                </div>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {isUnlimited ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-success/25 bg-success/10 p-3 text-xs text-foreground">
                <CheckCircle2 className="h-4 w-4 text-success shrink-0 mt-0.5" />
                <span>
                  <strong>Unlimited members, accounts, and envelopes inside this household</strong> —
                  never expires. Invited members share access strictly within this household;
                  creating a separate household requires its own subscription license.
                </span>
              </div>
            ) : subscription.effectiveStatus === "trialing" ? (
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Trial progress ({subscription.trialProgressPct}%)
                  </span>
                  {subscription.raw?.trial_ends_at ? (
                    <span>Ends {formatShortDate(subscription.raw.trial_ends_at)}</span>
                  ) : null}
                </div>
                <Progress value={subscription.trialProgressPct} />
              </div>
            ) : subscription.inGracePeriod ? (
              <Alert variant="warning">
                <AlertTitle>Payment past due — 7-day grace period</AlertTitle>
                <AlertDescription className="text-xs">
                  Your workspace remains active for{" "}
                  <strong>
                    {subscription.graceDaysLeft} {subscription.graceDaysLeft === 1 ? "day" : "days"}
                  </strong>{" "}
                  while you resolve payment. Update your card or complete a renewal below to avoid
                  read-only mode.
                </AlertDescription>
              </Alert>
            ) : subscription.isReadOnly ? (
              <Alert variant="warning">
                <AlertTitle>Trial or subscription expired</AlertTitle>
                <AlertDescription className="text-xs">
                  Your historical ledger remains viewable and exportable. Select a plan below to
                  reactivate full access and member invitations.
                </AlertDescription>
              </Alert>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-success">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4" />
                  Your household workspace is active and in good standing.
                </span>
                {canManageHousehold && stripeConfigured && subscription.raw?.provider_customer_id ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={portalBusy}
                    onClick={() => void handleOpenPortal()}
                  >
                    {portalBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="h-3.5 w-3.5" />
                    )}
                    Manage Card &amp; Invoices
                  </Button>
                ) : null}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-border">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-muted-foreground">Members</span>
                  <span className="font-semibold">
                    {usage.members} /{" "}
                    {subscription.plan.max_members >= 999 ? "∞" : subscription.plan.max_members}
                  </span>
                </div>
                <Progress value={subscription.plan.max_members >= 999 ? 10 : memberPct} />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-muted-foreground">Accounts</span>
                  <span className="font-semibold">
                    {usage.accounts} /{" "}
                    {subscription.plan.max_accounts >= 999 ? "∞" : subscription.plan.max_accounts}
                  </span>
                </div>
                <Progress value={subscription.plan.max_accounts >= 999 ? 10 : accountPct} />
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs tabular-nums">
                  <span className="text-muted-foreground">Envelopes</span>
                  <span className="font-semibold">
                    {usage.envelopes} /{" "}
                    {subscription.plan.max_envelopes >= 999 ? "∞" : subscription.plan.max_envelopes}
                  </span>
                </div>
                <Progress value={subscription.plan.max_envelopes >= 999 ? 10 : envelopePct} />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Payment Preference
            </CardTitle>
            <CardDescription className="text-xs">
              {stripeConfigured && pesapalConfigured
                ? "Instant card checkout (Stripe) and automated Mobile Money (Pesapal) are live."
                : pesapalConfigured
                  ? "Automated Mobile Money & local card checkout enabled via Pesapal."
                  : stripeConfigured
                    ? "Instant card checkout enabled via Stripe, plus local Mobile Money requests."
                    : "Choose your preferred payment method to request plan activation."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    id: "card",
                    label: stripeConfigured
                      ? "Debit / Credit Card (Stripe)"
                      : pesapalConfigured
                        ? "Debit / Credit Card (Pesapal)"
                        : "Debit / Credit Card",
                    icon: CreditCard,
                  },
                  {
                    id: "mobile_money",
                    label: pesapalConfigured
                      ? "Mobile Money — Instant (Pesapal)"
                      : "Mobile Money (M-Pesa / Tigo / Airtel)",
                    icon: Smartphone,
                  },
                  { id: "bank_transfer", label: "Bank Transfer (TZS / USD)", icon: Landmark },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = paymentPreference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPaymentPreference(id)}
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium text-left transition-colors cursor-pointer ${
                      active
                        ? "border-primary bg-accent/60 text-accent-foreground"
                        : "border-border hover:bg-secondary/60 text-muted-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <Label htmlFor="billing-notes" className="text-xs">
                Optional note (e.g. phone number for Mobile Money)
              </Label>
              <Input
                id="billing-notes"
                placeholder="e.g. +255 7XX XXX XXX"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={!canManageHousehold}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Founder VIP Access Manager (strictly visible to founder account) */}
      {isFounder ? (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Crown className="h-4 w-4 text-primary" />
              Founder Unlimited Access Manager
            </CardTitle>
            <CardDescription className="text-xs">
              Grant lifetime unlimited access to a specific email address. Note: members invited
              into your household only share access within that household — creating a separate
              household requires its own license unless that email is listed here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleGrantVip} className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="vip-email" className="text-xs">Email address</Label>
                <Input
                  id="vip-email"
                  type="email"
                  required
                  placeholder="family.member@example.com"
                  value={vipEmail}
                  onChange={(e) => setVipEmail(e.target.value)}
                />
              </div>
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="vip-note" className="text-xs">Note (optional)</Label>
                <Input
                  id="vip-note"
                  placeholder="e.g. Spouse / Sibling / VIP tester"
                  value={vipNote}
                  onChange={(e) => setVipNote(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={vipBusy}>
                {vipBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Grant Unlimited
              </Button>
            </form>

            {unlimitedAccounts.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Added</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unlimitedAccounts.map((acc) => (
                    <TableRow key={acc.email}>
                      <TableCell className="font-medium text-sm">{acc.email}</TableCell>
                      <TableCell>
                        <Badge variant={acc.is_founder ? "success" : "secondary"}>
                          {acc.is_founder ? "Founder" : "VIP Unlimited"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {acc.note ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatShortDate(acc.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        {!acc.is_founder ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={vipBusy}
                            onClick={() => void handleRevokeVip(acc.email)}
                            title="Revoke unlimited access"
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Protected</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Incoming Customer Upgrade Requests (strictly visible to founder) */}
      {isFounder ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Incoming Customer Upgrade Requests ({founderUpgradeRequests.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Review and activate Mobile Money, bank transfer, or manual upgrade requests from
              subscribing households.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {founderUpgradeRequests.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No customer upgrade requests yet. When users choose Mobile Money or bank transfer
                on /billing, their requests appear here for 1-click activation.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Household</TableHead>
                    <TableHead>Plan &amp; Cycle</TableHead>
                    <TableHead>Method / Notes</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {founderUpgradeRequests.map((req) => (
                    <TableRow key={req.id}>
                      <TableCell>
                        <p className="font-medium text-sm">{req.household_name}</p>
                        <p className="text-[11px] text-muted-foreground">{req.contact_email}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="font-medium">{req.plan_name}</p>
                        <p className="text-muted-foreground capitalize">
                          {req.billing_interval} · {req.billing_currency}
                          {req.quoted_amount != null &&
                          (req.billing_currency === "USD" || req.billing_currency === "TZS")
                            ? ` · ${formatMoneyAmount(req.quoted_amount, req.billing_currency)}`
                            : ""}
                        </p>
                        {req.plan_code === "custom" && req.requested_members != null ? (
                          <p className="text-[11px] text-primary">
                            {req.requested_members} users · {req.requested_accounts} accounts ·{" "}
                            {req.requested_envelopes} envelopes
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="capitalize">{req.payment_method_preference.replace("_", " ")}</p>
                        {req.notes ? (
                          <p className="text-muted-foreground truncate max-w-[180px]" title={req.notes}>
                            {req.notes}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            req.status === "activated"
                              ? "success"
                              : req.status === "pending"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {req.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {req.status === "pending" ? (
                          <div className="inline-flex gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              disabled={reqBusyId === req.id}
                              onClick={() => void handleDecideUpgradeRequest(req.id, "activate")}
                            >
                              {reqBusyId === req.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : null}
                              Activate Plan
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={reqBusyId === req.id}
                              onClick={() => void handleDecideUpgradeRequest(req.id, "cancel")}
                            >
                              Decline
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            {formatShortDate(req.created_at)}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Pricing Grid */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" />
          <h2 className="text-xl font-bold tracking-tight">Choose or Upgrade Your Plan</h2>
        </div>

        <PricingGrid
          plans={plans}
          mode="billing"
          currentPlanCode={subscription.plan.code}
          currentStatus={subscription.effectiveStatus}
          defaultCurrency={baseCurrency === "TZS" ? "TZS" : "USD"}
          onSelectPlan={handleSelectPlan}
          busyPlanCode={busyPlan}
        />

        {!canManageHousehold ? (
          <p className="text-xs text-muted-foreground text-center">
            Only household owners can initiate subscription upgrades.
          </p>
        ) : null}
      </div>

      {/* Invoices & Payment Receipts History */}
      {invoices.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              Invoices &amp; Payment Receipts
            </CardTitle>
            <CardDescription className="text-xs">
              Complete billing record for {householdName}.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Date / Link</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs">{inv.invoice_number}</TableCell>
                    <TableCell className="capitalize">
                      {inv.plan_code.replace("_", " ")} ({inv.billing_interval})
                    </TableCell>
                    <TableCell className="tabular-nums font-medium">
                      {inv.currency === "USD" || inv.currency === "TZS"
                        ? formatMoneyAmount(inv.amount, inv.currency)
                        : `${inv.currency} ${inv.amount.toFixed(2)}`}
                    </TableCell>
                    <TableCell className="capitalize text-xs text-muted-foreground">
                      {inv.provider.replace("_", " ")}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          inv.status === "paid"
                            ? "success"
                            : inv.status === "failed"
                              ? "destructive"
                              : "secondary"
                        }
                        className="capitalize"
                      >
                        {inv.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      <div className="inline-flex items-center gap-2">
                        <span>{formatShortDate(inv.paid_at ?? inv.created_at)}</span>
                        {inv.hosted_invoice_url ? (
                          <a
                            href={inv.hosted_invoice_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            View <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {/* Upgrade Requests History */}
      {upgradeRequests.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Upgrade Requests</CardTitle>
            <CardDescription className="text-xs">
              Submitted requests for Mobile Money, bank transfer, or manual activation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Plan</TableHead>
                  <TableHead>Cycle</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {upgradeRequests.map((req) => (
                  <TableRow key={req.id}>
                    <TableCell className="font-medium capitalize">
                      <div>
                        <span>{req.plan_code.replace("_", " ")}</span>
                        {req.plan_code === "custom" && req.requested_members != null ? (
                          <p className="text-[11px] font-normal text-muted-foreground">
                            {req.requested_members} users · {req.requested_accounts} accounts ·{" "}
                            {req.requested_envelopes} envelopes
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="capitalize">
                      {req.billing_interval} ({req.billing_currency}
                      {req.quoted_amount != null &&
                      (req.billing_currency === "USD" || req.billing_currency === "TZS")
                        ? ` · ${formatMoneyAmount(req.quoted_amount, req.billing_currency)}`
                        : ""}
                      )
                    </TableCell>
                    <TableCell className="capitalize">
                      {req.payment_method_preference.replace("_", " ")}
                    </TableCell>
                    <TableCell>
                      <Badge variant={req.status === "activated" ? "success" : "secondary"}>
                        {req.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatShortDate(req.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
