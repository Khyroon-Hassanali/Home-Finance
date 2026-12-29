import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getHouseholdMemberNames, getHouseholdMembersList } from "@/lib/household/members";

const getSchema = z.object({
  householdId: z.string().uuid(),
  transactionId: z.string().uuid(),
});

const postSchema = z.object({
  householdId: z.string().uuid(),
  transactionId: z.string().uuid(),
  body: z.string().trim().min(1).max(1000),
  mentionedUserIds: z.array(z.string().uuid()).default([]),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = getSchema.safeParse({
      householdId: url.searchParams.get("householdId"),
      transactionId: url.searchParams.get("transactionId"),
    });
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid parameters." }, { status: 400 });
    }

    const { householdId, transactionId } = parsed.data;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const { data: isMember } = await supabase.rpc("is_household_member", {
      p_household_id: householdId,
    });
    if (!isMember) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    const [commentsRes, nameMap, members] = await Promise.all([
      supabase
        .from("transaction_comments")
        .select("id, author_user_id, body, mentioned_user_ids, created_at")
        .eq("household_id", householdId)
        .eq("transaction_id", transactionId)
        .order("created_at", { ascending: true }),
      getHouseholdMemberNames(supabase, householdId),
      getHouseholdMembersList(supabase, householdId, { activeOnly: true }),
    ]);

    return NextResponse.json({
      currentUserId: user.id,
      members: members.filter((m) => m.user_id !== user.id).map((m) => ({
        user_id: m.user_id,
        full_name: m.full_name,
      })),
      comments: (commentsRes.data ?? []).map((c) => ({
        id: String(c.id),
        author_user_id: String(c.author_user_id),
        author_name: nameMap[String(c.author_user_id)] ?? "Member",
        body: String(c.body),
        mentioned_user_ids: Array.isArray(c.mentioned_user_ids)
          ? c.mentioned_user_ids.map(String)
          : [],
        created_at: String(c.created_at),
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load comments." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid comment payload." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const { data: commentId, error } = await supabase.rpc("rpc_add_transaction_comment", {
      p_household_id: parsed.data.householdId,
      p_transaction_id: parsed.data.transactionId,
      p_body: parsed.data.body,
      p_mentioned_user_ids: parsed.data.mentionedUserIds,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    return NextResponse.json({ id: commentId });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to post comment." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const url = new URL(request.url);
    const commentId = url.searchParams.get("commentId");
    if (!commentId) return NextResponse.json({ error: "commentId is required." }, { status: 400 });

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

    const { error } = await supabase
      .from("transaction_comments")
      .delete()
      .eq("id", commentId)
      .eq("author_user_id", user.id);

    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete comment." },
      { status: 500 }
    );
  }
}
