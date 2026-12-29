"use client";

import { useEffect, useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { TransactionComments } from "@/components/finance/transaction-comments";
import { formatMoney } from "@/lib/finance/money";
import { formatDateTime } from "@/lib/utils";
import type { StatementResponsePayload } from "@/app/api/statements/route";

export type StatementKind =
  | "account"
  | "envelope"
  | "savings"
  | "custody"
  | "expense"
  | "income_ledger"
  | "side_income";

interface EntityStatementDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  householdId: string;
  kind: StatementKind;
  entityId: string | null;
  canEdit?: boolean;
  canDelete?: boolean;
  deleteLabel?: string;
  editLabel?: string;
  onEdit?: () => void;
  onDelete?: () => Promise<void> | void;
  deleteBusy?: boolean;
  refreshKey?: number;
}

export function EntityStatementDialog({
  open,
  onOpenChange,
  householdId,
  kind,
  entityId,
  canEdit = false,
  canDelete = false,
  deleteLabel = "Delete",
  editLabel = "Edit",
  onEdit,
  onDelete,
  deleteBusy = false,
  refreshKey = 0,
}: EntityStatementDialogProps) {
  const [data, setData] = useState<StatementResponsePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    if (!open || !entityId) {
      setData(null);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    fetch(
      `/api/statements?householdId=${encodeURIComponent(householdId)}&kind=${encodeURIComponent(
        kind
      )}&id=${encodeURIComponent(entityId)}`
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Failed to load statement.");
        return body as StatementResponsePayload;
      })
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load statement.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, householdId, kind, entityId, refreshKey]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-xl">{data?.title ?? "Statement & Details"}</DialogTitle>
              <DialogDescription className="capitalize">
                {data?.subtitle ?? "Loading transaction history..."}
              </DialogDescription>
            </div>
            {data?.status ? (
              <Badge
                variant={
                  data.status === "reversed" || data.status === "rejected"
                    ? "destructive"
                    : data.status === "completed" || data.status === "settled"
                      ? "success"
                      : "secondary"
                }
                className="capitalize"
              >
                {data.status.replace(/_/g, " ")}
              </Badge>
            ) : null}
          </div>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-12 gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading statement...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            {error}
          </div>
        ) : data ? (
          <div className="space-y-5">
            {/* Summary Banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-secondary/40 p-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  {data.primaryLabel}
                </p>
                <div className="mt-0.5 text-2xl font-bold tabular-nums">
                  <ForeignAmount
                    amount={data.primaryAmount}
                    currency={data.currency}
                    baseCurrency={data.baseCurrency}
                    ratesToBase={data.liveRatesToBase}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                {data.details.map((d) => (
                  <div key={d.label} className="rounded-lg border border-border bg-card px-3 py-1.5">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {d.label}
                    </p>
                    <p className="font-medium text-foreground capitalize">{d.value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Statement Transactions */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Statement / Transactions ({data.transactions.length})
              </p>

              {data.transactions.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  No transactions recorded yet.
                </p>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden sm:block rounded-xl border border-border overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead>Who Paid</TableHead>
                          <TableHead className="text-right">Amount</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.transactions.map((tx) => {
                          const fee = Number(tx.fee_amount || 0);
                          return (
                            <TableRow key={tx.id}>
                              <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                                {formatDateTime(tx.occurred_at)}
                              </TableCell>
                              <TableCell>
                                <p className="text-sm font-medium">{tx.description}</p>
                                <p className="text-[11px] text-muted-foreground capitalize">
                                  {tx.tx_type.replace(/_/g, " ")}
                                  {tx.merchant_name ? ` · ${tx.merchant_name}` : ""}
                                  {fee > 0 ? ` · Bank fee: ${formatMoney(fee, tx.currency)}` : ""}
                                </p>
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap">
                                {tx.paid_by_name}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                <span
                                  className={`text-sm font-semibold ${
                                    tx.direction === "debit"
                                      ? "text-success"
                                      : tx.direction === "credit"
                                        ? "text-destructive"
                                        : "text-foreground"
                                  }`}
                                >
                                  {tx.direction === "debit"
                                    ? "+"
                                    : tx.direction === "credit"
                                      ? "-"
                                      : ""}
                                  {formatMoney(tx.amount, tx.currency)}
                                </span>
                              </TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    tx.status === "reversed" ? "destructive" : "secondary"
                                  }
                                  className="text-[10px] capitalize"
                                >
                                  {tx.status}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="sm:hidden space-y-2">
                    {data.transactions.map((tx) => {
                      const fee = Number(tx.fee_amount || 0);
                      return (
                        <div
                          key={tx.id}
                          className="rounded-lg border border-border bg-card p-3 space-y-1.5 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium text-sm text-foreground">{tx.description}</p>
                            <span
                              className={`font-semibold tabular-nums shrink-0 ${
                                tx.direction === "debit"
                                  ? "text-success"
                                  : tx.direction === "credit"
                                    ? "text-destructive"
                                    : "text-foreground"
                              }`}
                            >
                              {tx.direction === "debit"
                                ? "+"
                                : tx.direction === "credit"
                                  ? "-"
                                  : ""}
                              {formatMoney(tx.amount, tx.currency)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                            <span>{formatDateTime(tx.occurred_at)}</span>
                            <span>By: {tx.paid_by_name}</span>
                          </div>
                          {fee > 0 ? (
                            <p className="text-[11px] text-muted-foreground">
                              Bank charges: {formatMoney(fee, tx.currency)}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {data.transactionId ? (
              <div className="border-t border-border pt-4">
                <TransactionComments
                  householdId={householdId}
                  transactionId={data.transactionId}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {canEdit || canDelete ? (
          <DialogFooter className="flex-col sm:flex-row sm:justify-between gap-2 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-2">
              {canDelete && onDelete ? (
                confirmDelete ? (
                  <>
                    <span className="text-xs text-destructive font-medium">Confirm?</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={deleteBusy}
                      onClick={() => void onDelete()}
                    >
                      {deleteBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      Yes, {deleteLabel}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmDelete(false)}
                    >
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
                    {deleteLabel}
                  </Button>
                )
              ) : null}
            </div>

            {canEdit && onEdit ? (
              <Button type="button" size="sm" onClick={onEdit}>
                <Pencil className="h-3.5 w-3.5" />
                {editLabel}
              </Button>
            ) : null}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
