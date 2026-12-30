"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Banknote,
  CheckCircle2,
  Loader2,
  Play,
  Plus,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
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
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";

const EntityStatementDialog = dynamic(
  () => import("@/components/finance/entity-statement-dialog").then((m) => m.EntityStatementDialog),
  { ssr: false }
);
import { CURRENCIES, FIAT_CURRENCY_CODES, formatMoney } from "@/lib/finance/money";
import type { SavingsType } from "@/lib/finance/types";
import { formatDateTime, formatShortDate } from "@/lib/utils";

export interface SavingsAccountItem {
  id: string;
  ledger_account_id: string;
  name: string;
  icon?: string | null;
  savings_type: SavingsType;
  currency: string;
  target_amount: string | null;
  target_date: string | null;
  description: string | null;
  is_shared: boolean;
  required_approvals: number;
  balance: string;
}

export interface FundingAccountOption {
  ledger_account_id: string;
  name: string;
  currency: string;
  balance: string;
}

export interface WithdrawalRequestItem {
  id: string;
  savings_account_id: string;
  savings_account_name: string;
  requested_by: string;
  currency: string;
  amount: string;
  purpose: string;
  required_approvals: number;
  approval_count: number;
  status: string;
  created_at: string;
  executed_at: string | null;
  approvals: Array<{
    id: string;
    approver_user_id: string;
    decision: "approved" | "rejected";
    comment: string | null;
    decided_at: string;
  }>;
}

interface SavingsClientProps {
  householdId: string;
  baseCurrency: string;
  currentUserId: string;
  canManageSavings: boolean;
  canRequestWithdrawal: boolean;
  canApproveWithdrawal: boolean;
  canExecuteWithdrawal: boolean;
  memberNames: Record<string, string>;
  savingsAccounts: SavingsAccountItem[];
  physicalSavingsAccounts?: Array<{ id: string; name: string; currency: string; balance: string }>;
  fundingAccounts: FundingAccountOption[];
  withdrawalRequests: WithdrawalRequestItem[];
}

export function SavingsClient({
  householdId,
  baseCurrency,
  currentUserId,
  canManageSavings,
  canRequestWithdrawal,
  canApproveWithdrawal,
  canExecuteWithdrawal,
  memberNames,
  savingsAccounts,
  physicalSavingsAccounts = [],
  fundingAccounts,
  withdrawalRequests,
}: SavingsClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Create savings dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [savingsType, setSavingsType] = useState<SavingsType>("emergency");
  const [currency, setCurrency] = useState(baseCurrency);
  const [targetAmount, setTargetAmount] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [isShared, setIsShared] = useState(true);
  const [requiredApprovals, setRequiredApprovals] = useState("1");
  const [description, setDescription] = useState("");
  const [savIcon, setSavIcon] = useState("piggy_bank");
  const [openingBalance, setOpeningBalance] = useState("");

  // Contribute dialog
  const [contribSavings, setContribSavings] = useState<SavingsAccountItem | null>(null);
  const [contribMode, setContribMode] = useState<"transfer" | "opening">("transfer");
  const [contribSourceId, setContribSourceId] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [contribDesc, setContribDesc] = useState("");

  // Request withdrawal dialog
  const [wdSavings, setWdSavings] = useState<SavingsAccountItem | null>(null);
  const [wdDestId, setWdDestId] = useState("");
  const [wdAmount, setWdAmount] = useState("");
  const [wdPurpose, setWdPurpose] = useState("");

  // Decision comment map
  const [comments, setComments] = useState<Record<string, string>>({});

  // Statement & Edit Savings dialog
  const [stmtSavingsId, setStmtSavingsId] = useState<string | null>(null);
  const [editSavOpen, setEditSavOpen] = useState(false);
  const [editSavName, setEditSavName] = useState("");
  const [editSavType, setEditSavType] = useState<SavingsType>("emergency");
  const [editSavTarget, setEditSavTarget] = useState("");
  const [editSavDate, setEditSavDate] = useState("");
  const [editSavDesc, setEditSavDesc] = useState("");
  const [editSavIcon, setEditSavIcon] = useState("piggy_bank");
  const [stmtRefreshKey, setStmtRefreshKey] = useState(0);
  const selectedStmtSavings = savingsAccounts.find((s) => s.id === stmtSavingsId) ?? null;

  async function handleSaveSavingsEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStmtSavings) return;
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("savings_accounts")
        .update({
          name: editSavName.trim(),
          savings_type: editSavType,
          target_amount: editSavTarget ? Number(editSavTarget) : null,
          target_date: editSavDate || null,
          description: editSavDesc.trim() || null,
          icon: editSavIcon || "piggy_bank",
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedStmtSavings.id);
      if (error) throw new Error(error.message);
      toast.success("Savings account updated");
      setEditSavOpen(false);
      setStmtRefreshKey((k) => k + 1);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update savings account");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSavings() {
    if (!selectedStmtSavings) return;
    setBusy(true);
    try {
      const outcome = await new FinancialEngine(createClient()).deleteOrArchiveSavingsAccount(
        householdId,
        selectedStmtSavings.id
      );
      toast.success(
        outcome === "deleted"
          ? "Savings account deleted"
          : "Savings account archived (history preserved)"
      );
      setStmtSavingsId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove savings account");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSavings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const newSavingsId = await engine.createSavingsAccount({
        householdId,
        name,
        currency,
        savingsType,
        targetAmount: targetAmount ? Number(targetAmount) : null,
        targetDate: targetDate || null,
        description: description || null,
        isShared,
        requiredApprovals: Number(requiredApprovals || 1),
      });
      if (savIcon && savIcon !== "piggy_bank") {
        await supabase.from("savings_accounts").update({ icon: savIcon }).eq("id", newSavingsId);
      }
      const openAmt = Number(openingBalance || 0);
      if (openAmt > 0) {
        await engine.recordSavingsOpeningBalance({
          householdId,
          savingsAccountId: newSavingsId,
          amount: openAmt,
          description:
            savingsType === "physical_cash"
              ? `Existing physical cash savings (${name.trim()})`
              : `Existing opening balance (${name.trim()})`,
        });
      }
      toast.success(
        openAmt > 0
          ? "Savings goal created with existing balance"
          : "Savings goal created"
      );
      setCreateOpen(false);
      setName("");
      setTargetAmount("");
      setTargetDate("");
      setDescription("");
      setOpeningBalance("");
      setSavIcon("piggy_bank");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create savings account");
    } finally {
      setBusy(false);
    }
  }

  async function handleContribute(e: React.FormEvent) {
    e.preventDefault();
    if (!contribSavings) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      if (contribMode === "opening") {
        await engine.recordSavingsOpeningBalance({
          householdId,
          savingsAccountId: contribSavings.id,
          amount: Number(contribAmount),
          description: contribDesc || `Existing physical cash added to ${contribSavings.name}`,
        });
        toast.success("Existing cash balance added to savings");
      } else {
        await engine.contributeSavings({
          householdId,
          savingsAccountId: contribSavings.id,
          sourceLedgerAccountId: contribSourceId,
          amount: Number(contribAmount),
          description: contribDesc || `Contribution to ${contribSavings.name}`,
        });
        toast.success("Savings contribution posted");
      }
      setContribSavings(null);
      setContribAmount("");
      setContribDesc("");
      setContribMode("transfer");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Contribution failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    if (!wdSavings) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.requestSavingsWithdrawal({
        householdId,
        savingsAccountId: wdSavings.id,
        destinationLedgerAccountId: wdDestId,
        amount: Number(wdAmount),
        purpose: wdPurpose,
      });
      toast.success("Withdrawal request created — awaiting required approvals");
      setWdSavings(null);
      setWdAmount("");
      setWdPurpose("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDecision(requestId: string, decision: "approved" | "rejected") {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      const newStatus = await engine.decideSavingsWithdrawal({
        householdId,
        requestId,
        decision,
        comment: comments[requestId] || undefined,
      });
      toast.success(
        decision === "rejected"
          ? "Withdrawal rejected (balance unchanged)"
          : newStatus === "approved"
            ? "Fully approved! Ready for execution."
            : "Approval recorded — waiting for remaining approver(s)"
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Decision failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleExecute(requestId: string) {
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.executeSavingsWithdrawal({ householdId, requestId });
      toast.success("Approved savings withdrawal executed on ledger");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Execution failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Savings &amp; Approvals</h1>
          <p className="text-sm text-muted-foreground">
            Protected household savings goals with mandatory non-self approval — even administrators cannot bypass dual approval.
          </p>
        </div>

        {canManageSavings ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSavingsType("physical_cash");
                setSavIcon("banknote");
                setName("");
                setDescription("Physical cash reserve kept at home");
                setOpeningBalance("");
                setCreateOpen(true);
              }}
            >
              <Banknote className="h-4 w-4 text-success" />
              Add Physical Cash Savings
            </Button>
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  New Savings Goal
                </Button>
              </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Savings Account / Goal</DialogTitle>
                <DialogDescription>
                  Every withdrawal requires explicit approval from another authorized member.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateSavings} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input
                    required
                    placeholder={savingsType === "physical_cash" ? "Home Safe Cash (TZS / USD)" : "Emergency Fund"}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Type</Label>
                    <Select value={savingsType} onValueChange={(v) => setSavingsType(v as SavingsType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="emergency">Emergency Fund</SelectItem>
                        <SelectItem value="holiday">Holiday Savings</SelectItem>
                        <SelectItem value="education">Education</SelectItem>
                        <SelectItem value="investment">Investment</SelectItem>
                        <SelectItem value="retirement">Retirement</SelectItem>
                        <SelectItem value="major_purchase">Major Purchase</SelectItem>
                        <SelectItem value="fx_savings">Foreign Currency Savings</SelectItem>
                        <SelectItem value="physical_cash">Physical Cash Savings</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FIAT_CURRENCY_CODES.map((c) => (
                          <SelectItem key={c} value={c}>{c} — {CURRENCIES[c]?.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Target amount (optional)</Label>
                    <Input type="number" step="any" min="0" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Target date (optional)</Label>
                    <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div>
                    <p className="text-sm font-medium">Shared household savings</p>
                    <p className="text-xs text-muted-foreground">Dual-party approval required before execution.</p>
                  </div>
                  <Switch checked={isShared} onCheckedChange={setIsShared} />
                </div>
                <div className="space-y-1.5">
                  <Label>Required non-requester approvals</Label>
                  <Select value={requiredApprovals} onValueChange={setRequiredApprovals}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 approval (2-person household: requester + 1 approver)</SelectItem>
                      <SelectItem value="2">2 approvals (3+ member household quorum)</SelectItem>
                      <SelectItem value="3">3 approvals</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Existing / Opening Balance (optional)</Label>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 500000"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Already have physical cash or savings set aside? Enter the existing amount here — it posts as an opening balance without deducting from a bank account.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Description (optional)</Label>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="6 months household living reserve" />
                </div>
                <div className="space-y-1.5">
                  <Label>Icon</Label>
                  <IconPicker value={savIcon} onChange={setSavIcon} defaultCategory="finance" />
                </div>
                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {savingsType === "physical_cash" ? "Save Physical Cash Savings" : "Create Savings Goal"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
          </div>
        ) : null}
      </div>

      {/* Savings Goals Grid */}
      {savingsAccounts.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-2">
            <p className="text-sm font-medium">No savings goals yet</p>
            <p className="text-xs text-muted-foreground">
              Create an Emergency Fund, Education goal, or Foreign Currency savings account protected by approvals.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {savingsAccounts.map((sav) => {
            const bal = Number(sav.balance);
            const target = sav.target_amount ? Number(sav.target_amount) : 0;
            const pct = target > 0 ? Math.min(100, (bal / target) * 100) : 0;
            const sameCcyAccounts = fundingAccounts.filter((a) => a.currency === sav.currency);

            return (
              <Card
                key={sav.id}
                onClick={() => setStmtSavingsId(sav.id)}
                className="cursor-pointer hover:shadow-md transition-shadow"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                        <EnvelopeIcon name={sav.icon || "piggy_bank"} className="h-5 w-5" />
                      </div>
                      <div>
                        <CardTitle>{sav.name}</CardTitle>
                        <CardDescription className="capitalize">
                          {sav.savings_type.replace(/_/g, " ")} · {sav.currency}
                        </CardDescription>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge variant="info" className="gap-1">
                        <ShieldCheck className="h-3 w-3" />
                        {sav.required_approvals} appr.
                      </Badge>
                      {sav.savings_type === "physical_cash" ? (
                        <Badge variant="success" className="gap-1 text-[10px]">
                          <Banknote className="h-3 w-3" />
                          Physical Cash
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <p className="text-2xl font-bold tabular-nums">{formatMoney(bal, sav.currency)}</p>
                    {target > 0 ? (
                      <div className="space-y-1 mt-2">
                        <Progress value={pct} />
                        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                          <span>Target: {formatMoney(target, sav.currency)}</span>
                          <span>{Math.round(pct)}%</span>
                        </div>
                      </div>
                    ) : null}
                    {sav.target_date ? (
                      <p className="text-xs text-muted-foreground mt-1">
                        Target date: {formatShortDate(sav.target_date)}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={sameCcyAccounts.length === 0 && !canManageSavings}
                      onClick={() => {
                        setContribSavings(sav);
                        setContribMode(
                          sameCcyAccounts.length === 0 || sav.savings_type === "physical_cash"
                            ? "opening"
                            : "transfer"
                        );
                        setContribSourceId(sameCcyAccounts[0]?.ledger_account_id ?? "");
                      }}
                    >
                      <ArrowDownToLine className="h-3.5 w-3.5" />
                      {sav.savings_type === "physical_cash" && sameCcyAccounts.length === 0
                        ? "Add Cash"
                        : "Contribute"}
                    </Button>
                    {canRequestWithdrawal && bal > 0 && sameCcyAccounts.length > 0 ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => {
                          setWdSavings(sav);
                          setWdDestId(sameCcyAccounts[0]?.ledger_account_id ?? "");
                        }}
                      >
                        <ArrowUpFromLine className="h-3.5 w-3.5" />
                        Withdraw
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Physical Savings Accounts created on /accounts */}
      {physicalSavingsAccounts.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Banknote className="h-4 w-4 text-success" />
                Physical Savings Accounts (from Accounts)
              </CardTitle>
              <CardDescription>
                Physical cash savings accounts tracked inside your Accounts ledger.
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/accounts">Manage Accounts</Link>
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {physicalSavingsAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between rounded-xl border border-border bg-secondary/25 px-3.5 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{acc.name}</p>
                  <p className="text-[11px] text-muted-foreground">{acc.currency}</p>
                </div>
                <span className="text-sm font-bold tabular-nums shrink-0 ml-2">
                  {formatMoney(acc.balance, acc.currency)}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Withdrawal Approval & Execution Queue */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Withdrawal Approval &amp; Execution Queue
          </CardTitle>
          <CardDescription>
            Approval and execution are strictly separated. Rejections never change balances.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {withdrawalRequests.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No savings withdrawal requests submitted.
            </p>
          ) : (
            withdrawalRequests.map((req) => {
              const isRequester = req.requested_by === currentUserId;
              const alreadyDecided = req.approvals.some((a) => a.approver_user_id === currentUserId);
              const canDecide =
                req.status === "pending_approval" &&
                canApproveWithdrawal &&
                !isRequester &&
                !alreadyDecided;

              return (
                <div key={req.id} className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold">{req.savings_account_name}</p>
                        <Badge
                          variant={
                            req.status === "executed"
                              ? "success"
                              : req.status === "approved"
                                ? "info"
                                : req.status === "rejected"
                                  ? "destructive"
                                  : "warning"
                          }
                        >
                          {req.status.replace(/_/g, " ")}
                        </Badge>
                        <Badge variant="outline">
                          {req.approval_count} / {req.required_approvals} approvals
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground mt-0.5">{req.purpose}</p>
                      <p className="text-xs text-muted-foreground">
                        Requested by {memberNames[req.requested_by] ?? "Member"} · {formatDateTime(req.created_at)}
                      </p>
                    </div>
                    <p className="text-xl font-bold tabular-nums shrink-0">
                      {formatMoney(req.amount, req.currency)}
                    </p>
                  </div>

                  {req.approvals.length > 0 ? (
                    <div className="rounded-lg bg-secondary/50 p-3 space-y-1.5 text-xs">
                      <p className="font-semibold text-muted-foreground">Approval Audit Trail</p>
                      {req.approvals.map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-2">
                          <span>
                            <strong>{memberNames[a.approver_user_id] ?? "Approver"}</strong>{" "}
                            {a.decision}
                            {a.comment ? ` — "${a.comment}"` : ""}
                          </span>
                          <span className="text-muted-foreground shrink-0">
                            {formatDateTime(a.decided_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {req.status === "pending_approval" && isRequester ? (
                    <p className="text-xs text-warning">
                      You requested this withdrawal. By policy, requesters cannot approve their own withdrawal.
                    </p>
                  ) : null}

                  {canDecide ? (
                    <div className="space-y-2 pt-2 border-t border-border">
                      <Textarea
                        placeholder="Optional approval or rejection comment"
                        value={comments[req.id] ?? ""}
                        onChange={(e) =>
                          setComments((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="min-h-[60px]"
                      />
                      <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                        <Button size="sm" disabled={busy} onClick={() => handleDecision(req.id, "approved")}>
                          <CheckCircle2 className="h-4 w-4" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => handleDecision(req.id, "rejected")}
                        >
                          <XCircle className="h-4 w-4" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {req.status === "approved" && canExecuteWithdrawal ? (
                    <div className="flex items-center justify-between pt-2 border-t border-border">
                      <p className="text-xs text-info font-medium">
                        All approvals complete. Balance will update only after execution.
                      </p>
                      <Button size="sm" disabled={busy} onClick={() => handleExecute(req.id)}>
                        <Play className="h-4 w-4" />
                        Execute Withdrawal
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Contribute Dialog */}
      <Dialog open={Boolean(contribSavings)} onOpenChange={(o) => !o && setContribSavings(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Contribute to {contribSavings?.name}</DialogTitle>
            <DialogDescription>
              Transfer from an account or record existing physical cash set aside at home.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleContribute} className="space-y-4">
            {canManageSavings ? (
              <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-secondary/40 p-1">
                <button
                  type="button"
                  onClick={() => setContribMode("transfer")}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    contribMode === "transfer"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Transfer from Account
                </button>
                <button
                  type="button"
                  onClick={() => setContribMode("opening")}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    contribMode === "opening"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Existing Physical Cash
                </button>
              </div>
            ) : null}
            {contribMode === "transfer" ? (
              <div className="space-y-1.5">
                <Label>Source account</Label>
                <Select value={contribSourceId} onValueChange={setContribSourceId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {fundingAccounts
                      .filter((a) => a.currency === contribSavings?.currency)
                      .map((a) => (
                        <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                          {a.name} ({formatMoney(a.balance, a.currency)})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="rounded-lg border border-border bg-accent/25 px-3 py-2 text-xs text-muted-foreground">
                Posts a balanced opening balance against equity without deducting from any bank account.
              </p>
            )}
            <div className="space-y-1.5">
              <Label>Amount ({contribSavings?.currency})</Label>
              <Input type="number" step="any" min="0" required value={contribAmount} onChange={(e) => setContribAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input placeholder="Monthly reserve transfer" value={contribDesc} onChange={(e) => setContribDesc(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Post Contribution
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Request Withdrawal Dialog */}
      <Dialog open={Boolean(wdSavings)} onOpenChange={(o) => !o && setWdSavings(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Withdrawal from {wdSavings?.name}</DialogTitle>
            <DialogDescription>
              Requires {wdSavings?.required_approvals} non-requester approval(s). Balance will not change until approved and executed.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRequestWithdrawal} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Destination account</Label>
              <Select value={wdDestId} onValueChange={setWdDestId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {fundingAccounts
                    .filter((a) => a.currency === wdSavings?.currency)
                    .map((a) => (
                      <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                        {a.name} ({a.currency})
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Amount ({wdSavings?.currency})</Label>
              <Input type="number" step="any" min="0" required value={wdAmount} onChange={(e) => setWdAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Purpose</Label>
              <Input required placeholder="Urgent roof repair" value={wdPurpose} onChange={(e) => setWdPurpose(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Submit Approval Request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <EntityStatementDialog
        open={Boolean(stmtSavingsId)}
        onOpenChange={(o) => {
          if (!o) setStmtSavingsId(null);
        }}
        householdId={householdId}
        kind="savings"
        entityId={stmtSavingsId}
        refreshKey={stmtRefreshKey}
        canEdit={canManageSavings}
        canDelete={canManageSavings}
        editLabel="Edit Savings"
        deleteLabel="Delete / Archive"
        onEdit={() => {
          if (!selectedStmtSavings) return;
          setEditSavName(selectedStmtSavings.name);
          setEditSavType(selectedStmtSavings.savings_type);
          setEditSavTarget(selectedStmtSavings.target_amount ?? "");
          setEditSavDate(selectedStmtSavings.target_date ?? "");
          setEditSavDesc(selectedStmtSavings.description ?? "");
          setEditSavIcon(selectedStmtSavings.icon || "piggy_bank");
          setEditSavOpen(true);
        }}
        onDelete={handleDeleteSavings}
        deleteBusy={busy}
      />

      <Dialog open={editSavOpen} onOpenChange={setEditSavOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Savings Account</DialogTitle>
            <DialogDescription>Update name, category, target amount, or target date.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSavingsEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input required value={editSavName} onChange={(e) => setEditSavName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={editSavType} onValueChange={(v) => setEditSavType(v as SavingsType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="emergency">Emergency</SelectItem>
                    <SelectItem value="holiday">Holiday</SelectItem>
                    <SelectItem value="education">Education</SelectItem>
                    <SelectItem value="investment">Investment</SelectItem>
                    <SelectItem value="retirement">Retirement</SelectItem>
                    <SelectItem value="major_purchase">Major Purchase</SelectItem>
                    <SelectItem value="fx_savings">FX Savings</SelectItem>
                    <SelectItem value="physical_cash">Physical Cash</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Target amount</Label>
                <Input type="number" step="any" min="0" value={editSavTarget} onChange={(e) => setEditSavTarget(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Target date</Label>
              <Input type="date" value={editSavDate} onChange={(e) => setEditSavDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={editSavDesc} onChange={(e) => setEditSavDesc(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Icon</Label>
              <IconPicker value={editSavIcon} onChange={setEditSavIcon} defaultCategory="finance" />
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
