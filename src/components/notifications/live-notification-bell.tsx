"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  Bell,
  BellRing,
  CheckCheck,
  Loader2,
  Settings,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import {
  getActiveDevicePushState,
  isIosSafariNotInstalled,
  subscribeBrowserPush,
  triggerPushDispatch,
} from "@/lib/notifications/push-client";
import { cn, formatDateTime } from "@/lib/utils";

interface LiveNotificationBellProps {
  householdId: string;
  userId: string;
  initialUnread: number;
}

interface NotificationRow {
  id: string;
  category: string;
  title: string;
  body: string;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}

export function LiveNotificationBell({
  householdId,
  userId,
  initialUnread,
}: LiveNotificationBellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFocusSyncRef = useRef(0);

  const [unread, setUnread] = useState(initialUnread);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [anchorPos, setAnchorPos] = useState<{ top: number; right: number } | null>(null);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [pushActive, setPushActive] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);

  useEffect(() => {
    setUnread(initialUnread);
  }, [initialUnread]);

  useEffect(() => {
    setIosNeedsInstall(isIosSafariNotInstalled());
    void getActiveDevicePushState().then(setPushActive);
  }, []);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const measureAnchor = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    setAnchorPos({
      top: rect.bottom + 8,
      right: Math.max(12, window.innerWidth - rect.right),
    });
  }, []);

  const loadRecentNotifications = useCallback(async () => {
    setLoadingList(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("notifications")
        .select("id, category, title, body, action_url, is_read, created_at")
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(8);
      setItems((data ?? []) as NotificationRow[]);
    } finally {
      setLoadingList(false);
    }
  }, [householdId, userId]);

  const closeDropdown = useCallback(() => {
    clearTimers();
    setOpen(false);
    setVisible(false);
    closeTimerRef.current = window.setTimeout(() => {
      setMounted(false);
      closeTimerRef.current = null;
    }, 150);
  }, [clearTimers]);

  const openDropdown = useCallback(() => {
    clearTimers();
    measureAnchor();
    setOpen(true);
    setMounted(true);
    void loadRecentNotifications();
    void getActiveDevicePushState().then(setPushActive);
    rafRef.current = window.requestAnimationFrame(() => {
      setVisible(true);
      rafRef.current = null;
    });
  }, [clearTimers, measureAnchor, loadRecentNotifications]);

  const toggleDropdown = useCallback(() => {
    if (open) closeDropdown();
    else openDropdown();
  }, [open, openDropdown, closeDropdown]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (open) closeDropdown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!mounted) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeDropdown();
    }
    function onResize() {
      measureAnchor();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
    };
  }, [mounted, closeDropdown, measureAnchor]);

  useEffect(() => {
    const supabase = createClient();
    let active = true;

    async function refreshCount() {
      const { count } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .eq("is_read", false);
      if (active && typeof count === "number") {
        setUnread(count);
      }
    }

    const channel = supabase
      .channel(`notif-bell:${householdId}:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as Partial<NotificationRow> & { household_id?: string };
          if (row.household_id && row.household_id !== householdId) return;
          setUnread((c) => c + 1);
          if (row.id && row.title) {
            const newItem: NotificationRow = {
              id: String(row.id),
              category: String(row.category ?? "system"),
              title: String(row.title),
              body: String(row.body ?? ""),
              action_url: row.action_url ?? null,
              is_read: Boolean(row.is_read),
              created_at: String(row.created_at ?? new Date().toISOString()),
            };
            setItems((prev) =>
              prev.some((p) => p.id === newItem.id) ? prev : [newItem, ...prev].slice(0, 8)
            );
          }
          if (row.title) {
            toast(row.title, {
              description: row.body,
              action: {
                label: "View",
                onClick: () => router.push(row.action_url || "/notifications"),
              },
            });
            // Show native OS notification when app is backgrounded and permission is granted
            if (
              typeof document !== "undefined" &&
              document.visibilityState === "hidden" &&
              typeof Notification !== "undefined" &&
              Notification.permission === "granted" &&
              "serviceWorker" in navigator
            ) {
              void navigator.serviceWorker.ready
                .then((reg) =>
                  reg.showNotification(row.title!, {
                    body: row.body ?? "",
                    icon: "/icons/icon-192.png",
                    badge: "/icons/icon-192.png",
                    data: { url: row.action_url || "/notifications" },
                  })
                )
                .catch(() => undefined);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void refreshCount();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void refreshCount();
        }
      )
      .subscribe();

    // Run once-per-day on-demand reminder sync (no external cron required)
    const todayKey = new Date().toISOString().slice(0, 10);
    const syncStorageKey = `vellum_notif_sync:${householdId}:${todayKey}`;
    let alreadySyncedToday = false;
    try {
      alreadySyncedToday = sessionStorage.getItem(syncStorageKey) === "1";
    } catch {
      alreadySyncedToday = false;
    }

    if (!alreadySyncedToday) {
      try {
        sessionStorage.setItem(syncStorageKey, "1");
      } catch {
        // Ignore storage errors
      }
      void supabase
        .rpc("rpc_sync_household_reminders", { p_household_id: householdId })
        .then(
          (res) => {
            const created = Number((res.data as { created?: number } | null)?.created ?? 0);
            if (created > 0) {
              triggerPushDispatch(householdId);
            }
            return refreshCount();
          },
          () => undefined
        );
    }

    function onFocus() {
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 15_000) return;
      lastFocusSyncRef.current = now;
      void refreshCount();
    }

    window.addEventListener("focus", onFocus);

    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      void supabase.removeChannel(channel);
    };
  }, [householdId, userId, router]);

  async function handleEnablePush() {
    setPushBusy(true);
    try {
      const res = await subscribeBrowserPush(householdId);
      if (!res.ok) {
        toast.error(res.error ?? "Could not enable push notifications.");
        return;
      }
      setPushActive(true);
      const testRes = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      });
      const testJson = (await testRes.json().catch(() => null)) as { pushSent?: boolean } | null;
      toast.success(
        testJson?.pushSent
          ? "Push notifications enabled — test alert sent to your device!"
          : "Push notifications enabled for this device!"
      );
      void loadRecentNotifications();
    } finally {
      setPushBusy(false);
    }
  }

  async function handleTestPush() {
    setPushBusy(true);
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId }),
      });
      const json = (await res.json().catch(() => null)) as {
        pushSent?: boolean;
        pushError?: string;
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to send test alert.");
        return;
      }
      if (json?.pushSent) {
        toast.success("Test push notification delivered!");
      } else {
        toast.warning(
          json?.pushError
            ? `In-app sent; push failed: ${json.pushError}`
            : "In-app alert sent (enable push on this device to receive popups)."
        );
      }
      void loadRecentNotifications();
    } finally {
      setPushBusy(false);
    }
  }

  async function handleMarkItemRead(item: NotificationRow) {
    closeDropdown();
    if (!item.is_read) {
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, is_read: true } : row))
      );
      setUnread((c) => Math.max(0, c - 1));
      const supabase = createClient();
      await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", item.id);
    }
    router.push(item.action_url || "/notifications");
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      const supabase = createClient();
      await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("household_id", householdId)
        .eq("user_id", userId)
        .eq("is_read", false);
      setItems((prev) => prev.map((r) => ({ ...r, is_read: true })));
      setUnread(0);
      toast.success("All notifications marked read");
    } finally {
      setMarkingAll(false);
    }
  }

  const bubbleContent = (
    <>
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border dark:border-[#24221F] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-sm font-semibold text-foreground dark:text-[#F3EDE2]">
            Notifications
          </p>
          {unread > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#A4854D]/20 px-1.5 text-[11px] font-semibold tabular-nums text-primary dark:text-[#A4854D]">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {unread > 0 ? (
            <button
              type="button"
              disabled={markingAll}
              onClick={() => void handleMarkAllRead()}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary dark:hover:bg-[#1C1D20] hover:text-foreground dark:hover:text-[#F3EDE2] transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Close notifications"
            onClick={closeDropdown}
            className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary dark:hover:bg-[#1C1D20] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 1-Tap Push Status Bar */}
      <div className="border-b border-border dark:border-[#24221F] bg-secondary/40 dark:bg-[#1A1B1E] px-4 py-2.5">
        {iosNeedsInstall ? (
          <p className="text-[11px] leading-snug text-muted-foreground dark:text-[#A89F92]">
            On iPhone/iPad, tap <strong>Share → Add to Home Screen</strong> first to receive push popups.
          </p>
        ) : pushActive ? (
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-success">
              <span className="h-2 w-2 rounded-full bg-success" />
              Push notifications active
            </span>
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleTestPush()}
              className="text-[11px] font-medium text-primary dark:text-[#A4854D] hover:underline cursor-pointer disabled:opacity-50"
            >
              {pushBusy ? "Sending…" : "Send test"}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground dark:text-[#F3EDE2] flex items-center gap-1.5">
                <BellRing className="h-3.5 w-3.5 text-[#A4854D] shrink-0" />
                Push alerts are off
              </p>
              <p className="text-[11px] text-muted-foreground dark:text-[#8C857B] truncate">
                Get instant phone/desktop popups
              </p>
            </div>
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleEnablePush()}
              className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-md bg-[#A4854D] px-3 text-xs font-semibold text-[#141517] transition-colors hover:bg-[#B8985E] cursor-pointer disabled:opacity-60"
            >
              {pushBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Enable Push"}
            </button>
          </div>
        )}
      </div>

      {/* Recent Notifications List */}
      <div className="max-h-[320px] overflow-y-auto divide-y divide-border dark:divide-[#24221F]">
        {loadingList && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading notifications…
          </div>
        ) : items.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-1">
            <Bell className="h-5 w-5 mx-auto text-muted-foreground/60" />
            <p className="text-sm font-medium text-foreground dark:text-[#F3EDE2]">
              You&apos;re all caught up
            </p>
            <p className="text-xs text-muted-foreground dark:text-[#8C857B]">
              New expenses, income, approvals, and bill alerts appear here.
            </p>
          </div>
        ) : (
          items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleMarkItemRead(item)}
              className={cn(
                "flex min-h-[56px] w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-secondary/60 dark:hover:bg-[#1C1D20] cursor-pointer",
                !item.is_read && "bg-primary/5 dark:bg-[#A4854D]/[0.06]"
              )}
            >
              <span
                className={cn(
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  item.is_read ? "bg-transparent" : "bg-[#A4854D]"
                )}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p
                  className={cn(
                    "text-sm leading-tight truncate",
                    item.is_read
                      ? "font-normal text-foreground/85 dark:text-[#D1CCC2]"
                      : "font-semibold text-foreground dark:text-[#F3EDE2]"
                  )}
                >
                  {item.title}
                </p>
                <p className="text-xs leading-snug text-muted-foreground dark:text-[#8C857B] line-clamp-2">
                  {item.body}
                </p>
                <p className="text-[10px] text-muted-foreground/80 dark:text-[#6E6860] pt-0.5">
                  {formatDateTime(item.created_at)}
                </p>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-border dark:border-[#24221F] bg-card dark:bg-[#141517]">
        <Link
          href="/notifications"
          onClick={closeDropdown}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-4 text-xs font-semibold text-primary dark:text-[#A4854D] hover:bg-secondary/60 dark:hover:bg-[#1C1D20] transition-colors"
        >
          View all notifications
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        <Link
          href="/settings?tab=notifications"
          onClick={closeDropdown}
          aria-label="Notification settings"
          title="Notification settings"
          className="inline-flex min-h-[44px] w-11 items-center justify-center border-l border-border dark:border-[#24221F] text-muted-foreground hover:bg-secondary/60 dark:hover:bg-[#1C1D20] hover:text-foreground dark:hover:text-[#F3EDE2] transition-colors"
        >
          <Settings className="h-4 w-4" />
        </Link>
      </div>
    </>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleDropdown}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Notifications"
        title={unread > 0 ? `${unread} unread notifications` : "Notifications"}
        className="relative inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-lg hover:bg-secondary text-foreground transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {mounted && typeof document !== "undefined"
        ? createPortal(
            <>
              <div
                aria-hidden="true"
                onClick={closeDropdown}
                className={cn(
                  "fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] md:bg-transparent md:backdrop-blur-none transition-opacity duration-150",
                  visible ? "opacity-100" : "opacity-0"
                )}
              />

              {/* Mobile notification bubble (< 768px) */}
              <div
                role="dialog"
                aria-label="Notifications"
                className={cn(
                  "md:hidden fixed inset-x-3 top-[62px] z-50 overflow-hidden rounded-[12px] border border-border bg-card dark:border-[#2A2824] dark:bg-[#141517] shadow-2xl transition-[transform,opacity] duration-150 ease-out",
                  visible ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0"
                )}
              >
                {bubbleContent}
              </div>

              {/* Desktop dropdown bubble (>= 768px) */}
              <div
                role="dialog"
                aria-label="Notifications"
                style={{ top: anchorPos?.top ?? 64, right: anchorPos?.right ?? 24 }}
                className={cn(
                  "hidden md:block fixed z-50 w-[372px] overflow-hidden rounded-[12px] border border-border bg-card dark:border-[#2A2824] dark:bg-[#141517] shadow-2xl origin-top-right transition-[transform,opacity] duration-150 ease-out",
                  visible
                    ? "opacity-100 scale-100 translate-y-0"
                    : "opacity-0 scale-95 -translate-y-1"
                )}
              >
                {bubbleContent}
              </div>
            </>,
            document.body
          )
        : null}
    </>
  );
}
