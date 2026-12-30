"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";

interface LiveNotificationBellProps {
  householdId: string;
  userId: string;
  initialUnread: number;
}

export function LiveNotificationBell({
  householdId,
  userId,
  initialUnread,
}: LiveNotificationBellProps) {
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const lastFocusSyncRef = useRef(0);

  useEffect(() => {
    setUnread(initialUnread);
  }, [initialUnread]);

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
          const row = payload.new as {
            household_id?: string;
            title?: string;
            body?: string;
            action_url?: string | null;
          };
          if (row.household_id && row.household_id !== householdId) return;
          setUnread((c) => c + 1);
          if (row.title) {
            toast(row.title, {
              description: row.body,
              action: {
                label: "View",
                onClick: () => router.push(row.action_url || "/notifications"),
              },
            });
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
          () => refreshCount(),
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

  return (
    <Link
      href="/notifications"
      className="relative inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-lg hover:bg-secondary text-foreground transition-colors duration-150"
      aria-label="Notifications"
      title={unread > 0 ? `${unread} unread notifications` : "Notifications"}
    >
      <Bell className="h-4 w-4" />
      {unread > 0 ? (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
