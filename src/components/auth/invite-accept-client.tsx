"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Home,
  Loader2,
  LogOut,
  TicketCheck,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/auth/permissions";
import { formatShortDate } from "@/lib/utils";

export interface InvitationPreview {
  valid: boolean;
  status: "pending" | "accepted" | "expired" | "invalid";
  household_name?: string;
  role?: HouseholdRole;
  email_hint?: string;
  invited_email_matches?: boolean | null;
  expires_at?: string;
}

interface InviteAcceptClientProps {
  token: string;
  preview: InvitationPreview;
  currentUserEmail: string | null;
}

export function InviteAcceptClient({
  token,
  preview,
  currentUserEmail,
}: InviteAcceptClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invitePath = `/invite/${encodeURIComponent(token)}`;
  const roleLabel = preview.role ? ROLE_LABELS[preview.role] ?? preview.role : "Member";

  async function handleAccept() {
    setError(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const householdId = await engine.acceptInvitation(token);
      await fetch("/api/household/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      }).catch(() => undefined);
      toast.success(`Joined ${preview.household_name ?? "household"}!`);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to accept invitation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await createClient().auth.signOut();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!preview.valid) {
    const title =
      preview.status === "accepted"
        ? "Invitation already accepted"
        : preview.status === "expired"
          ? "Invitation expired"
          : "Invitation not found";
    const description =
      preview.status === "accepted"
        ? "This household invitation has already been used. Sign in to access your household dashboard."
        : preview.status === "expired"
          ? "This invitation link has expired. Ask the household owner to send a new invitation."
          : "We couldn't find an invitation matching this link. Double-check the URL or ask for a fresh invite.";

    return (
      <Card className="shadow-md max-w-md mx-auto">
        <CardHeader className="space-y-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            {preview.status === "accepted" ? (
              <CheckCircle2 className="h-5 w-5 text-primary" />
            ) : (
              <AlertCircle className="h-5 w-5 text-destructive" />
            )}
          </div>
          <CardTitle className="text-xl font-serif font-normal tracking-wide">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          <Button asChild className="w-full">
            <Link href={currentUserEmail ? "/dashboard" : "/login"}>
              {currentUserEmail ? "Go to Dashboard" : "Sign In"}
            </Link>
          </Button>
          {!currentUserEmail ? (
            <Button asChild variant="outline" className="w-full">
              <Link href="/">Back to Vellum</Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-md max-w-md mx-auto">
      <CardHeader className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <Home className="h-5 w-5" />
          </div>
          <Badge variant="secondary">{roleLabel}</Badge>
        </div>
        <CardTitle className="text-xl font-serif font-normal tracking-wide">
          Join {preview.household_name ?? "Household"}
        </CardTitle>
        <CardDescription>
          You&apos;ve been invited to collaborate inside{" "}
          <strong>{preview.household_name ?? "this household"}</strong> on Vellum.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="rounded-xl border border-border bg-secondary/25 p-3.5 text-sm space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Invited email</span>
            <span className="font-mono text-xs">{preview.email_hint}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Role</span>
            <span className="font-medium">{roleLabel}</span>
          </div>
          {preview.expires_at ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Expires</span>
              <span className="text-xs">{formatShortDate(preview.expires_at)}</span>
            </div>
          ) : null}
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {!currentUserEmail ? (
          <div className="space-y-2.5">
            <p className="text-xs text-muted-foreground">
              Sign in or create a free account using your invited email address (
              <span className="font-mono">{preview.email_hint}</span>) to accept this invitation.
            </p>
            <Button asChild className="w-full">
              <Link href={`/register?invite=${encodeURIComponent(token)}`}>
                <UserPlus className="h-4 w-4" />
                Create Account to Join
              </Link>
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link href={`/login?next=${encodeURIComponent(invitePath)}`}>
                Sign In to Join
              </Link>
            </Button>
          </div>
        ) : preview.invited_email_matches ? (
          <div className="space-y-3">
            <Alert className="border-primary/25 bg-accent/50 text-foreground">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              <AlertTitle className="text-sm font-semibold">Ready to join</AlertTitle>
              <AlertDescription className="text-xs text-muted-foreground">
                Signed in as <strong>{currentUserEmail}</strong>. You&apos;ll share this
                household&apos;s workspace license.
              </AlertDescription>
            </Alert>
            <Button className="w-full" disabled={busy} onClick={handleAccept}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <TicketCheck className="h-4 w-4" />}
              Accept Invitation &amp; Join {preview.household_name ?? "Household"}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Alert variant="warning">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle className="text-sm font-semibold">Different email signed in</AlertTitle>
              <AlertDescription className="text-xs">
                You are signed in as <strong>{currentUserEmail}</strong>, but this invitation was
                issued for <span className="font-mono">{preview.email_hint}</span>. Sign out and
                continue with the invited email address.
              </AlertDescription>
            </Alert>
            <Button variant="outline" className="w-full" disabled={busy} onClick={handleSignOut}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
              Sign Out &amp; Switch Account
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
