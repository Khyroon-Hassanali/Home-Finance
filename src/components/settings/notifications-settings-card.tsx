"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Bell, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";

export const NOTIFICATION_CATEGORY_OPTIONS = [
  { key: "budget_allocation", label: "Monthly Budget Allocations", desc: "Proposals and confirmations for new budget periods." },
  { key: "salary_reminder", label: "Salary Funding Reminders", desc: "Prompt when expected salary day arrives." },
  { key: "expense_reminder", label: "Expense Recording Reminders", desc: "Gentle reminders to log daily purchases." },
  { key: "cash_reconciliation", label: "Daily Cash Reconciliation", desc: "Check physical cash in hand against the ledger." },
  { key: "cash_custody", label: "Cash Custody & Transfers", desc: "Unsettled missions and cash receipt confirmations." },
  { key: "reimbursement", label: "Reimbursements", desc: "Wrong-envelope reimbursement obligations & settlements." },
  { key: "money_request", label: "Money Requests", desc: "Incoming requests, approvals, and receipt confirmations." },
  { key: "savings_approval", label: "Savings Approvals", desc: "Dual-approval requests, approvals, and rejections." },
  { key: "upcoming_payment", label: "Upcoming & Overdue Payments", desc: "Scheduled sinking fund due dates and shortfalls." },
  { key: "bank_monthly_fee", label: "Bank Monthly Charges", desc: "Alerts when automated monthly bank fees are deducted." },
  { key: "underfunded_envelope", label: "Underfunded Envelope Alerts", desc: "Warnings when envelopes dip below target." },
  { key: "subscription", label: "Billing & Trial Alerts", desc: "Trial countdowns, renewals, and payment alerts." },
  { key: "security", label: "Security Alerts", desc: "New member joins, role changes, and lock warnings." },
] as const;

export interface FullNotificationPrefs {
  in_app_enabled: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
  daily_reconciliation_reminder: boolean;
  weekly_summary: boolean;
  enabled_categories: Record<string, boolean>;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationsSettingsCard({
  householdId,
  userId,
  initialPrefs,
}: {
  householdId: string;
  userId: string;
  initialPrefs: FullNotificationPrefs;
}) {
  const [prefs, setPrefs] = useState<FullNotificationPrefs>(initialPrefs);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);

  const pushPermission =
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported";

  async function sendTestNotification() {
    setTestBusy(true);
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      });
      const json = (await res.json()) as {
        pushSent?: boolean;
        pushError?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? "Failed to send test alert");
      toast.success(
        json.pushSent
          ? "Test alert sent to your inbox AND browser push!"
          : "Test alert added to your inbox! Enable Push to also receive device popups."
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test alert failed");
    } finally {
      setTestBusy(false);
    }
  }

  async function persist(next: FullNotificationPrefs) {
    setPrefs(next);
    const { error } = await createClient()
      .from("notification_preferences")
      .upsert(
        {
          household_id: householdId,
          user_id: userId,
          ...next,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "household_id,user_id" }
      );
    if (error) toast.error(error.message);
    else toast.success("Notification preferences saved");
  }

  async function enableWebPush() {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator)
    ) {
      toast.error("Browser push notifications are not supported in this browser.");
      return;
    }
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) {
      toast.warning("Push notifications require VAPID keys in Vercel environment variables.");
      return;
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast.error("Notification permission was denied.");
        return;
      }
      await navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId, subscription: sub.toJSON() }),
      });
      if (!res.ok) throw new Error("Failed to save push subscription");
      setPrefs((p) => ({ ...p, push_enabled: true }));
      toast.success("Push notifications enabled on this device!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to enable push");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            Delivery Channels
          </CardTitle>
          <CardDescription>
            Choose how Vellum notifies you about household activity and reminders.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 max-w-2xl">
          <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">In-app notifications</p>
              <p className="text-xs text-muted-foreground">Show alerts under the top-bar bell icon.</p>
            </div>
            <Switch
              checked={prefs.in_app_enabled}
              onCheckedChange={(v) => void persist({ ...prefs, in_app_enabled: v })}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">Browser &amp; mobile push notifications</p>
              <p className="text-xs text-muted-foreground">
                {pushPermission === "granted"
                  ? "Allowed in this browser — ready for real-time alerts."
                  : pushPermission === "denied"
                    ? "Blocked in browser settings — allow notifications for this site to enable."
                    : pushPermission === "unsupported"
                      ? "Not supported in this browser."
                      : "Click Enable Push to allow instant alerts even when Vellum is closed."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button size="sm" variant="outline" disabled={busy || pushPermission === "denied" || pushPermission === "unsupported"} onClick={() => void enableWebPush()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {prefs.push_enabled ? "Re-sync Push" : "Enable Push"}
              </Button>
              <Button size="sm" variant="secondary" disabled={testBusy} onClick={() => void sendTestNotification()}>
                {testBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Send Test
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">Email notifications</p>
              <p className="text-xs text-muted-foreground">Opt in to email reminders and birthday greetings.</p>
            </div>
            <Switch
              checked={prefs.email_enabled}
              onCheckedChange={(v) => void persist({ ...prefs, email_enabled: v })}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">Daily cash reconciliation reminder</p>
              <p className="text-xs text-muted-foreground">Remind you when cash custody balance is above zero.</p>
            </div>
            <Switch
              checked={prefs.daily_reconciliation_reminder}
              onCheckedChange={(v) => void persist({ ...prefs, daily_reconciliation_reminder: v })}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3.5">
            <div>
              <p className="text-sm font-medium">Weekly household summary</p>
              <p className="text-xs text-muted-foreground">Weekly spending and upcoming payment digest.</p>
            </div>
            <Switch
              checked={prefs.weekly_summary}
              onCheckedChange={(v) => void persist({ ...prefs, weekly_summary: v })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Which Notifications Are Enabled</CardTitle>
          <CardDescription className="text-xs">
            Toggle individual alert categories on or off for this household.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {NOTIFICATION_CATEGORY_OPTIONS.map((opt) => {
            const enabled = prefs.enabled_categories[opt.key] !== false;
            return (
              <div
                key={opt.key}
                className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="min-w-0">
                  <Label className="text-sm font-medium">{opt.label}</Label>
                  <p className="text-[11px] text-muted-foreground">{opt.desc}</p>
                </div>
                <Switch
                  checked={enabled}
                  onCheckedChange={(v) =>
                    void persist({
                      ...prefs,
                      enabled_categories: {
                        ...prefs.enabled_categories,
                        [opt.key]: v,
                      },
                    })
                  }
                />
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
