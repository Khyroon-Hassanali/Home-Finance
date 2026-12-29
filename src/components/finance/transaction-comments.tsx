"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, MessageSquare, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/utils";

interface CommentItem {
  id: string;
  author_user_id: string;
  author_name: string;
  body: string;
  mentioned_user_ids: string[];
  created_at: string;
}

interface MemberMention {
  user_id: string;
  full_name: string;
}

interface TransactionCommentsProps {
  householdId: string;
  transactionId: string;
  onCountChange?: (count: number) => void;
}

export function TransactionComments({
  householdId,
  transactionId,
  onCountChange,
}: TransactionCommentsProps) {
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [members, setMembers] = useState<MemberMention[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [text, setText] = useState("");
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);

  const loadComments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/transactions/comments?householdId=${encodeURIComponent(
          householdId
        )}&transactionId=${encodeURIComponent(transactionId)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        currentUserId: string;
        members: MemberMention[];
        comments: CommentItem[];
      };
      setCurrentUserId(data.currentUserId);
      setMembers(data.members ?? []);
      setComments(data.comments ?? []);
      onCountChange?.((data.comments ?? []).length);
    } finally {
      setLoading(false);
    }
  }, [householdId, transactionId, onCountChange]);

  useEffect(() => {
    void loadComments();
  }, [loadComments]);

  function addMention(m: MemberMention) {
    setText((prev) => {
      const token = `@${m.full_name}`;
      if (prev.includes(token)) return prev;
      return `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${token} `;
    });
    setMentionedIds((prev) => (prev.includes(m.user_id) ? prev : [...prev, m.user_id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setPosting(true);
    try {
      const res = await fetch("/api/transactions/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdId,
          transactionId,
          body: text.trim(),
          mentionedUserIds: mentionedIds,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Failed to post comment");
      setText("");
      setMentionedIds([]);
      await loadComments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPosting(false);
    }
  }

  async function handleDelete(commentId: string) {
    try {
      const res = await fetch(
        `/api/transactions/comments?commentId=${encodeURIComponent(commentId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("Could not delete comment");
        return;
      }
      await loadComments();
    } catch {
      toast.error("Could not delete comment");
    }
  }

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <MessageSquare className="h-3.5 w-3.5" />
        Household Discussion ({comments.length})
      </p>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading comments...
        </div>
      ) : comments.length === 0 ? (
        <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border p-3 text-center">
          No notes yet. Ask your partner a question or clarify this transaction right here.
        </p>
      ) : (
        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
          {comments.map((c) => (
            <div
              key={c.id}
              className="rounded-lg border border-border bg-secondary/35 px-3 py-2 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{c.author_name}</span>
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span>{formatDateTime(c.created_at)}</span>
                  {c.author_user_id === currentUserId ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(c.id)}
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                      title="Delete comment"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </div>
              <p className="text-foreground whitespace-pre-wrap">{c.body}</p>
            </div>
          ))}
        </div>
      )}

      {members.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-muted-foreground mr-1">Mention:</span>
          {members.map((m) => (
            <button
              key={m.user_id}
              type="button"
              onClick={() => addMention(m)}
              className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] hover:bg-secondary cursor-pointer transition-colors"
            >
              @{m.full_name}
            </button>
          ))}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a note or question for your household..."
          className="h-9 text-xs"
        />
        <Button type="submit" size="sm" disabled={posting || !text.trim()} className="h-9 px-3 shrink-0">
          {posting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </Button>
      </form>
    </div>
  );
}
