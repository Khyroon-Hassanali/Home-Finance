"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  Loader2,
  Plus,
  Send,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, formatMoney } from "@/lib/finance/money";
import { formatDateTime } from "@/lib/utils";

export interface MoneyRequestItem {
  id: string;
  requester_user_id: string;
  recipient_user_id: string;
  envelope_id: string | null;
  envelope_name: string | null;
  currency: string;
  amount: string;
  purpose: string;
  due_date: string | null;
  status: string;
  created_at: string;
}

interface RequestsClientProps {
  householdId: string;
  baseCurrency: string;
  currentUserId: string;
  canCreate: boolean;
  canTransfer: boolean;
  members: Array<{ user_id: string; full_name: string }>;
  envelopes: Array<{ id: string; name: string; currency: string; ledger_account_id: string }>;
  accounts: Array<{ ledger_account_id: string; name: string; currency: string }>;
  requests: MoneyRequestItem[];
}

export function RequestsClient({
  householdId,
  baseCurrency,
  currentUserId,
  canCreate,
  canTransfer,
  members,
  envelopes,
  accounts,
  requests,
}: RequestsClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const memberName = (uid: string) =>
    members.find((m) => m.user_id === uid)?.full_name ?? "Member";

  const otherMembers = members.filter((m) => m.user_id !== currentUserId);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [recipientId, setRecipientId] = useState(otherMembers[0]?.user_id ?? "");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [envelopeId, setEnvelopeId] = useState("none");
  const [purpose, setPurpose] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [assignCustody, setAssignCustody] = useState(true);

  // Send dialog
  const [sendReq, setSendReq] = useState<MoneyRequestItem | null>(null);
  const [sendSourceId, setSendSourceId] = useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.createMoneyRequest({
        householdId,
        recipientUserId: recipientId,
        amount: Number(amount),
        currency,
        purpose,
        envelopeId: envelopeId === "none" ? null : envelopeId,
        dueDate: dueDate || null,
        assignToCustody: assignCustody,
      });
      toast.success("Money request sent");
      setCreateOpen(false);
      setAmount("");
      setPurpose("");
      setDueDate("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create request");
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(
    requestId: string,
    action: "approve" | "reject" | "send" | "confirm_received" | "cancel",
    sourceLedgerAccountId?: string | null
  ) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.updateMoneyRequestStatus({
        householdId,
        requestId,
        action,
        sourceLedgerAccountId: sourceLedgerAccountId ?? null,
      });
      const messages: Record<typeof action, string> = {
        approve: "Request approved (not yet completed until sent & confirmed)",
        reject: "Request rejected",
        send: "Marked as sent — waiting for requester receipt confirmation",
        confirm_received: "Receipt confirmed — custody updated & request completed",
        cancel: "Request cancelled",
      };
      toast.success(messages[action]);
      setSendReq(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const allSources = [
    ...envelopes.map((e) => ({ ledger_account_id: e.ledger_account_id, name: `Envelope: ${e.name}`, currency: e.currency })),
    ...accounts.map((a) => ({ ledger_account_id: a.ledger_account_id, name: `Account: ${a.name}`, currency: a.currency })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Money Requests</h1>
          <p className="text-sm text-muted-foreground">
            Request money from household members. Custody shifts only after the requester explicitly confirms receipt.
          </p>
        </div>

        {canCreate && otherMembers.length > 0 ? (
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                New Request
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Request Money</DialogTitle>
                <DialogDescription>
                  Requests are not completed simply by being approved — receipt must be confirmed.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Request from</Label>
                  <Select value={recipientId} onValueChange={setRecipientId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {otherMembers.map((m) => (
                        <SelectItem key={m.user_id} value={m.user_id}>{m.full_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Amount</Label>
                    <Input type="number" step="any" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FIAT_CURRENCY_CODES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Envelope (optional)</Label>
                  <Select value={envelopeId} onValueChange={setEnvelopeId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No specific envelope</SelectItem>
                      {envelopes.map((e) => (
                        <SelectItem key={e.id} value={e.id}>{e.name} ({e.currency})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Purpose</Label>
                  <Input required placeholder="School bus fare for this week" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Due date (optional)</Label>
                  <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border p-3">
                  <span className="text-sm font-medium">Assign to my cash custody</span>
                  <Switch checked={assignCustody} onCheckedChange={setAssignCustody} />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Submit Request
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Request History ({requests.length})</CardTitle>
          <CardDescription>Status lifecycle: Requested → Approved → Sent → Completed</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>From → To</TableHead>
                <TableHead>Purpose</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {requests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                    No money requests yet.
                  </TableCell>
                </TableRow>
              ) : (
                requests.map((r) => {
                  const isRequester = r.requester_user_id === currentUserId;
                  const isRecipient = r.recipient_user_id === currentUserId;
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        <p className="font-medium">
                          {memberName(r.recipient_user_id)} → {memberName(r.requester_user_id)}
                        </p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}</p>
                      </TableCell>
                      <TableCell>
                        <p>{r.purpose}</p>
                        {r.envelope_name ? (
                          <p className="text-xs text-muted-foreground">{r.envelope_name}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatMoney(r.amount, r.currency)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            r.status === "completed"
                              ? "success"
                              : r.status === "sent"
                                ? "info"
                                : r.status === "rejected" || r.status === "cancelled"
                                  ? "destructive"
                                  : "warning"
                          }
                        >
                          {r.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5 flex-wrap">
                          {r.status === "requested" && isRecipient ? (
                            <>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => handleAction(r.id, "approve")}>
                                Approve
                              </Button>
                              <Button size="sm" variant="ghost" disabled={busy} onClick={() => handleAction(r.id, "reject")}>
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : null}

                          {(r.status === "requested" || r.status === "approved") && (isRecipient || canTransfer) ? (
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => {
                                setSendReq(r);
                                const matching = allSources.filter((s) => s.currency === r.currency);
                                setSendSourceId(matching[0]?.ledger_account_id ?? "");
                              }}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Send
                            </Button>
                          ) : null}

                          {r.status === "sent" && isRequester ? (
                            <Button size="sm" disabled={busy} onClick={() => handleAction(r.id, "confirm_received")}>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Confirm Received
                            </Button>
                          ) : null}

                          {r.status === "requested" && isRequester ? (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => handleAction(r.id, "cancel")}>
                              Cancel
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Send Dialog */}
      <Dialog open={Boolean(sendReq)} onOpenChange={(o) => !o && setSendReq(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark Request Sent</DialogTitle>
            <DialogDescription>
              Select the source envelope or account funding{" "}
              <strong>{sendReq ? formatMoney(sendReq.amount, sendReq.currency) : ""}</strong>.
              Custody shifts once the requester confirms receipt.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Funding source</Label>
              <Select value={sendSourceId} onValueChange={setSendSourceId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {allSources
                    .filter((s) => s.currency === sendReq?.currency)
                    .map((s) => (
                      <SelectItem key={s.ledger_account_id} value={s.ledger_account_id}>
                        {s.name} ({s.currency})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button
                disabled={busy || !sendSourceId}
                onClick={() => sendReq && handleAction(sendReq.id, "send", sendSourceId)}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Mark Sent
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
