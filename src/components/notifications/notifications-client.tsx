"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, CheckCheck, ExternalLink, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/utils";

export interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}

export interface NotificationPrefs {
  in_app_enabled: boolean;
  push_enabled: boolean;
  email_enabled: boolean;
  daily_reconciliation_reminder: boolean;
  weekly_summary: boolean;
}

interface NotificationsClientProps {
  householdId: string;
  userId: string;
  notifications: NotificationItem[];
  prefs: NotificationPrefs;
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

export function NotificationsClient({
  householdId,
  userId,
  notifications,
  prefs: initialPrefs,
}: NotificationsClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(initialPrefs);
  const [testBusy, setTestBusy] = useState(false);

  async function sendTestNotification() {
    setTestBusy(true);
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      });
      const json = (await res.json()) as { pushSent?: boolean; error?: string };
      if (!res.ok) throw new Error(json.error ?? "Failed to send test alert");
      toast.success(
        json.pushSent
          ? "Test notification delivered (in-app + push)!"
          : "Test notification delivered to your inbox!"
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test failed");
    } finally {
      setTestBusy(false);
    }
  }

  const visible = showUnreadOnly ? notifications.filter((n) => !n.is_read) : notifications;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  async function markRead(id: string) {
    const supabase = createClient();
    await supabase
      .from("notifications")
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq("id", id);
    router.refresh();
  }

  async function markAllRead() {
    setBusy(true);
    try {
      const supabase = createClient();
      await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .eq("is_read", false);
      toast.success("All notifications marked read");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function savePrefs(next: NotificationPrefs) {
    setPrefs(next);
    const supabase = createClient();
    const { error } = await supabase.from("notification_preferences").upsert(
      {
        household_id: householdId,
        user_id: userId,
        ...next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "household_id,user_id" }
    );
    if (error) toast.error(error.message);
    else toast.success("Preferences updated");
  }

  async function enableWebPush() {
    if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) {
      toast.error("Browser push notifications are not supported in this browser.");
      return;
    }
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) {
      toast.warning("Set NEXT_PUBLIC_VAPID_PUBLIC_KEY in environment variables to enable Web Push.");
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
      if (!res.ok) throw new Error("Failed to persist push subscription");
      setPrefs((p) => ({ ...p, push_enabled: true }));
      toast.success("Browser push notifications enabled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to enable push");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifications &amp; Reminders</h1>
          <p className="text-sm text-muted-foreground">
            Real database-backed alerts for approvals, custody, reimbursements, and upcoming payments.
          </p>
        </div>
        {unreadCount > 0 ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={markAllRead}>
            <CheckCheck className="h-4 w-4" />
            Mark all read ({unreadCount})
          </Button>
        ) : null}
      </div>

      <Tabs defaultValue="inbox">
        <TabsList>
          <TabsTrigger value="inbox">Inbox ({unreadCount} unread)</TabsTrigger>
          <TabsTrigger value="prefs">Preferences</TabsTrigger>
        </TabsList>

        <TabsContent value="inbox" className="space-y-4">
          <div className="flex items-center gap-2 text-sm">
            <Switch checked={showUnreadOnly} onCheckedChange={setShowUnreadOnly} id="unreadOnly" />
            <label htmlFor="unreadOnly">Show unread only</label>
          </div>

          <Card>
            <CardContent className="divide-y divide-border p-0">
              {visible.length === 0 ? (
                <div className="p-10 text-center text-sm text-muted-foreground">
                  <Bell className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  You are all caught up.
                </div>
              ) : (
                visible.map((n) => (
                  <div
                    key={n.id}
                    className={`flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between ${
                      n.is_read ? "opacity-70" : "bg-accent/20"
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {!n.is_read ? <span className="h-2 w-2 rounded-full bg-primary shrink-0" /> : null}
                        <p className="font-semibold text-sm">{n.title}</p>
                        <Badge variant="outline" className="text-[10px]">
                          {n.category.replace(/_/g, " ")}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">{n.body}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(n.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {n.action_url ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={n.action_url}>
                            Open <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      ) : null}
                      {!n.is_read ? (
                        <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                          Mark read
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="prefs">
          <Card>
            <CardHeader>
              <CardTitle>Notification Preferences</CardTitle>
              <CardDescription>Configure delivery channels and scheduled reminder types.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">In-app notifications</p>
                  <p className="text-xs text-muted-foreground">Show alerts inside the notification centre.</p>
                </div>
                <Switch
                  checked={prefs.in_app_enabled}
                  onCheckedChange={(v) => savePrefs({ ...prefs, in_app_enabled: v })}
                />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Browser push notifications</p>
                  <p className="text-xs text-muted-foreground">Enable instant popups on desktop or installed mobile PWA.</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" variant="outline" disabled={busy} onClick={enableWebPush}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {prefs.push_enabled ? "Re-sync Push" : "Enable Push"}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={testBusy} onClick={() => void sendTestNotification()}>
                    {testBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Send Test
                  </Button>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Email notifications</p>
                  <p className="text-xs text-muted-foreground">Flag preference for email digest integration.</p>
                </div>
                <Switch
                  checked={prefs.email_enabled}
                  onCheckedChange={(v) => savePrefs({ ...prefs, email_enabled: v })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Daily cash reconciliation reminder</p>
                  <p className="text-xs text-muted-foreground">Notify when cash custody balance is greater than zero.</p>
                </div>
                <Switch
                  checked={prefs.daily_reconciliation_reminder}
                  onCheckedChange={(v) => savePrefs({ ...prefs, daily_reconciliation_reminder: v })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Weekly household summary</p>
                  <p className="text-xs text-muted-foreground">Include weekly spending overview in reminders.</p>
                </div>
                <Switch
                  checked={prefs.weekly_summary}
                  onCheckedChange={(v) => savePrefs({ ...prefs, weekly_summary: v })}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
