"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { getClientAppOrigin } from "@/lib/auth/app-origin";

interface OAuthButtonsProps {
  nextPath?: string;
  mode?: "login" | "register";
  onError: (message: string | null) => void;
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function MicrosoftIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 23 23" aria-hidden="true">
      <path fill="#f35325" d="M1 1h10v10H1z" />
      <path fill="#81bc06" d="M12 1h10v10H12z" />
      <path fill="#05a6f0" d="M1 12h10v10H1z" />
      <path fill="#ffba08" d="M12 12h10v10H12z" />
    </svg>
  );
}

function mapOAuthError(providerLabel: string, rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("provider is not enabled") || lower.includes("unsupported provider")) {
    return `${providerLabel} sign-in is not yet enabled in Supabase. Ask the administrator to activate it in Supabase Dashboard → Authentication → Providers (see docs/SAAS_AND_OAUTH_SETUP.md).`;
  }
  return rawMessage;
}

export function OAuthButtons({ nextPath = "/dashboard", mode = "login", onError }: OAuthButtonsProps) {
  const [busyProvider, setBusyProvider] = useState<"google" | "azure" | null>(null);

  async function handleOAuth(provider: "google" | "azure") {
    onError(null);
    if (!isSupabaseConfigured()) {
      onError("Supabase environment variables are not configured in .env.local.");
      return;
    }

    setBusyProvider(provider);
    const label = provider === "google" ? "Google" : "Microsoft";
    try {
      const supabase = createClient();
      const safeNext = nextPath.startsWith("/") ? nextPath : "/dashboard";
      const redirectTo = `${getClientAppOrigin()}/auth/callback?next=${encodeURIComponent(safeNext)}`;

      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options:
          provider === "google"
            ? {
                redirectTo,
                queryParams: { prompt: "select_account" },
              }
            : {
                redirectTo,
                scopes: "email profile openid",
                queryParams: { prompt: "select_account" },
              },
      });

      if (error) {
        onError(mapOAuthError(label, error.message));
        setBusyProvider(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to start ${label} sign-in.`;
      onError(mapOAuthError(label, msg));
      setBusyProvider(null);
    }
  }

  return (
    <div className="space-y-2.5">
      <Button
        type="button"
        variant="outline"
        className="w-full h-11 justify-center gap-2.5 font-medium"
        disabled={busyProvider !== null}
        onClick={() => handleOAuth("google")}
      >
        {busyProvider === "google" ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
        {mode === "register" ? "Sign up with Google" : "Sign in with Google"}
      </Button>

      <Button
        type="button"
        variant="outline"
        className="w-full h-11 justify-center gap-2.5 font-medium"
        disabled={busyProvider !== null}
        onClick={() => handleOAuth("azure")}
      >
        {busyProvider === "azure" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MicrosoftIcon />}
        {mode === "register" ? "Sign up with Microsoft" : "Sign in with Microsoft"}
      </Button>
    </div>
  );
}
