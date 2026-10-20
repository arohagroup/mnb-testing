import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

// Create table + seed on startup
async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS shifts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      assigned_employees JSONB DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Seed 4 default shifts if table is empty
  const { rows } = await q(`SELECT COUNT(*) FROM shifts`);
  if (seedDemoData && Number(rows[0].count) === 0) {
    const seeds = [
      { id: "s1", name: "Morning Shift", start_time: "06:00", end_time: "14:00",
        employees: [{ id: "8", name: "Grace Reyes", role: "Cashier" }, { id: "12", name: "Ravi Patel", role: "Prep Cook" }] },
      { id: "s2", name: "Afternoon Shift", start_time: "14:00", end_time: "22:00",
        employees: [{ id: "3", name: "Maria Santos", role: "Waitstaff" }, { id: "9", name: "Bishal Gurung", role: "Line Cook" }] },
      { id: "s3", name: "Evening Shift", start_time: "16:00", end_time: "00:00",
        employees: [{ id: "1", name: "Mohammed Al-Dosari", role: "Manager" }, { id: "2", name: "Rajesh Kumar", role: "Head Chef" }, { id: "4", name: "Prakash Thapa", role: "Driver" }] },
      { id: "s4", name: "Night Shift", start_time: "22:00", end_time: "06:00",
        employees: [{ id: "6", name: "Fatima Noor", role: "Manager" }] },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO shifts (id, name, start_time, end_time, assigned_employees) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [s.id, s.name, s.start_time, s.end_time, JSON.stringify(s.employees)]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

router.get("/shifts", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM shifts ORDER BY start_time`);
    res.json(rows.map(r => ({
      id: r.id,
      name: r.name,
      startTime: r.start_time,
      endTime: r.end_time,
      assignedEmployees: r.assigned_employees ?? [],
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/shifts", async (req, res) => {
  try {
    const { name, startTime, endTime } = req.body;
    const id = `s${Date.now()}`;
    const { rows } = await q(
      `INSERT INTO shifts (id, name, start_time, end_time, assigned_employees) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, name, startTime, endTime, JSON.stringify([])]
    );
    const r = rows[0];
    res.status(201).json({ id: r.id, name: r.name, startTime: r.start_time, endTime: r.end_time, assignedEmployees: r.assigned_employees ?? [] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/shifts/:id", async (req, res) => {
  try {
    const { name, startTime, endTime, assignedEmployees } = req.body;
    const { rows } = await q(
      `UPDATE shifts SET name=$1, start_time=$2, end_time=$3, assigned_employees=$4, updated_at=NOW() WHERE id=$5 RETURNING *`,
      [name, startTime, endTime, JSON.stringify(assignedEmployees ?? []), req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const r = rows[0];
    res.json({ id: r.id, name: r.name, startTime: r.start_time, endTime: r.end_time, assignedEmployees: r.assigned_employees ?? [] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.delete("/shifts/:id", async (req, res) => {
  try {
    await q(`DELETE FROM shifts WHERE id=$1`, [req.params.id]);
    res.json({ ok: true });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
