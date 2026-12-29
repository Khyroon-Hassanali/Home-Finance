import type { SupabaseClient } from "@supabase/supabase-js";

export interface HouseholdMemberOption {
  user_id: string;
  full_name: string;
  email: string;
}

interface MemberRow {
  user_id: string;
  display_label?: string | null;
}

interface ProfileRow {
  id: string;
  full_name?: string | null;
  email?: string | null;
}

function resolveDisplayName(
  userId: string,
  displayLabel?: string | null,
  profile?: ProfileRow,
  currentUser?: { id: string; fullName: string }
): string {
  const label = displayLabel?.trim();
  if (label) return label;
  const full = profile?.full_name?.trim();
  if (full) return full;
  const emailPrefix = profile?.email?.trim().split("@")[0]?.trim();
  if (emailPrefix) return emailPrefix;
  if (currentUser && userId === currentUser.id && currentUser.fullName.trim()) {
    return currentUser.fullName.trim();
  }
  return "Member";
}

/**
 * Fetches household member display names using two direct queries
 * (avoiding brittle PostgREST FK join assumptions on profiles).
 */
export async function getHouseholdMemberNames(
  supabase: SupabaseClient,
  householdId: string,
  currentUser?: { id: string; fullName: string }
): Promise<Record<string, string>> {
  const { data: members } = await supabase
    .from("household_members")
    .select("user_id, display_label")
    .eq("household_id", householdId);

  const memberRows = (members ?? []) as MemberRow[];
  const userIds = Array.from(new Set(memberRows.map((m) => String(m.user_id))));
  const profileMap = new Map<string, ProfileRow>();

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);

    for (const p of (profiles ?? []) as ProfileRow[]) {
      profileMap.set(String(p.id), p);
    }
  }

  const out: Record<string, string> = {};
  for (const m of memberRows) {
    const uid = String(m.user_id);
    out[uid] = resolveDisplayName(uid, m.display_label, profileMap.get(uid), currentUser);
  }
  if (currentUser && !out[currentUser.id]) {
    out[currentUser.id] = currentUser.fullName.trim() || "Member";
  }
  return out;
}

/**
 * Fetches household members list with resolved display names and emails.
 */
export async function getHouseholdMembersList(
  supabase: SupabaseClient,
  householdId: string,
  options?: { activeOnly?: boolean; currentUser?: { id: string; fullName: string } }
): Promise<HouseholdMemberOption[]> {
  let query = supabase
    .from("household_members")
    .select("user_id, display_label")
    .eq("household_id", householdId);

  if (options?.activeOnly !== false) {
    query = query.eq("status", "active");
  }

  const { data: members } = await query;
  const memberRows = (members ?? []) as MemberRow[];
  const userIds = Array.from(new Set(memberRows.map((m) => String(m.user_id))));
  const profileMap = new Map<string, ProfileRow>();

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", userIds);

    for (const p of (profiles ?? []) as ProfileRow[]) {
      profileMap.set(String(p.id), p);
    }
  }

  return memberRows.map((m) => {
    const uid = String(m.user_id);
    const p = profileMap.get(uid);
    return {
      user_id: uid,
      full_name: resolveDisplayName(uid, m.display_label, p, options?.currentUser),
      email: p?.email?.trim() ?? "",
    };
  });
}

/**
 * Converts internal double-entry system account names into clean human labels
 * while keeping user-defined account and envelope names untouched.
 */
export function formatLedgerAccountName(
  name: string | null | undefined,
  kind?: string | null
): string | null {
  if (!name && !kind) return null;
  const raw = (name ?? "").trim();
  const k = (kind ?? "").toLowerCase();

  if (k === "system_income" || /^system income\b/i.test(raw)) return "External Income";
  if (k === "system_expense" || /^system expense\b/i.test(raw)) return "Expense";
  if (k === "system_equity" || /^system equity\b/i.test(raw)) return "Opening Balance";
  if (k === "system_fee" || /^system fee\b/i.test(raw)) return "Bank Charges";
  if (k === "system_fx_clearing" || /^system fx clearing\b/i.test(raw)) return "FX Conversion";
  if (k === "system_reimbursement_clearing" || /^system reimbursement clearing\b/i.test(raw)) {
    return "Reimbursement Clearing";
  }
  return raw || null;
}
