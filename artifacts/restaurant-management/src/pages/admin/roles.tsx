import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Shield, Save, Check, X, Plus, Pencil, Trash2 } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchRoles = () => fetch(`${BASE}/api/admin/roles`).then(r => r.json());

const PERMISSIONS = [
  { key:"pos",         label:"POS Terminal",    desc:"Process orders, refunds, close cash" },
  { key:"menu",        label:"Menu Management", desc:"Add, edit, delete menu items & categories" },
  { key:"inventory",   label:"Inventory",       desc:"View and manage stock levels" },
  { key:"finance",     label:"Finance",         desc:"Journal entries, ledger, reconciliation" },
  { key:"hr",          label:"Human Resources", desc:"Attendance, leaves, performance, payroll" },
  { key:"crm",         label:"CRM & Loyalty",   desc:"Customer management, loyalty, feedback" },
  { key:"delivery",    label:"Delivery",        desc:"Talabat, Jahez integrations and orders" },
  { key:"procurement", label:"Procurement",     desc:"Purchase orders, vendors, goods receiving" },
  { key:"reports",     label:"Reports",         desc:"View all business reports" },
  { key:"analytics",   label:"Analytics",       desc:"Advanced analytics and executive reports" },
  { key:"executiveDashboard", label:"Executive Dashboard", desc:"View company-wide KPIs and financial overview" },
  { key:"admin",       label:"Admin",           desc:"User management, roles, activity logs" },
  { key:"settings",    label:"System Settings", desc:"Configure system-wide settings" },
];

const ROLE_COLORS = [
  { name:"Blue", className:"bg-blue-600" },
  { name:"Indigo", className:"bg-indigo-600" },
  { name:"Purple", className:"bg-purple-600" },
  { name:"Green", className:"bg-green-600" },
  { name:"Yellow", className:"bg-yellow-600" },
  { name:"Pink", className:"bg-pink-600" },
  { name:"Teal", className:"bg-teal-600" },
  { name:"Cyan", className:"bg-cyan-600" },
  { name:"Orange", className:"bg-orange-600" },
  { name:"Red", className:"bg-red-600" },
] as const;

const EMPTY_ROLE = { name:"", description:"", color:"bg-blue-600", permissions:{} as Record<string, boolean> };

export default function RolesPermissions() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<any>(null);
  const [localPerms, setLocalPerms] = useState<Record<string,boolean>>({});
  const [dirty, setDirty] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [roleForm, setRoleForm] = useState(EMPTY_ROLE);
  const [editingRole, setEditingRole] = useState<any>(null);

  const { data: roles, isLoading } = useQuery({ queryKey: ["admin-roles"], queryFn: fetchRoles });

  const saveMutation = useMutation({
    mutationFn: () => fetch(`${BASE}/api/admin/roles/${selected.id}/permissions`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ permissions: localPerms }),
    }).then(r => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-roles"] });
      setDirty(false);
      toast({ title: "Permissions Saved", description: `${selected.name} permissions updated.` });
    },
  });

  const saveRoleMutation = useMutation({
    mutationFn: () => fetch(`${BASE}/api/admin/roles${editingRole ? `/${editingRole.id}` : ""}`, {
      method: editingRole ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(roleForm),
    }).then(async response => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `Unable to ${editingRole ? "update" : "create"} this role.`);
      return payload;
    }),
    onSuccess: (savedRole) => {
      qc.setQueryData<any[]>(["admin-roles"], current => editingRole
        ? (current ?? []).map(role => role.id === savedRole.id ? savedRole : role)
        : [...(current ?? []), savedRole]);
      setSelected(savedRole);
      setLocalPerms({ ...savedRole.permissions });
      setDirty(false);
      setRoleOpen(false);
      setRoleForm(EMPTY_ROLE);
      setEditingRole(null);
      toast({ title: editingRole ? "Role Updated" : "Role Created", description: `${savedRole.name} changes were saved.` });
    },
    onError: (error: Error) => toast({ title: `Unable to ${editingRole ? "update" : "create"} role`, description: error.message, variant: "destructive" }),
  });

  const deleteRoleMutation = useMutation({
    mutationFn: async (role: any) => {
      const response = await fetch(`${BASE}/api/admin/roles/${role.id}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to delete this role.");
      return { role, payload };
    },
    onSuccess: ({ role }) => {
      qc.setQueryData<any[]>(["admin-roles"], current => (current ?? []).filter(item => item.id !== role.id));
      if (selected?.id === role.id) {
        setSelected(null);
        setLocalPerms({});
        setDirty(false);
      }
      toast({ title: "Role Deleted", description: `${role.name} was removed.` });
    },
    onError: (error: Error) => toast({ title: "Unable to delete role", description: error.message, variant: "destructive" }),
  });

  const selectRole = (role: any) => {
    setSelected(role);
    setLocalPerms({ ...role.permissions });
    setDirty(false);
  };

  const toggle = (key: string) => {
    setLocalPerms(p => ({ ...p, [key]: !p[key] }));
    setDirty(true);
  };

  const toggleRolePermission = (key: string) => {
    setRoleForm(current => ({
      ...current,
      permissions: { ...current.permissions, [key]: !current.permissions[key] },
    }));
  };

  const openAddRole = () => {
    setEditingRole(null);
    setRoleForm(EMPTY_ROLE);
    setRoleOpen(true);
  };

  const openEditRole = (role: any) => {
    setEditingRole(role);
    setRoleForm({
      name: role.name ?? "",
      description: role.description ?? "",
      color: role.color ?? "bg-blue-600",
      permissions: { ...(role.permissions ?? {}) },
    });
    setRoleOpen(true);
  };

  const deleteRole = (role: any) => {
    const assignedUsers = Number(role.userCount ?? 0);
    if (assignedUsers > 0) {
      toast({
        title: "Role cannot be deleted",
        description: `${role.name} still has ${assignedUsers} assigned user${assignedUsers === 1 ? "" : "s"}.`,
        variant: "destructive",
      });
      return;
    }
    if (window.confirm(`Delete the ${role.name} role? This cannot be undone.`)) {
      deleteRoleMutation.mutate(role);
    }
  };

  const roleColor = (role: any, index: number) =>
    role.color || ROLE_COLORS[index % ROLE_COLORS.length].className;
  const roleHasUsers = Number(editingRole?.userCount ?? 0) > 0;

  const rolesList: any[] = roles ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Roles & Permissions</h1>
          <p className="text-sm text-gray-500">Configure what each role can access in the system</p>
        </div>
        <Button data-testid="button-add-role" onClick={openAddRole} className="bg-blue-600 hover:bg-blue-700 text-white">
          <Plus className="h-4 w-4 mr-2" />Add Role
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Role list */}
        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-base">System Roles</CardTitle></CardHeader>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="flex justify-center py-8"><div className="animate-spin h-6 w-6 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
            ) : (
              <div className="divide-y divide-gray-50">
                {rolesList.map((role: any, index: number) => (
                  <div key={role.id} className={`flex items-center gap-1 px-2 hover:bg-gray-50 transition-colors ${selected?.id === role.id ? "bg-blue-50" : ""}`}>
                    <button onClick={() => selectRole(role)}
                      className={`min-w-0 flex-1 text-left px-2 py-3 flex items-center gap-3 ${selected?.id === role.id ? "text-blue-700" : ""}`}>
                      <div className={`w-8 h-8 rounded-lg ${roleColor(role, index)} flex items-center justify-center flex-shrink-0`}>
                        <Shield className="h-4 w-4 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`font-medium text-sm truncate ${selected?.id === role.id ? "text-blue-700" : "text-gray-800"}`}>{role.name}</p>
                        <p className="text-xs text-gray-400">{role.userCount} user{role.userCount !== 1 ? "s" : ""}</p>
                      </div>
                      {selected?.id === role.id && <div className="w-1.5 h-1.5 rounded-full bg-blue-600" />}
                    </button>
                    <div className="flex shrink-0 items-center">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${role.name}`}
                        title={`Edit ${role.name}`}
                        className="h-8 w-8 text-gray-400 hover:text-blue-600"
                        onClick={() => openEditRole(role)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${role.name}`}
                        title={Number(role.userCount ?? 0) > 0 ? "Cannot delete a role with assigned users" : "Delete role"}
                        className="h-8 w-8 text-gray-400 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
                        disabled={Number(role.userCount ?? 0) > 0}
                        onClick={() => deleteRole(role)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Permissions matrix */}
        <div className="md:col-span-2">
          {!selected ? (
            <Card className="border-0 shadow-sm h-full flex items-center justify-center">
              <div className="text-center text-gray-400 py-16">
                <Shield className="h-12 w-12 mx-auto mb-3 opacity-20" />
                <p className="font-medium">Select a role to manage permissions</p>
                <p className="text-sm">Click any role on the left to view and edit its access</p>
              </div>
            </Card>
          ) : (
            <Card className="border-0 shadow-sm">
              <CardHeader className="pb-3 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-lg ${roleColor(selected, rolesList.findIndex(role => role.id === selected.id))} flex items-center justify-center`}>
                      <Shield className="h-5 w-5 text-white" />
                    </div>
                    <div>
                      <CardTitle className="text-base">{selected.name}</CardTitle>
                      <p className="text-xs text-gray-400">{selected.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEditRole(selected)} className="text-xs">
                      <Pencil className="h-3.5 w-3.5 mr-1.5" />Edit Role
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={Number(selected.userCount ?? 0) > 0}
                      title={Number(selected.userCount ?? 0) > 0 ? "Cannot delete a role with assigned users" : "Delete role"}
                      onClick={() => deleteRole(selected)}
                      className="text-xs text-red-600 hover:bg-red-50 hover:text-red-700 disabled:text-gray-400"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete
                    </Button>
                    {dirty && (
                      <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm">
                        <Save className="h-4 w-4 mr-1.5" />Save Changes
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-4">
                {/* Summary row */}
                <div className="flex gap-4 mb-4 text-sm text-gray-500">
                  <span className="text-green-600 font-medium">{Object.values(localPerms).filter(Boolean).length} modules enabled</span>
                  <span>of {PERMISSIONS.length} total</span>
                </div>
                <div className="space-y-2">
                  {PERMISSIONS.map(perm => {
                    const enabled = !!localPerms[perm.key];
                    return (
                      <div key={perm.key}
                        onClick={() => toggle(perm.key)}
                        className={`flex items-center gap-4 p-3 rounded-lg cursor-pointer border transition-all ${enabled ? "border-green-200 bg-green-50 hover:bg-green-100" : "border-gray-100 bg-gray-50 hover:bg-gray-100"}`}>
                        <div className={`w-6 h-6 rounded flex items-center justify-center flex-shrink-0 transition-colors ${enabled ? "bg-green-500" : "bg-gray-300"}`}>
                          {enabled ? <Check className="h-3.5 w-3.5 text-white" /> : <X className="h-3.5 w-3.5 text-white" />}
                        </div>
                        <div className="flex-1">
                          <p className={`text-sm font-medium ${enabled ? "text-green-800" : "text-gray-500"}`}>{perm.label}</p>
                          <p className="text-xs text-gray-400">{perm.desc}</p>
                        </div>
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${enabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                          {enabled ? "Allowed" : "Denied"}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {dirty && (
                  <div className="mt-4 flex justify-end">
                    <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-blue-600 hover:bg-blue-700 text-white">
                      <Save className="h-4 w-4 mr-1.5" />Save Permissions
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={roleOpen} onOpenChange={value => { setRoleOpen(value); if (!value) { setRoleForm(EMPTY_ROLE); setEditingRole(null); } }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[calc(100dvh-2rem)] !flex flex-col gap-3 overflow-hidden p-5 sm:p-6">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle>{editingRole ? "Edit Role" : "Add New Role"}</DialogTitle>
            <DialogDescription className="text-gray-500">{editingRole ? "Update the role details and module access." : "Create a role and choose the modules it can access."}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="space-y-4 pt-1">
              <div>
                <label htmlFor="roles-new-role-name" className="text-xs font-medium text-gray-600 mb-1 block">Role Name</label>
                <Input
                  id="roles-new-role-name"
                  data-testid="input-role-name"
                  value={roleForm.name}
                  placeholder="e.g. Restaurant Supervisor"
                  onChange={event => setRoleForm(current => ({ ...current, name: event.target.value }))}
                  disabled={roleHasUsers}
                  autoFocus
                />
                {roleHasUsers && <p className="mt-1 text-xs text-amber-600">The role name cannot change while users are assigned to it.</p>}
              </div>
              <div>
                <label htmlFor="roles-new-role-description" className="text-xs font-medium text-gray-600 mb-1 block">Description <span className="font-normal text-gray-400">(optional)</span></label>
                <Textarea
                  id="roles-new-role-description"
                  data-testid="input-role-description"
                  value={roleForm.description}
                  placeholder="Describe what this role is responsible for."
                  maxLength={240}
                  rows={3}
                  onChange={event => setRoleForm(current => ({ ...current, description: event.target.value }))}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 mb-2 block">Role Color</label>
                <div className="flex flex-wrap gap-2">
                  {ROLE_COLORS.map(color => (
                    <button
                      key={color.className}
                      type="button"
                      aria-label={`${color.name} role color`}
                      aria-pressed={roleForm.color === color.className}
                      onClick={() => setRoleForm(current => ({ ...current, color: color.className }))}
                      className={`h-8 w-8 rounded-lg ${color.className} transition-all ${roleForm.color === color.className ? "ring-2 ring-blue-600 ring-offset-2" : "opacity-70 hover:opacity-100"}`}
                    />
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div>
                    <label className="text-xs font-medium text-gray-600">Module Permissions</label>
                    <p className="mt-0.5 text-xs text-gray-400">Choose the areas this role can access.</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700">
                    {Object.values(roleForm.permissions).filter(Boolean).length} of {PERMISSIONS.length}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PERMISSIONS.map(permission => {
                    const enabled = !!roleForm.permissions[permission.key];
                    return (
                      <button
                        key={permission.key}
                        type="button"
                        aria-pressed={enabled}
                        onClick={() => toggleRolePermission(permission.key)}
                        className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${enabled ? "border-green-200 bg-green-50" : "border-gray-100 bg-gray-50 hover:bg-gray-100"}`}
                      >
                        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded ${enabled ? "bg-green-500" : "bg-gray-300"}`}>
                          {enabled && <Check className="h-3.5 w-3.5 text-white" />}
                        </span>
                        <span className="min-w-0">
                          <span className={`block text-sm font-medium ${enabled ? "text-green-800" : "text-gray-600"}`}>{permission.label}</span>
                          <span className="mt-0.5 block text-xs text-gray-400">{permission.desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 gap-2 border-t border-gray-100 pt-3">
            <Button variant="outline" className="flex-1" onClick={() => setRoleOpen(false)}>Cancel</Button>
            <Button
              data-testid="button-create-role"
              className="flex-1 bg-blue-600 hover:bg-blue-700"
              disabled={roleForm.name.trim().length < 2 || saveRoleMutation.isPending}
              onClick={() => saveRoleMutation.mutate()}
            >
              {saveRoleMutation.isPending ? (editingRole ? "Saving..." : "Creating...") : (editingRole ? "Save Role" : "Create Role")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
