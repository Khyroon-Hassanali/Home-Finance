"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCheck,
  HandCoins,
  Loader2,
  Plus,
  RotateCcw,
  Undo2,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { EntityStatementDialog } from "@/components/finance/entity-statement-dialog";
import { FIAT_CURRENCY_CODES, formatMoney } from "@/lib/finance/money";
import { formatDateTime, formatShortDate } from "@/lib/utils";

export interface MemberOption {
  user_id: string;
  full_name: string;
  email: string;
}

export interface CustodyBalanceItem {
  user_id: string;
  currency: string;
  balance: string;
}

export interface MissionListItem {
  id: string;
  source_envelope_id: string;
  source_envelope_name: string;
  custodian_user_id: string;
  currency: string;
  amount_withdrawn: string;
  amount_spent: string;
  amount_returned: string;
  amount_transferred_out: string;
  purpose: string;
  expected_completion_date: string | null;
  status: string;
  created_at: string;
}

export interface CashTransferItem {
  id: string;
  from_user_id: string;
  to_user_id: string;
  currency: string;
  amount: string;
  purpose: string;
  status: string;
  created_at: string;
}

export interface ReimbursementItem {
  id: string;
  from_envelope_name: string;
  to_envelope_name: string;
  responsible_user_id: string;
  currency: string;
  amount: string;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface ReconciliationItem {
  id: string;
  user_id: string;
  currency: string;
  calculated_balance: string;
  reported_balance: string;
  difference: string;
  explanation: string | null;
  status: string;
  reconciled_at: string;
}

export interface DiscrepancyItem {
  id: string;
  user_id: string;
  currency: string;
  amount: string;
  explanation: string | null;
  status: string;
  created_at: string;
}

interface CustodyClientProps {
  householdId: string;
  baseCurrency: string;
  currentUserId: string;
  canStartMission: boolean;
  canManageEnvelopes?: boolean;
  canTransferCash: boolean;
  canSettleReimbursement: boolean;
  canSubmitReconciliation: boolean;
  canResolveDiscrepancy: boolean;
  members: MemberOption[];
  custodyBalances: CustodyBalanceItem[];
  envelopes: Array<{ id: string; name: string; currency: string; balance: string }>;
  missions: MissionListItem[];
  cashTransfers: CashTransferItem[];
  reimbursements: ReimbursementItem[];
  reconciliations: ReconciliationItem[];
  discrepancies: DiscrepancyItem[];
}

export function CustodyClient({
  householdId,
  baseCurrency,
  currentUserId,
  canStartMission,
  canManageEnvelopes = false,
  canTransferCash,
  canSettleReimbursement,
  canSubmitReconciliation,
  canResolveDiscrepancy,
  members,
  custodyBalances,
  envelopes,
  missions,
  cashTransfers,
  reimbursements,
  reconciliations,
  discrepancies,
}: CustodyClientProps) {
  const router = useRouter();
  const [stmtMissionId, setStmtMissionId] = useState<string | null>(null);
  const [editMisOpen, setEditMisOpen] = useState(false);
  const [editMisPurpose, setEditMisPurpose] = useState("");
  const [editMisDue, setEditMisDue] = useState("");
  const [stmtRefreshKey, setStmtRefreshKey] = useState(0);
  const selectedStmtMission = missions.find((m) => m.id === stmtMissionId) ?? null;
  const canModifySelectedMission = Boolean(
    selectedStmtMission &&
      (canManageEnvelopes || selectedStmtMission.custodian_user_id === currentUserId)
  );
  const canCancelSelectedMission = Boolean(
    canModifySelectedMission &&
      selectedStmtMission &&
      Number(selectedStmtMission.amount_spent) === 0 &&
      Number(selectedStmtMission.amount_returned) === 0 &&
      Number(selectedStmtMission.amount_transferred_out) === 0
  );

  async function handleSaveMissionEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStmtMission) return;
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("spending_missions")
        .update({
          purpose: editMisPurpose.trim(),
          expected_completion_date: editMisDue || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedStmtMission.id);
      if (error) throw new Error(error.message);
      toast.success("Mission updated");
      setEditMisOpen(false);
      setStmtRefreshKey((k) => k + 1);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update mission");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelMission() {
    if (!selectedStmtMission) return;
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).cancelSpendingMission(
        householdId,
        selectedStmtMission.id
      );
      toast.success("Mission cancelled and cash returned to source envelope");
      setStmtMissionId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel mission");
    } finally {
      setBusy(false);
    }
  }
  const [busy, setBusy] = useState(false);

  const memberName = (uid: string) =>
    members.find((m) => m.user_id === uid)?.full_name ?? "Member";

  // Start Mission dialog
  const [misOpen, setMisOpen] = useState(false);
  const [misEnvId, setMisEnvId] = useState(envelopes[0]?.id ?? "");
  const [misCustodian, setMisCustodian] = useState(currentUserId);
  const [misAmount, setMisAmount] = useState("");
  const [misPurpose, setMisPurpose] = useState("");
  const [misDue, setMisDue] = useState("");

  // Return Cash dialog
  const [retMission, setRetMission] = useState<MissionListItem | null>(null);
  const [retAmount, setRetAmount] = useState("");
  const [retToPool, setRetToPool] = useState(false);

  // Cash Transfer dialog
  const [ctOpen, setCtOpen] = useState(false);
  const otherMembers = members.filter((m) => m.user_id !== currentUserId);
  const [ctToUser, setCtToUser] = useState(otherMembers[0]?.user_id ?? "");
  const [ctAmount, setCtAmount] = useState("");
  const [ctCurrency, setCtCurrency] = useState(baseCurrency);
  const [ctPurpose, setCtPurpose] = useState("");
  const [ctMissionId, setCtMissionId] = useState("none");

  // Daily Reconciliation form
  const [recCurrency, setRecCurrency] = useState(baseCurrency);
  const [recReported, setRecReported] = useState("");
  const [recExplanation, setRecExplanation] = useState("");

  // Resolve Discrepancy dialog
  const [resDisc, setResDisc] = useState<DiscrepancyItem | null>(null);
  const [resPostAdj, setResPostAdj] = useState(false);
  const [resNotes, setResNotes] = useState("");

  const myCalculatedCustody =
    custodyBalances.find(
      (c) => c.user_id === currentUserId && c.currency === recCurrency
    )?.balance ?? "0";

  async function handleStartMission(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.startSpendingMission({
        householdId,
        sourceEnvelopeId: misEnvId,
        custodianUserId: misCustodian,
        amount: Number(misAmount),
        purpose: misPurpose,
        expectedCompletionDate: misDue || null,
      });
      toast.success("Spending mission started (cash moved to custody, not recorded as expense)");
      setMisOpen(false);
      setMisAmount("");
      setMisPurpose("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start mission");
    } finally {
      setBusy(false);
    }
  }

  async function handleReturnCash(e: React.FormEvent) {
    e.preventDefault();
    if (!retMission) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.returnMissionCash({
        householdId,
        missionId: retMission.id,
        amount: Number(retAmount),
        returnToPool: retToPool,
      });
      toast.success(
        retToPool ? "Cash returned to Monthly Cash Pool" : "Cash returned to original envelope"
      );
      setRetMission(null);
      setRetAmount("");
      setRetToPool(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to return cash");
    } finally {
      setBusy(false);
    }
  }

  async function handleInitiateTransfer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.initiateCashTransfer({
        householdId,
        toUserId: ctToUser,
        amount: Number(ctAmount),
        currency: ctCurrency,
        purpose: ctPurpose,
        missionId: ctMissionId === "none" ? null : ctMissionId,
      });
      toast.success("Cash transfer sent — awaiting recipient confirmation");
      setCtOpen(false);
      setCtAmount("");
      setCtPurpose("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmTransfer(transferId: string) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.confirmCashTransfer({ householdId, transferId });
      toast.success("Receipt confirmed — custody transferred");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to confirm transfer");
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectTransfer(transferId: string) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.rejectCashTransfer({ householdId, transferId, reason: "Rejected/Cancelled" });
      toast.success("Transfer closed without moving custody");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reject transfer");
    } finally {
      setBusy(false);
    }
  }

  async function handleSettleReimbursement(reimbursementId: string) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.settleReimbursement({ householdId, reimbursementId });
      toast.success("Reimbursement settled (no duplicate expense created)");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Settlement failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelReimbursement(reimbursementId: string) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.cancelReimbursement({
        householdId,
        reimbursementId,
        newStatus: "cancelled",
        reason: "Cancelled by household member",
      });
      toast.success("Reimbursement cancelled and clearing released");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cancellation failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReconciliation(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.submitReconciliation({
        householdId,
        currency: recCurrency,
        reportedBalance: Number(recReported),
        explanation: recExplanation || null,
      });
      toast.success("Daily cash reconciliation recorded");
      setRecReported("");
      setRecExplanation("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reconciliation failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveDiscrepancy(e: React.FormEvent) {
    e.preventDefault();
    if (!resDisc) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.resolveDiscrepancy({
        householdId,
        discrepancyId: resDisc.id,
        postAdjustment: resPostAdj,
        notes: resNotes || null,
      });
      toast.success(
        resPostAdj ? "Discrepancy resolved with formal ledger adjustment" : "Discrepancy resolved"
      );
      setResDisc(null);
      setResPostAdj(false);
      setResNotes("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to resolve discrepancy");
    } finally {
      setBusy(false);
    }
  }

  const pendingReimbursements = reimbursements.filter((r) =>
    ["pending", "awaiting_cash_transfer", "awaiting_confirmation"].includes(r.status)
  );
  const openDiscrepancies = discrepancies.filter((d) =>
    ["open", "investigating"].includes(d.status)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cash Custody &amp; Accountability</h1>
          <p className="text-sm text-muted-foreground">
            Track physical cash held by each household member, settle spending missions, clear wrong-envelope reimbursements, and reconcile daily cash.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canTransferCash && otherMembers.length > 0 ? (
            <Dialog open={ctOpen} onOpenChange={setCtOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <ArrowLeftRight className="h-4 w-4" />
                  Transfer Cash
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Transfer Cash to Member</DialogTitle>
                  <DialogDescription>
                    Custody remains assigned to you until the recipient explicitly confirms receipt.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleInitiateTransfer} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Recipient</Label>
                    <Select value={ctToUser} onValueChange={setCtToUser}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {otherMembers.map((m) => (
                          <SelectItem key={m.user_id} value={m.user_id}>
                            {m.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount</Label>
                      <Input type="number" step="any" min="0" required value={ctAmount} onChange={(e) => setCtAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Currency</Label>
                      <Select value={ctCurrency} onValueChange={setCtCurrency}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {FIAT_CURRENCY_CODES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Linked Mission (optional)</Label>
                    <Select value={ctMissionId} onValueChange={setCtMissionId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {missions.filter((m) => m.status !== "settled").map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.purpose} ({m.source_envelope_name})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Purpose</Label>
                    <Input required placeholder="Handing off grocery balance" value={ctPurpose} onChange={(e) => setCtPurpose(e.target.value)} />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Send for Confirmation
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}

          {canStartMission && envelopes.length > 0 ? (
            <Dialog open={misOpen} onOpenChange={setMisOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  Start Spending Mission
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Withdraw Cash into Custody</DialogTitle>
                  <DialogDescription>
                    Withdrawing cash from an envelope into a spending mission is <strong>NOT an expense</strong>. Expenses are recorded when actual purchases happen.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleStartMission} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Source envelope</Label>
                    <Select value={misEnvId} onValueChange={setMisEnvId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {envelopes.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name} ({formatMoney(e.balance, e.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Custodian</Label>
                    <Select value={misCustodian} onValueChange={setMisCustodian}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {members.map((m) => (
                          <SelectItem key={m.user_id} value={m.user_id}>
                            {m.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount</Label>
                      <Input type="number" step="any" min="0" required value={misAmount} onChange={(e) => setMisAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Expected date</Label>
                      <Input type="date" value={misDue} onChange={(e) => setMisDue(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Purpose</Label>
                    <Input required placeholder="Weekend grocery run" value={misPurpose} onChange={(e) => setMisPurpose(e.target.value)} />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Assign Cash Custody
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}
        </div>
      </div>

      {/* Member Custody Balances */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-4">
        {members.map((m) => {
          const bals = custodyBalances.filter((c) => c.user_id === m.user_id && Number(c.balance) > 0);
          return (
            <Card key={m.user_id}>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1.5">
                  <HandCoins className="h-4 w-4 text-primary" />
                  {m.full_name}
                </CardDescription>
                <CardTitle className="text-xl tabular-nums">
                  {bals.length > 0
                    ? bals.map((b) => formatMoney(b.balance, b.currency)).join(" · ")
                    : formatMoney(0, baseCurrency)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Cash currently in custody
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Tabs defaultValue="missions">
        <TabsList>
          <TabsTrigger value="missions">Missions ({missions.length})</TabsTrigger>
          <TabsTrigger value="transfers">Transfers ({cashTransfers.length})</TabsTrigger>
          <TabsTrigger value="reimbursements">
            Reimbursements ({pendingReimbursements.length})
          </TabsTrigger>
          <TabsTrigger value="reconciliation">
            Reconciliation ({openDiscrepancies.length})
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Spending Missions */}
        <TabsContent value="missions">
          <Card>
            <CardHeader>
              <CardTitle>Spending Missions</CardTitle>
              <CardDescription>Trace every cash advance from withdrawal until fully spent or returned.</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mission</TableHead>
                    <TableHead>Custodian</TableHead>
                    <TableHead className="text-right">Withdrawn</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead className="text-right">Returned</TableHead>
                    <TableHead className="text-right">Remaining</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {missions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                        No spending missions yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    missions.map((m) => {
                      const rem =
                        Number(m.amount_withdrawn) -
                        Number(m.amount_spent) -
                        Number(m.amount_returned) -
                        Number(m.amount_transferred_out);
                      return (
                        <TableRow
                          key={m.id}
                          onClick={() => setStmtMissionId(m.id)}
                          className="cursor-pointer hover:bg-secondary/60 transition-colors"
                        >
                          <TableCell>
                            <p className="font-medium">{m.purpose}</p>
                            <p className="text-xs text-muted-foreground">
                              From {m.source_envelope_name}
                              {m.expected_completion_date
                                ? ` · Due ${formatShortDate(m.expected_completion_date)}`
                                : ""}
                            </p>
                          </TableCell>
                          <TableCell>{memberName(m.custodian_user_id)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(m.amount_withdrawn, m.currency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(m.amount_spent, m.currency)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(m.amount_returned, m.currency)}</TableCell>
                          <TableCell className="text-right font-bold tabular-nums">{formatMoney(Math.max(0, rem), m.currency)}</TableCell>
                          <TableCell>
                            <Badge variant={m.status === "settled" ? "success" : m.status === "discrepancy" ? "destructive" : "warning"}>
                              {m.status.replace("_", " ")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            {rem > 0 ? (
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setRetMission(m);
                                    setRetAmount(String(rem));
                                  }}
                                >
                                  <Undo2 className="h-3.5 w-3.5" />
                                  Return
                                </Button>
                                <Button asChild size="sm" variant="secondary">
                                  <Link href={`/expenses?mission=${m.id}`}>Spend</Link>
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">Settled</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Cash Transfers */}
        <TabsContent value="transfers">
          <Card>
            <CardHeader>
              <CardTitle>Cash Transfers Between Members</CardTitle>
              <CardDescription>Only the recipient can confirm receipt and take custody.</CardDescription>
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
                  {cashTransfers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                        No cash transfers recorded.
                      </TableCell>
                    </TableRow>
                  ) : (
                    cashTransfers.map((t) => {
                      const isRecipient = t.to_user_id === currentUserId;
                      const isSender = t.from_user_id === currentUserId;
                      return (
                        <TableRow key={t.id}>
                          <TableCell className="font-medium">
                            {memberName(t.from_user_id)} → {memberName(t.to_user_id)}
                          </TableCell>
                          <TableCell>{t.purpose}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatMoney(t.amount, t.currency)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={t.status === "completed" ? "success" : t.status === "pending" ? "warning" : "secondary"}>
                              {t.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            {t.status === "pending" ? (
                              <div className="flex justify-end gap-1.5">
                                {isRecipient ? (
                                  <Button size="sm" disabled={busy} onClick={() => handleConfirmTransfer(t.id)}>
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Confirm Receipt
                                  </Button>
                                ) : null}
                                {(isRecipient || isSender) ? (
                                  <Button size="sm" variant="outline" disabled={busy} onClick={() => handleRejectTransfer(t.id)}>
                                    <XCircle className="h-3.5 w-3.5" />
                                    {isRecipient ? "Reject" : "Cancel"}
                                  </Button>
                                ) : null}
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Reimbursements */}
        <TabsContent value="reimbursements">
          <Card>
            <CardHeader>
              <CardTitle>Wrong-Envelope Reimbursements</CardTitle>
              <CardDescription>
                Settling a reimbursement restores the source envelope <strong>without creating a second expense</strong>.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>From → To Envelope</TableHead>
                    <TableHead>Responsible</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reimbursements.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                        No reimbursements pending or recorded.
                      </TableCell>
                    </TableRow>
                  ) : (
                    reimbursements.map((r) => {
                      const active = ["pending", "awaiting_cash_transfer", "awaiting_confirmation"].includes(r.status);
                      return (
                        <TableRow key={r.id}>
                          <TableCell>
                            <p className="font-medium">
                              {r.from_envelope_name} → {r.to_envelope_name}
                            </p>
                            {r.notes ? <p className="text-xs text-muted-foreground">{r.notes}</p> : null}
                          </TableCell>
                          <TableCell>{memberName(r.responsible_user_id)}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            {formatMoney(r.amount, r.currency)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.status === "completed" ? "success" : active ? "warning" : "secondary"}>
                              {r.status.replace(/_/g, " ")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            {active && canSettleReimbursement ? (
                              <div className="flex justify-end gap-1.5">
                                <Button size="sm" disabled={busy} onClick={() => handleSettleReimbursement(r.id)}>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Settle
                                </Button>
                                <Button size="sm" variant="outline" disabled={busy} onClick={() => handleCancelReimbursement(r.id)}>
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 4: Daily Cash Reconciliation */}
        <TabsContent value="reconciliation" className="space-y-6">
          {canSubmitReconciliation ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ClipboardCheck className="h-5 w-5 text-primary" />
                  Submit Daily Cash Count
                </CardTitle>
                <CardDescription>
                  Compare physical cash in hand against your calculated ledger custody balance. Differences are logged transparently.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmitReconciliation} className="grid grid-cols-1 gap-4 sm:grid-cols-4 items-end">
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={recCurrency} onValueChange={setRecCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FIAT_CURRENCY_CODES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>System Custody Balance</Label>
                    <Input readOnly value={formatMoney(myCalculatedCustody, recCurrency)} className="bg-secondary/60 tabular-nums" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Physical Cash Counted</Label>
                    <Input type="number" step="any" min="0" required value={recReported} onChange={(e) => setRecReported(e.target.value)} />
                  </div>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Submit Count
                  </Button>
                  <div className="sm:col-span-4 space-y-1.5">
                    <Label>Explanation (required if cash differs)</Label>
                    <Input placeholder="Optional note explaining variance" value={recExplanation} onChange={(e) => setRecExplanation(e.target.value)} />
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {openDiscrepancies.length > 0 ? (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>{openDiscrepancies.length} open cash discrepancy record(s)</AlertTitle>
              <AlertDescription>
                Unexplained cash differences remain visible until resolved or formally adjusted on the ledger.
              </AlertDescription>
            </Alert>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Discrepancies</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-right">Difference</TableHead>
                    <TableHead>Explanation</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {discrepancies.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center py-6 text-muted-foreground">
                        No cash discrepancies recorded.
                      </TableCell>
                    </TableRow>
                  ) : (
                    discrepancies.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>{memberName(d.user_id)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatMoney(d.amount, d.currency, { signed: true })}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{d.explanation ?? "—"}</TableCell>
                        <TableCell>
                          <Badge variant={d.status === "open" ? "destructive" : "success"}>{d.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {canResolveDiscrepancy && d.status === "open" ? (
                            <Button size="sm" variant="outline" onClick={() => setResDisc(d)}>
                              Resolve
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Reconciliations</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead className="text-right">Calculated</TableHead>
                    <TableHead className="text-right">Reported</TableHead>
                    <TableHead className="text-right">Diff</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {reconciliations.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-6 text-muted-foreground">
                        No reconciliations submitted yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    reconciliations.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-muted-foreground">{formatDateTime(r.reconciled_at)}</TableCell>
                        <TableCell>{memberName(r.user_id)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(r.calculated_balance, r.currency)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(r.reported_balance, r.currency)}</TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {formatMoney(r.difference, r.currency, { signed: true })}
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.status === "matched" || r.status === "resolved" ? "success" : "warning"}>
                            {r.status.replace("_", " ")}
                          </Badge>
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

      {/* Return Cash Dialog */}
      <Dialog open={Boolean(retMission)} onOpenChange={(o) => !o && setRetMission(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Return Unspent Mission Cash</DialogTitle>
            <DialogDescription>
              Return remaining cash from <strong>{retMission?.purpose}</strong> back to the household.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReturnCash} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Amount ({retMission?.currency})</Label>
              <Input type="number" step="any" min="0" required value={retAmount} onChange={(e) => setRetAmount(e.target.value)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium">Return to Monthly Cash Pool</p>
                <p className="text-xs text-muted-foreground">
                  Off = return to original envelope ({retMission?.source_envelope_name})
                </p>
              </div>
              <Switch checked={retToPool} onCheckedChange={setRetToPool} />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                Confirm Return
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Resolve Discrepancy Dialog */}
      <Dialog open={Boolean(resDisc)} onOpenChange={(o) => !o && setResDisc(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve Cash Discrepancy</DialogTitle>
            <DialogDescription>
              Difference of <strong>{resDisc ? formatMoney(resDisc.amount, resDisc.currency, { signed: true }) : ""}</strong>
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleResolveDiscrepancy} className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium">Post formal ledger adjustment</p>
                <p className="text-xs text-muted-foreground">
                  Adjusts custody balance via double-entry discrepancy account.
                </p>
              </div>
              <Switch checked={resPostAdj} onCheckedChange={setResPostAdj} />
            </div>
            <div className="space-y-1.5">
              <Label>Resolution notes</Label>
              <Textarea value={resNotes} onChange={(e) => setResNotes(e.target.value)} placeholder="Explain resolution or source of missing cash" />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Resolution
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <EntityStatementDialog
        open={Boolean(stmtMissionId)}
        onOpenChange={(o) => {
          if (!o) setStmtMissionId(null);
        }}
        householdId={householdId}
        kind="custody"
        entityId={stmtMissionId}
        refreshKey={stmtRefreshKey}
        canEdit={canModifySelectedMission}
        canDelete={canCancelSelectedMission}
        editLabel="Edit Mission"
        deleteLabel="Cancel & Return Cash"
        onEdit={() => {
          if (!selectedStmtMission) return;
          setEditMisPurpose(selectedStmtMission.purpose);
          setEditMisDue(selectedStmtMission.expected_completion_date ?? "");
          setEditMisOpen(true);
        }}
        onDelete={handleCancelMission}
        deleteBusy={busy}
      />

      <Dialog open={editMisOpen} onOpenChange={setEditMisOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Spending Mission</DialogTitle>
            <DialogDescription>Update mission purpose or expected completion date.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMissionEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Purpose</Label>
              <Input required value={editMisPurpose} onChange={(e) => setEditMisPurpose(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Expected completion date</Label>
              <Input type="date" value={editMisDue} onChange={(e) => setEditMisDue(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
