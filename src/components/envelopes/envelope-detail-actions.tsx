"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CalendarClock,
  CheckCircle2,
  HandCoins,
  Loader2,
  Pencil,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ENVELOPE_COLORS, IconPicker } from "./envelope-icons";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { formatMoney } from "@/lib/finance/money";
import type {
  EnvelopePriority,
  EnvelopeType,
  PaymentInterval,
  RolloverRule,
} from "@/lib/finance/types";
import { formatShortDate } from "@/lib/utils";

export interface ScheduleInfo {
  target_payment_amount: string;
  payment_interval: PaymentInterval;
  custom_interval_months: number | null;
  first_payment_date: string;
  next_payment_date: string;
  funding_start_date: string;
  monthly_contribution: string;
}

interface EnvelopeDetailActionsProps {
  householdId: string;
  currency: string;
  availableBalance: string;
  activePeriodId?: string | null;
  envelope: {
    id: string;
    name: string;
    description: string | null;
    icon: string;
    color: string;
    priority: EnvelopePriority;
    envelope_type: EnvelopeType;
    rollover_rule: RolloverRule;
    monthly_target: string;
    scheduled_funding_enabled: boolean;
  };
  schedule?: ScheduleInfo | null;
  canManage: boolean;
  canAllocateBudget?: boolean;
}

export function EnvelopeDetailActions({
  householdId,
  currency,
  availableBalance,
  activePeriodId = null,
  envelope,
  schedule,
  canManage,
  canAllocateBudget = false,
}: EnvelopeDetailActionsProps) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [openingOpen, setOpeningOpen] = useState(false);
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingNote, setOpeningNote] = useState("");
  const [openingDate, setOpeningDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnAmount, setReturnAmount] = useState(
    Number(availableBalance) > 0 ? String(Number(availableBalance)) : ""
  );
  const [returnReason, setReturnReason] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState(envelope.name);
  const [desc, setDesc] = useState(envelope.description ?? "");
  const [icon, setIcon] = useState(envelope.icon);
  const [color, setColor] = useState(envelope.color);
  const [priority, setPriority] = useState<EnvelopePriority>(envelope.priority);
  const [envType, setEnvType] = useState<EnvelopeType>(envelope.envelope_type);
  const [rollover, setRollover] = useState<RolloverRule>(envelope.rollover_rule);
  const [target, setTarget] = useState(String(envelope.monthly_target));

  // Schedule fields
  const [schedEnabled, setSchedEnabled] = useState(
    Boolean(envelope.scheduled_funding_enabled || schedule)
  );
  const [targetPayment, setTargetPayment] = useState(
    schedule?.target_payment_amount ?? String(envelope.monthly_target || "0")
  );
  const [interval, setInterval] = useState<PaymentInterval>(
    schedule?.payment_interval ?? "monthly"
  );
  const [customMonths, setCustomMonths] = useState(
    String(schedule?.custom_interval_months ?? "")
  );
  const [nextDueDate, setNextDueDate] = useState(
    schedule?.next_payment_date ?? new Date().toISOString().slice(0, 10)
  );
  const [firstPayDate, setFirstPayDate] = useState(
    schedule?.first_payment_date ?? new Date().toISOString().slice(0, 10)
  );
  const [fundingStartDate, setFundingStartDate] = useState(
    schedule?.funding_start_date ?? new Date().toISOString().slice(0, 10)
  );
  const [monthlyContrib, setMonthlyContrib] = useState(
    schedule?.monthly_contribution ?? String(envelope.monthly_target || "0")
  );
  const [clearOverdue, setClearOverdue] = useState(true);

  if (!canManage && !canAllocateBudget) return null;

  async function handleAddExistingCash(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(openingAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).recordEnvelopeOpeningBalance({
        householdId,
        envelopeId: envelope.id,
        amount: amt,
        description: openingNote.trim() || undefined,
        occurredAt: new Date(`${openingDate}T12:00:00Z`).toISOString(),
      });
      toast.success("Existing cash balance added to envelope");
      setOpeningOpen(false);
      setOpeningAmount("");
      setOpeningNote("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add existing cash");
    } finally {
      setBusy(false);
    }
  }

  async function handleReturnToPool(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(returnAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    if (amt > Number(availableBalance)) {
      toast.error("Amount exceeds this envelope's available balance.");
      return;
    }
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).returnEnvelopeToPool({
        householdId,
        envelopeId: envelope.id,
        amount: amt,
        budgetPeriodId: activePeriodId,
        reason: returnReason.trim() || undefined,
      });
      toast.success("Funds returned to Monthly Cash Pool");
      setReturnOpen(false);
      setReturnReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to return funds to pool");
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("envelopes")
        .update({
          name: name.trim(),
          description: desc.trim() || null,
          icon,
          color,
          priority,
          envelope_type: envType,
          rollover_rule: rollover,
          monthly_target: Number(target || 0),
          updated_at: new Date().toISOString(),
        })
        .eq("id", envelope.id);
      if (error) throw new Error(error.message);

      if (schedEnabled || envelope.scheduled_funding_enabled || schedule) {
        const { error: schedErr } = await supabase.rpc("rpc_update_envelope_schedule", {
          p_household_id: householdId,
          p_envelope_id: envelope.id,
          p_enabled: schedEnabled,
          p_target_payment_amount: schedEnabled ? Number(targetPayment || 0) : null,
          p_payment_interval: schedEnabled ? interval : null,
          p_custom_interval_months:
            schedEnabled && interval === "custom" ? Number(customMonths || 1) : null,
          p_first_payment_date: schedEnabled ? firstPayDate : null,
          p_next_payment_date: schedEnabled ? nextDueDate : null,
          p_funding_start_date: schedEnabled ? fundingStartDate : null,
          p_monthly_contribution: schedEnabled ? Number(monthlyContrib || 0) : null,
          p_clear_overdue_cycles: clearOverdue,
        });
        if (schedErr) throw new Error(schedErr.message);
      }

      toast.success("Envelope & schedule updated");
      setEditOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update envelope");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      const outcome = await new FinancialEngine(createClient()).deleteOrArchiveEnvelope(
        householdId,
        envelope.id
      );
      toast.success(
        outcome === "deleted" ? "Envelope deleted" : "Envelope archived (history preserved)"
      );
      router.push("/envelopes");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete envelope");
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canManage ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpeningOpen(true)}>
          <HandCoins className="h-3.5 w-3.5" />
          Add Existing Cash
        </Button>
      ) : null}

      {(canAllocateBudget || canManage) && Number(availableBalance) > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setReturnAmount(String(Number(availableBalance)));
            setReturnOpen(true);
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Return to Pool
        </Button>
      ) : null}

      {canManage ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil className="h-3.5 w-3.5" />
          Edit / Fix Schedule
        </Button>
      ) : null}

      {canManage ? (
        confirmDelete ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void handleDelete()}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Confirm Delete
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="text-destructive border-destructive/30 hover:bg-destructive/10"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete / Archive
          </Button>
        )
      ) : null}

      {/* Add Existing Cash Dialog */}
      <Dialog open={openingOpen} onOpenChange={setOpeningOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Existing Physical Cash</DialogTitle>
            <DialogDescription>
              Record money already held in <strong>{envelope.name}</strong> from before using Vellum. Does not deduct your bank accounts or Monthly Cash Pool.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddExistingCash} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Amount ({currency})</Label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={openingAmount}
                  onChange={(e) => setOpeningAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>As-of date</Label>
                <Input
                  type="date"
                  required
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Note (optional)</Label>
              <Input
                placeholder="e.g. Existing physical envelope balance"
                value={openingNote}
                onChange={(e) => setOpeningNote(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Balance
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Return to Monthly Cash Pool Dialog */}
      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Return Funds to Monthly Cash Pool</DialogTitle>
            <DialogDescription>
              Move part or all of <strong>{envelope.name}</strong>&apos;s balance ({formatMoney(availableBalance, currency)}) back into the Monthly Cash Pool.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleReturnToPool} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Amount to return ({currency})</Label>
              <Input
                type="number"
                step="any"
                min="0.01"
                max={Number(availableBalance)}
                required
                value={returnAmount}
                onChange={(e) => setReturnAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Reason (optional)</Label>
              <Input
                placeholder="e.g. Allocated extra cash by mistake"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Return to Pool
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Envelope &amp; Payment Schedule</DialogTitle>
            <DialogDescription>
              Update envelope settings or fix an incorrect due date / overdue rent cycle.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={envType} onValueChange={(v) => setEnvType(v as EnvelopeType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="accumulation">Accumulation</SelectItem>
                    <SelectItem value="flexible">Flexible</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as EnvelopePriority)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="essential">Essential</SelectItem>
                    <SelectItem value="important">Important</SelectItem>
                    <SelectItem value="optional">Optional</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Monthly target</Label>
                <Input
                  type="number"
                  step="any"
                  min="0"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Rollover rule</Label>
              <Select value={rollover} onValueChange={(v) => setRollover(v as RolloverRule)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="return_to_pool">Return to pool</SelectItem>
                  <SelectItem value="keep_in_envelope">Keep in envelope</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>Icon</Label>
              <IconPicker value={icon} onChange={setIcon} accentColor={color} />
            </div>

            <div className="space-y-1.5">
              <Label>Color</Label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ENVELOPE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-6 w-6 rounded-full cursor-pointer ${
                      color === c ? "ring-2 ring-ring ring-offset-1" : ""
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
            </div>

            {/* Scheduled Funding Editor */}
            <div className="rounded-xl border border-border bg-secondary/25 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-sm font-semibold flex items-center gap-1.5">
                    <CalendarClock className="h-4 w-4 text-primary" />
                    Scheduled Funding &amp; Due Date
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Fix wrong due dates (e.g. if you entered last paid date instead of next due date).
                  </p>
                </div>
                <Switch checked={schedEnabled} onCheckedChange={setSchedEnabled} />
              </div>

              {schedEnabled ? (
                <div className="space-y-3 pt-2 border-t border-border/60">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Next due date</Label>
                      <Input
                        type="date"
                        required
                        value={nextDueDate}
                        onChange={(e) => setNextDueDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Target payment amount</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        value={targetPayment}
                        onChange={(e) => setTargetPayment(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Payment interval</Label>
                      <Select
                        value={interval}
                        onValueChange={(v) => setInterval(v as PaymentInterval)}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="quarterly">Every 3 months</SelectItem>
                          <SelectItem value="semiannual">Every 6 months</SelectItem>
                          <SelectItem value="yearly">Yearly</SelectItem>
                          <SelectItem value="custom">Custom months</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Monthly contribution</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        value={monthlyContrib}
                        onChange={(e) => setMonthlyContrib(e.target.value)}
                      />
                    </div>
                    {interval === "custom" ? (
                      <div className="space-y-1.5">
                        <Label>Custom interval (months)</Label>
                        <Input
                          type="number"
                          min={1}
                          value={customMonths}
                          onChange={(e) => setCustomMonths(e.target.value)}
                        />
                      </div>
                    ) : null}
                    <div className="space-y-1.5">
                      <Label>Funding start date</Label>
                      <Input
                        type="date"
                        value={fundingStartDate}
                        onChange={(e) => setFundingStartDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Original first payment date</Label>
                      <Input
                        type="date"
                        value={firstPayDate}
                        onChange={(e) => setFirstPayDate(e.target.value)}
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <Checkbox
                      checked={clearOverdue}
                      onCheckedChange={(v) => setClearOverdue(v === true)}
                    />
                    <span>
                      Replace any unpaid/overdue cycles with the corrected next due date above
                    </span>
                  </label>
                </div>
              ) : null}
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

export interface PaymentCycleItem {
  id: string;
  due_date: string;
  target_amount: string;
  currency: string;
  status: string;
  paid_at: string | null;
}

export function ScheduledCyclesManager({
  householdId,
  cycles,
  canManage,
}: {
  householdId: string;
  cycles: PaymentCycleItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reschedCycle, setReschedCycle] = useState<PaymentCycleItem | null>(null);
  const [newDue, setNewDue] = useState("");

  async function runCycleAction(
    cycleId: string,
    action: "mark_paid_already" | "reschedule" | "delete",
    newDueDate?: string
  ) {
    setBusyId(cycleId);
    try {
      const { error } = await createClient().rpc("rpc_manage_payment_cycle", {
        p_household_id: householdId,
        p_cycle_id: cycleId,
        p_action: action,
        p_new_due_date: newDueDate ?? null,
      });
      if (error) throw new Error(error.message);
      toast.success(
        action === "mark_paid_already"
          ? "Marked as already paid — advanced to next cycle!"
          : action === "reschedule"
            ? "Due date rescheduled!"
            : "Unpaid cycle removed"
      );
      setReschedCycle(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update cycle");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Due Date</TableHead>
            <TableHead>Target</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Paid At</TableHead>
            {canManage ? <TableHead className="text-right">Fix / Actions</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {cycles.length === 0 ? (
            <TableRow>
              <TableCell colSpan={canManage ? 5 : 4} className="text-center text-muted-foreground py-4">
                No payment cycles generated yet.
              </TableCell>
            </TableRow>
          ) : (
            cycles.map((c) => (
              <TableRow key={c.id}>
                <TableCell>{formatShortDate(c.due_date)}</TableCell>
                <TableCell className="tabular-nums">
                  {formatMoney(c.target_amount, c.currency)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      c.status === "completed"
                        ? "success"
                        : c.status === "overdue"
                          ? "destructive"
                          : "info"
                    }
                  >
                    {c.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {c.paid_at ? formatShortDate(c.paid_at) : "—"}
                </TableCell>
                {canManage ? (
                  <TableCell className="text-right">
                    {c.status !== "completed" ? (
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busyId === c.id}
                          title="Mark as already paid (no duplicate expense) & move to next due date"
                          onClick={() => void runCycleAction(c.id, "mark_paid_already")}
                        >
                          {busyId === c.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3 text-success" />
                          )}
                          Already Paid
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={busyId === c.id}
                          title="Change due date"
                          onClick={() => {
                            setReschedCycle(c);
                            setNewDue(c.due_date);
                          }}
                        >
                          <CalendarClock className="h-3 w-3" />
                          Reschedule
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={busyId === c.id}
                          title="Remove unpaid cycle"
                          onClick={() => void runCycleAction(c.id, "delete")}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <Dialog open={Boolean(reschedCycle)} onOpenChange={(o) => !o && setReschedCycle(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reschedule Due Date</DialogTitle>
            <DialogDescription>
              Pick the correct next payment due date for this cycle.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="resched-date">New due date</Label>
            <Input
              id="resched-date"
              type="date"
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              disabled={!newDue || !reschedCycle || busyId !== null}
              onClick={() =>
                reschedCycle && void runCycleAction(reschedCycle.id, "reschedule", newDue)
              }
            >
              Save Due Date
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function EnvelopeRevertTxButton({
  householdId,
  transactionId,
  txType,
  description,
  amountLabel,
}: {
  householdId: string;
  transactionId: string;
  txType: string;
  description: string;
  amountLabel: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(
    txType === "envelope_allocation" ? "Reverted envelope allocation" : "Corrected opening balance"
  );
  const [busy, setBusy] = useState(false);

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).reverseTransaction({
        householdId,
        transactionId,
        reason: reason.trim() || "Reverted from envelope detail",
      });
      toast.success("Transaction reverted cleanly");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revert transaction");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-xs"
        onClick={() => setOpen(true)}
      >
        <RotateCcw className="h-3 w-3" />
        Revert
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revert Transaction</DialogTitle>
            <DialogDescription>
              Posts inverse double-entry lines for <strong>{description}</strong> ({amountLabel}). The original transaction remains visible as reversed.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirm} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input required value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirm Revert
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
