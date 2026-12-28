"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Loader2, Lock, Sparkles } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginValues = z.infer<typeof loginSchema>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const missingEnv = searchParams.get("setup") === "missing-env" || !isSupabaseConfigured();
  const nextPath = searchParams.get("next") ?? "/dashboard";
  const callbackError = searchParams.get("error");
  const [serverError, setServerError] = useState<string | null>(
    callbackError === "auth_callback_failed"
      ? "Authentication callback failed. Please try signing in again."
      : callbackError
  );
  const [suggestSignupEmail, setSuggestSignupEmail] = useState<string | null>(null);

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: LoginValues) {
    setServerError(null);
    setSuggestSignupEmail(null);
    if (!isSupabaseConfigured()) {
      setServerError("Supabase environment variables are not configured in .env.local.");
      return;
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error) {
      setServerError(error.message);
      if (error.message.toLowerCase().includes("invalid login credentials")) {
        setSuggestSignupEmail(values.email);
      }
      return;
    }

    router.push(nextPath.startsWith("/") ? nextPath : "/dashboard");
    router.refresh();
  }

  return (
    <Card className="shadow-md max-w-md mx-auto">
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Lock className="h-5 w-5" />
          </div>
          <Badge variant="outline" className="gap-1 border-primary/30 text-primary bg-accent/50">
            <Sparkles className="h-3 w-3" />
            14-day free trial
          </Badge>
        </div>
        <CardTitle className="text-xl font-serif font-normal tracking-wide">Sign in to Vellum</CardTitle>
        <CardDescription>
          Sign in with your email and password, or continue with Google or Microsoft. New accounts
          automatically start a 14-day free trial.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {missingEnv ? (
          <Alert variant="warning">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Supabase Setup Required</AlertTitle>
            <AlertDescription>
              Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>.env.local</code>, then apply
              migrations in <code>supabase/migrations/</code> to connect your database.
            </AlertDescription>
          </Alert>
        ) : null}

        {serverError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="space-y-2">
              <p>{serverError}</p>
              {suggestSignupEmail ? (
                <p className="text-xs">
                  Don&apos;t have an account yet?{" "}
                  <Link
                    href={`/register?email=${encodeURIComponent(suggestSignupEmail)}`}
                    className="font-semibold underline hover:opacity-80"
                  >
                    Create one with {suggestSignupEmail} and start your 14-day free trial
                  </Link>
                </p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              {...form.register("email")}
            />
            {form.formState.errors.email ? (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link href="/reset-password" className="text-xs text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              {...form.register("password")}
            />
            {form.formState.errors.password ? (
              <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
            ) : null}
          </div>

          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Sign in
          </Button>
        </form>

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-card px-2 text-muted-foreground">or continue with</span>
          </div>
        </div>

        <OAuthButtons
          mode="login"
          nextPath={nextPath}
          onError={(msg) => {
            setSuggestSignupEmail(null);
            setServerError(msg);
          }}
        />

        <p className="text-center text-sm text-muted-foreground">
          New household?{" "}
          <Link href="/register" className="font-medium text-primary hover:underline">
            Start your 14-day free trial
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <Card className="shadow-md max-w-md mx-auto">
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Loading sign-in...
          </CardContent>
        </Card>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
