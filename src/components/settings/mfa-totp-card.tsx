"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

interface TotpFactor {
  id: string;
  friendly_name?: string;
  status: string;
}

export function MfaTotpCard() {
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Enrollment state
  const [enrollingFactorId, setEnrollingFactorId] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");

  async function refreshFactors() {
    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (!error && data) {
        setFactors(
          (data.totp ?? []).map((f) => ({
            id: f.id,
            friendly_name: f.friendly_name,
            status: f.status,
          }))
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshFactors();
  }, []);

  async function handleStartEnroll() {
    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Vellum Authenticator",
      });
      if (error || !data) {
        toast.error(error?.message ?? "Could not start 2FA setup");
        return;
      }
      setEnrollingFactorId(data.id);
      setQrSvg(data.totp.qr_code);
      setSecret(data.totp.secret);
      setVerifyCode("");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollingFactorId || verifyCode.trim().length !== 6) {
      toast.error("Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: enrollingFactorId,
        code: verifyCode.trim(),
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Two-factor authentication (2FA) enabled!");
      setEnrollingFactorId(null);
      setQrSvg(null);
      setSecret(null);
      setVerifyCode("");
      await refreshFactors();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFactor(factorId: string) {
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("2FA authenticator removed");
      await refreshFactors();
    } finally {
      setBusy(false);
    }
  }

  const verifiedFactors = factors.filter((f) => f.status === "verified");

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Two-Factor Authentication (Authenticator App)
            </CardTitle>
            <CardDescription>
              Protect your account with TOTP codes (Google Authenticator, Microsoft Authenticator,
              1Password, or Authy). Strongly recommended for Super Admins and Approvers.
            </CardDescription>
          </div>
          <Badge variant={verifiedFactors.length > 0 ? "success" : "secondary"}>
            {verifiedFactors.length > 0 ? "2FA Enabled" : "Not Enabled"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 max-w-md">
        {loading ? (
          <p className="text-xs text-muted-foreground flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Checking authenticator status...
          </p>
        ) : (
          <>
            {verifiedFactors.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  {f.friendly_name || "Authenticator App"}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  onClick={() => void handleRemoveFactor(f.id)}
                  title="Remove authenticator"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}

            {!enrollingFactorId ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleStartEnroll()}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {verifiedFactors.length > 0 ? "Add Another Authenticator" : "Enable Authenticator 2FA"}
              </Button>
            ) : (
              <form onSubmit={handleVerifyEnroll} className="space-y-4 rounded-xl border border-border bg-secondary/30 p-4">
                <p className="text-xs text-muted-foreground">
                  Scan this QR code with your authenticator app, then enter the 6-digit code below.
                </p>
                {qrSvg ? (
                  <div className="flex justify-center rounded-lg bg-white p-3 w-fit mx-auto border border-border">
                    {/* qr_code from Supabase Auth is a data:image/svg+xml URI */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={qrSvg} alt="TOTP QR code" className="h-40 w-40" />
                  </div>
                ) : null}
                {secret ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs font-mono">
                    <span className="truncate">{secret}</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(secret);
                        toast.success("Secret key copied");
                      }}
                      className="text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="totp-code">6-digit verification code</Label>
                  <Input
                    id="totp-code"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    required
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || verifyCode.length !== 6}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Verify &amp; Activate
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setEnrollingFactorId(null);
                      setQrSvg(null);
                      setSecret(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
