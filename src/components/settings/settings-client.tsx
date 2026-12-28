"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { startRegistration } from "@simplewebauthn/browser";
import { toast } from "sonner";
import {
  Copy,
  Fingerprint,
  Home,
  Loader2,
  Palette,
  Plus,
  Shield,
  Trash2,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { FIAT_CURRENCY_CODES } from "@/lib/finance/money";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/auth/permissions";
import { formatShortDate } from "@/lib/utils";

interface SettingsMember {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: HouseholdRole;
  status: string;
}

interface InvitationItem {
  id: string;
  email: string;
  role: HouseholdRole;
  token: string;
  expires_at: string;
  accepted_at: string | null;
}

interface SettingsClientProps {
  household: {
    id: string;
    name: string;
    base_currency: string;
    budget_start_day: number;
    expected_salary_day: number;
    shared_savings_approvals: number;
    daily_reconciliation_time: string;
  };
  currentUserId: string;
  canManageHousehold: boolean;
  canManageMembers: boolean;
  members: SettingsMember[];
  invitations: InvitationItem[];
}

export function SettingsClient({
  household,
  currentUserId,
  canManageHousehold,
  canManageMembers,
  members,
  invitations,
}: SettingsClientProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [busy, setBusy] = useState(false);

  // Household form
  const [hhName, setHhName] = useState(household.name);
  const [baseCcy, setBaseCcy] = useState(household.base_currency);
  const [startDay, setStartDay] = useState(String(household.budget_start_day));
  const [salaryDay, setSalaryDay] = useState(String(household.expected_salary_day));
  const [reconTime, setReconTime] = useState(household.daily_reconciliation_time);

  // Invite form
  const [invEmail, setInvEmail] = useState("");
  const [invRole, setInvRole] = useState<HouseholdRole>("member");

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
      const { error } = await createClient()
        .from("households")
        .update({
          name: hhName.trim(),
          base_currency: baseCcy,
          budget_start_day: Number(startDay),
          expected_salary_day: Number(salaryDay),
          daily_reconciliation_time: reconTime,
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

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await createClient().from("household_invitations").insert({
        household_id: household.id,
        email: invEmail.trim().toLowerCase(),
        role: invRole,
        invited_by: currentUserId,
      });
      if (error) throw new Error(error.message);
      toast.success("Invitation generated");
      setInvEmail("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create invitation");
    } finally {
      setBusy(false);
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

  async function updateMemberRole(memberId: string, role: HouseholdRole) {
    const { error } = await createClient()
      .from("household_members")
      .update({ role, updated_at: new Date().toISOString() })
      .eq("id", memberId);
    if (error) toast.error(error.message);
    else {
      toast.success("Member role updated");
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
          Configure household rules, member permissions, PIN &amp; biometric security, and appearance.
        </p>
      </div>

      <Tabs defaultValue="household">
        <TabsList>
          <TabsTrigger value="household"><Home className="h-4 w-4 mr-1.5" />Household</TabsTrigger>
          <TabsTrigger value="members"><Users className="h-4 w-4 mr-1.5" />Members</TabsTrigger>
          <TabsTrigger value="security"><Shield className="h-4 w-4 mr-1.5" />Security</TabsTrigger>
          <TabsTrigger value="appearance"><Palette className="h-4 w-4 mr-1.5" />Appearance</TabsTrigger>
        </TabsList>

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
                  <Input value={hhName} onChange={(e) => setHhName(e.target.value)} disabled={!canManageHousehold} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Base currency</Label>
                    <Select value={baseCcy} onValueChange={setBaseCcy} disabled={!canManageHousehold}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FIAT_CURRENCY_CODES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Daily reconciliation time</Label>
                    <Input type="time" value={reconTime} onChange={(e) => setReconTime(e.target.value)} disabled={!canManageHousehold} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Budget start day (1–28)</Label>
                    <Input type="number" min={1} max={28} value={startDay} onChange={(e) => setStartDay(e.target.value)} disabled={!canManageHousehold} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Expected salary day (1–31)</Label>
                    <Input type="number" min={1} max={31} value={salaryDay} onChange={(e) => setSalaryDay(e.target.value)} disabled={!canManageHousehold} />
                  </div>
                </div>
                {canManageHousehold ? (
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Changes
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">Only household owners can modify these settings.</p>
                )}
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="members" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Household Members ({members.length})</CardTitle>
              <CardDescription>Roles control permissions while mandatory approval rules remain non-bypassable.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <p className="font-medium">{m.full_name}</p>
                        <p className="text-xs text-muted-foreground">{m.email}</p>
                      </TableCell>
                      <TableCell>
                        {canManageMembers && m.user_id !== currentUserId ? (
                          <Select value={m.role} onValueChange={(v) => updateMemberRole(m.id, v as HouseholdRole)}>
                            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="owner">Owner / Admin</SelectItem>
                              <SelectItem value="approver">Approver</SelectItem>
                              <SelectItem value="member">Member</SelectItem>
                              <SelectItem value="viewer">Viewer</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                        )}
                      </TableCell>
                      <TableCell><Badge variant="success">{m.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {canManageMembers ? (
            <Card>
              <CardHeader>
                <CardTitle>Invitations</CardTitle>
                <CardDescription>Share an invite code for another person to join on the onboarding screen.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={createInvite} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <Label>Email</Label>
                    <Input type="email" required placeholder="partner@example.com" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} />
                  </div>
                  <div className="w-full sm:w-44 space-y-1.5">
                    <Label>Role</Label>
                    <Select value={invRole} onValueChange={(v) => setInvRole(v as HouseholdRole)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="approver">Approver</SelectItem>
                        <SelectItem value="member">Member</SelectItem>
                        <SelectItem value="viewer">Viewer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" disabled={busy}>
                    <Plus className="h-4 w-4" />
                    Generate Invite
                  </Button>
                </form>

                {invitations.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Email</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Invite Code</TableHead>
                        <TableHead>Expires</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invitations.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell>{inv.email}</TableCell>
                          <TableCell><Badge variant="secondary">{inv.role}</Badge></TableCell>
                          <TableCell className="font-mono text-xs">
                            {inv.accepted_at ? (
                              <Badge variant="success">Accepted</Badge>
                            ) : (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 hover:text-primary cursor-pointer"
                                onClick={() => {
                                  navigator.clipboard.writeText(inv.token);
                                  toast.success("Invite code copied");
                                }}
                              >
                                {inv.token.slice(0, 12)}… <Copy className="h-3 w-3" />
                              </button>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{formatShortDate(inv.expires_at)}</TableCell>
                          <TableCell className="text-right">
                            {!inv.accepted_at ? (
                              <Button variant="ghost" size="icon" onClick={() => deleteInvite(inv.id)}>
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="security" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>App Lock PIN (Server-Verified scrypt)</CardTitle>
              <CardDescription>
                PINs are salted and hashed with scrypt on the server and never stored in plaintext or local storage.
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
                    <Input type="password" inputMode="numeric" maxLength={8} required value={currentPin} onChange={(e) => setCurrentPin(e.target.value)} />
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label>{pinEnabled ? "New PIN (4–8 digits)" : "Set PIN (4–8 digits)"}</Label>
                  <Input type="password" inputMode="numeric" maxLength={8} required value={newPin} onChange={(e) => setNewPin(e.target.value)} />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    {pinEnabled ? "Change PIN" : "Enable PIN"}
                  </Button>
                  {pinEnabled ? (
                    <Button type="button" variant="destructive" disabled={busy || !currentPin} onClick={handleDisablePin}>
                      Disable PIN
                    </Button>
                  ) : null}
                </div>
              </form>

              <div className="pt-4 border-t border-border space-y-3">
                <div className="grid grid-cols-2 gap-3 items-center">
                  <Label>Auto-lock after (minutes, 0 = off)</Label>
                  <Input type="number" min={0} max={120} value={autoLockMinutes} onChange={(e) => setAutoLockMinutes(e.target.value)} />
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
                  Uses real platform WebAuthn cryptographic verification — no simulated fingerprint unlock.
                </p>
                <Button variant="outline" disabled={busy} onClick={handleRegisterPasskey}>
                  <Fingerprint className="h-4 w-4" />
                  Register Device Passkey
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="appearance">
          <Card>
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Choose your preferred display theme.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              {(["light", "dark", "system"] as const).map((t) => (
                <Button
                  key={t}
                  variant={theme === t ? "default" : "outline"}
                  onClick={() => setTheme(t)}
                  className="capitalize"
                >
                  {t} mode
                </Button>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
