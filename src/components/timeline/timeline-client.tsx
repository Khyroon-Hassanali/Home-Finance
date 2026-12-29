"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MessageSquare, RotateCcw, ScrollText, Search, ShieldAlert, Tag, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { formatMoney } from "@/lib/finance/money";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { TransactionComments } from "@/components/finance/transaction-comments";
import { formatDateTime } from "@/lib/utils";

export interface TimelineTxItem {
  id: string;
  tx_type: string;
  status: string;
  currency: string;
  amount: string;
  exchange_rate: string | null;
  source_name: string | null;
  destination_name: string | null;
  initiated_by: string;
  description: string;
  occurred_at: string;
  tags?: string[];
  comment_count?: number;
}

export interface AuditLogItem {
  id: string;
  actor_user_id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

interface TimelineClientProps {
  householdId: string;
  userId?: string;
  baseCurrency?: string;
  liveRatesToBase?: Record<string, number>;
  canReverse: boolean;
  memberNames: Record<string, string>;
  transactions: TimelineTxItem[];
  auditLogs: AuditLogItem[];
}

export function TimelineClient({
  householdId,
  userId = "",
  baseCurrency = "TZS",
  liveRatesToBase = {},
  canReverse,
  memberNames,
  transactions,
  auditLogs,
}: TimelineClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [currencyFilter, setCurrencyFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [actorFilter, setActorFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Reversal modal
  const [revTx, setRevTx] = useState<TimelineTxItem | null>(null);
  const [revReason, setRevReason] = useState("");
  const [busy, setBusy] = useState(false);

  // Discussion & Tags modal
  const [discussTx, setDiscussTx] = useState<TimelineTxItem | null>(null);
  const [newTagText, setNewTagText] = useState("");
  const [tagBusy, setTagBusy] = useState(false);

  const txTypes = Array.from(new Set(transactions.map((t) => t.tx_type))).sort();
  const currencies = Array.from(new Set(transactions.map((t) => t.currency))).sort();
  const allTags = Array.from(
    new Set(transactions.flatMap((t) => t.tags ?? []))
  ).sort();
  const actors = Array.from(new Set(transactions.map((t) => t.initiated_by)));

  const filteredTx = useMemo(() => {
    return transactions.filter((t) => {
      if (typeFilter !== "all" && t.tx_type !== typeFilter) return false;
      if (currencyFilter !== "all" && t.currency !== currencyFilter) return false;
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (actorFilter !== "all" && t.initiated_by !== actorFilter) return false;
      if (tagFilter !== "all" && !(t.tags ?? []).includes(tagFilter)) return false;
      if (dateFrom && t.occurred_at.slice(0, 10) < dateFrom) return false;
      if (dateTo && t.occurred_at.slice(0, 10) > dateTo) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${t.description} ${t.source_name ?? ""} ${t.destination_name ?? ""} ${t.tx_type} ${(t.tags ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, currencyFilter, statusFilter, actorFilter, tagFilter, dateFrom, dateTo, search]);

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    if (!discussTx || !userId) return;
    const clean = newTagText.trim().toLowerCase().replace(/^#+/, "");
    if (!clean) return;
    setTagBusy(true);
    try {
      const { error } = await createClient().from("transaction_tags").insert({
        household_id: householdId,
        transaction_id: discussTx.id,
        tag: clean,
        created_by: userId,
      });
      if (error && !error.message.includes("duplicate")) throw new Error(error.message);
      setNewTagText("");
      setDiscussTx((prev) =>
        prev && !((prev.tags ?? []).includes(clean))
          ? { ...prev, tags: [...(prev.tags ?? []), clean] }
          : prev
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add tag");
    } finally {
      setTagBusy(false);
    }
  }

  async function handleRemoveTag(txId: string, tag: string) {
    try {
      await createClient()
        .from("transaction_tags")
        .delete()
        .eq("transaction_id", txId)
        .eq("tag", tag);
      setDiscussTx((prev) =>
        prev ? { ...prev, tags: (prev.tags ?? []).filter((t) => t !== tag) } : prev
      );
      router.refresh();
    } catch {
      toast.error("Failed to remove tag");
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!revTx) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.reverseTransaction({
        householdId,
        transactionId: revTx.id,
        reason: revReason,
      });
      toast.success("Transaction reversed with balanced offsetting entries");
      setRevTx(null);
      setRevReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reversal failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ledger Timeline &amp; Audit Log</h1>
        <p className="text-sm text-muted-foreground">
          Append-only financial history. Completed transactions can never be deleted — corrections use formal reversals.
        </p>
      </div>

      <Tabs defaultValue="ledger">
        <TabsList>
          <TabsTrigger value="ledger">
            <ScrollText className="h-4 w-4 mr-1.5" />
            Ledger ({filteredTx.length})
          </TabsTrigger>
          <TabsTrigger value="audit">
            <ShieldAlert className="h-4 w-4 mr-1.5" />
            Audit Log ({auditLogs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ledger" className="space-y-4">
          <Card>
            <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="relative lg:col-span-2">
                <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
                <Input placeholder="Search description or account..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger><SelectValue placeholder="All types" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All types</SelectItem>
                  {txTypes.map((t) => <SelectItem key={t} value={t}>{t.replace(/_/g, " ")}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={currencyFilter} onValueChange={setCurrencyFilter}>
                <SelectTrigger><SelectValue placeholder="All currencies" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All currencies</SelectItem>
                  {currencies.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="reversed">Reversed</SelectItem>
                </SelectContent>
              </Select>
              <Select value={actorFilter} onValueChange={setActorFilter}>
                <SelectTrigger><SelectValue placeholder="All users" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All users</SelectItem>
                  {actors.map((a) => <SelectItem key={a} value={a}>{memberNames[a] ?? "Member"}</SelectItem>)}
                </SelectContent>
              </Select>
              {allTags.length > 0 ? (
                <Select value={tagFilter} onValueChange={setTagFilter}>
                  <SelectTrigger><SelectValue placeholder="All tags" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All tags</SelectItem>
                    {allTags.map((tg) => <SelectItem key={tg} value={tg}>#{tg}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : null}
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Source → Dest</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTx.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                        No transactions match your filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredTx.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatDateTime(t.occurred_at)}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-sm">{t.description}</p>
                          <p className="text-xs text-muted-foreground capitalize">
                            {t.tx_type.replace(/_/g, " ")}
                            {t.exchange_rate ? ` · FX rate: ${t.exchange_rate}` : ""}
                          </p>
                          {(t.tags ?? []).length > 0 ? (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {(t.tags ?? []).map((tg) => (
                                <button
                                  key={tg}
                                  type="button"
                                  onClick={() => setTagFilter(tg)}
                                  className="rounded-full bg-accent/70 px-1.5 py-0.5 text-[10px] text-accent-foreground hover:bg-accent cursor-pointer"
                                >
                                  #{tg}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {t.source_name ?? "—"} → {t.destination_name ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs">{memberNames[t.initiated_by] ?? "Member"}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <ForeignAmount
                            amount={t.amount}
                            currency={t.currency}
                            baseCurrency={baseCurrency}
                            ratesToBase={liveRatesToBase}
                            align="right"
                            amountClassName="font-semibold"
                          />
                        </TableCell>
                        <TableCell>
                          <Badge variant={t.status === "reversed" ? "warning" : "success"}>
                            {t.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2 gap-1"
                              onClick={() => setDiscussTx(t)}
                              title="Comments & tags"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              {(t.comment_count ?? 0) > 0 ? (
                                <span className="text-[10px] tabular-nums">{t.comment_count}</span>
                              ) : null}
                            </Button>
                            {canReverse && t.status === "completed" && t.tx_type !== "reversal" ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setRevTx(t)}
                                title="Reverse transaction"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>Immutable Audit Log</CardTitle>
              <CardDescription>Last 150 household financial and administrative events.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                        No audit events recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    auditLogs.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                          {formatDateTime(a.created_at)}
                        </TableCell>
                        <TableCell className="text-xs">{memberNames[a.actor_user_id] ?? "Member"}</TableCell>
                        <TableCell><Badge variant="outline">{a.action}</Badge></TableCell>
                        <TableCell className="text-xs text-muted-foreground">{a.entity_type}</TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground max-w-xs truncate">
                          {JSON.stringify(a.payload)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Comments & Tags Modal */}
      <Dialog open={Boolean(discussTx)} onOpenChange={(o) => !o && setDiscussTx(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{discussTx?.description}</DialogTitle>
            <DialogDescription>
              {discussTx ? `${formatMoney(discussTx.amount, discussTx.currency)} · ${formatDateTime(discussTx.occurred_at)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {discussTx ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-lg border border-border bg-secondary/25 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Tag className="h-3.5 w-3.5" />
                  Tags
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(discussTx.tags ?? []).map((tg) => (
                    <Badge key={tg} variant="secondary" className="gap-1">
                      #{tg}
                      <button
                        type="button"
                        onClick={() => void handleRemoveTag(discussTx.id, tg)}
                        className="hover:text-destructive cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                  {(discussTx.tags ?? []).length === 0 ? (
                    <span className="text-xs text-muted-foreground">No tags yet.</span>
                  ) : null}
                </div>
                {userId ? (
                  <form onSubmit={handleAddTag} className="flex gap-2">
                    <Input
                      value={newTagText}
                      onChange={(e) => setNewTagText(e.target.value)}
                      placeholder="Add tag (e.g. zanzibar-trip)"
                      className="h-8 text-xs"
                    />
                    <Button type="submit" size="sm" variant="outline" className="h-8" disabled={tagBusy || !newTagText.trim()}>
                      Add
                    </Button>
                  </form>
                ) : null}
              </div>

              <TransactionComments
                householdId={householdId}
                transactionId={discussTx.id}
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(revTx)} onOpenChange={(o) => !o && setRevTx(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse Ledger Transaction</DialogTitle>
            <DialogDescription>
              Posts exact inverse double-entry lines for <strong>{revTx?.description}</strong> (
              {revTx ? formatMoney(revTx.amount, revTx.currency) : ""}). The original entry remains permanently visible as <em>reversed</em>.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReverse} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Reason for reversal</Label>
              <Input required placeholder="Entered duplicate salary record" value={revReason} onChange={(e) => setRevReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Post Reversal
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
