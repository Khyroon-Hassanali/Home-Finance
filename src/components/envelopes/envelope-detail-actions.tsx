"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { ENVELOPE_COLORS, ENVELOPE_ICONS } from "./envelope-icons";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import type { EnvelopePriority } from "@/lib/finance/types";

interface EnvelopeDetailActionsProps {
  householdId: string;
  envelope: {
    id: string;
    name: string;
    description: string | null;
    icon: string;
    color: string;
    priority: EnvelopePriority;
    monthly_target: string;
  };
  canManage: boolean;
}

export function EnvelopeDetailActions({
  householdId,
  envelope,
  canManage,
}: EnvelopeDetailActionsProps) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const [name, setName] = useState(envelope.name);
  const [desc, setDesc] = useState(envelope.description ?? "");
  const [icon, setIcon] = useState(envelope.icon);
  const [color, setColor] = useState(envelope.color);
  const [priority, setPriority] = useState<EnvelopePriority>(envelope.priority);
  const [target, setTarget] = useState(String(envelope.monthly_target));

  if (!canManage) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("envelopes")
        .update({
          name: name.trim(),
          description: desc.trim() || null,
          icon,
          color,
          priority,
          monthly_target: Number(target || 0),
          updated_at: new Date().toISOString(),
        })
        .eq("id", envelope.id);
      if (error) throw new Error(error.message);
      toast.success("Envelope updated");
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
      <Button type="button" size="sm" variant="outline" onClick={() => setEditOpen(true)}>
        <Pencil className="h-3.5 w-3.5" />
        Edit
      </Button>

      {confirmDelete ? (
        <>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => void handleDelete()}>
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
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Envelope / Budget</DialogTitle>
            <DialogDescription>Update name, icon, color, priority, or monthly target.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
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
                <Input type="number" step="any" min="0" value={target} onChange={(e) => setTarget(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Icon</Label>
                <Select value={icon} onValueChange={setIcon}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ENVELOPE_ICONS.map((ic) => (
                      <SelectItem key={ic.key} value={ic.key}>{ic.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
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
