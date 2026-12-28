"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, Loader2, Lock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";

interface LockState {
  pinEnabled: boolean;
  autoLockMinutes: number;
  lockOnBackground: boolean;
  hasWebAuthn: boolean;
}

export function AppLockGate({
  lockedExternal,
  onUnlock,
  onLockChange,
}: {
  lockedExternal: boolean;
  onUnlock: () => void;
  onLockChange: (locked: boolean) => void;
}) {
  const router = useRouter();
  const [config, setConfig] = useState<LockState | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const supportsWebAuthn =
    typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";

  useEffect(() => {
    fetch("/api/auth/pin")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: LockState | null) => {
        if (data) setConfig(data);
      })
      .catch(() => undefined);
  }, []);

  const triggerLock = useCallback(() => {
    if (config?.pinEnabled) onLockChange(true);
  }, [config?.pinEnabled, onLockChange]);

  // Inactivity timer
  useEffect(() => {
    if (!config?.pinEnabled || config.autoLockMinutes <= 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(triggerLock, config.autoLockMinutes * 60 * 1000);
    };
    const events = ["mousemove", "keydown", "touchstart", "click"];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [config, triggerLock]);

  // Lock on background/visibility change
  useEffect(() => {
    if (!config?.pinEnabled || !config.lockOnBackground) return;
    const onVis = () => {
      if (document.hidden) triggerLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [config, triggerLock]);

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", pin }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Invalid PIN");
        return;
      }
      setPin("");
      onUnlock();
    } finally {
      setBusy(false);
    }
  }

  async function handlePasskeyUnlock() {
    setBusy(true);
    setError(null);
    try {
      const optRes = await fetch("/api/auth/webauthn/authenticate");
      const options = await optRes.json();
      if (!optRes.ok) {
        setError(options.error ?? "Passkey authentication unavailable");
        return;
      }
      const assertion = await startAuthentication({ optionsJSON: options });
      const verRes = await fetch("/api/auth/webauthn/authenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(assertion),
      });
      const ver = (await verRes.json()) as { verified?: boolean; error?: string };
      if (!verRes.ok || !ver.verified) {
        setError(ver.error ?? "Verification failed");
        return;
      }
      onUnlock();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Passkey prompt cancelled");
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPinSignOut() {
    await createClient().auth.signOut();
    router.push("/login");
    router.refresh();
  }

  if (!lockedExternal || !config?.pinEnabled) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-md p-4">
      <Card className="w-full max-w-sm shadow-2xl">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <Lock className="h-6 w-6" />
          </div>
          <CardTitle className="font-serif font-normal tracking-wide">Vellum Locked</CardTitle>
          <CardDescription>Verify your PIN or registered passkey to continue.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handlePinSubmit} className="space-y-3">
            <Input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={8}
              placeholder="Enter 4–8 digit PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="text-center text-lg tracking-widest"
              autoFocus
            />
            {error ? <p className="text-xs text-destructive text-center">{error}</p> : null}
            <Button type="submit" className="w-full" disabled={busy || pin.length < 4}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Unlock with PIN
            </Button>
          </form>

          {config.hasWebAuthn && supportsWebAuthn ? (
            <Button variant="outline" className="w-full" disabled={busy} onClick={handlePasskeyUnlock}>
              <Fingerprint className="h-4 w-4" />
              Unlock with Biometrics / Passkey
            </Button>
          ) : null}

          <button
            type="button"
            onClick={handleForgotPinSignOut}
            className="w-full text-center text-xs text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
          >
            Forgot PIN? Sign out and re-authenticate
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
