"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Home, Loader2, Sparkles, TicketCheck } from "lucide-react";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/auth/permissions";
import { formatShortDate } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, CURRENCIES } from "@/lib/finance/money";
import { COUNTRIES, getCountryConfig, inferCountryFromCurrency } from "@/lib/finance/countries";
import {
  DEFAULT_HOUSEHOLD_MODULES,
  HOUSEHOLD_MODULE_OPTIONS,
  MODULE_PRESETS,
  type HouseholdModuleKey,
  type HouseholdModules,
} from "@/lib/household/modules";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your household name"),
  baseCurrency: z.string().min(2),
  budgetStartDay: z.coerce.number().int().min(1).max(28),
  expectedSalaryDay: z.coerce.number().int().min(1).max(31),
});

type Values = z.infer<typeof schema>;

interface PendingInvitation {
  id: string;
  household_id: string;
  household_name: string;
  role: HouseholdRole;
  token: string;
  expires_at: string;
  created_at: string;
}

function OnboardingForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const welcomeTrial = searchParams.get("welcome") === "trial";
  const [error, setError] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<PendingInvitation[]>([]);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [modules, setModules] = useState<HouseholdModules>({ ...DEFAULT_HOUSEHOLD_MODULES });
  const [countryCode, setCountryCode] = useState("TZ");
  const [requireBankCharges, setRequireBankCharges] = useState(false);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase
      .rpc("rpc_list_my_pending_invitations")
      .then(({ data, error: rpcError }) => {
        if (!active || rpcError || !Array.isArray(data)) return;
        setPendingInvites(data as PendingInvitation[]);
      });
    return () => {
      active = false;
    };
  }, []);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      baseCurrency: "TZS",
      budgetStartDay: 1,
      expectedSalaryDay: 25,
    },
  });

  function toggleModule(key: HouseholdModuleKey, checked: boolean) {
    setModules((prev) => ({ ...prev, [key]: checked }));
  }

  async function onSubmit(values: Values) {
    setError(null);
    if (!Object.values(modules).some(Boolean)) {
      setError("Select at least one module option to continue.");
      return;
    }

    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const householdId = await engine.createHousehold({
        name: values.name,
        baseCurrency: values.baseCurrency,
        countryCode,
        requireBankCharges,
        budgetStartDay: values.budgetStartDay,
        expectedSalaryDay: values.expectedSalaryDay,
        enabledModules: modules,
      });
      await fetch("/api/household/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      }).catch(() => undefined);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create household.");
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInviteBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const householdId = await engine.acceptInvitation(inviteToken);
      await fetch("/api/household/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      }).catch(() => undefined);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept invitation.");
    } finally {
      setInviteBusy(false);
    }
  }

  async function handleAcceptPending(inv: PendingInvitation) {
    setError(null);
    setAcceptingId(inv.id);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const householdId = await engine.acceptInvitation(inv.token);
      await fetch("/api/household/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      }).catch(() => undefined);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept invitation.");
    } finally {
      setAcceptingId(null);
    }
  }

  return (
    <Card className="shadow-md">
      <CardHeader className="space-y-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Home className="h-5 w-5" />
        </div>
        <CardTitle className="text-xl">Set up your household</CardTitle>
        <CardDescription>
          Create a tailored workspace by selecting the modules you want, or join an existing household with an invite code.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pendingInvites.length > 0 ? (
          <div className="space-y-2.5 rounded-xl border border-primary/40 bg-accent/50 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <TicketCheck className="h-4 w-4 text-primary" />
              Pending household invitation{pendingInvites.length > 1 ? "s" : ""} found
            </div>
            <p className="text-xs text-muted-foreground">
              Your email was invited to join the workspace below. Accept to jump right in — no new
              subscription needed.
            </p>
            <div className="space-y-2 pt-1">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border bg-card p-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold">{inv.household_name}</p>
                      <Badge variant="secondary" className="text-[10px]">
                        {ROLE_LABELS[inv.role] ?? inv.role}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Expires {formatShortDate(inv.expires_at)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={acceptingId !== null}
                    onClick={() => handleAcceptPending(inv)}
                  >
                    {acceptingId === inv.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <TicketCheck className="h-3.5 w-3.5" />
                    )}
                    Accept &amp; Join
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <Alert className="border-primary/25 bg-accent/50 text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <AlertTitle className="text-sm font-semibold">
            {welcomeTrial ? "Welcome! Your 14-Day Free Trial is Ready" : "14-Day Pro Trial Included"}
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Each household workspace requires its own independent subscription license and starts
            with a 14-day Pro trial — no credit card required.
          </AlertDescription>
        </Alert>

        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <Tabs defaultValue="create">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="create">Create Household</TabsTrigger>
            <TabsTrigger value="join">Join with Invite Code</TabsTrigger>
          </TabsList>

          <TabsContent value="create">
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="name">Household name</Label>
                <Input id="name" placeholder="The Juma Household" {...form.register("name")} />
                {form.formState.errors.name ? (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5 sm:col-span-1">
                  <Label>Base currency</Label>
                  <Select
                    value={form.watch("baseCurrency")}
                    onValueChange={(val) => {
                      form.setValue("baseCurrency", val);
                      setCountryCode(inferCountryFromCurrency(val));
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FIAT_CURRENCY_CODES.map((code) => (
                        <SelectItem key={code} value={code}>
                          {code} — {CURRENCIES[code]?.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="budgetStartDay">Budget start day</Label>
                  <Input
                    id="budgetStartDay"
                    type="number"
                    min={1}
                    max={28}
                    {...form.register("budgetStartDay")}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="expectedSalaryDay">Expected salary day</Label>
                  <Input
                    id="expectedSalaryDay"
                    type="number"
                    min={1}
                    max={31}
                    {...form.register("expectedSalaryDay")}
                  />
                </div>
              </div>

              {/* Country & Bank Charges */}
              <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
                <div className="space-y-1.5">
                  <Label>Country</Label>
                  <Select value={countryCode} onValueChange={setCountryCode}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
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
                    <Label className="text-sm font-medium">Require bank charges on account payments</Label>
                    <p className="text-xs text-muted-foreground">
                      When enabled, removing money or paying from an account requires entering bank charges (0 if none).
                    </p>
                  </div>
                  <Switch checked={requireBankCharges} onCheckedChange={setRequireBankCharges} />
                </div>
              </div>

              {/* Modular Feature Checkboxes */}
              <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Label className="text-sm font-semibold">Choose the modules you want to use</Label>
                    <p className="text-xs text-muted-foreground">
                      Check any combination — e.g. envelopes, budgets, or both. You can change these later in Settings.
                    </p>
                  </div>
                </div>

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

                <div className="grid grid-cols-1 gap-2">
                  {HOUSEHOLD_MODULE_OPTIONS.map((opt) => {
                    const checked = modules[opt.key];
                    const checkboxId = `onboard-mod-${opt.key}`;
                    return (
                      <label
                        key={opt.key}
                        htmlFor={checkboxId}
                        className={`flex items-start gap-3 rounded-lg border p-3 transition-colors cursor-pointer ${
                          checked
                            ? "border-primary/50 bg-accent/40"
                            : "border-border bg-card hover:bg-secondary/40"
                        }`}
                      >
                        <Checkbox
                          id={checkboxId}
                          checked={checked}
                          onCheckedChange={(val) => toggleModule(opt.key, val === true)}
                          className="mt-0.5"
                        />
                        <div className="space-y-0.5 leading-tight">
                          <p className="text-sm font-medium text-foreground">{opt.label}</p>
                          <p className="text-xs text-muted-foreground">{opt.description}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Create household &amp; start 14-day trial
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="join">
            <form onSubmit={handleAcceptInvite} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="inviteToken">Invitation token</Label>
                <Input
                  id="inviteToken"
                  required
                  placeholder="Paste the invite code shared by your household owner"
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={inviteBusy}>
                {inviteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <TicketCheck className="h-4 w-4" />}
                Accept Invitation &amp; Join
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <Card className="shadow-md">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Loading onboarding...
          </CardContent>
        </Card>
      }
    >
      <OnboardingForm />
    </Suspense>
  );
}
