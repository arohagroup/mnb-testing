import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Users, UserCheck, UserX, Plus, Edit2, ToggleLeft, ToggleRight, ChevronDown, ChevronRight, Shield, Check, TrendingUp } from "lucide-react";
import { LOCATION_NAMES } from "@/context/location-context";
import { NAV_SECTIONS, type NavSection } from "@/components/layout";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
const fetchUsers = () => fetch(`${BASE}/api/admin/users`).then(r => r.json());
const fetchRoles = () => fetch(`${BASE}/api/admin/roles`).then(r => r.json());

const ROLE_COLOR: Record<string, string> = {
  "Super Admin": "bg-purple-100 text-purple-700", "General Manager": "bg-blue-100 text-blue-700",
  "Branch Manager": "bg-green-100 text-green-700", "Accountant": "bg-yellow-100 text-yellow-700",
  "HR Manager": "bg-pink-100 text-pink-700", "Cashier": "bg-teal-100 text-teal-700",
  "Kitchen Staff": "bg-orange-100 text-orange-700", "Delivery Staff": "bg-red-100 text-red-700",
};
const OUTLETS = [...LOCATION_NAMES];
const normalizeUsername = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, ".").replace(/[^a-z0-9._-]/g, "");

const EMPTY = { name:"", username:"", password:"", role:"", department:"", branch:"", outletAccess:[] as string[], moduleAccess:[] as string[], status:"Active", phone:"" };
const EMPTY_ROLE = { name:"", description:"", color:"bg-blue-600", permissions:{} as Record<string, boolean> };

const ROLE_PERMISSIONS = [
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
] as const;

const ROLE_COLORS = [
  { name:"Blue", className:"bg-blue-600" },
  { name:"Indigo", className:"bg-indigo-600" },
  { name:"Purple", className:"bg-purple-600" },
  { name:"Green", className:"bg-green-600" },
  { name:"Teal", className:"bg-teal-600" },
  { name:"Cyan", className:"bg-cyan-600" },
  { name:"Orange", className:"bg-orange-600" },
  { name:"Red", className:"bg-red-600" },
] as const;

type ModulePage = { label: string; href: string; group?: string; permission?: string };

const EXECUTIVE_DASHBOARD_SECTION: NavSection = {
  id: "executive-dashboard",
  label: "Executive Dashboard",
  Icon: TrendingUp,
  permission: "executiveDashboard",
  items: [{ label: "Executive Dashboard", href: "/dashboard", locked: false }],
};
const MODULE_ACCESS_SECTIONS: NavSection[] = [...NAV_SECTIONS, EXECUTIVE_DASHBOARD_SECTION];

const pagesForSection = (section: NavSection): ModulePage[] =>
  section.items.flatMap((item) => item.children?.length
    ? item.children.map((child) => ({
      label: child.label,
      href: child.href,
      group: item.label,
      permission: child.permission ?? item.permission ?? section.permission,
    }))
    : [{
      label: item.label,
      href: item.href,
      permission: item.permission ?? section.permission,
    }],
  );

const roleDefaultModuleAccess = (role: string, roles: any[]) => {
  const permissions = roles.find((item) => item.name === role)?.permissions ?? {};
  return MODULE_ACCESS_SECTIONS.flatMap((section) => pagesForSection(section)
    .filter((page) => !page.permission || permissions[page.permission])
    .map((page) => page.href));
};

const outletLabel = (user: any) => {
  if (Array.isArray(user.outletAccess)) {
    if (OUTLETS.every(outlet => user.outletAccess.includes(outlet))) return "All 8 outlets";
    if (user.outletAccess.length > 0) return user.outletAccess.join(", ");
    return "No outlet access";
  }
  return user.branch === "All Branches" ? "All 8 outlets" : `Legacy: ${user.branch}`;
};

export default function UserManagement() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("all");
  const [filterBranch, setFilterBranch] = useState("all");
  const [open, setOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState(EMPTY);
  const [roleForm, setRoleForm] = useState(EMPTY_ROLE);
  const [expandedModuleSections, setExpandedModuleSections] = useState<Record<string, boolean>>({ "restaurant-ops": true });
  const f = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));

  const { data, isLoading } = useQuery({ queryKey: ["admin-users"], queryFn: fetchUsers });
  const { data: roles } = useQuery({ queryKey: ["admin-roles"], queryFn: fetchRoles });

  const saveMutation = useMutation({
    mutationFn: (body: any) => {
      const url = editing ? `${BASE}/api/admin/users/${editing.id}` : `${BASE}/api/admin/users`;
      const username = normalizeUsername(body.username);
      return fetch(url, { method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        ...body,
         name: body.name || username || body.role || "Staff User",
         username,
      }) }).then(async r => {
        const payload = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(payload.error || "Unable to save this user.");
        return payload;
      });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-users"] }); setOpen(false); setEditing(null); setForm(EMPTY); toast({ title: editing ? "User Updated" : "User Created", description: "Changes saved." }); },
    onError: (error: Error) => toast({ title: "Unable to save user", description: error.message, variant: "destructive" }),
  });

  const toggleStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetch(`${BASE}/api/admin/users/${id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }).then(r => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin-users"] }); toast({ title: "Status Updated" }); },
  });

  const createRoleMutation = useMutation({
    mutationFn: () => fetch(`${BASE}/api/admin/roles`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(roleForm),
    }).then(async response => {
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to create this role.");
      return payload;
    }),
    onSuccess: (newRole) => {
      qc.setQueryData<any[]>(["admin-roles"], current => [...(current ?? []), newRole]);
      setRoleOpen(false);
      setRoleForm(EMPTY_ROLE);
      toast({ title: "Role Created", description: `${newRole.name} is ready to assign to users.` });
    },
    onError: (error: Error) => toast({ title: "Unable to create role", description: error.message, variant: "destructive" }),
  });

  const users: any[] = data?.users ?? [];
  const stats = data?.stats;
  const rolesList: any[] = roles ?? [];

  const toggleSectionModules = (section: NavSection) => {
    const pagePaths = pagesForSection(section).map((page) => page.href);
    setForm((current) => {
      const selected = new Set(current.moduleAccess);
      const allEnabled = pagePaths.every((path) => selected.has(path));
      pagePaths.forEach((path) => allEnabled ? selected.delete(path) : selected.add(path));
      return { ...current, moduleAccess: [...selected] };
    });
  };

  const toggleModulePage = (path: string) => {
    setForm((current) => ({
      ...current,
      moduleAccess: current.moduleAccess.includes(path)
        ? current.moduleAccess.filter((item) => item !== path)
        : [...current.moduleAccess, path],
    }));
  };

  const filtered = users.filter(u => {
    if (filterRole !== "all" && u.role !== filterRole) return false;
    if (filterBranch !== "all" && !((u.outletAccess ?? []).includes(filterBranch) || u.branch === filterBranch)) return false;
    if (search && !u.name.toLowerCase().includes(search.toLowerCase()) && !(u.username ?? "").toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY);
    setExpandedModuleSections({ "restaurant-ops": true });
    setOpen(true);
  };
  const openEdit = (u: any) => {
    const moduleAccess = Array.isArray(u.moduleAccess)
      ? u.moduleAccess
      : roleDefaultModuleAccess(u.role, rolesList);
    setEditing(u);
    setForm({
      name:u.name,
       username:u.username||"",
       password:"",
      role:u.role,
      department:u.department,
      branch:u.branch,
      outletAccess:Array.isArray(u.outletAccess) ? u.outletAccess : u.branch === "All Branches" ? OUTLETS : [],
      moduleAccess,
      status:u.status,
      phone:u.phone||"",
    });
    setExpandedModuleSections({ "restaurant-ops": true });
    setOpen(true);
  };
  const openAddRole = () => {
    setRoleForm(EMPTY_ROLE);
    setRoleOpen(true);
  };
  const toggleRolePermission = (key: string) => {
    setRoleForm(current => ({
      ...current,
      permissions: { ...current.permissions, [key]: !current.permissions[key] },
    }));
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div><h1 className="text-2xl font-bold text-gray-900">User Management</h1><p className="text-sm text-gray-500">Manage system accounts and access</p></div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={openAddRole} className="border-blue-200 text-blue-700 hover:bg-blue-50">
            <Shield className="h-4 w-4 mr-2" />Add Role
          </Button>
          <Button onClick={openAdd} className="bg-blue-600 hover:bg-blue-700 text-white"><Plus className="h-4 w-4 mr-2" />Add User</Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label:"Total Users", value:Number(stats?.total ?? 0), icon:Users, color:"text-blue-600", bg:"bg-blue-50" },
          { label:"Active", value:Number(stats?.active ?? 0), icon:UserCheck, color:"text-green-600", bg:"bg-green-50" },
          { label:"Inactive", value:Number(stats?.inactive ?? 0), icon:UserX, color:"text-red-500", bg:"bg-red-50" },
        ].map(kpi => (
          <Card key={kpi.label} className="border-0 shadow-sm">
            <CardContent className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon className={`h-5 w-5 ${kpi.color}`} /></div>
              <div><p className="text-xs text-gray-500">{kpi.label}</p><p className="text-2xl font-bold text-gray-900">{kpi.value}</p></div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3 flex-wrap">
        <Input data-testid="input-search-users" placeholder="Search name or username..." value={search} onChange={e => setSearch(e.target.value)} className="w-56 bg-white" />
        <Select value={filterRole} onValueChange={setFilterRole}>
          <SelectTrigger className="w-44 bg-white"><SelectValue placeholder="Role" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Roles</SelectItem>{rolesList.map((r:any) => <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>)}</SelectContent>
        </Select>
          <Select value={filterBranch} onValueChange={setFilterBranch}>
            <SelectTrigger className="w-48 bg-white"><SelectValue /></SelectTrigger>
            <SelectContent>{["all",...OUTLETS].map(b => <SelectItem key={b} value={b}>{b === "all" ? "All Outlets" : b}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {/* Table */}
      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-12"><div className="animate-spin h-7 w-7 border-4 border-blue-500 border-t-transparent rounded-full" /></div>
          ) : (
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-gray-400 border-b bg-gray-50">
                <th className="text-left px-4 py-3 font-medium">User</th>
                 <th className="text-left px-4 py-3 font-medium">Outlet Access</th>
                <th className="text-left px-4 py-3 font-medium">Last Login</th>
                <th className="text-left px-4 py-3 font-medium">Status</th>
                <th className="text-right px-4 py-3 font-medium">Actions</th>
              </tr></thead>
              <tbody>
                {filtered.map((u: any) => (
                  <tr key={u.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                          {(u.role || "User").split(" ").map((n: string) => n[0]).join("").substring(0,2).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-medium text-gray-800">{u.role || "User"}</p>
                           <p data-testid={`text-username-${u.id}`} className="text-xs text-gray-400">{u.username ? `@${u.username}` : "No username set"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-[220px]"><span className="text-xs leading-5">{outletLabel(u)}</span></td>
                    <td className="px-4 py-3 text-gray-400 text-xs">
                      {u.lastLogin ? new Date(u.lastLogin).toLocaleString("en-BH",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "Never"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${u.status === "Active" ? "bg-green-100 text-green-700" : "bg-red-100 text-red-500"}`}>{u.status}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openEdit(u)}><Edit2 className="h-3 w-3 mr-1" />Edit</Button>
                        <Button size="sm" variant="outline" className={`h-7 text-xs ${u.status === "Active" ? "border-red-200 text-red-600 hover:bg-red-50" : "border-green-200 text-green-600 hover:bg-green-50"}`}
                          onClick={() => toggleStatus.mutate({ id: u.id, status: u.status === "Active" ? "Inactive" : "Active" })}>
                          {u.status === "Active" ? <ToggleRight className="h-3.5 w-3.5 mr-1" /> : <ToggleLeft className="h-3.5 w-3.5 mr-1" />}
                          {u.status === "Active" ? "Deactivate" : "Activate"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Add/Edit Dialog */}
      <Dialog open={open} onOpenChange={v => { setOpen(v); if (!v) { setEditing(null); setForm(EMPTY); } }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md max-h-[calc(100dvh-2rem)] !flex flex-col gap-3 overflow-hidden p-5 sm:p-6">
          <DialogHeader className="shrink-0 pr-6"><DialogTitle>{editing ? "Edit User" : "Add New User"}</DialogTitle></DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="space-y-3 pt-1">
            {[
              { label:"Username", key:"username", type:"text", placeholder:"staff.username" },
              { label:"Password", key:"password", type:"password", placeholder:editing ? "Leave blank to keep current password" : "Set login password" },
              { label:"Phone", key:"phone", type:"text", placeholder:"+973-XXXX-XXXX" },
            ].map(field => (
              <div key={field.key}><label className="text-xs font-medium text-gray-600 mb-1 block">{field.label}</label>
                <Input
                  data-testid={`input-user-${field.key}`}
                  type={field.type}
                  value={(form as any)[field.key]}
                  placeholder={field.placeholder}
                  autoComplete={field.key === "password" ? (editing ? "new-password" : "new-password") : undefined}
                  onChange={e => f(field.key, field.key === "username" ? normalizeUsername(e.target.value) : e.target.value)}
                />
                {field.key === "username" && <p className="mt-1 text-xs text-gray-400">Use lowercase letters, numbers, dots, underscores, or hyphens. Spaces become periods.</p>}
                {field.key === "password" && editing && <p className="mt-1 text-xs text-gray-400">Leave blank to keep the existing password.</p>}
              </div>
            ))}
            <div><label className="text-xs font-medium text-gray-600 mb-1 block">Role</label>
              <Select value={form.role} onValueChange={v => setForm(current => ({ ...current, role: v, moduleAccess: roleDefaultModuleAccess(v, rolesList) }))}>
                <SelectTrigger className="bg-white"><SelectValue placeholder="Select role" /></SelectTrigger>
                <SelectContent>{rolesList.map((r:any) => <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label className="text-xs font-medium text-gray-600">Outlet Access</label>
                <button type="button" className="text-xs font-medium text-blue-600 hover:text-blue-700"
                  onClick={() => setForm(p => ({ ...p, outletAccess: p.outletAccess.length === OUTLETS.length ? [] : OUTLETS }))}>
                  {form.outletAccess.length === OUTLETS.length ? "Clear all" : "Select all 8"}
                </button>
              </div>
              {editing && !Array.isArray(editing.outletAccess) && editing.branch !== "All Branches" && (
                <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  Legacy assignment: {editing.branch}. Select the correct named outlet below and save to migrate this user.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3">
                {OUTLETS.map(outlet => {
                  const selected = form.outletAccess.includes(outlet);
                  return (
                    <label key={outlet} className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${selected ? "bg-blue-100 text-blue-800" : "text-gray-600 hover:bg-white"}`}>
                      <input type="checkbox" checked={selected}
                        onChange={() => setForm(p => ({ ...p, outletAccess: selected ? p.outletAccess.filter(item => item !== outlet) : [...p.outletAccess, outlet] }))}
                        className="h-3.5 w-3.5 accent-blue-600" />
                      <span>{outlet}</span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-gray-400">{form.outletAccess.length} of 8 outlets selected</p>
            </div>
            <div className={`rounded-xl border p-3 ${form.outletAccess.length ? "border-blue-200 bg-blue-50/40" : "border-gray-200 bg-gray-50"}`}>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <label className="text-sm font-semibold text-gray-800">Module Access</label>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {form.outletAccess.length
                      ? "Choose the sidebar departments and specific pages this staff member can use at the selected outlets."
                      : "Select at least one outlet above to enable sidebar module access."}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white px-2 py-1 text-xs font-medium text-blue-700 shadow-sm">
                  {form.moduleAccess.length} pages
                </span>
              </div>
              <div className="space-y-2">
                {MODULE_ACCESS_SECTIONS.map((section) => {
                  const pages = pagesForSection(section);
                  const selectedCount = pages.filter((page) => form.moduleAccess.includes(page.href)).length;
                  const allSelected = selectedCount === pages.length;
                  const expanded = !!expandedModuleSections[section.id];
                  const disabled = form.outletAccess.length === 0;
                  return (
                    <div key={section.id} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                      <div className="flex items-center gap-2 px-2.5 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Enable all ${section.label} pages`}
                          checked={allSelected}
                          disabled={disabled}
                          onChange={() => toggleSectionModules(section)}
                          className="h-4 w-4 shrink-0 accent-blue-600 disabled:cursor-not-allowed"
                        />
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => setExpandedModuleSections((current) => ({ ...current, [section.id]: !expanded }))}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-not-allowed"
                        >
                          {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
                          <span className="truncate text-xs font-medium text-gray-800">{section.label}</span>
                          <span className="ml-auto shrink-0 text-[11px] text-gray-400">{selectedCount}/{pages.length}</span>
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => toggleSectionModules(section)}
                          className="shrink-0 text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:text-gray-400"
                        >
                          {allSelected ? "Clear" : "All pages"}
                        </button>
                      </div>
                      {expanded && (
                        <div className="grid grid-cols-1 gap-1 border-t border-gray-100 bg-gray-50 p-2">
                          {pages.map((page) => {
                            const selected = form.moduleAccess.includes(page.href);
                            return (
                              <label key={page.href} className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${selected ? "bg-blue-100 text-blue-800" : "text-gray-600 hover:bg-white"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  disabled={disabled}
                                  onChange={() => toggleModulePage(page.href)}
                                  className="h-3.5 w-3.5 shrink-0 accent-blue-600"
                                />
                                <span className="min-w-0 flex-1 truncate">{page.label}</span>
                                {page.group && <span className="shrink-0 text-[10px] text-gray-400">{page.group}</span>}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          </div>
          <div className="flex shrink-0 gap-2 border-t border-gray-100 pt-3">
            <Button variant="outline" className="flex-1" onClick={() => setOpen(false)}>Cancel</Button>
            <Button data-testid="button-save-user" className="flex-1 bg-blue-600 hover:bg-blue-700" disabled={!form.username.trim() || !form.role || form.outletAccess.length === 0 || form.moduleAccess.length === 0 || (!editing && form.password.length < 8) || (form.password.length > 0 && form.password.length < 8) || saveMutation.isPending}
              onClick={() => saveMutation.mutate(form)}>{editing ? "Save Changes" : "Add User"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={roleOpen} onOpenChange={v => { setRoleOpen(v); if (!v) setRoleForm(EMPTY_ROLE); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-2xl max-h-[calc(100dvh-2rem)] !flex flex-col gap-3 overflow-hidden p-5 sm:p-6">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle>Add New Role</DialogTitle>
            <DialogDescription className="text-gray-500">Create a role and choose the modules it can access.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="space-y-4 pt-1">
              <div>
                <label htmlFor="new-role-name" className="text-xs font-medium text-gray-600 mb-1 block">Role Name</label>
                <Input
                  id="new-role-name"
                  data-testid="input-new-role-name"
                  value={roleForm.name}
                  placeholder="e.g. Restaurant Supervisor"
                  onChange={e => setRoleForm(current => ({ ...current, name: e.target.value }))}
                  autoFocus
                />
              </div>
              <div>
                <label htmlFor="new-role-description" className="text-xs font-medium text-gray-600 mb-1 block">Description <span className="font-normal text-gray-400">(optional)</span></label>
                <Textarea
                  id="new-role-description"
                  data-testid="input-new-role-description"
                  value={roleForm.description}
                  placeholder="Describe what this role is responsible for."
                  maxLength={240}
                  rows={3}
                  onChange={e => setRoleForm(current => ({ ...current, description: e.target.value }))}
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
                    {Object.values(roleForm.permissions).filter(Boolean).length} of {ROLE_PERMISSIONS.length}
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {ROLE_PERMISSIONS.map(permission => {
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
              data-testid="button-save-role"
              className="flex-1 bg-blue-600 hover:bg-blue-700"
              disabled={roleForm.name.trim().length < 2 || createRoleMutation.isPending}
              onClick={() => createRoleMutation.mutate()}
            >
              {createRoleMutation.isPending ? "Creating..." : "Create Role"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
