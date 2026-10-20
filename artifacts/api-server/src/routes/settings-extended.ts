import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);

const paymentMethodSeed = [
  { id:"pm-1", name:"Cash", type:"cash", enabled:true, fee_type:"none", fee_value:0, icon:"banknote", description:"Physical cash payment", sort_order:1 },
  { id:"pm-2", name:"Credit / Debit Card", type:"card", enabled:true, fee_type:"percentage", fee_value:1.5, icon:"credit-card", description:"Visa, Mastercard, Amex", sort_order:2 },
  { id:"pm-3", name:"Benefit Pay", type:"benefit", enabled:true, fee_type:"none", fee_value:0, icon:"smartphone", description:"Bahrain's national payment scheme", sort_order:3 },
  { id:"pm-4", name:"Online Payment", type:"online", enabled:true, fee_type:"percentage", fee_value:2.0, icon:"globe", description:"Payment gateway — Tap Payments", sort_order:4 },
  { id:"pm-5", name:"Corporate Account", type:"corporate", enabled:true, fee_type:"none", fee_value:0, icon:"building", description:"Invoiced to registered corporate accounts", sort_order:5 },
  { id:"pm-6", name:"Voucher / Gift Card", type:"voucher", enabled:true, fee_type:"none", fee_value:0, icon:"tag", description:"Pre-loaded gift cards and promotional vouchers", sort_order:6 },
  { id:"pm-7", name:"Apple Pay", type:"apple_pay", enabled:false, fee_type:"percentage", fee_value:1.5, icon:"smartphone", description:"Apple Pay via NFC", sort_order:7 },
  { id:"pm-8", name:"Crypto", type:"crypto", enabled:false, fee_type:"percentage", fee_value:1.0, icon:"bitcoin", description:"Bitcoin and select stablecoins", sort_order:8 },
];

export async function ensurePaymentMethodsTable(): Promise<void> {
  await q(`CREATE TABLE IF NOT EXISTS payment_methods (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL,
    enabled     BOOLEAN NOT NULL DEFAULT true,
    fee_type    TEXT NOT NULL DEFAULT 'none',
    fee_value   NUMERIC(5,2) NOT NULL DEFAULT 0,
    icon        TEXT NOT NULL DEFAULT 'card',
    description TEXT NOT NULL DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0
  )`);
  for (const method of paymentMethodSeed) {
    await q(
      `INSERT INTO payment_methods (id,name,type,enabled,fee_type,fee_value,icon,description,sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [method.id, method.name, method.type, method.enabled, method.fee_type, method.fee_value, method.icon, method.description, method.sort_order],
    );
  }
}

/* ─── INIT ─── */
async function init() {
  // Restaurant Configuration (JSONB sections)
  await q(`CREATE TABLE IF NOT EXISTS restaurant_config (
    section TEXT PRIMARY KEY,
    data    JSONB NOT NULL DEFAULT '{}'
  )`);

  await ensurePaymentMethodsTable();

  // Tax & VAT Settings (JSONB sections)
  await q(`CREATE TABLE IF NOT EXISTS tax_settings (
    section TEXT PRIMARY KEY,
    data    JSONB NOT NULL DEFAULT '{}'
  )`);

  // Notification Settings (JSONB sections)
  await q(`CREATE TABLE IF NOT EXISTS notification_settings (
    section TEXT PRIMARY KEY,
    data    JSONB NOT NULL DEFAULT '{}'
  )`);

  /* ── Seed restaurant_config ── */
  const rcSeed: Record<string, any> = {
    general: {
      restaurantName: "Al Zain Restaurant Group",
      tagline: "Authentic Flavors, Modern Experience",
      cuisine: "Middle Eastern & International",
      seatingCapacity: 180,
      tableCount: 32,
      operatingHours: {
        mon: { open: "10:00", close: "23:30" },
        tue: { open: "10:00", close: "23:30" },
        wed: { open: "10:00", close: "23:30" },
        thu: { open: "10:00", close: "00:00" },
        fri: { open: "12:00", close: "00:00" },
        sat: { open: "10:00", close: "00:00" },
        sun: { open: "10:00", close: "23:30" },
      },
    },
    ordering: {
      enableDineIn: true,
      enableTakeaway: true,
      enableDelivery: true,
      enableQrOrdering: true,
      orderPrefix: "ORD",
      orderNumberDigits: 4,
      defaultPrepTime: 20,
      autoConfirmOrders: false,
      allowOrderEditing: true,
      maxTableWaitMinutes: 15,
    },
    kitchen: {
      enableKds: true,
      kdsAlertAfterMinutes: 12,
      enableCourseManagement: true,
      defaultCourseDelay: 5,
      printerEnabled: true,
      printerName: "Kitchen Printer 1",
      soundAlerts: true,
      autoAdvanceStatus: false,
    },
    display: {
      primaryColor: "#1a3c5e",
      accentColor: "#d4a843",
      logoUrl: "",
      receiptHeader: "Thank you for dining with us!",
      receiptFooter: "Al Zain Restaurant Group — www.alzain-group.bh",
      showCalories: false,
      showAllergens: true,
      tableTentEnabled: true,
    },
  };
  for (const [section, data] of Object.entries(rcSeed)) {
    await q(`INSERT INTO restaurant_config (section, data) VALUES ($1, $2)
             ON CONFLICT (section) DO NOTHING`, [section, JSON.stringify(data)]);
  }

  /* ── Seed tax_settings ── */
  const taxSeed: Record<string, any> = {
    vat: {
      vatRegistered: true,
      vatNumber: "200011122200002",
      vatRate: 10,
      vatInclusive: false,
      applyVatToDelivery: true,
      applyVatToServiceCharge: false,
      vatStartDate: "2020-01-01",
    },
    service: {
      serviceChargeEnabled: true,
      serviceChargeRate: 5,
      serviceChargeLabel: "Service Charge",
      applyToTakeaway: false,
      applyToDelivery: false,
    },
    categories: {
      food: 10,
      beverages: 10,
      alcohol: 0,
      tobacco: 100,
      delivery_fee: 10,
    },
    rounding: {
      enabled: true,
      method: "nearest_0.1",
      roundingNote: "Prices rounded to nearest 0.100 BHD",
    },
  };
  for (const [section, data] of Object.entries(taxSeed)) {
    await q(`INSERT INTO tax_settings (section, data) VALUES ($1, $2)
             ON CONFLICT (section) DO NOTHING`, [section, JSON.stringify(data)]);
  }

  /* ── Seed notification_settings ── */
  const notifSeed: Record<string, any> = {
    channels: {
      emailEnabled: true,
      smsEnabled: true,
      pushEnabled: true,
      whatsappEnabled: false,
      defaultEmail: "alerts@alzain-group.bh",
      smsProvider: "Bahrain SMS Gateway",
    },
    orders: {
      newOrder: { email: true, sms: false, push: true },
      orderReady: { email: false, sms: true, push: true },
      orderCancelled: { email: true, sms: true, push: true },
      orderDelayed: { email: true, sms: true, push: false },
      deliveryDispatched: { email: false, sms: true, push: true },
    },
    inventory: {
      lowStockAlert: { email: true, sms: false, push: true },
      lowStockThreshold: 10,
      outOfStock: { email: true, sms: true, push: true },
      warehouseReceived: { email: true, sms: false, push: false },
      expiryWarningDays: 3,
    },
    finance: {
      dailyRevenueSummary: { email: true, sms: false, push: false },
      summaryTime: "23:00",
      largeTransaction: { email: true, sms: false, push: true },
      largeTransactionThreshold: 500,
      invoiceOverdue: { email: true, sms: true, push: false },
    },
    hr: {
      attendanceAbsence: { email: true, sms: false, push: false },
      leaveRequest: { email: true, sms: false, push: true },
      payrollProcessed: { email: true, sms: false, push: false },
      birthdayReminder: { email: true, sms: false, push: false },
    },
    system: {
      systemErrors: { email: true, sms: false, push: true },
      backupComplete: { email: true, sms: false, push: false },
      loginFromNewDevice: { email: true, sms: true, push: true },
      weeklyReport: { email: true, sms: false, push: false },
      weeklyReportDay: "Monday",
    },
  };
  for (const [section, data] of Object.entries(notifSeed)) {
    await q(`INSERT INTO notification_settings (section, data) VALUES ($1, $2)
             ON CONFLICT (section) DO NOTHING`, [section, JSON.stringify(data)]);
  }
}

if (process.env.NODE_ENV !== "production") init().catch(console.error);

/* ═══════════════════════ RESTAURANT CONFIG ═══════════════════════ */
router.get("/settings/restaurant-config", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT section, data FROM restaurant_config ORDER BY section`);
    const result: Record<string, any> = {};
    rows.forEach(r => { result[r.section] = r.data; });
    res.json(result);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/settings/restaurant-config/:section", async (req, res) => {
  try {
    const { section } = req.params;
    const { rows } = await q(
      `INSERT INTO restaurant_config (section, data) VALUES ($1, $2)
       ON CONFLICT (section) DO UPDATE SET data = EXCLUDED.data RETURNING *`,
      [section, JSON.stringify(req.body)]
    );
    res.json(rows[0].data);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ═══════════════════════ PAYMENT METHODS ═══════════════════════ */
router.get("/settings/payment-methods", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM payment_methods ORDER BY sort_order`);
    res.json(rows.map(row => ({ ...row, fee_value: Number(row.fee_value) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/settings/payment-methods/:id/toggle", async (req, res) => {
  try {
    const { rows } = await q(
      `UPDATE payment_methods SET enabled = NOT enabled WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/settings/payment-methods/:id", async (req, res) => {
  try {
    const { name, fee_type, fee_value, description } = req.body;
    const { rows } = await q(
      `UPDATE payment_methods SET name=$1, fee_type=$2, fee_value=$3, description=$4
       WHERE id=$5 RETURNING *`,
      [name, fee_type, fee_value, description, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(rows[0]);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ═══════════════════════ TAX & VAT SETTINGS ═══════════════════════ */
router.get("/settings/tax", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT section, data FROM tax_settings ORDER BY section`);
    const result: Record<string, any> = {};
    rows.forEach(r => { result[r.section] = r.data; });
    res.json(result);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/settings/tax/:section", async (req, res) => {
  try {
    const { section } = req.params;
    const { rows } = await q(
      `INSERT INTO tax_settings (section, data) VALUES ($1, $2)
       ON CONFLICT (section) DO UPDATE SET data = EXCLUDED.data RETURNING *`,
      [section, JSON.stringify(req.body)]
    );
    res.json(rows[0].data);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ═══════════════════════ NOTIFICATION SETTINGS ═══════════════════════ */
router.get("/settings/notifications-config", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT section, data FROM notification_settings ORDER BY section`);
    const result: Record<string, any> = {};
    rows.forEach(r => { result[r.section] = r.data; });
    res.json(result);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/settings/notifications-config/:section", async (req, res) => {
  try {
    const { section } = req.params;
    const { rows } = await q(
      `INSERT INTO notification_settings (section, data) VALUES ($1, $2)
       ON CONFLICT (section) DO UPDATE SET data = EXCLUDED.data RETURNING *`,
      [section, JSON.stringify(req.body)]
    );
    res.json(rows[0].data);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
