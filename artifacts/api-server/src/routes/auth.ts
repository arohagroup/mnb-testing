import { Router } from "express";
import { pool } from "@workspace/db";
import { verifyPassword } from "../lib/password";
import { clearSessionCookie, createSessionValue, setSessionCookie } from "../lib/session";
import { RESTAURANT_OUTLETS } from "../lib/outlets";

export const publicAuthRouter = Router();
const router = Router();

const staffProfile = (row: any) => ({
  id: row.id,
  name: row.name,
  username: row.username,
  email: row.email,
  role: row.role,
  department: row.department,
  branch: row.branch,
  outlets: Array.isArray(row.outlet_access)
    ? row.outlet_access
    : row.branch === "All Branches" ? [...RESTAURANT_OUTLETS] : [row.branch],
  permissions: row.permissions ?? {},
  moduleAccess: Array.isArray(row.module_access) ? row.module_access : null,
});

publicAuthRouter.post("/auth/login", async (req, res) => {
  const username = String(req.body?.username ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!username || !password) {
    res.status(400).json({ error: "Username and password are required.", code: "CREDENTIALS_REQUIRED" });
    return;
  }

  try {
    const { rows } = await pool.query(
       `SELECT u.id, u.name, u.username, u.email, u.role, u.department, u.branch, u.outlet_access, u.module_access, u.status,
              u.password_hash, COALESCE(r.permissions, '{}'::jsonb) AS permissions
       FROM admin_users u
       LEFT JOIN admin_roles r ON r.name = u.role
       WHERE LOWER(u.username) = $1
       LIMIT 1`,
      [username],
    );
    const row = rows[0];
    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: "Invalid username or password.", code: "INVALID_CREDENTIALS" });
      return;
    }
    if (row.status !== "Active") {
      res.status(403).json({
        error: "This staff account is inactive. Please contact an administrator.",
        code: "ACCOUNT_INACTIVE",
      });
      return;
    }

    const session = createSessionValue(row.id);
    if (!session) {
      res.status(503).json({ error: "Secure sessions are not configured.", code: "SESSION_UNAVAILABLE" });
      return;
    }
    setSessionCookie(res, session);
    await pool.query(`UPDATE admin_users SET last_login = NOW() WHERE id = $1`, [row.id]);
    res.json(staffProfile(row));
  } catch (err) {
    req.log.error({ err }, "Staff login failed");
    res.status(503).json({ error: "Login is temporarily unavailable.", code: "LOGIN_UNAVAILABLE" });
  }
});

publicAuthRouter.post("/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

router.get("/auth/me", (req, res) => {
  if (!req.staff) {
    res.status(401).json({ error: "Authentication is required.", code: "UNAUTHENTICATED" });
    return;
  }

  res.json({
    id: req.staff.id,
    name: req.staff.name,
    username: req.staff.username,
    email: req.staff.email,
    role: req.staff.role,
    department: req.staff.department,
    branch: req.staff.branch,
    outlets: req.staff.outlets,
    permissions: req.staff.permissions,
    moduleAccess: req.staff.moduleAccess,
  });
});

export default router;