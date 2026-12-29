import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { addDays, format } from "date-fns";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { sendBirthdayEmail } from "@/lib/email/birthday";
import { sendPaymentFailedEmail, sendRenewalReminderEmail } from "@/lib/email/billing";

function isAuthorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const auth = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized cron invocation" }, { status: 401 });
  }

  const supabase = createServiceRoleClient();
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const soonStr = format(addDays(new Date(), 7), "yyyy-MM-dd");
  const todayDay = new Date().getDate();

  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT ?? "mailto:admin@vellum.local";
  const pushReady = Boolean(vapidPublic && vapidPrivate);
  if (pushReady && vapidPublic && vapidPrivate) {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  }

  let createdCount = 0;

  const { data: households } = await supabase
    .from("households")
    .select("id, name, expected_salary_day, budget_start_day");

  for (const hh of households ?? []) {
    // 0. Process any due automated monthly bank charges (idempotent per account per month)
    try {
      await supabase.rpc("rpc_process_due_bank_monthly_fees", {
        p_household_id: hh.id,
      });
    } catch {
      // Continue generating reminders even if fee RPC reports an issue
    }

    // 0b. Enforce household data retention policy (no-op for 'permanent')
    try {
      await supabase.rpc("rpc_enforce_data_retention", {
        p_household_id: hh.id,
      });
    } catch {
      // Non-blocking cleanup
    }

    const { data: members } = await supabase
      .from("household_members")
      .select("user_id")
      .eq("household_id", hh.id)
      .eq("status", "active");
    const memberIds = (members ?? []).map((m) => m.user_id as string);
    if (memberIds.length === 0) continue;

    const toInsert: Array<{
      household_id: string;
      user_id: string;
      category: string;
      title: string;
      body: string;
      action_url: string;
    }> = [];

    // 1. Upcoming / overdue scheduled payments within 7 days
    const { data: dueCycles } = await supabase
      .from("scheduled_payment_cycles")
      .select("due_date, target_amount, currency, envelopes(name)")
      .eq("household_id", hh.id)
      .in("status", ["upcoming", "overdue"])
      .lte("due_date", soonStr);

    for (const c of dueCycles ?? []) {
      const env = (Array.isArray(c.envelopes) ? c.envelopes[0] : c.envelopes) as { name?: string } | null;
      const isOverdue = String(c.due_date) < todayStr;
      for (const uid of memberIds) {
        toInsert.push({
          household_id: hh.id as string,
          user_id: uid,
          category: isOverdue ? "overdue_funding" : "upcoming_payment",
          title: isOverdue ? `Overdue: ${env?.name ?? "Scheduled Payment"}` : `Upcoming: ${env?.name ?? "Scheduled Payment"}`,
          body: `Payment of ${c.target_amount} ${c.currency} due on ${c.due_date}.`,
          action_url: "/envelopes",
        });
      }
    }

    // 2. Overdue open spending missions
    const { data: overdueMissions } = await supabase
      .from("spending_missions")
      .select("custodian_user_id, purpose, expected_completion_date")
      .eq("household_id", hh.id)
      .in("status", ["open", "partially_settled"])
      .lt("expected_completion_date", todayStr);

    for (const m of overdueMissions ?? []) {
      toInsert.push({
        household_id: hh.id as string,
        user_id: m.custodian_user_id as string,
        category: "cash_return",
        title: "Unsettled spending mission",
        body: `Mission "${m.purpose}" passed its target date (${m.expected_completion_date}). Please record expenses or return cash.`,
        action_url: "/custody",
      });
    }

    // 3. Daily cash reconciliation reminders for members holding cash custody > 0
    const { data: custodyRows } = await supabase
      .from("ledger_accounts")
      .select("owner_user_id, currency, cached_balance")
      .eq("household_id", hh.id)
      .eq("kind", "custody")
      .gt("cached_balance", 0);

    for (const c of custodyRows ?? []) {
      if (!c.owner_user_id) continue;
      toInsert.push({
        household_id: hh.id as string,
        user_id: c.owner_user_id as string,
        category: "reconciliation",
        title: "Daily cash reconciliation reminder",
        body: `Please verify your physical cash (${c.cached_balance} ${c.currency} expected in custody).`,
        action_url: "/custody",
      });
    }

    // 4. Salary day / budget period start reminders
    if (todayDay === Number(hh.expected_salary_day)) {
      for (const uid of memberIds) {
        toInsert.push({
          household_id: hh.id as string,
          user_id: uid,
          category: "salary_reminder",
          title: "Expected salary day",
          body: `Confirm when salary funds arrive in ${hh.name} and allocate the Monthly Cash Pool.`,
          action_url: "/envelopes",
        });
      }
    }

    // 5. 14-day Trial Countdown & Expiry Reminders (excludes founder_unlimited)
    const { data: trialSub } = await supabase
      .from("household_subscriptions")
      .select("plan_code, status, trial_ends_at")
      .eq("household_id", hh.id)
      .eq("status", "trialing")
      .neq("plan_code", "founder_unlimited")
      .maybeSingle();

    if (trialSub?.trial_ends_at) {
      const daysLeft = Math.ceil(
        (new Date(String(trialSub.trial_ends_at)).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
      );
      if (daysLeft === 7 || daysLeft === 3 || daysLeft === 1 || daysLeft === 0) {
        const { data: owners } = await supabase
          .from("household_members")
          .select("user_id, profiles(email)")
          .eq("household_id", hh.id)
          .eq("status", "active")
          .eq("role", "owner");

        const title =
          daysLeft === 0
            ? "Your 14-day free trial ends today"
            : `Your free trial ends in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
        const body =
          daysLeft === 0
            ? `Upgrade ${hh.name} in Billing to keep full access and member invitations active. Your financial history stays safe.`
            : `Choose a monthly or annual plan in Billing before your trial expires to avoid any interruption for ${hh.name}.`;

        const ownerEmails: string[] = [];
        for (const o of owners ?? []) {
          toInsert.push({
            household_id: hh.id as string,
            user_id: o.user_id as string,
            category: "subscription",
            title,
            body,
            action_url: "/billing",
          });
          const p = (Array.isArray(o.profiles) ? o.profiles[0] : o.profiles) as {
            email?: string | null;
          } | null;
          if (p?.email) ownerEmails.push(p.email);
        }

        if (ownerEmails.length > 0) {
          try {
            const appOrigin = (
              process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
            ).replace(/\/+$/, "");
            await sendRenewalReminderEmail({
              to: Array.from(new Set(ownerEmails)),
              householdName: hh.name as string,
              kind: "trial_ending",
              daysLeft,
              targetDate: String(trialSub.trial_ends_at),
              appOrigin,
            });
          } catch {
            // Non-blocking
          }
        }
      }
    }

    // 6. Active Paid Subscription Renewal Reminders (excludes founder_unlimited)
    const { data: activeSub } = await supabase
      .from("household_subscriptions")
      .select("plan_code, current_period_end")
      .eq("household_id", hh.id)
      .eq("status", "active")
      .neq("plan_code", "founder_unlimited")
      .not("current_period_end", "is", null)
      .maybeSingle();

    if (activeSub?.current_period_end) {
      const daysUntilRenewal = Math.ceil(
        (new Date(String(activeSub.current_period_end)).getTime() - Date.now()) /
          (1000 * 60 * 60 * 24)
      );
      if (daysUntilRenewal === 7 || daysUntilRenewal === 3 || daysUntilRenewal === 1) {
        const planLabels: Record<string, string> = {
          personal: "Starter",
          household: "Pro",
          family_plus: "Family",
          custom: "Custom",
        };
        const planLabel =
          planLabels[String(activeSub.plan_code)] ?? String(activeSub.plan_code);
        const { data: owners } = await supabase
          .from("household_members")
          .select("user_id, profiles(email)")
          .eq("household_id", hh.id)
          .eq("status", "active")
          .eq("role", "owner");

        const ownerEmails: string[] = [];
        for (const o of owners ?? []) {
          toInsert.push({
            household_id: hh.id as string,
            user_id: o.user_id as string,
            category: "subscription",
            title: `Your ${planLabel} plan renews in ${daysUntilRenewal} ${daysUntilRenewal === 1 ? "day" : "days"}`,
            body: `Your Vellum ${planLabel} subscription for ${hh.name} renews on ${String(activeSub.current_period_end).slice(0, 10)}.`,
            action_url: "/settings?tab=billing",
          });
          const p = (Array.isArray(o.profiles) ? o.profiles[0] : o.profiles) as {
            email?: string | null;
          } | null;
          if (p?.email) ownerEmails.push(p.email);
        }

        if (ownerEmails.length > 0) {
          try {
            const appOrigin = (
              process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
            ).replace(/\/+$/, "");
            await sendRenewalReminderEmail({
              to: Array.from(new Set(ownerEmails)),
              householdName: hh.name as string,
              kind: "subscription_renewal",
              daysLeft: daysUntilRenewal,
              targetDate: String(activeSub.current_period_end),
              planLabel,
              appOrigin,
            });
          } catch {
            // Non-blocking
          }
        }
      }
    }

    // 7. Past-Due 7-Day Grace Period Dunning Reminders
    const { data: pastDueSub } = await supabase
      .from("household_subscriptions")
      .select("grace_period_ends_at")
      .eq("household_id", hh.id)
      .eq("status", "past_due")
      .not("grace_period_ends_at", "is", null)
      .maybeSingle();

    if (pastDueSub?.grace_period_ends_at) {
      const graceDaysLeft = Math.max(
        0,
        Math.ceil(
          (new Date(String(pastDueSub.grace_period_ends_at)).getTime() - Date.now()) /
            (1000 * 60 * 60 * 24)
        )
      );
      if (graceDaysLeft === 6 || graceDaysLeft === 3 || graceDaysLeft === 1 || graceDaysLeft === 0) {
        const { data: owners } = await supabase
          .from("household_members")
          .select("user_id, profiles(email)")
          .eq("household_id", hh.id)
          .eq("status", "active")
          .eq("role", "owner");

        const ownerEmails: string[] = [];
        for (const o of owners ?? []) {
          toInsert.push({
            household_id: hh.id as string,
            user_id: o.user_id as string,
            category: "subscription",
            title:
              graceDaysLeft === 0
                ? "Final day to resolve past-due payment"
                : `Action required: ${graceDaysLeft} day${graceDaysLeft === 1 ? "" : "s"} left in grace period`,
            body: `Update your payment method in Billing & Plan for ${hh.name} to avoid read-only mode.`,
            action_url: "/settings?tab=billing",
          });
          const p = (Array.isArray(o.profiles) ? o.profiles[0] : o.profiles) as {
            email?: string | null;
          } | null;
          if (p?.email) ownerEmails.push(p.email);
        }

        if (ownerEmails.length > 0) {
          try {
            const appOrigin = (
              process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
            ).replace(/\/+$/, "");
            await sendPaymentFailedEmail({
              to: Array.from(new Set(ownerEmails)),
              householdName: hh.name as string,
              graceDaysLeft,
              appOrigin,
            });
          } catch {
            // Non-blocking
          }
        }
      }
    }

    if (toInsert.length > 0) {
      const { data: prefsAll } = await supabase
        .from("notification_preferences")
        .select("user_id, in_app_enabled, push_enabled, push_subscription, enabled_categories")
        .eq("household_id", hh.id);

      const prefByUser = new Map(
        (prefsAll ?? []).map((p) => [String(p.user_id), p])
      );

      const filteredInsert = toInsert.filter((n) => {
        const p = prefByUser.get(n.user_id);
        if (!p) return true;
        if (p.in_app_enabled === false) return false;
        const cats = (p.enabled_categories ?? {}) as Record<string, boolean>;
        if (cats[n.category] === false) return false;
        return true;
      });

      if (filteredInsert.length > 0) {
        await supabase.from("notifications").insert(filteredInsert);
        createdCount += filteredInsert.length;

        if (pushReady) {
          for (const p of prefsAll ?? []) {
            if (!p.push_enabled) continue;
            const sub = p.push_subscription as webpush.PushSubscription | null;
            if (!sub?.endpoint) continue;
            const userAlerts = filteredInsert.filter((n) => n.user_id === p.user_id);
            if (userAlerts.length === 0) continue;
            try {
              await webpush.sendNotification(
                sub,
                JSON.stringify({
                  title: userAlerts[0]!.title,
                  body:
                    userAlerts.length > 1
                      ? `${userAlerts[0]!.body} (+${userAlerts.length - 1} more alerts)`
                      : userAlerts[0]!.body,
                  url: userAlerts[0]!.action_url,
                })
              );
            } catch {
              // Subscription may have expired; ignore individual send errors
            }
          }
        }
      }
    }
  }

  // 8. Automated Birthday Emails (once per calendar year per user)
  let birthdaysSent = 0;
  try {
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const day = now.getUTCDate();
    const appOrigin = (
      process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
    ).replace(/\/+$/, "");

    const { data: profilesWithDob } = await supabase
      .from("profiles")
      .select("id, full_name, email, date_of_birth, last_birthday_email_year")
      .not("date_of_birth", "is", null)
      .not("email", "is", null);

    for (const p of profilesWithDob ?? []) {
      const dob = String(p.date_of_birth ?? "");
      const parts = dob.split("-");
      if (parts.length !== 3) continue;
      if (Number(parts[1]) !== month || Number(parts[2]) !== day) continue;
      if (Number(p.last_birthday_email_year ?? 0) >= currentYear) continue;

      const emailRes = await sendBirthdayEmail({
        to: String(p.email),
        fullName: String(p.full_name ?? "Friend"),
        appOrigin,
      });
      if (emailRes.sent) {
        await supabase
          .from("profiles")
          .update({ last_birthday_email_year: currentYear })
          .eq("id", p.id);
        birthdaysSent += 1;
      }
    }
  } catch {
    // Non-blocking
  }

  return NextResponse.json({
    ok: true,
    notificationsCreated: createdCount,
    birthdaysSent,
  });
}
