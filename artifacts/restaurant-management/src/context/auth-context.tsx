import { createContext, useContext } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

export type PermissionKey =
  | "pos"
  | "menu"
  | "inventory"
  | "finance"
  | "hr"
  | "crm"
  | "delivery"
  | "reports"
  | "analytics"
  | "procurement"
  | "admin"
  | "settings"
  | "executiveDashboard";

export interface StaffUser {
  id: string;
  name: string;
  username: string;
  email: string;
  role: string;
  department: string;
  branch: string;
  outlets: string[];
  permissions: Record<PermissionKey, boolean>;
  moduleAccess: string[] | null;
}

interface AuthContextValue {
  staff: StaffUser | null;
  isLoadingStaff: boolean;
  isAuthenticated: boolean;
  error: Error | null;
  can: (permission: PermissionKey) => boolean;
  canPath: (path: string) => boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchStaff(): Promise<StaffUser> {
  const response = await fetch("/api/auth/me");
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.error || "Your restaurant access could not be verified.");
    (error as Error & { code?: string }).code = payload.code;
    throw error;
  }
  return response.json();
}

const PERMISSION_PATHS: Record<PermissionKey, string[]> = {
  pos: ["/pos-terminal", "/tables", "/invoicing", "/qr-ordering", "/kds", "/pos"],
  menu: ["/pos"],
  inventory: ["/inventory", "/warehouse", "/production"],
  finance: ["/finance"],
  hr: ["/hr"],
  crm: ["/crm"],
  delivery: ["/delivery"],
  reports: ["/reports"],
  analytics: ["/analytics"],
  procurement: ["/procurement"],
  admin: ["/admin"],
  settings: ["/settings"],
  executiveDashboard: ["/dashboard"],
};

function matchesAllowedPage(path: string, allowedPath: string) {
  return path === allowedPath;
}

function matchesPermissionGroup(path: string, permissionPrefix: string) {
  return path === permissionPrefix || path.startsWith(`${permissionPrefix}/`);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const staffQuery = useQuery({
    queryKey: ["current-staff"],
    queryFn: fetchStaff,
    retry: false,
    staleTime: 30_000,
  });

  const staff = staffQuery.data ?? null;
  const hasExplicitModuleAccess = staff?.moduleAccess !== null && staff?.moduleAccess !== undefined;
  const canPath = (path: string) => {
    if (!staff) return false;
    const normalizedPath = path.split("?")[0];
    if (normalizedPath === "/dashboard") {
      if (staff.role === "Super Admin") return true;
      if (hasExplicitModuleAccess) {
        return (staff.moduleAccess ?? []).some((item) => matchesAllowedPage(normalizedPath, item));
      }
      return staff.permissions.executiveDashboard === true;
    }
    if (normalizedPath === "/dashboard/operations" || normalizedPath === "/dashboard/roles") return true;
    if (!hasExplicitModuleAccess) return true;
    if (staff.role === "Super Admin") return true;
    return (staff.moduleAccess ?? []).some((item) => matchesAllowedPage(normalizedPath, item));
  };
  const value: AuthContextValue = {
    staff,
    isLoadingStaff: staffQuery.isPending,
    isAuthenticated: Boolean(staff),
    error: (staffQuery.error as Error | null) ?? null,
    can: (permission) => {
      if (!staff) return false;
      if (!hasExplicitModuleAccess || staff.role === "Super Admin") return Boolean(staff.permissions[permission]);
      return (staff.moduleAccess ?? []).some((item) =>
        PERMISSION_PATHS[permission].some((prefix) => matchesPermissionGroup(item, prefix)),
      );
    },
    canPath,
    login: async (username, password) => {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const error = new Error(payload.error || "Sign-in failed. Please try again.");
        (error as Error & { code?: string }).code = payload.code;
        throw error;
      }
      const staffUser = (await response.json()) as StaffUser;
      queryClient.setQueryData(["current-staff"], staffUser);
    },
    logout: async () => {
      await fetch("/api/auth/logout", { method: "POST" });
      await queryClient.cancelQueries({ queryKey: ["current-staff"] });
      queryClient.setQueryData(["current-staff"], null);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useStaffAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useStaffAuth must be used inside AuthProvider.");
  return value;
}

export function useOptionalStaffAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}