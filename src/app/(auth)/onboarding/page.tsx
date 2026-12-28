"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Home, Loader2, Sparkles, TicketCheck } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, CURRENCIES } from "@/lib/finance/money";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your household name"),
  baseCurrency: z.string().min(2),
  budgetStartDay: z.coerce.number().int().min(1).max(28),
  expectedSalaryDay: z.coerce.number().int().min(1).max(31),
});

type Values = z.infer<typeof schema>;

function OnboardingForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const welcomeTrial = searchParams.get("welcome") === "trial";
  const [error, setError] = useState<string | null>(null);
  const [inviteToken, setInviteToken] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      baseCurrency: "TZS",
      budgetStartDay: 1,
      expectedSalaryDay: 25,
    },
  });

  async function onSubmit(values: Values) {
    setError(null);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const householdId = await engine.createHousehold({
        name: values.name,
        baseCurrency: values.baseCurrency,
        budgetStartDay: values.budgetStartDay,
        expectedSalaryDay: values.expectedSalaryDay,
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
      await engine.acceptInvitation(inviteToken);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept invitation.");
    } finally {
      setInviteBusy(false);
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
          Create a new isolated household workspace or join an existing household using an invite code.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert className="border-primary/25 bg-accent/50 text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <AlertTitle className="text-sm font-semibold">
            {welcomeTrial ? "Welcome! Your 14-Day Free Trial is Ready" : "14-Day Household Pro Trial Included"}
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            Creating a household immediately unlocks all Pro features free for 14 days — no credit card required.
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
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="name">Household name</Label>
                <Input id="name" placeholder="The Juma Household" {...form.register("name")} />
                {form.formState.errors.name ? (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label>Base currency</Label>
                <Select
                  value={form.watch("baseCurrency")}
                  onValueChange={(val) => form.setValue("baseCurrency", val)}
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

              <div className="grid grid-cols-2 gap-3">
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

              <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Create household &amp; start 14-day trial
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="join">
            <form onSubmit={handleAcceptInvite} className="space-y-4">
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
