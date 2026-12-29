"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Loader2, Plus, ShoppingCart, Trash2, X } from "lucide-react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { formatMoney } from "@/lib/finance/money";

export interface PlannedPurchaseItem {
  id: string;
  name: string;
  estimated_amount: string;
  currency: string;
  envelope_id: string | null;
  envelope_name: string | null;
  priority: "essential" | "important" | "optional";
  status: "proposed" | "approved" | "purchased" | "declined";
  url: string | null;
  notes: string | null;
}

export function PlannedPurchasesPanel({
  householdId,
  userId,
  baseCurrency,
  envelopes,
  items,
}: {
  householdId: string;
  userId: string;
  baseCurrency: string;
  envelopes: Array<{ id: string; name: string; currency: string }>;
  items: PlannedPurchaseItem[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [envId, setEnvId] = useState(envelopes[0]?.id ?? "__none__");
  const [priority, setPriority] = useState<"essential" | "important" | "optional">("important");
  const [notes, setNotes] = useState("");

  async function handlePropose(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amount);
    if (!name.trim() || !Number.isFinite(num) || num <= 0) {
      toast.error("Enter a valid item name and amount.");
      return;
    }
    setBusy(true);
    try {
      const selectedEnv = envelopes.find((x) => x.id === envId);
      const { error } = await createClient().from("planned_purchases").insert({
        household_id: householdId,
        proposed_by: userId,
        name: name.trim(),
        estimated_amount: num,
        currency: selectedEnv?.currency ?? baseCurrency,
        envelope_id: envId !== "__none__" ? envId : null,
        priority,
        notes: notes.trim() || null,
      });
      if (error) throw new Error(error.message);
      toast.success("Added to household planned purchases");
      setOpen(false);
      setName("");
      setAmount("");
      setNotes("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save item");
    } finally {
      setBusy(false);
    }
  }

  async function handleStatus(id: string, status: "approved" | "declined") {
    const { error } = await createClient()
      .from("planned_purchases")
      .update({
        status,
        ...(status === "approved" ? { approved_by: userId } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(status === "approved" ? "Purchase approved by household!" : "Marked declined");
    router.refresh();
  }

  async function handleMarkPurchased(item: PlannedPurchaseItem) {
    setBusy(true);
    try {
      const supabase = createClient();
      const expenseId = await new FinancialEngine(supabase).recordExpense({
        householdId,
        envelopeId: item.envelope_id,
        amount: Number(item.estimated_amount),
        currency: item.currency,
        description: `Planned purchase: ${item.name}`,
        category: "Planned Purchase",
      });
      await supabase
        .from("planned_purchases")
        .update({
          status: "purchased",
          purchased_expense_id: expenseId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);
      toast.success("Purchased & logged to the ledger!");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record purchase");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    const { error } = await createClient().from("planned_purchases").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Removed from wishlist");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-primary" />
            Shared Planned Purchases &amp; Wishlist
          </CardTitle>
          <CardDescription>
            Agree on big household purchases before spending from an envelope.
          </CardDescription>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline">
              <Plus className="h-3.5 w-3.5" /> Propose Item
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Propose Planned Purchase</DialogTitle>
              <DialogDescription>Add an item so your household can approve and track it.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handlePropose} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Item Name</Label>
                <Input required placeholder="e.g. New Fridge" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Estimated Cost</Label>
                  <Input type="number" step="any" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Priority</Label>
                  <Select value={priority} onValueChange={(v) => setPriority(v as "essential" | "important" | "optional")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="essential">Essential</SelectItem>
                      <SelectItem value="important">Important</SelectItem>
                      <SelectItem value="optional">Optional</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Linked Envelope</Label>
                <Select value={envId} onValueChange={setEnvId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None (Direct Account)</SelectItem>
                    {envelopes.map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.name} ({e.currency})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Notes (optional)</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Model / store link" />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Save Proposal
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">
            No planned purchases yet. Propose a furniture upgrade, appliance, or major buy here.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {items.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium">{item.name}</span>
                    <Badge
                      variant={
                        item.status === "purchased"
                          ? "success"
                          : item.status === "approved"
                            ? "info"
                            : item.status === "declined"
                              ? "destructive"
                              : "secondary"
                      }
                      className="text-[10px] capitalize"
                    >
                      {item.status}
                    </Badge>
                    <Badge variant="outline" className="text-[10px] capitalize">{item.priority}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.envelope_name ? `From ${item.envelope_name}` : "Direct account"}
                    {item.notes ? ` · ${item.notes}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-semibold tabular-nums">
                    {formatMoney(item.estimated_amount, item.currency)}
                  </span>
                  {item.status === "proposed" ? (
                    <>
                      <Button size="icon" variant="outline" className="h-7 w-7 text-success" onClick={() => void handleStatus(item.id, "approved")} title="Approve">
                        <Check className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="outline" className="h-7 w-7 text-destructive" onClick={() => void handleStatus(item.id, "declined")} title="Decline">
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : null}
                  {item.status === "approved" ? (
                    <Button size="sm" className="h-7 text-xs" disabled={busy} onClick={() => void handleMarkPurchased(item)}>
                      Buy &amp; Log
                    </Button>
                  ) : null}
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => void handleDelete(item.id)} title="Remove">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
