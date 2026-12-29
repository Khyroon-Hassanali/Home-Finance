"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CreditCard,
  FileUp,
  Loader2,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { formatMoney } from "@/lib/finance/money";
import {
  parseBankStatementCsv,
  parseMobileMoneyOrBankSms,
  type ParsedImportTx,
} from "@/lib/finance/import-parser";
import {
  applyCategorizationRules,
  type CategorizationRuleItem,
} from "@/lib/finance/rules";

interface ExpensesToolsProps {
  householdId: string;
  userId: string;
  baseCurrency: string;
  canRecordExpense: boolean;
  envelopes: Array<{ id: string; name: string; currency: string; balance: string }>;
  accounts: Array<{
    id?: string;
    ledger_account_id: string;
    name: string;
    account_type?: string;
    currency: string;
    balance: string;
  }>;
  rules: CategorizationRuleItem[];
}

export function ExpensesTools({
  householdId,
  userId,
  baseCurrency,
  canRecordExpense,
  envelopes,
  accounts,
  rules,
}: ExpensesToolsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Importer state
  const [importOpen, setImportOpen] = useState(false);
  const [smsText, setSmsText] = useState("");
  const [parsed, setParsed] = useState<ParsedImportTx[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [defaultAccountLedgerId, setDefaultAccountLedgerId] = useState(
    accounts[0]?.ledger_account_id ?? ""
  );

  // Rules manager state
  const [rulesOpen, setRulesOpen] = useState(false);
  const [ruleField, setRuleField] = useState<"any" | "merchant" | "description">("any");
  const [rulePattern, setRulePattern] = useState("");
  const [ruleEnvId, setRuleEnvId] = useState(envelopes[0]?.id ?? "__none__");
  const [ruleCategory, setRuleCategory] = useState("");
  const [ruleTags, setRuleTags] = useState("");

  // Credit Card Reserve spend state
  const creditCards = accounts.filter((a) => a.account_type === "credit_card" && a.id);
  const [ccOpen, setCcOpen] = useState(false);
  const [ccId, setCcId] = useState(creditCards[0]?.id ?? "");
  const [ccSpendEnv, setCcSpendEnv] = useState(envelopes[0]?.id ?? "");
  const [ccReserveEnv, setCcReserveEnv] = useState(envelopes[1]?.id ?? envelopes[0]?.id ?? "");
  const [ccAmount, setCcAmount] = useState("");
  const [ccDesc, setCcDesc] = useState("");
  const [ccMerchant, setCcMerchant] = useState("");

  function handleParseSms() {
    const items = parseMobileMoneyOrBankSms(smsText, baseCurrency);
    if (items.length === 0) {
      toast.error("Could not find any valid amount/currency in the pasted SMS.");
      return;
    }
    setParsed(items);
    setSelectedIds(Object.fromEntries(items.map((i) => [i.id, true])));
    toast.success(`Parsed ${items.length} transaction(s)`);
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const items = parseBankStatementCsv(text, baseCurrency);
    if (items.length === 0) {
      toast.error("No valid rows found in CSV file.");
      return;
    }
    setParsed(items);
    setSelectedIds(Object.fromEntries(items.map((i) => [i.id, true])));
    toast.success(`Parsed ${items.length} CSV row(s)`);
  }

  async function handleImportSelected() {
    const chosen = parsed.filter((p) => selectedIds[p.id]);
    if (chosen.length === 0) {
      toast.error("Select at least one row to import.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      let imported = 0;

      for (const tx of chosen) {
        const matched = applyCategorizationRules(rules, {
          merchant: tx.merchant,
          description: tx.description,
        });
        const idempKey = tx.reference
          ? `imp_${tx.reference}`
          : `imp_${tx.date}_${tx.amount}_${tx.merchant.slice(0, 12).replace(/\W/g, "")}`;

        if (tx.direction === "expense") {
          const expId = await engine.recordExpense({
            householdId,
            envelopeId: matched?.envelope_id ?? null,
            sourceLedgerAccountId: matched?.envelope_id ? null : defaultAccountLedgerId || null,
            amount: tx.amount,
            currency: tx.currency,
            description: tx.description,
            merchantName: tx.merchant,
            category: matched?.category ?? null,
            paymentMethod: "mobile_money",
            occurredAt: new Date(`${tx.date}T12:00:00Z`).toISOString(),
            feeAmount: tx.fee,
            idempotencyKey: idempKey,
          });
          if (matched && (matched.icon || matched.tags.length > 0)) {
            await supabase
              .from("expenses")
              .update({
                ...(matched.icon ? { icon: matched.icon } : {}),
                ...(matched.tags.length > 0 ? { tags: matched.tags } : {}),
              })
              .eq("id", expId);
          }
          imported += 1;
        } else {
          const targetAcc = accounts.find(
            (a) => a.currency === tx.currency && a.id
          );
          if (targetAcc?.id) {
            await engine.recordIncome({
              householdId,
              destinationAccountId: targetAcc.id,
              amount: tx.amount,
              currency: tx.currency,
              description: tx.description,
              occurredAt: new Date(`${tx.date}T12:00:00Z`).toISOString(),
              idempotencyKey: idempKey,
            });
            imported += 1;
          }
        }
      }

      toast.success(`Imported ${imported} transaction(s) (duplicates auto-skipped by reference)`);
      setImportOpen(false);
      setParsed([]);
      setSmsText("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    if (!rulePattern.trim()) return;
    setBusy(true);
    try {
      const tags = ruleTags
        .split(/[,\s]+/)
        .map((t) => t.trim().toLowerCase().replace(/^#+/, ""))
        .filter(Boolean);
      const { error } = await createClient().from("categorization_rules").insert({
        household_id: householdId,
        created_by: userId,
        match_field: ruleField,
        match_pattern: rulePattern.trim(),
        envelope_id: ruleEnvId !== "__none__" ? ruleEnvId : null,
        category: ruleCategory.trim() || null,
        tags,
        priority: 10,
      });
      if (error) throw new Error(error.message);
      toast.success("Rule saved");
      setRulePattern("");
      setRuleCategory("");
      setRuleTags("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save rule");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteRule(id: string) {
    const { error } = await createClient().from("categorization_rules").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Rule removed");
    router.refresh();
  }

  async function handleCcSpend(e: React.FormEvent) {
    e.preventDefault();
    if (!ccId || !ccSpendEnv || !ccReserveEnv) return;
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).recordCreditCardSpend({
        householdId,
        creditCardAccountId: ccId,
        spendingEnvelopeId: ccSpendEnv,
        reserveEnvelopeId: ccReserveEnv,
        amount: Number(ccAmount),
        description: ccDesc.trim(),
        merchantName: ccMerchant.trim() || null,
      });
      toast.success("Credit card purchase posted & cash reserved into payment envelope!");
      setCcOpen(false);
      setCcAmount("");
      setCcDesc("");
      setCcMerchant("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Credit card transaction failed");
    } finally {
      setBusy(false);
    }
  }

  if (!canRecordExpense) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {/* SMS / CSV Importer */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <MessageSquareText className="h-4 w-4" />
            Import SMS / CSV
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import Mobile Money SMS or Bank CSV</DialogTitle>
            <DialogDescription>
              Paste M-Pesa, Mixx by Yas, Airtel Money, CRDB, NMB, or DTB SMS alerts (or upload a CSV statement). Rules auto-match envelopes &amp; duplicates are blocked via reference code.
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="sms" className="space-y-4">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="sms">Paste SMS Alerts</TabsTrigger>
              <TabsTrigger value="csv">Upload CSV</TabsTrigger>
            </TabsList>

            <TabsContent value="sms" className="space-y-3">
              <Textarea
                rows={4}
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                placeholder="Example: RL4829KJF1 Confirmed. TZS 78,000 paid to SHOPPERS PLAZA on 29/12/2026. Transaction cost TZS 1,500."
              />
              <Button type="button" size="sm" onClick={handleParseSms}>
                <Sparkles className="h-3.5 w-3.5" />
                Parse SMS Text
              </Button>
            </TabsContent>

            <TabsContent value="csv" className="space-y-3">
              <div className="rounded-lg border border-dashed border-border p-4 text-center space-y-2">
                <FileUp className="h-6 w-6 mx-auto text-muted-foreground" />
                <Input type="file" accept=".csv,text/csv" onChange={(e) => void handleCsvUpload(e)} />
                <p className="text-[11px] text-muted-foreground">
                  Supports Date, Description/Merchant, Amount or Debit/Credit, Fee, Currency, and Reference columns.
                </p>
              </div>
            </TabsContent>
          </Tabs>

          {accounts.length > 0 ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Default account (when no rule matches an envelope)</Label>
              <Select value={defaultAccountLedgerId} onValueChange={setDefaultAccountLedgerId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                      {a.name} ({a.currency})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {parsed.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-border p-3 max-h-60 overflow-y-auto">
              <p className="text-xs font-semibold text-muted-foreground">
                Preview ({parsed.filter((p) => selectedIds[p.id]).length} selected)
              </p>
              {parsed.map((tx) => {
                const matched = applyCategorizationRules(rules, {
                  merchant: tx.merchant,
                  description: tx.description,
                });
                const envName = matched?.envelope_id
                  ? envelopes.find((e) => e.id === matched.envelope_id)?.name
                  : null;
                return (
                  <label
                    key={tx.id}
                    className="flex items-start gap-2.5 rounded-md border border-border bg-card p-2 text-xs cursor-pointer"
                  >
                    <Checkbox
                      checked={Boolean(selectedIds[tx.id])}
                      onCheckedChange={(v) =>
                        setSelectedIds((prev) => ({ ...prev, [tx.id]: v === true }))
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{tx.description}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {tx.date}
                        {tx.reference ? ` · Ref ${tx.reference}` : ""}
                        {tx.fee > 0 ? ` · Fee ${formatMoney(tx.fee, tx.currency)}` : ""}
                        {envName ? ` · Rule → ${envName}` : ""}
                      </p>
                    </div>
                    <Badge variant={tx.direction === "income" ? "success" : "secondary"} className="tabular-nums shrink-0">
                      {tx.direction === "income" ? "+" : "-"}
                      {formatMoney(tx.amount, tx.currency)}
                    </Badge>
                  </label>
                );
              })}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              disabled={busy || parsed.filter((p) => selectedIds[p.id]).length === 0}
              onClick={() => void handleImportSelected()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Import Selected
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Smart Categorization Rules */}
      <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Wand2 className="h-4 w-4" />
            Rules ({rules.length})
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Smart Categorization Rules</DialogTitle>
            <DialogDescription>
              Automatically assign envelopes, categories, and tags when importing SMS/CSV or matching merchants.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddRule} className="space-y-3 rounded-lg border border-border bg-secondary/25 p-3">
            <div className="grid grid-cols-3 gap-2">
              <Select value={ruleField} onValueChange={(v) => setRuleField(v as "any" | "merchant" | "description")}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any text</SelectItem>
                  <SelectItem value="merchant">Merchant</SelectItem>
                  <SelectItem value="description">Description</SelectItem>
                </SelectContent>
              </Select>
              <Input
                required
                className="col-span-2 h-8 text-xs"
                placeholder='Contains (e.g. "Shoppers" or "Luku")'
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select value={ruleEnvId} onValueChange={setRuleEnvId}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Envelope" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No Envelope</SelectItem>
                  {envelopes.map((e) => (
                    <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="h-8 text-xs"
                placeholder="Category (optional)"
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Input
                className="h-8 text-xs flex-1"
                placeholder="Tags (comma separated)"
                value={ruleTags}
                onChange={(e) => setRuleTags(e.target.value)}
              />
              <Button type="submit" size="sm" className="h-8" disabled={busy}>
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </div>
          </form>

          <div className="space-y-2">
            {rules.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">No rules created yet.</p>
            ) : (
              rules.map((r) => {
                const envName = r.envelope_id
                  ? envelopes.find((e) => e.id === r.envelope_id)?.name
                  : null;
                return (
                  <div key={r.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                    <div>
                      <p className="font-medium">
                        {r.match_field} contains &ldquo;{r.match_pattern}&rdquo;
                      </p>
                      <p className="text-muted-foreground">
                        → {envName ?? "Direct"}
                        {r.category ? ` · ${r.category}` : ""}
                        {r.tags.length > 0 ? ` · ${r.tags.map((t) => `#${t}`).join(" ")}` : ""}
                      </p>
                    </div>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => void handleDeleteRule(r.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Credit Card Reserve Spend (only shown if household has a Credit Card account) */}
      {creditCards.length > 0 ? (
        <Dialog open={ccOpen} onOpenChange={setCcOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <CreditCard className="h-4 w-4" />
              Card Reserve
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Credit Card Purchase (Reserve Cash)</DialogTitle>
              <DialogDescription>
                Deducts your spending envelope and moves the exact cash into your Credit Card Payment reserve envelope so the bill is always covered.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCcSpend} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Credit Card</Label>
                <Select value={ccId} onValueChange={setCcId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {creditCards.map((c) => (
                      <SelectItem key={c.id} value={c.id!}>{c.name} ({c.currency})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Spending Envelope</Label>
                  <Select value={ccSpendEnv} onValueChange={setCcSpendEnv}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {envelopes.map((e) => (
                        <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Reserve Envelope</Label>
                  <Select value={ccReserveEnv} onValueChange={setCcReserveEnv}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {envelopes.map((e) => (
                        <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Amount</Label>
                  <Input type="number" step="any" min="0.01" required value={ccAmount} onChange={(e) => setCcAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Merchant (optional)</Label>
                  <Input value={ccMerchant} onChange={(e) => setCcMerchant(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input required value={ccDesc} onChange={(e) => setCcDesc(e.target.value)} placeholder="e.g. Groceries on Visa" />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Post &amp; Reserve
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
