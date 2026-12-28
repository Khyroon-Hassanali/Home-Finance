"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CheckCircle2, Loader2, Sparkles, UserPlus } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { getClientAppOrigin } from "@/lib/auth/app-origin";

const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required"),
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type RegisterValues = z.infer<typeof registerSchema>;

const PLAN_LABELS: Record<string, string> = {
  personal: "Starter",
  household: "Pro",
  family_plus: "Family",
  custom: "Custom",
};

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefillEmail = searchParams.get("email") ?? "";
  const inviteToken = searchParams.get("invite");
  const postAuthNext = inviteToken
    ? `/invite/${encodeURIComponent(inviteToken)}`
    : "/onboarding?welcome=trial";
  const selectedPlan = searchParams.get("plan");
  const customUsers = searchParams.get("users");
  const customAccounts = searchParams.get("accounts");
  const customEnvelopes = searchParams.get("envelopes");
  const customSummary =
    selectedPlan === "custom" && customUsers && customAccounts && customEnvelopes
      ? `${customUsers}u · ${customAccounts}a · ${customEnvelopes}e`
      : null;
  const [serverError, setServerError] = useState<string | null>(null);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: "", email: prefillEmail, password: "" },
  });

  async function onSubmit(values: RegisterValues) {
    setServerError(null);
    setVerifyMessage(null);
    if (!isSupabaseConfigured()) {
      setServerError("Supabase environment variables are not configured in .env.local.");
      return;
    }

    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { full_name: values.fullName },
        emailRedirectTo: `${getClientAppOrigin()}/auth/callback?next=${encodeURIComponent(postAuthNext)}`,
      },
    });

    if (error) {
      setServerError(error.message);
      return;
    }

    if (data.session) {
      await supabase.from("profiles").upsert({
        id: data.session.user.id,
        full_name: values.fullName,
        email: values.email,
      });
      router.push(postAuthNext);
      router.refresh();
    } else {
      setVerifyMessage(
        inviteToken
          ? "Account created! Check your email to verify your address and accept your household invitation."
          : "Account created! Check your email to verify your address and activate your 14-day free trial."
      );
    }
  }

  return (
    <Card className="shadow-md max-w-md mx-auto">
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <UserPlus className="h-5 w-5" />
          </div>
          {selectedPlan && PLAN_LABELS[selectedPlan] ? (
            <Badge variant="secondary">
              Selected: {PLAN_LABELS[selectedPlan]}
              {customSummary ? ` (${customSummary})` : ""}
            </Badge>
          ) : null}
        </div>
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>
          Launch a private, customizable household workspace with a full 14-day free trial.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert className="border-primary/25 bg-accent/50 text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <AlertTitle className="text-sm font-semibold">
            {inviteToken
              ? "You're joining an invited household"
              : "14-Day Free Trial — No Credit Card Required"}
          </AlertTitle>
          <AlertDescription className="text-xs text-muted-foreground">
            {inviteToken
              ? "Create your account using the email address that was invited, and you'll go straight to accepting your invitation."
              : "Choose cash envelopes, category budgets, or both during setup and try all features free for 14 days."}
          </AlertDescription>
        </Alert>

        {serverError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        ) : null}

        {verifyMessage ? (
          <Alert variant="success">
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>{verifyMessage}</AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fullName">Full name</Label>
            <Input id="fullName" placeholder="Amina Juma" {...form.register("fullName")} />
            {form.formState.errors.fullName ? (
              <p className="text-xs text-destructive">{form.formState.errors.fullName.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" placeholder="you@example.com" {...form.register("email")} />
            {form.formState.errors.email ? (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" placeholder="At least 8 characters" {...form.register("password")} />
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            ) : null}
          </div>

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create account &amp; start trial
          </Button>
        </form>

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">or sign up with</span>
          </div>
        </div>

        <OAuthButtons
          mode="register"
          nextPath={postAuthNext}
          onError={(msg) => setServerError(msg)}
        />

        <p className="text-center text-xs text-muted-foreground">
          By creating an account, you agree to our{" "}
          <Link href="/terms" className="underline hover:text-foreground">Terms</Link> and{" "}
          <Link href="/privacy" className="underline hover:text-foreground">Privacy Policy</Link>.
        </p>

        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link
            href={inviteToken ? `/login?next=${encodeURIComponent(postAuthNext)}` : "/login"}
            className="font-medium text-primary hover:underline"
          >
            Sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <Card className="shadow-md max-w-md mx-auto">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Loading registration...
          </CardContent>
        </Card>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
