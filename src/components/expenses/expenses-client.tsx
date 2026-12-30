"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  CloudOff,
  Loader2,
  Paperclip,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
  Split,
  Tag,
  Trash2,
} from "lucide-react";
import {
  deletePendingExpense,
  getPendingExpenses,
  queuePendingExpense,
  type PendingExpenseDraft,
} from "@/lib/pwa/offline-queue";
import { generateIdempotencyKey } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { CURRENCIES, formatBaseEquivalent, formatMoney } from "@/lib/finance/money";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";

const EntityStatementDialog = dynamic(
  () => import("@/components/finance/entity-statement-dialog").then((m) => m.EntityStatementDialog),
  { ssr: false }
);
import { formatDateTime } from "@/lib/utils";

export interface ExpenseListItem {
  id: string;
  envelope_id: string | null;
  envelope_name: string | null;
  source_account_name?: string | null;
  mission_id: string | null;
  merchant_name: string | null;
  category: string | null;
  icon?: string | null;
  amount: string;
  fee_amount?: string;
  purchased_by?: string;
  currency: string;
  payment_method: string;
  description: string;
  receipt_path: string | null;
  is_wrong_envelope: boolean;
  is_split?: boolean;
  split_count?: number;
  tags?: string[];
  transaction_id?: string | null;
  occurred_at: string;
}

export interface OpenMissionOption {
  id: string;
  purpose: string;
  source_envelope_id: string;
  source_envelope_name: string;
  currency: string;
  remaining: number;
}

interface ExpensesClientProps {
  householdId: string;
  userId: string;
  baseCurrency: string;
  declaredCurrencies?: string[];
  liveRatesToBase?: Record<string, number>;
  requireBankCharges?: boolean;
  canManageHousehold?: boolean;
  canRecordExpense: boolean;
  memberNames?: Record<string, string>;
  initialMissionId?: string | null;
  envelopes: Array<{ id: string; name: string; currency: string; balance: string }>;
  accounts: Array<{ ledger_account_id: string; name: string; currency: string; balance: string }>;
  openMissions: OpenMissionOption[];
  merchants: string[];
  expenses: ExpenseListItem[];
}

export function ExpensesClient({
  householdId,
  userId,
  baseCurrency,
  declaredCurrencies,
  liveRatesToBase = {},
  requireBankCharges = false,
  canManageHousehold = false,
  canRecordExpense,
  memberNames = {},
  initialMissionId,
  envelopes,
  accounts,
  openMissions,
  merchants,
  expenses,
}: ExpensesClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [filterEnv, setFilterEnv] = useState("all");
  const [filterTag, setFilterTag] = useState<string | null>(null);

  // Entry dialog
  const [open, setOpen] = useState(Boolean(initialMissionId));
  const [sourceMode, setSourceMode] = useState<"envelope" | "mission" | "account" | "foreign" | "split">(
    initialMissionId ? "mission" : "envelope"
  );
  const [tagsInput, setTagsInput] = useState("");
  const [splitLines, setSplitLines] = useState<
    Array<{ targetType: "envelope" | "account"; targetId: string; amount: string; notes: string }>
  >(() => [
    { targetType: envelopes.length > 0 ? "envelope" : "account", targetId: envelopes[0]?.id ?? accounts[0]?.ledger_account_id ?? "", amount: "", notes: "" },
    { targetType: envelopes.length > 1 ? "envelope" : "account", targetId: envelopes[1]?.id ?? accounts[0]?.ledger_account_id ?? "", amount: "", notes: "" },
  ]);
  const [splitCurrency, setSplitCurrency] = useState(baseCurrency);
  const [foreignCurrency, setForeignCurrency] = useState(
    (declaredCurrencies ?? []).find((c) => c !== baseCurrency) ?? baseCurrency
  );
  const [envelopeId, setEnvelopeId] = useState(envelopes[0]?.id ?? "");
  const [missionId, setMissionId] = useState(initialMissionId ?? openMissions[0]?.id ?? "");
  const [feeAmount, setFeeAmount] = useState(requireBankCharges ? "" : "0");
  const [stmtExpId, setStmtExpId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editDesc, setEditDesc] = useState("");
  const [editMerchant, setEditMerchant] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editMethod, setEditMethod] = useState("cash");
  const [stmtRefreshKey, setStmtRefreshKey] = useState(0);
  const selectedStmtExp = expenses.find((e) => e.id === stmtExpId) ?? null;
  const canModifySelectedExp = Boolean(
    selectedStmtExp && (canManageHousehold || selectedStmtExp.purchased_by === userId)
  );
  const [sourceAccountId, setSourceAccountId] = useState(accounts[0]?.ledger_account_id ?? "");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [category, setCategory] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [expIcon, setExpIcon] = useState("receipt");
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [scanningReceipt, setScanningReceipt] = useState(false);

  async function handleScanReceipt() {
    if (!receiptFile || scanningReceipt) return;
    if (!receiptFile.type.startsWith("image/")) {
      toast.info("Select a JPG, PNG, or WebP receipt image to scan with AI.");
      return;
    }
    setScanningReceipt(true);
    try {
      const fd = new FormData();
      fd.append("file", receiptFile);
      fd.append("householdId", householdId);
      const res = await fetch("/api/ai/scan-receipt", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        configured?: boolean;
        message?: string;
        error?: string;
        data?: {
          amount: number | null;
          currency: string | null;
          merchant_name: string | null;
          description: string | null;
          category: string | null;
        };
      };
      if (!res.ok) {
        toast.error(json.error ?? "Failed to scan receipt.");
        return;
      }
      if (json.configured === false) {
        toast.info(json.message ?? "AI receipt scanning is not configured yet.");
        return;
      }
      if (json.data) {
        if (json.data.amount !== null) setAmount(String(json.data.amount));
        if (json.data.merchant_name) setMerchantName(json.data.merchant_name);
        if (json.data.description) setDescription(json.data.description);
        if (json.data.category) setCategory(json.data.category);
        toast.success("Receipt scanned — review details and save");
      }
    } catch {
      toast.error("Network error while scanning receipt.");
    } finally {
      setScanningReceipt(false);
    }
  }
  const [pendingQueue, setPendingQueue] = useState<PendingExpenseDraft[]>([]);
  const [syncing, setSyncing] = useState(false);

  const loadPending = useCallback(async () => {
    try {
      const items = await getPendingExpenses();
      setPendingQueue(items.filter((i) => i.householdId === householdId));
    } catch {
      // IndexedDB unavailable in private contexts
    }
  }, [householdId]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  async function handleSyncPending() {
    if (!navigator.onLine) {
      toast.error("Still offline — reconnect to synchronize pending expenses.");
      return;
    }
    setSyncing(true);
    try {
      const engine = new FinancialEngine(createClient());
      let synced = 0;
      for (const draft of pendingQueue) {
        await engine.recordExpense({
          householdId: draft.householdId,
          envelopeId: draft.envelopeId,
          amount: draft.amount,
          currency: draft.currency,
          description: draft.description,
          missionId: draft.missionId ?? null,
          sourceLedgerAccountId: draft.sourceLedgerAccountId ?? null,
          merchantName: draft.merchantName ?? null,
          category: draft.category ?? null,
          paymentMethod: draft.paymentMethod ?? "cash",
          idempotencyKey: draft.idempotencyKey,
        });
        await deletePendingExpense(draft.idempotencyKey);
        synced += 1;
      }
      toast.success(`Synchronized ${synced} pending expense(s)`);
      await loadPending();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  const selectedEnv =
    envelopeId && envelopeId !== "__none__"
      ? envelopes.find((e) => e.id === envelopeId)
      : undefined;
  const selectedMission = openMissions.find((m) => m.id === missionId);
  const selectedAccount = accounts.find((a) => a.ledger_account_id === sourceAccountId);

  const effectiveCurrency =
    sourceMode === "split"
      ? splitCurrency
      : sourceMode === "mission"
        ? selectedMission?.currency ?? baseCurrency
        : sourceMode === "account"
          ? selectedAccount?.currency ?? baseCurrency
          : sourceMode === "foreign"
            ? foreignCurrency
            : selectedEnv?.currency ?? baseCurrency;

  const splitTotal = splitLines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);

  const allTags = useMemo(
    () => Array.from(new Set(expenses.flatMap((e) => e.tags ?? []))).sort(),
    [expenses]
  );

  const parseTags = (raw: string): string[] =>
    Array.from(
      new Set(
        raw
          .split(/[,\s]+/)
          .map((t) => t.trim().toLowerCase().replace(/^#+/, ""))
          .filter(Boolean)
      )
    );

  const amountPreview = formatBaseEquivalent(
    amount || 0,
    effectiveCurrency,
    baseCurrency,
    liveRatesToBase[effectiveCurrency.toUpperCase()] ?? null
  );

  const isWrongEnvelope =
    sourceMode === "mission" &&
    selectedMission &&
    envelopeId &&
    envelopeId !== "__none__" &&
    envelopeId !== selectedMission.source_envelope_id;

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      if (filterEnv === "__none__" && e.envelope_id !== null) return false;
      if (filterEnv !== "all" && filterEnv !== "__none__" && e.envelope_id !== filterEnv) return false;
      if (filterTag && !(e.tags ?? []).includes(filterTag)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${e.description} ${e.merchant_name ?? ""} ${e.envelope_name ?? ""} ${e.source_account_name ?? ""} ${(e.tags ?? []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, filterEnv, filterTag, search]);

  const activeTagTotalBase = useMemo(() => {
    if (!filterTag) return 0;
    return filteredExpenses.reduce((s, e) => {
      const rate = e.currency.toUpperCase() === baseCurrency.toUpperCase()
        ? 1
        : liveRatesToBase[e.currency.toUpperCase()] ?? 0;
      return s + Number(e.amount) * rate;
    }, 0);
  }, [filterTag, filteredExpenses, baseCurrency, liveRatesToBase]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const normalizedEnvelopeId =
        sourceMode === "foreign" || !envelopeId || envelopeId === "__none__"
          ? null
          : envelopeId;

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await queuePendingExpense({
          idempotencyKey: generateIdempotencyKey("offexp"),
          householdId,
          envelopeId: normalizedEnvelopeId,
          amount: Number(amount),
          currency: effectiveCurrency,
          description,
          missionId: sourceMode === "mission" ? missionId : null,
          sourceLedgerAccountId: sourceMode === "account" ? sourceAccountId : null,
          merchantName: merchantName || null,
          category: category || null,
          paymentMethod,
          createdAt: new Date().toISOString(),
        });
        toast.warning("Offline: Expense queued as Pending Sync (not completed until confirmed by server).");
        setOpen(false);
        setAmount("");
        setDescription("");
        await loadPending();
        return;
      }

      const supabase = createClient();
      let receiptPath: string | null = null;

      let uploadedMeta: { fileName: string; mimeType: string; sizeBytes: number } | null = null;
      if (receiptFile) {
        const fd = new FormData();
        fd.append("householdId", householdId);
        fd.append("file", receiptFile);
        const upRes = await fetch("/api/receipts/upload", { method: "POST", body: fd });
        const upBody = (await upRes.json()) as {
          storagePath?: string;
          fileName?: string;
          mimeType?: string;
          sizeBytes?: number;
          error?: string;
        };
        if (!upRes.ok || !upBody.storagePath) {
          toast.warning(`Expense will save without receipt (${upBody.error ?? "upload failed"})`);
        } else {
          receiptPath = upBody.storagePath;
          uploadedMeta = {
            fileName: upBody.fileName ?? receiptFile.name,
            mimeType: upBody.mimeType ?? receiptFile.type,
            sizeBytes: upBody.sizeBytes ?? receiptFile.size,
          };
        }
      }

      const parsedTags = parseTags(tagsInput);
      const engine = new FinancialEngine(supabase);

      if (sourceMode === "split") {
        const validSplits = splitLines
          .filter((l) => l.targetId && Number(l.amount) > 0)
          .map((l) => ({
            envelope_id: l.targetType === "envelope" ? l.targetId : null,
            source_ledger_account_id: l.targetType === "account" ? l.targetId : null,
            amount: Number(l.amount),
            notes: l.notes.trim() || null,
          }));
        if (validSplits.length < 2) {
          toast.error("Add at least 2 valid split lines with positive amounts.");
          setBusy(false);
          return;
        }
        const splitExpenseId = await engine.recordSplitExpense({
          householdId,
          currency: splitCurrency,
          description: description.trim() || "Split expense",
          splits: validSplits,
          merchantName: merchantName || null,
          paymentMethod,
          receiptPath,
          tags: parsedTags,
          icon: expIcon !== "receipt" ? expIcon : null,
          feeAmount: Number(feeAmount || 0),
        });
        if (receiptPath && uploadedMeta) {
          await supabase.from("attachments").insert({
            household_id: householdId,
            entity_type: "expense",
            entity_id: splitExpenseId,
            storage_path: receiptPath,
            file_name: uploadedMeta.fileName,
            mime_type: uploadedMeta.mimeType,
            size_bytes: uploadedMeta.sizeBytes,
            uploaded_by: userId,
          });
        }
        toast.success(`Split expense saved across ${validSplits.length} lines`);
        setOpen(false);
        setAmount("");
        setDescription("");
        setMerchantName("");
        setCategory("");
        setTagsInput("");
        setFeeAmount(requireBankCharges ? "" : "0");
        setReceiptFile(null);
        router.refresh();
        return;
      }

      if (sourceMode === "account" && requireBankCharges && feeAmount.trim() === "") {
        toast.error("Enter bank charges (use 0 if no fee applies).");
        setBusy(false);
        return;
      }
      const expenseId = await engine.recordExpense({
        householdId,
        envelopeId: normalizedEnvelopeId,
        amount: Number(amount),
        currency: effectiveCurrency,
        description,
        missionId: sourceMode === "mission" ? missionId : null,
        sourceLedgerAccountId: sourceMode === "account" ? sourceAccountId : null,
        merchantName: merchantName || null,
        category: category || null,
        paymentMethod,
        receiptPath,
        feeAmount:
          sourceMode === "account"
            ? feeAmount.trim() === ""
              ? requireBankCharges
                ? null
                : 0
              : Number(feeAmount)
            : 0,
      });

      const patch: Record<string, unknown> = {};
      if (expIcon && expIcon !== "receipt") patch.icon = expIcon;
      if (parsedTags.length > 0) patch.tags = parsedTags;
      if (Object.keys(patch).length > 0) {
        await supabase.from("expenses").update(patch).eq("id", expenseId);
      }
      if (parsedTags.length > 0) {
        const { data: expRow } = await supabase
          .from("expenses")
          .select("transaction_id")
          .eq("id", expenseId)
          .maybeSingle();
        if (expRow?.transaction_id) {
          await supabase.from("transaction_tags").insert(
            parsedTags.map((tag) => ({
              household_id: householdId,
              transaction_id: expRow.transaction_id,
              tag,
              created_by: userId,
            }))
          );
        }
      }

      if (receiptPath && uploadedMeta) {
        await supabase.from("attachments").insert({
          household_id: householdId,
          entity_type: "expense",
          entity_id: expenseId,
          storage_path: receiptPath,
          file_name: uploadedMeta.fileName,
          mime_type: uploadedMeta.mimeType,
          size_bytes: uploadedMeta.sizeBytes,
          uploaded_by: userId,
        });
      }

      toast.success(
        isWrongEnvelope
          ? "Expense recorded & reimbursement obligation created automatically"
          : "Expense recorded to ledger"
      );
      setOpen(false);
      setAmount("");
      setDescription("");
      setMerchantName("");
      setCategory("");
      setTagsInput("");
      setFeeAmount(requireBankCharges ? "" : "0");
      setReceiptFile(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record expense");
    } finally {
      setBusy(false);
    }
  }

  function openEditSelectedExpense() {
    if (!selectedStmtExp) return;
    setEditDesc(selectedStmtExp.description);
    setEditMerchant(selectedStmtExp.merchant_name ?? "");
    setEditCategory(selectedStmtExp.category ?? "");
    setEditTags((selectedStmtExp.tags ?? []).join(", "));
    setEditMethod(selectedStmtExp.payment_method);
    setEditOpen(true);
  }

  async function handleSaveExpenseEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStmtExp) return;
    setBusy(true);
    try {
      const nextTags = parseTags(editTags);
      const supabase = createClient();
      const { error } = await supabase
        .from("expenses")
        .update({
          description: editDesc.trim(),
          merchant_name: editMerchant.trim() || null,
          category: editCategory.trim() || null,
          tags: nextTags,
          payment_method: editMethod,
        })
        .eq("id", selectedStmtExp.id);
      if (error) throw new Error(error.message);
      if (selectedStmtExp.transaction_id) {
        await supabase
          .from("transaction_tags")
          .delete()
          .eq("transaction_id", selectedStmtExp.transaction_id);
        if (nextTags.length > 0) {
          await supabase.from("transaction_tags").insert(
            nextTags.map((tag) => ({
              household_id: householdId,
              transaction_id: selectedStmtExp.transaction_id!,
              tag,
              created_by: userId,
            }))
          );
        }
      }
      toast.success("Expense details updated");
      setEditOpen(false);
      setStmtRefreshKey((k) => k + 1);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update expense");
    } finally {
      setBusy(false);
    }
  }

  async function handleReverseSelectedExpense() {
    if (!selectedStmtExp) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.deleteOrReverseExpense(householdId, selectedStmtExp.id);
      toast.success("Expense reversed on the ledger (balances restored)");
      setStmtExpId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reverse expense");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Expenses &amp; Receipts</h1>
          <p className="text-sm text-muted-foreground">
            Record real household purchases directly from envelopes, bank accounts, or active spending missions.
          </p>
        </div>

        {canRecordExpense ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                Record Expense
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-primary" />
                  Fast Expense Entry
                </DialogTitle>
                <DialogDescription>
                  Actual spending is logged separately from cash withdrawals.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Funding Source</Label>
                  <Select
                    value={sourceMode}
                    onValueChange={(v) => {
                      const next = v as "envelope" | "mission" | "account" | "foreign" | "split";
                      setSourceMode(next);
                      if (next === "account") {
                        setEnvelopeId("__none__");
                      } else if (next === "envelope" && (!envelopeId || envelopeId === "__none__")) {
                        setEnvelopeId(envelopes[0]?.id ?? "");
                      }
                    }}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="envelope" disabled={envelopes.length === 0}>
                        Direct from Envelope
                      </SelectItem>
                      <SelectItem value="split" disabled={envelopes.length + accounts.length < 2}>
                        Split Across Multiple Envelopes / Accounts
                      </SelectItem>
                      <SelectItem value="mission" disabled={openMissions.length === 0}>
                        From Active Spending Mission ({openMissions.length})
                      </SelectItem>
                      <SelectItem value="account" disabled={accounts.length === 0}>
                        Direct from Bank / Cash Account
                      </SelectItem>
                      <SelectItem value="foreign">
                        Direct / Declared Foreign Currency
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {sourceMode === "foreign" ? (
                  <div className="space-y-1.5">
                    <Label>Declared Currency</Label>
                    <Select value={foreignCurrency} onValueChange={setForeignCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(declaredCurrencies ?? [baseCurrency]).map((c) => (
                          <SelectItem key={c} value={c}>
                            {c} — {CURRENCIES[c]?.name ?? c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      Posts in {foreignCurrency}; creates a Cash ({foreignCurrency}) account automatically if needed.
                    </p>
                  </div>
                ) : null}

                {sourceMode === "mission" ? (
                  <div className="space-y-1.5">
                    <Label>Spending Mission (cash used)</Label>
                    <Select value={missionId} onValueChange={setMissionId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {openMissions.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.purpose} — {m.source_envelope_name} ({formatMoney(m.remaining, m.currency)} left)
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {sourceMode === "account" ? (
                  <div className="space-y-1.5">
                    <Label>Bank / Cash Account</Label>
                    <Select value={sourceAccountId} onValueChange={setSourceAccountId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                            {a.name} ({formatMoney(a.balance, a.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {sourceMode === "split" ? (
                  <div className="space-y-3 rounded-lg border border-border bg-secondary/25 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-semibold flex items-center gap-1.5">
                        <Split className="h-3.5 w-3.5 text-primary" />
                        Split Lines ({splitCurrency})
                      </Label>
                      <Select value={splitCurrency} onValueChange={setSplitCurrency}>
                        <SelectTrigger className="w-24 h-7 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(declaredCurrencies ?? [baseCurrency]).map((c) => (
                            <SelectItem key={c} value={c}>{c}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {splitLines.map((line, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <Select
                          value={line.targetType}
                          onValueChange={(v) => {
                            const t = v as "envelope" | "account";
                            const defaultId =
                              t === "envelope"
                                ? envelopes.find((e) => e.currency === splitCurrency)?.id ?? ""
                                : accounts.find((a) => a.currency === splitCurrency)?.ledger_account_id ?? "";
                            setSplitLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, targetType: t, targetId: defaultId } : row))
                            );
                          }}
                        >
                          <SelectTrigger className="col-span-3 h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="envelope">Env</SelectItem>
                            <SelectItem value="account">Acct</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select
                          value={line.targetId}
                          onValueChange={(v) =>
                            setSplitLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, targetId: v } : row))
                            )
                          }
                        >
                          <SelectTrigger className="col-span-5 h-8 text-xs"><SelectValue placeholder="Choose" /></SelectTrigger>
                          <SelectContent>
                            {(line.targetType === "envelope"
                              ? envelopes.filter((e) => e.currency === splitCurrency)
                              : accounts.filter((a) => a.currency === splitCurrency)
                            ).map((item) => {
                              const val =
                                "id" in item ? item.id : item.ledger_account_id;
                              return (
                                <SelectItem key={val} value={val}>
                                  {item.name}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                        <Input
                          type="number"
                          step="any"
                          min="0.01"
                          placeholder="Amt"
                          className="col-span-3 h-8 text-xs tabular-nums"
                          value={line.amount}
                          onChange={(e) =>
                            setSplitLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row))
                            )
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="col-span-1 h-8 w-8 text-destructive"
                          disabled={splitLines.length <= 2}
                          onClick={() =>
                            setSplitLines((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-1 border-t border-border text-xs">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          setSplitLines((prev) => [
                            ...prev,
                            { targetType: envelopes.length > 0 ? "envelope" : "account", targetId: envelopes[0]?.id ?? accounts[0]?.ledger_account_id ?? "", amount: "", notes: "" },
                          ])
                        }
                      >
                        <Plus className="h-3 w-3" /> Add Line
                      </Button>
                      <span className="font-bold tabular-nums">
                        Total: {formatMoney(splitTotal, splitCurrency)}
                      </span>
                    </div>
                  </div>
                ) : null}

                {sourceMode !== "foreign" && sourceMode !== "split" ? (
                  <div className="space-y-1.5">
                    <Label>
                      {sourceMode === "account"
                        ? "Envelope Tag (Optional)"
                        : "Expense Envelope (Category)"}
                    </Label>
                    <Select value={envelopeId} onValueChange={setEnvelopeId}>
                      <SelectTrigger><SelectValue placeholder="Choose envelope" /></SelectTrigger>
                      <SelectContent>
                        {sourceMode === "account" ? (
                          <SelectItem value="__none__">
                            No Envelope (Direct Account Expense)
                          </SelectItem>
                        ) : null}
                        {(sourceMode === "account" && selectedAccount
                          ? envelopes.filter((e) => e.currency === selectedAccount.currency)
                          : envelopes
                        ).map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name} ({formatMoney(e.balance, e.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                {isWrongEnvelope ? (
                  <Alert variant="warning">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertTitle>Wrong-envelope spending detected</AlertTitle>
                    <AlertDescription>
                      This purchase uses cash from <strong>{selectedMission.source_envelope_name}</strong> but is tagged to{" "}
                      <strong>{selectedEnv?.name}</strong>. The system will deduct{" "}
                      <strong>{selectedEnv?.name}</strong> and automatically open a reimbursement obligation back to{" "}
                      <strong>{selectedMission.source_envelope_name}</strong>.
                    </AlertDescription>
                  </Alert>
                ) : null}

                <div className="grid grid-cols-2 gap-3">
                  {sourceMode !== "split" ? (
                    <div className="space-y-1.5">
                      <Label>Amount ({effectiveCurrency})</Label>
                      <Input type="number" step="any" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                      {amountPreview && Number(amount) > 0 ? (
                        <p className="font-handwriting text-[11px] text-muted-foreground tabular-nums">
                          ≈ {amountPreview.convertedLabel} ({amountPreview.rateLabel})
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label>Bank Charges (opt.)</Label>
                      <Input type="number" step="any" min="0" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} placeholder="0" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label>Payment method</Label>
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="mobile_money">Mobile Money</SelectItem>
                        <SelectItem value="card">Debit / Bank Card</SelectItem>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {sourceMode === "account" ? (
                  <div className="space-y-1.5">
                    <Label>
                      Bank Charges ({effectiveCurrency})
                      {requireBankCharges ? <span className="text-destructive ml-1">*</span> : null}
                    </Label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      required={requireBankCharges}
                      placeholder={requireBankCharges ? "Required (0 if no fee applies)" : "0"}
                      value={feeAmount}
                      onChange={(e) => setFeeAmount(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label>Description</Label>
                  <Input required placeholder="Fresh vegetables & milk" value={description} onChange={(e) => setDescription(e.target.value)} />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Merchant (optional)</Label>
                    <Input
                      list="household-merchants"
                      placeholder="Shoppers Plaza"
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                    />
                    <datalist id="household-merchants">
                      {merchants.map((m) => <option key={m} value={m} />)}
                    </datalist>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Category tag (optional)</Label>
                    <Input placeholder="Food" value={category} onChange={(e) => setCategory(e.target.value)} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="flex items-center gap-1.5">
                      <EnvelopeIcon name={expIcon} className="h-3.5 w-3.5 text-primary" />
                      Icon (optional)
                    </Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => setShowIconPicker((v) => !v)}
                    >
                      {showIconPicker ? "Hide icons" : "Choose icon"}
                    </Button>
                  </div>
                  {showIconPicker ? (
                    <IconPicker value={expIcon} onChange={setExpIcon} defaultCategory="food" />
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-muted-foreground" />
                    Tags (optional, comma separated)
                  </Label>
                  <Input
                    placeholder="e.g. zanzibar-trip, eid-2026, work-reimbursable"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label>Receipt attachment (optional)</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      disabled={!receiptFile || scanningReceipt || !receiptFile.type.startsWith("image/")}
                      onClick={() => void handleScanReceipt()}
                    >
                      {scanningReceipt ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                      )}
                      Scan Receipt (AI)
                    </Button>
                  </div>
                  <Input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                  />
                </div>

                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Expense
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      {/* Offline Pending Sync Queue */}
      {pendingQueue.length > 0 ? (
        <Alert variant="warning">
          <CloudOff className="h-4 w-4" />
          <AlertTitle>{pendingQueue.length} expense(s) Pending Sync (Not Completed)</AlertTitle>
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mt-1">
            <span>These drafts are stored locally with unique idempotency keys until accepted by PostgreSQL.</span>
            <Button size="sm" variant="outline" disabled={syncing} onClick={handleSyncPending}>
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Sync Now
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
          <Input
            placeholder="Search description, merchant, or envelope..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={filterEnv} onValueChange={setFilterEnv}>
          <SelectTrigger className="w-full sm:w-56">
            <SelectValue placeholder="All envelopes" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All envelopes</SelectItem>
            <SelectItem value="__none__">No Envelope (Direct Account)</SelectItem>
            {envelopes.map((e) => (
              <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Tag Filter Chips & Total Banner */}
      {allTags.length > 0 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground flex items-center gap-1 mr-1">
              <Tag className="h-3 w-3" /> Tags:
            </span>
            <button
              type="button"
              onClick={() => setFilterTag(null)}
              className={`rounded-full px-2.5 py-0.5 text-xs border cursor-pointer transition-colors ${
                filterTag === null
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:bg-secondary"
              }`}
            >
              All
            </button>
            {allTags.map((tg) => (
              <button
                key={tg}
                type="button"
                onClick={() => setFilterTag(filterTag === tg ? null : tg)}
                className={`rounded-full px-2.5 py-0.5 text-xs border cursor-pointer transition-colors ${
                  filterTag === tg
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:bg-secondary"
                }`}
              >
                #{tg}
              </button>
            ))}
          </div>
          {filterTag ? (
            <div className="rounded-lg border border-primary/25 bg-accent/40 px-3 py-2 text-xs flex items-center justify-between">
              <span>
                Showing <strong>{filteredExpenses.length}</strong> expense(s) tagged <strong>#{filterTag}</strong>
              </span>
              <span className="font-bold tabular-nums">
                Total: {formatMoney(activeTagTotalBase, baseCurrency)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Expenses Table */}
      <Card>
        <CardHeader>
          <CardTitle>Recorded Expenses ({filteredExpenses.length})</CardTitle>
          <CardDescription>Click any row to view details, who paid, bank charges, edit, or reverse.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Paid By</TableHead>
                <TableHead>Source / Envelope</TableHead>
                <TableHead>Flags</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredExpenses.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    No expenses recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                filteredExpenses.map((e) => (
                  <TableRow
                    key={e.id}
                    onClick={() => setStmtExpId(e.id)}
                    className="cursor-pointer hover:bg-secondary/60 transition-colors"
                  >
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {formatDateTime(e.occurred_at)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                          <EnvelopeIcon name={e.icon || "receipt"} className="h-3.5 w-3.5" />
                        </span>
                        <div>
                          <p className="font-medium">{e.description}</p>
                          {e.merchant_name ? (
                            <p className="text-[11px] text-muted-foreground">{e.merchant_name}</p>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {(e.purchased_by && memberNames[e.purchased_by]) || "Member"}
                    </TableCell>
                    <TableCell>
                      {e.envelope_name ? (
                        e.envelope_name
                      ) : e.source_account_name ? (
                        <Badge variant="outline" className="font-normal">
                          Direct · {e.source_account_name}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="font-normal">
                          Direct Account
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {e.is_split ? (
                          <Badge variant="info" className="gap-1">
                            <Split className="h-3 w-3" /> Split{e.split_count ? ` (${e.split_count})` : ""}
                          </Badge>
                        ) : null}
                        {e.is_wrong_envelope ? <Badge variant="warning">Reimbursed</Badge> : null}
                        {e.mission_id ? <Badge variant="info">Mission</Badge> : null}
                        {(e.tags ?? []).map((tg) => (
                          <Badge key={tg} variant="secondary" className="text-[10px]">
                            #{tg}
                          </Badge>
                        ))}
                        {Number(e.fee_amount ?? 0) > 0 ? (
                          <Badge variant="outline">Fee {formatMoney(e.fee_amount, e.currency)}</Badge>
                        ) : null}
                        {e.receipt_path ? (
                          <Badge variant="outline" className="gap-1">
                            <Paperclip className="h-3 w-3" /> Receipt
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <ForeignAmount
                        amount={e.amount}
                        currency={e.currency}
                        baseCurrency={baseCurrency}
                        ratesToBase={liveRatesToBase}
                        align="right"
                        amountClassName="font-semibold"
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <EntityStatementDialog
        open={Boolean(stmtExpId)}
        onOpenChange={(o) => {
          if (!o) setStmtExpId(null);
        }}
        householdId={householdId}
        kind="expense"
        entityId={stmtExpId}
        refreshKey={stmtRefreshKey}
        canEdit={canModifySelectedExp}
        canDelete={canModifySelectedExp}
        editLabel="Edit Expense"
        deleteLabel="Reverse Expense"
        onEdit={openEditSelectedExpense}
        onDelete={handleReverseSelectedExpense}
        deleteBusy={busy}
      />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Expense Details</DialogTitle>
            <DialogDescription>
              Amounts remain ledger-immutable; to change an amount, reverse this expense and re-record.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveExpenseEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input required value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Merchant</Label>
                <Input value={editMerchant} onChange={(e) => setEditMerchant(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Input value={editCategory} onChange={(e) => setEditCategory(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Tags (comma separated)</Label>
              <Input
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                placeholder="zanzibar-trip, eid-2026"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Payment method</Label>
              <Select value={editMethod} onValueChange={setEditMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="mobile_money">Mobile Money</SelectItem>
                  <SelectItem value="card">Debit / Bank Card</SelectItem>
                  <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                </SelectContent>
              </Select>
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
