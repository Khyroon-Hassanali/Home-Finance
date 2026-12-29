"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AskMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  highlights?: Array<{ label: string; value: string }>;
  suggestedRoute?: string;
  mode?: "llm" | "deterministic";
}

interface AskVellumDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  householdId: string;
  baseCurrency: string;
}

const SUGGESTIONS = [
  "How much did we spend this month?",
  "Can we afford 250,000?",
  "Which envelopes are underfunded?",
  "What bills are due soon?",
  "What is our net worth?",
];

export function AskVellumDialog({
  open,
  onOpenChange,
  householdId,
  baseCurrency,
}: AskVellumDialogProps) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<AskMessage[]>([]);

  async function askQuestion(questionText: string) {
    const q = questionText.trim();
    if (!q || busy) return;

    const userMsg: AskMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setBusy(true);

    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ householdId, question: q }),
      });
      const json = (await res.json()) as {
        answer?: string;
        highlights?: Array<{ label: string; value: string }>;
        suggestedRoute?: string;
        mode?: "llm" | "deterministic";
        error?: string;
      };

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: json.error ?? "Unable to answer right now. Please try again.",
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: json.answer ?? "No answer available.",
          highlights: json.highlights,
          suggestedRoute: json.suggestedRoute,
          mode: json.mode,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: "Network error while querying your household ledger.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Ask Vellum
          </DialogTitle>
          <DialogDescription>
            Ask plain-language questions about your live household finances ({baseCurrency}).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {messages.length === 0 ? (
            <div className="space-y-2 py-2">
              <p className="text-xs font-medium text-muted-foreground">Try asking:</p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void askQuestion(s)}
                    className="rounded-full border border-border bg-secondary/60 px-3 py-1.5 text-xs hover:bg-accent hover:text-accent-foreground transition-colors cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto space-y-3 pr-1">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.role === "user"
                      ? "ml-8 rounded-xl bg-primary px-3.5 py-2.5 text-sm text-primary-foreground"
                      : "mr-4 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm space-y-2.5"
                  }
                >
                  <p className="leading-relaxed whitespace-pre-wrap">
                    {m.text.replace(/\*\*/g, "")}
                  </p>

                  {m.highlights && m.highlights.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      {m.highlights.map((h) => (
                        <div
                          key={h.label}
                          className="rounded-lg bg-secondary/60 px-2.5 py-1.5"
                        >
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {h.label}
                          </p>
                          <p className="text-xs font-semibold tabular-nums">{h.value}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {m.role === "assistant" ? (
                    <div className="flex items-center justify-between pt-1">
                      <Badge variant="outline" className="text-[10px]">
                        {m.mode === "llm" ? "AI + Live Ledger" : "Live Ledger Engine"}
                      </Badge>
                      {m.suggestedRoute ? (
                        <Link
                          href={m.suggestedRoute}
                          onClick={() => onOpenChange(false)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          Open page
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
              {busy ? (
                <div className="mr-4 flex items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  Checking your household ledger...
                </div>
              ) : null}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askQuestion(input);
            }}
            className="flex items-center gap-2 pt-1"
          >
            <Input
              placeholder="e.g. Can we afford 250,000 from Groceries?"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
            />
            <Button type="submit" size="icon" disabled={busy || !input.trim()} aria-label="Ask">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
