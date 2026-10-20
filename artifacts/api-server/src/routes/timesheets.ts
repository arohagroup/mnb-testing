import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

async function init() {
  await q(`
    CREATE TABLE IF NOT EXISTS timesheets (
      id TEXT PRIMARY KEY,
      employee TEXT NOT NULL,
      role TEXT DEFAULT '',
      department TEXT DEFAULT '',
      date TEXT NOT NULL,
      project TEXT DEFAULT '',
      description TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      total_hours NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'Submitted',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  const { rows } = await q(`SELECT COUNT(*) FROM timesheets`);
  if (seedDemoData && Number(rows[0].count) === 0) {
    const seeds = [
      { id: "ts1", employee: "Ahmed Al-Farsi", role: "Head Chef", department: "Kitchen", date: "15 Jun 2026", project: "Dinner Service", description: "Regular shift + prep", start_time: "14:00", end_time: "23:00", total_hours: 9, status: "Approved" },
      { id: "ts2", employee: "Sarah Johnson", role: "Waitstaff", department: "Front of House", date: "15 Jun 2026", project: "Lunch Shift", description: "Lunch service", start_time: "11:00", end_time: "16:00", total_hours: 5, status: "Submitted" },
      { id: "ts3", employee: "Mohammed Ali", role: "Delivery Driver", department: "Delivery", date: "14 Jun 2026", project: "Evening Deliveries", description: "Juffair routes", start_time: "18:00", end_time: "23:30", total_hours: 5.5, status: "Approved" },
      { id: "ts4", employee: "Fatima Noor", role: "Cashier", department: "Front of House", date: "15 Jun 2026", project: "Morning Shift", description: "Opening & register", start_time: "08:00", end_time: "14:00", total_hours: 6, status: "Draft" },
      { id: "ts5", employee: "Raj Patel", role: "Line Cook", department: "Kitchen", date: "14 Jun 2026", project: "Prep Shift", description: "Vegetable and meat prep", start_time: "07:00", end_time: "16:00", total_hours: 9, status: "Approved" },
      { id: "ts6", employee: "Elena Rodriguez", role: "Restaurant Manager", department: "Management", date: "15 Jun 2026", project: "Full Day", description: "Admin and dinner service", start_time: "10:00", end_time: "20:00", total_hours: 10, status: "Submitted" },
      { id: "ts7", employee: "Omar Hassan", role: "Waitstaff", department: "Front of House", date: "13 Jun 2026", project: "Dinner Service", description: "Arrived late due to traffic", start_time: "18:30", end_time: "23:30", total_hours: 5, status: "Rejected" },
      { id: "ts8", employee: "Ahmed Al-Farsi", role: "Head Chef", department: "Kitchen", date: "14 Jun 2026", project: "Menu Planning", description: "New summer menu tasting", start_time: "10:00", end_time: "19:00", total_hours: 9, status: "Approved" },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO timesheets (id,employee,role,department,date,project,description,start_time,end_time,total_hours,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
        [s.id, s.employee, s.role, s.department, s.date, s.project, s.description, s.start_time, s.end_time, s.total_hours, s.status]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

router.get("/timesheets", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM timesheets ORDER BY created_at DESC`);
    res.json(rows.map(r => ({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status,
    })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/timesheets", async (req, res) => {
  try {
    const b = req.body;
    const id = `ts${Date.now()}`;
    const { rows } = await q(
      `INSERT INTO timesheets (id,employee,role,department,date,project,description,start_time,end_time,total_hours,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [id, b.employee, b.role ?? "", b.department ?? "", b.date, b.project ?? "Regular Shift",
       b.description ?? "", b.startTime, b.endTime, b.totalHours ?? 0, "Submitted"]
    );
    const r = rows[0];
    res.status(201).json({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/timesheets/:id/status", async (req, res) => {
  try {
    const { rows } = await q(
      `UPDATE timesheets SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [req.body.status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const r = rows[0];
    res.json({
      id: r.id, employee: r.employee, role: r.role, department: r.department,
      date: r.date, project: r.project, description: r.description,
      startTime: r.start_time, endTime: r.end_time,
      totalHours: Number(r.total_hours), status: r.status,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
