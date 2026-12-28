"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserCog,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/auth/permissions";
import {
  compileFeatureMatrixToPermissions,
  defaultFeatureMatrix,
  FEATURE_PERMISSION_SPECS,
  type CustomRoleRecord,
  type FeatureKey,
  type FeaturePermissionMatrix,
} from "@/lib/auth/custom-roles";
import { getInitials } from "@/lib/utils";

export interface ManagedMember {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  role: HouseholdRole;
  custom_role_id?: string | null;
  display_label?: string | null;
  is_super_admin?: boolean;
  status: string;
}

interface UsersRolesManagerProps {
  householdId: string;
  currentUserId: string;
  canManageMembers: boolean;
  members: ManagedMember[];
  customRoles: CustomRoleRecord[];
}

export function UsersRolesManager({
  householdId,
  currentUserId,
  canManageMembers,
  members,
  customRoles,
}: UsersRolesManagerProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  // Edit Member dialog
  const [editMember, setEditMember] = useState<ManagedMember | null>(null);
  const [editRoleChoice, setEditRoleChoice] = useState<string>("member");
  const [editLabel, setEditLabel] = useState("");

  // Custom Role dialog
  const [roleDialogOpen, setRoleDialogOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<CustomRoleRecord | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [roleBase, setRoleBase] = useState<HouseholdRole>("member");
  const [matrix, setMatrix] = useState<FeaturePermissionMatrix>(() =>
    defaultFeatureMatrix("member")
  );
  const [roleBusy, setRoleBusy] = useState(false);

  const customRoleMap = new Map(customRoles.map((r) => [r.id, r]));

  function openEditMember(m: ManagedMember) {
    setEditMember(m);
    setEditRoleChoice(m.custom_role_id ? `custom:${m.custom_role_id}` : m.role);
    setEditLabel(m.display_label ?? "");
  }

  async function saveMemberEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editMember) return;
    setBusyId(editMember.id);
    try {
      const isCustom = editRoleChoice.startsWith("custom:");
      const customId = isCustom ? editRoleChoice.replace("custom:", "") : null;
      const customObj = customId ? customRoleMap.get(customId) : undefined;
      const nextRole: HouseholdRole = isCustom
        ? customObj?.base_role ?? editMember.role
        : (editRoleChoice as HouseholdRole);
      const nextPerms = isCustom && customObj
        ? compileFeatureMatrixToPermissions(customObj.feature_permissions)
        : {};

      const { error } = await createClient().rpc("rpc_manage_household_member", {
        p_household_id: householdId,
        p_member_id: editMember.id,
        p_action: "update",
        p_role: nextRole,
        p_custom_role_id: customId,
        p_display_label: editLabel.trim() || null,
        p_permissions: nextPerms,
      });
      if (error) throw new Error(error.message);
      toast.success("Member updated");
      setEditMember(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update member");
    } finally {
      setBusyId(null);
    }
  }

  async function runMemberAction(
    member: ManagedMember,
    action: "block" | "unblock" | "delete"
  ) {
    if (action === "delete") {
      const confirmed = window.confirm(
        `Remove ${member.full_name} from this household? Their past transaction history remains safely in the ledger.`
      );
      if (!confirmed) return;
    }
    setBusyId(member.id);
    try {
      const { error } = await createClient().rpc("rpc_manage_household_member", {
        p_household_id: householdId,
        p_member_id: member.id,
        p_action: action,
      });
      if (error) throw new Error(error.message);
      toast.success(
        action === "block"
          ? `${member.full_name} blocked from accessing this household`
          : action === "unblock"
            ? `${member.full_name} access restored`
            : `${member.full_name} removed from household`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to ${action} member`);
    } finally {
      setBusyId(null);
    }
  }

  function openNewRole() {
    setEditingRole(null);
    setRoleName("");
    setRoleDesc("");
    setRoleBase("member");
    setMatrix(defaultFeatureMatrix("member"));
    setRoleDialogOpen(true);
  }

  function openEditRole(role: CustomRoleRecord) {
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDesc(role.description ?? "");
    setRoleBase(role.base_role);
    setMatrix({
      ...defaultFeatureMatrix(role.base_role),
      ...role.feature_permissions,
    });
    setRoleDialogOpen(true);
  }

  function toggleCell(key: FeatureKey, action: "view" | "create" | "edit" | "delete", val: boolean) {
    setMatrix((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [action]: val,
      },
    }));
  }

  async function saveCustomRole(e: React.FormEvent) {
    e.preventDefault();
    if (!roleName.trim()) {
      toast.error("Enter a role name.");
      return;
    }
    setRoleBusy(true);
    try {
      const supabase = createClient();
      const payload = {
        household_id: householdId,
        name: roleName.trim(),
        description: roleDesc.trim() || null,
        base_role: roleBase,
        feature_permissions: matrix,
        updated_at: new Date().toISOString(),
      };
      const { error } = editingRole
        ? await supabase
            .from("household_custom_roles")
            .update(payload)
            .eq("id", editingRole.id)
        : await supabase.from("household_custom_roles").insert({
            ...payload,
            created_by: currentUserId,
          });
      if (error) throw new Error(error.message);

      // Keep any members assigned to this role synced with compiled permissions
      if (editingRole) {
        const compiled = compileFeatureMatrixToPermissions(matrix);
        await supabase
          .from("household_members")
          .update({
            role: roleBase,
            permissions: compiled,
            updated_at: new Date().toISOString(),
          })
          .eq("custom_role_id", editingRole.id);
      }

      toast.success(editingRole ? "Custom role updated" : "Custom role created");
      setRoleDialogOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save custom role");
    } finally {
      setRoleBusy(false);
    }
  }

  async function deleteCustomRole(role: CustomRoleRecord) {
    if (!window.confirm(`Delete custom role "${role.name}"? Assigned members keep their base role.`)) {
      return;
    }
    const { error } = await createClient()
      .from("household_custom_roles")
      .delete()
      .eq("id", role.id);
    if (error) toast.error(error.message);
    else {
      toast.success("Custom role deleted");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      {/* Household Users List */}
      <Card>
        <CardHeader>
          <CardTitle>Household Users ({members.length})</CardTitle>
          <CardDescription>
            Hover any action icon to see its label. Mandatory approval rules remain non-bypassable
            for every role.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                {canManageMembers ? <TableHead className="text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={canManageMembers ? 4 : 3} className="text-center text-muted-foreground py-6">
                    No household members found.
                  </TableCell>
                </TableRow>
              ) : (
                members.map((m) => {
                  const customRole = m.custom_role_id ? customRoleMap.get(m.custom_role_id) : undefined;
                  const isSelf = m.user_id === currentUserId;
                  const isProtected = Boolean(m.is_super_admin);
                  const isSuspended = m.status === "suspended";

                  return (
                    <TableRow key={m.id}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 overflow-hidden items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                            {m.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={m.avatar_url} alt={m.full_name} className="h-full w-full object-cover" />
                            ) : (
                              getInitials(m.full_name || m.email)
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium truncate">
                              {m.full_name}
                              {m.display_label ? (
                                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                  ({m.display_label})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">{m.email || "—"}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">
                            {customRole ? customRole.name : ROLE_LABELS[m.role]}
                          </Badge>
                          {m.is_super_admin ? (
                            <Badge variant="info" className="text-[10px]">
                              Super Admin
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={isSuspended ? "destructive" : "success"} className="capitalize">
                          {isSuspended ? "Blocked" : m.status}
                        </Badge>
                      </TableCell>
                      {canManageMembers ? (
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Edit member & label"
                              aria-label="Edit member"
                              disabled={busyId === m.id || (isProtected && !isSelf)}
                              onClick={() => openEditMember(m)}
                              className="group inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-secondary disabled:opacity-40 cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span className="hidden group-hover:inline whitespace-nowrap">Edit</span>
                            </button>

                            {!isProtected && !isSelf ? (
                              <>
                                <button
                                  type="button"
                                  title="Change role"
                                  aria-label="Change role"
                                  disabled={busyId === m.id}
                                  onClick={() => openEditMember(m)}
                                  className="group inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-secondary disabled:opacity-40 cursor-pointer"
                                >
                                  <UserCog className="h-3.5 w-3.5 text-primary" />
                                  <span className="hidden group-hover:inline whitespace-nowrap">Role</span>
                                </button>

                                <button
                                  type="button"
                                  title={isSuspended ? "Unblock access" : "Block access"}
                                  aria-label={isSuspended ? "Unblock access" : "Block access"}
                                  disabled={busyId === m.id}
                                  onClick={() =>
                                    void runMemberAction(m, isSuspended ? "unblock" : "block")
                                  }
                                  className="group inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-secondary disabled:opacity-40 cursor-pointer"
                                >
                                  {isSuspended ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                                  ) : (
                                    <Ban className="h-3.5 w-3.5 text-warning" />
                                  )}
                                  <span className="hidden group-hover:inline whitespace-nowrap">
                                    {isSuspended ? "Unblock" : "Block"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  title="Remove member"
                                  aria-label="Remove member"
                                  disabled={busyId === m.id}
                                  onClick={() => void runMemberAction(m, "delete")}
                                  className="group inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs hover:bg-destructive/10 text-destructive disabled:opacity-40 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span className="hidden group-hover:inline whitespace-nowrap">Delete</span>
                                </button>
                              </>
                            ) : null}
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Custom Roles Builder */}
      {canManageMembers ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4 text-primary" />
                Custom Roles &amp; Permissions
              </CardTitle>
              <CardDescription className="text-xs">
                Create custom roles with granular View, Create, Edit, and Delete access per feature.
              </CardDescription>
            </div>
            <Button type="button" size="sm" onClick={openNewRole}>
              <Plus className="h-4 w-4" />
              Create Custom Role
            </Button>
          </CardHeader>
          <CardContent>
            {customRoles.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3">
                No custom roles yet. Click &ldquo;Create Custom Role&rdquo; to tailor permissions
                (e.g. &ldquo;Household Accountant&rdquo; or &ldquo;Grocery Helper&rdquo;).
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {customRoles.map((role) => (
                  <div
                    key={role.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-border p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-sm">{role.name}</p>
                        <Badge variant="secondary" className="text-[10px]">
                          Base: {ROLE_LABELS[role.base_role]}
                        </Badge>
                      </div>
                      {role.description ? (
                        <p className="text-xs text-muted-foreground">{role.description}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title="Edit role permissions"
                        onClick={() => openEditRole(role)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        title="Delete custom role"
                        onClick={() => void deleteCustomRole(role)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Edit Member Dialog */}
      <Dialog open={Boolean(editMember)} onOpenChange={(o) => !o && setEditMember(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Member</DialogTitle>
            <DialogDescription>
              Update {editMember?.full_name}&apos;s household label or assigned role.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveMemberEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Relationship / Display label (optional)</Label>
              <Input
                placeholder="e.g. Wife, Treasurer, Assistant"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
              />
            </div>

            {!editMember?.is_super_admin ? (
              <div className="space-y-1.5">
                <Label>Assigned role</Label>
                <Select value={editRoleChoice} onValueChange={setEditRoleChoice}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="owner">Owner / Admin</SelectItem>
                    <SelectItem value="approver">Approver</SelectItem>
                    <SelectItem value="member">Member</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                    {customRoles.map((r) => (
                      <SelectItem key={r.id} value={`custom:${r.id}`}>
                        Custom: {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <DialogFooter>
              <Button type="submit" disabled={busyId !== null}>
                {busyId !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Member
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create / Edit Custom Role Dialog */}
      <Dialog open={roleDialogOpen} onOpenChange={setRoleDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingRole ? "Edit Custom Role" : "Create Custom Role"}</DialogTitle>
            <DialogDescription>
              Choose exact View, Create, Edit, and Delete access for each feature in Vellum.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveCustomRole} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Role name</Label>
                <Input
                  required
                  placeholder="e.g. Household Treasurer"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Base role preset</Label>
                <Select
                  value={roleBase}
                  onValueChange={(v) => {
                    const next = v as HouseholdRole;
                    setRoleBase(next);
                    if (!editingRole) setMatrix(defaultFeatureMatrix(next));
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="owner">Owner / Admin</SelectItem>
                    <SelectItem value="approver">Approver</SelectItem>
                    <SelectItem value="member">Member</SelectItem>
                    <SelectItem value="viewer">Viewer</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Description</Label>
                <Input
                  placeholder="Short description"
                  value={roleDesc}
                  onChange={(e) => setRoleDesc(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-xl border border-border overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Feature</TableHead>
                    <TableHead className="text-center w-20">View</TableHead>
                    <TableHead className="text-center w-20">Create</TableHead>
                    <TableHead className="text-center w-20">Edit</TableHead>
                    <TableHead className="text-center w-20">Delete</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {FEATURE_PERMISSION_SPECS.map((spec) => {
                    const row = matrix[spec.key] ?? {
                      view: false,
                      create: false,
                      edit: false,
                      delete: false,
                    };
                    return (
                      <TableRow key={spec.key}>
                        <TableCell>
                          <p className="text-sm font-medium">{spec.label}</p>
                          <p className="text-[11px] text-muted-foreground">{spec.description}</p>
                        </TableCell>
                        {(["view", "create", "edit", "delete"] as const).map((act) => {
                          const supported = Boolean(spec.permissions[act]?.length);
                          return (
                            <TableCell key={act} className="text-center">
                              {supported ? (
                                <Checkbox
                                  checked={Boolean(row[act])}
                                  onCheckedChange={(v) => toggleCell(spec.key, act, v === true)}
                                />
                              ) : (
                                <span className="text-muted-foreground text-xs">—</span>
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <DialogFooter>
              <Button type="submit" disabled={roleBusy}>
                {roleBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editingRole ? "Save Role" : "Create Role"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
