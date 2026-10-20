import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

/* ─── TABLE SETUP ─── */
async function init() {
  // Loyalty points ledger
  await q(`
    CREATE TABLE IF NOT EXISTS crm_loyalty (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      tier TEXT DEFAULT 'Bronze',
      points_earned INTEGER DEFAULT 0,
      points_redeemed INTEGER DEFAULT 0,
      points_balance INTEGER DEFAULT 0,
      total_spend NUMERIC(10,2) DEFAULT 0,
      member_since DATE DEFAULT CURRENT_DATE,
      last_activity DATE DEFAULT CURRENT_DATE,
      branch TEXT DEFAULT 'Restaurant 1',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Points transactions log
  await q(`
    CREATE TABLE IF NOT EXISTS crm_loyalty_transactions (
      id TEXT PRIMARY KEY,
      loyalty_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      type TEXT NOT NULL,
      points INTEGER NOT NULL,
      description TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Membership plans
  await q(`
    CREATE TABLE IF NOT EXISTS crm_membership_plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price_monthly NUMERIC(10,2) DEFAULT 0,
      price_annual NUMERIC(10,2) DEFAULT 0,
      benefits JSONB DEFAULT '[]',
      color TEXT DEFAULT 'bg-blue-500',
      badge TEXT DEFAULT '🥉',
      active BOOLEAN DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Member subscriptions
  await q(`
    CREATE TABLE IF NOT EXISTS crm_memberships (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status TEXT DEFAULT 'Active',
      billing_cycle TEXT DEFAULT 'Monthly',
      amount_paid NUMERIC(10,2) DEFAULT 0,
      branch TEXT DEFAULT 'Restaurant 1',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Customer feedback
  await q(`
    CREATE TABLE IF NOT EXISTS crm_feedback (
      id TEXT PRIMARY KEY,
      customer_name TEXT NOT NULL,
      customer_phone TEXT DEFAULT '',
      branch TEXT DEFAULT 'Restaurant 1',
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      category TEXT DEFAULT 'General',
      comment TEXT DEFAULT '',
      sentiment TEXT DEFAULT 'Neutral',
      status TEXT DEFAULT 'New',
      platform TEXT DEFAULT 'In-Store',
      responded_by TEXT DEFAULT '',
      response TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  /* ─── SEED LOYALTY ─── */
  const { rows: lc } = await q(`SELECT COUNT(*) FROM crm_loyalty`);
  if (seedDemoData && Number(lc[0].count) === 0) {
    const members = [
      { id:"loy-001", cid:"C-001", name:"Ahmed Al-Rashidi",   phone:"+973-3312-8821", email:"ahmed@example.com",   tier:"Platinum", earned:12400, redeemed:3200, spend:2480.00, since:"2024-01-15", last:"2026-08-11", branch:"Restaurant 1" },
      { id:"loy-002", cid:"C-002", name:"Fatima Al-Dosari",   phone:"+973-3445-9012", email:"fatima@example.com",  tier:"Gold",     earned:7800,  redeemed:1500, spend:1560.00, since:"2024-03-20", last:"2026-08-10", branch:"Restaurant 2" },
      { id:"loy-003", cid:"C-003", name:"Mohammed Hassan",    phone:"+973-3567-1234", email:"mhassen@example.com", tier:"Gold",     earned:6200,  redeemed:800,  spend:1240.00, since:"2024-05-01", last:"2026-08-09", branch:"Restaurant 1" },
      { id:"loy-004", cid:"C-004", name:"Sarah Al-Khalifa",   phone:"+973-3678-2345", email:"sarah@example.com",   tier:"Silver",   earned:3400,  redeemed:400,  spend:680.00,  since:"2024-07-10", last:"2026-08-08", branch:"Restaurant 3" },
      { id:"loy-005", cid:"C-005", name:"Omar Abdulrahman",   phone:"+973-3789-3456", email:"omar@example.com",    tier:"Silver",   earned:2900,  redeemed:200,  spend:580.00,  since:"2024-08-05", last:"2026-08-07", branch:"Restaurant 2" },
      { id:"loy-006", cid:"C-006", name:"Layla Mahmoud",      phone:"+973-3890-4567", email:"layla@example.com",   tier:"Bronze",   earned:1200,  redeemed:0,    spend:240.00,  since:"2025-01-12", last:"2026-08-05", branch:"Restaurant 1" },
      { id:"loy-007", cid:"C-007", name:"Khalid Al-Zain",     phone:"+973-3901-5678", email:"khalid@example.com",  tier:"Gold",     earned:5500,  redeemed:1000, spend:1100.00, since:"2024-06-18", last:"2026-08-06", branch:"Restaurant 3" },
      { id:"loy-008", cid:"C-008", name:"Noura Al-Buainain",  phone:"+973-3012-6789", email:"noura@example.com",   tier:"Bronze",   earned:800,   redeemed:0,    spend:160.00,  since:"2025-03-22", last:"2026-07-30", branch:"Restaurant 1" },
      { id:"loy-009", cid:"C-009", name:"Yusuf Al-Musawi",    phone:"+973-3123-7890", email:"yusuf@example.com",   tier:"Silver",   earned:3100,  redeemed:300,  spend:620.00,  since:"2024-09-01", last:"2026-08-04", branch:"Restaurant 2" },
      { id:"loy-010", cid:"C-010", name:"Reem Hassan",        phone:"+973-3234-8901", email:"reem@example.com",    tier:"Platinum", earned:15800, redeemed:5000, spend:3160.00, since:"2023-11-05", last:"2026-08-11", branch:"Restaurant 1" },
      { id:"loy-011", cid:"C-011", name:"Tariq Al-Madani",    phone:"+973-3345-9012", email:"tariq@example.com",   tier:"Bronze",   earned:600,   redeemed:0,    spend:120.00,  since:"2025-06-01", last:"2026-07-15", branch:"Restaurant 3" },
      { id:"loy-012", cid:"C-012", name:"Hessa Al-Najjar",    phone:"+973-3456-0123", email:"hessa@example.com",   tier:"Gold",     earned:8900,  redeemed:2200, spend:1780.00, since:"2024-02-28", last:"2026-08-09", branch:"Restaurant 2" },
    ];
    for (const m of members) {
      const bal = m.earned - m.redeemed;
      await q(
        `INSERT INTO crm_loyalty (id,customer_id,customer_name,phone,email,tier,points_earned,points_redeemed,points_balance,total_spend,member_since,last_activity,branch)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING`,
        [m.id,m.cid,m.name,m.phone,m.email,m.tier,m.earned,m.redeemed,bal,m.spend,m.since,m.last,m.branch]
      );
    }
    // Seed a few transactions
    const txns = [
      { id:"lt-001", lid:"loy-001", name:"Ahmed Al-Rashidi",  type:"Earned",   pts:500,  desc:"Dine-in purchase BD 50.00" },
      { id:"lt-002", lid:"loy-001", name:"Ahmed Al-Rashidi",  type:"Redeemed", pts:-200, desc:"Redeemed for discount" },
      { id:"lt-003", lid:"loy-002", name:"Fatima Al-Dosari",  type:"Earned",   pts:300,  desc:"Delivery order BD 30.00" },
      { id:"lt-004", lid:"loy-010", name:"Reem Hassan",       type:"Earned",   pts:1000, desc:"Corporate event booking" },
      { id:"lt-005", lid:"loy-010", name:"Reem Hassan",       type:"Redeemed", pts:-500, desc:"Free meal redemption" },
      { id:"lt-006", lid:"loy-012", name:"Hessa Al-Najjar",   type:"Earned",   pts:400,  desc:"Takeaway order BD 40.00" },
      { id:"lt-007", lid:"loy-007", name:"Khalid Al-Zain",    type:"Earned",   pts:250,  desc:"Dine-in purchase BD 25.00" },
      { id:"lt-008", lid:"loy-003", name:"Mohammed Hassan",   type:"Bonus",    pts:200,  desc:"Birthday bonus points" },
    ];
    for (const t of txns) {
      await q(
        `INSERT INTO crm_loyalty_transactions (id,loyalty_id,customer_name,type,points,description) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [t.id,t.lid,t.name,t.type,t.pts,t.desc]
      );
    }
  }

  /* ─── SEED MEMBERSHIP PLANS ─── */
  const { rows: pc } = await q(`SELECT COUNT(*) FROM crm_membership_plans`);
  if (seedDemoData && Number(pc[0].count) === 0) {
    const plans = [
      { id:"plan-bronze", name:"Bronze Club",   desc:"Perfect for occasional diners", monthly:5.00,  annual:50.00,  color:"bg-orange-700", badge:"🥉",
        benefits:["5% discount on all orders","Birthday treat","Priority reservation","Monthly newsletter"] },
      { id:"plan-silver", name:"Silver Club",   desc:"For regular guests who love us", monthly:12.00, annual:120.00, color:"bg-gray-400",   badge:"🥈",
        benefits:["10% discount on all orders","Free delivery on Talabat/Jahez","Birthday treat + free dessert","Priority reservation","Exclusive member events","Monthly newsletter"] },
      { id:"plan-gold",   name:"Gold Club",     desc:"Our premium loyalty experience", monthly:25.00, annual:250.00, color:"bg-yellow-500", badge:"🥇",
        benefits:["15% discount on all orders","Free delivery always","Birthday 3-course meal","VIP reservation","Exclusive events + chef's table access","Dedicated account manager","Quarterly gift hamper"] },
      { id:"plan-vip",    name:"VIP Platinum",  desc:"The ultimate restaurant membership", monthly:50.00, annual:500.00, color:"bg-purple-600", badge:"💎",
        benefits:["20% discount on all orders","Free delivery always","Private dining room access","Monthly chef's special dinner","Dedicated concierge","Quarterly luxury gift","Annual gala invitation","Name on VIP board"] },
    ];
    for (const p of plans) {
      await q(
        `INSERT INTO crm_membership_plans (id,name,description,price_monthly,price_annual,benefits,color,badge)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [p.id,p.name,p.desc,p.monthly,p.annual,JSON.stringify(p.benefits),p.color,p.badge]
      );
    }
  }

  /* ─── SEED MEMBERSHIPS ─── */
  const { rows: mc } = await q(`SELECT COUNT(*) FROM crm_memberships`);
  if (seedDemoData && Number(mc[0].count) === 0) {
    const subs = [
      { id:"mem-001", cid:"C-001", name:"Ahmed Al-Rashidi",  phone:"+973-3312-8821", plan:"plan-gold",   pname:"Gold Club",    start:"2026-01-01", end:"2026-12-31", status:"Active",   cycle:"Annual",  amt:250.00, branch:"Restaurant 1" },
      { id:"mem-002", cid:"C-002", name:"Fatima Al-Dosari",  phone:"+973-3445-9012", plan:"plan-silver", pname:"Silver Club",  start:"2026-04-01", end:"2026-09-30", status:"Active",   cycle:"Monthly", amt:12.00,  branch:"Restaurant 2" },
      { id:"mem-003", cid:"C-003", name:"Mohammed Hassan",   phone:"+973-3567-1234", plan:"plan-silver", pname:"Silver Club",  start:"2026-03-01", end:"2027-02-28", status:"Active",   cycle:"Annual",  amt:120.00, branch:"Restaurant 1" },
      { id:"mem-004", cid:"C-004", name:"Sarah Al-Khalifa",  phone:"+973-3678-2345", plan:"plan-bronze", pname:"Bronze Club",  start:"2026-06-01", end:"2026-08-31", status:"Expiring", cycle:"Monthly", amt:5.00,   branch:"Restaurant 3" },
      { id:"mem-005", cid:"C-005", name:"Omar Abdulrahman",  phone:"+973-3789-3456", plan:"plan-bronze", pname:"Bronze Club",  start:"2026-05-01", end:"2026-07-31", status:"Expired",  cycle:"Monthly", amt:5.00,   branch:"Restaurant 2" },
      { id:"mem-006", cid:"C-007", name:"Khalid Al-Zain",    phone:"+973-3901-5678", plan:"plan-gold",   pname:"Gold Club",    start:"2026-02-01", end:"2027-01-31", status:"Active",   cycle:"Annual",  amt:250.00, branch:"Restaurant 3" },
      { id:"mem-007", cid:"C-009", name:"Yusuf Al-Musawi",   phone:"+973-3123-7890", plan:"plan-silver", pname:"Silver Club",  start:"2026-07-01", end:"2026-07-31", status:"Active",   cycle:"Monthly", amt:12.00,  branch:"Restaurant 2" },
      { id:"mem-008", cid:"C-010", name:"Reem Hassan",       phone:"+973-3234-8901", plan:"plan-vip",    pname:"VIP Platinum", start:"2025-08-01", end:"2026-07-31", status:"Expired",  cycle:"Annual",  amt:500.00, branch:"Restaurant 1" },
      { id:"mem-009", cid:"C-012", name:"Hessa Al-Najjar",   phone:"+973-3456-0123", plan:"plan-gold",   pname:"Gold Club",    start:"2026-08-01", end:"2027-07-31", status:"Active",   cycle:"Annual",  amt:250.00, branch:"Restaurant 2" },
      { id:"mem-010", cid:"C-010", name:"Reem Hassan",       phone:"+973-3234-8901", plan:"plan-vip",    pname:"VIP Platinum", start:"2026-08-01", end:"2027-07-31", status:"Active",   cycle:"Annual",  amt:500.00, branch:"Restaurant 1" },
    ];
    for (const s of subs) {
      await q(
        `INSERT INTO crm_memberships (id,customer_id,customer_name,phone,plan_id,plan_name,start_date,end_date,status,billing_cycle,amount_paid,branch)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING`,
        [s.id,s.cid,s.name,s.phone,s.plan,s.pname,s.start,s.end,s.status,s.cycle,s.amt,s.branch]
      );
    }
  }

  /* ─── SEED FEEDBACK ─── */
  const { rows: fc } = await q(`SELECT COUNT(*) FROM crm_feedback`);
  if (seedDemoData && Number(fc[0].count) === 0) {
    const feedbacks = [
      { id:"fb-001", name:"Ahmed Al-Rashidi",  phone:"+973-3312-8821", branch:"Restaurant 1", rating:5, cat:"Food Quality",  comment:"The grilled lamb chops were absolutely divine. Best I've had in Bahrain!",                         sentiment:"Positive", status:"Reviewed", platform:"Google"    },
      { id:"fb-002", name:"Fatima Al-Dosari",  phone:"+973-3445-9012", branch:"Restaurant 2", rating:4, cat:"Service",       comment:"Staff were very attentive and friendly. Will definitely come back.",                                 sentiment:"Positive", status:"Reviewed", platform:"Talabat"   },
      { id:"fb-003", name:"Mohammed Hassan",   phone:"+973-3567-1234", branch:"Restaurant 1", rating:2, cat:"Delivery",      comment:"Delivery took 75 minutes and food arrived cold. Very disappointed.",                                  sentiment:"Negative", status:"Resolved", platform:"Jahez"     },
      { id:"fb-004", name:"Sarah Al-Khalifa",  phone:"+973-3678-2345", branch:"Restaurant 3", rating:5, cat:"Ambiance",      comment:"Beautiful interior, great atmosphere for a family dinner. Highly recommended.",                        sentiment:"Positive", status:"New",      platform:"In-Store"  },
      { id:"fb-005", name:"Omar Abdulrahman",  phone:"+973-3789-3456", branch:"Restaurant 2", rating:3, cat:"Value",         comment:"Food was good but prices are a bit high for the portion sizes.",                                      sentiment:"Neutral",  status:"New",      platform:"In-Store"  },
      { id:"fb-006", name:"Layla Mahmoud",     phone:"+973-3890-4567", branch:"Restaurant 1", rating:5, cat:"Food Quality",  comment:"The chicken mandi is phenomenal! Perfectly spiced and so tender.",                                    sentiment:"Positive", status:"Reviewed", platform:"Google"    },
      { id:"fb-007", name:"Khalid Al-Zain",    phone:"+973-3901-5678", branch:"Restaurant 3", rating:1, cat:"Service",       comment:"Waited 30 minutes to be seated despite having a reservation. Very poor experience.",                   sentiment:"Negative", status:"Resolved", platform:"In-Store"  },
      { id:"fb-008", name:"Noura Al-Buainain", phone:"+973-3012-6789", branch:"Restaurant 1", rating:4, cat:"Food Quality",  comment:"Really enjoyed the shawarma wraps. The garlic sauce is addictive!",                                   sentiment:"Positive", status:"New",      platform:"Talabat"   },
      { id:"fb-009", name:"Yusuf Al-Musawi",   phone:"+973-3123-7890", branch:"Restaurant 2", rating:3, cat:"Delivery",      comment:"Packaging was a bit messy but food taste was fine.",                                                  sentiment:"Neutral",  status:"New",      platform:"Jahez"     },
      { id:"fb-010", name:"Reem Hassan",       phone:"+973-3234-8901", branch:"Restaurant 1", rating:5, cat:"Service",       comment:"The team remembered my birthday and surprised me with a complimentary cake. Outstanding service!",    sentiment:"Positive", status:"Reviewed", platform:"In-Store"  },
      { id:"fb-011", name:"Tariq Al-Madani",   phone:"+973-3345-9012", branch:"Restaurant 3", rating:2, cat:"Food Quality",  comment:"The biryani was undercooked and the rice was hard. Expected better.",                                  sentiment:"Negative", status:"New",      platform:"Google"    },
      { id:"fb-012", name:"Hessa Al-Najjar",   phone:"+973-3456-0123", branch:"Restaurant 2", rating:5, cat:"Ambiance",      comment:"Lovely setup for our team lunch. Professional service and great menu variety.",                        sentiment:"Positive", status:"Reviewed", platform:"In-Store"  },
      { id:"fb-013", name:"Faisal Al-Qasim",   phone:"+973-3567-1234", branch:"Restaurant 1", rating:4, cat:"Value",         comment:"Good value for the quality. The lunch special is very reasonable.",                                    sentiment:"Positive", status:"New",      platform:"In-Store"  },
      { id:"fb-014", name:"Maryam Al-Bakr",    phone:"+973-3678-2345", branch:"Restaurant 2", rating:1, cat:"Delivery",      comment:"Wrong order delivered and couldn't reach support for 20 minutes. Unacceptable.",                       sentiment:"Negative", status:"Resolved", platform:"Talabat"   },
      { id:"fb-015", name:"Jassim Al-Kuwari",  phone:"+973-3789-3456", branch:"Restaurant 3", rating:5, cat:"Food Quality",  comment:"Exceptional quality every time. The mixed grill platter is my go-to order.",                          sentiment:"Positive", status:"Reviewed", platform:"Google"    },
      { id:"fb-016", name:"Dana Al-Khalili",   phone:"+973-3890-4567", branch:"Restaurant 1", rating:4, cat:"Service",       comment:"Staff were helpful and the ordering process was smooth.",                                              sentiment:"Positive", status:"New",      platform:"In-Store"  },
      { id:"fb-017", name:"Rashid Al-Subaie",  phone:"+973-3901-5678", branch:"Restaurant 2", rating:3, cat:"Value",         comment:"Decent food but the bill came higher than expected. Transparent pricing needed.",                      sentiment:"Neutral",  status:"New",      platform:"In-Store"  },
      { id:"fb-018", name:"Noor Al-Fardan",    phone:"+973-3012-6789", branch:"Restaurant 1", rating:5, cat:"Food Quality",  comment:"The pasta was cooked to perfection and the tiramisu dessert was a dream!",                             sentiment:"Positive", status:"New",      platform:"In-Store"  },
      { id:"fb-019", name:"Hamad Al-Thani",    phone:"+973-3123-7890", branch:"Restaurant 3", rating:2, cat:"Service",       comment:"Staff seemed undertrained and the order was mixed up twice.",                                          sentiment:"Negative", status:"New",      platform:"In-Store"  },
      { id:"fb-020", name:"Aisha Al-Mannai",   phone:"+973-3234-8901", branch:"Restaurant 1", rating:4, cat:"Ambiance",      comment:"Clean, well-lit and comfortable seating. Great place for a business lunch.",                           sentiment:"Positive", status:"Reviewed", platform:"Google"    },
    ];
    const dates = [
      "2026-08-11","2026-08-11","2026-08-10","2026-08-10","2026-08-09",
      "2026-08-09","2026-08-08","2026-08-08","2026-08-07","2026-08-07",
      "2026-08-06","2026-08-06","2026-08-05","2026-08-05","2026-08-04",
      "2026-08-04","2026-08-03","2026-08-03","2026-08-02","2026-08-02",
    ];
    for (let i = 0; i < feedbacks.length; i++) {
      const f = feedbacks[i];
      await q(
        `INSERT INTO crm_feedback (id,customer_name,customer_phone,branch,rating,category,comment,sentiment,status,platform,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
        [f.id,f.name,f.phone,f.branch,f.rating,f.cat,f.comment,f.sentiment,f.status,f.platform,`${dates[i]}T10:00:00+03:00`]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

/* ─── MAPPERS ─── */
const mapLoy = (r: any) => ({
  id:r.id, customerId:r.customer_id, customerName:r.customer_name, phone:r.phone, email:r.email,
  tier:r.tier, pointsEarned:Number(r.points_earned), pointsRedeemed:Number(r.points_redeemed),
  pointsBalance:Number(r.points_balance), totalSpend:Number(r.total_spend),
  memberSince:r.member_since, lastActivity:r.last_activity, branch:r.branch,
});
const mapPlan = (r: any) => ({
  id:r.id, name:r.name, description:r.description,
  priceMonthly:Number(r.price_monthly), priceAnnual:Number(r.price_annual),
  benefits:r.benefits, color:r.color, badge:r.badge, active:r.active,
});
const mapMem = (r: any) => ({
  id:r.id, customerId:r.customer_id, customerName:r.customer_name, phone:r.phone,
  planId:r.plan_id, planName:r.plan_name, startDate:r.start_date, endDate:r.end_date,
  status:r.status, billingCycle:r.billing_cycle, amountPaid:Number(r.amount_paid), branch:r.branch,
  createdAt:r.created_at,
});
const mapFb = (r: any) => ({
  id:r.id, customerName:r.customer_name, customerPhone:r.customer_phone, branch:r.branch,
  rating:Number(r.rating), category:r.category, comment:r.comment,
  sentiment:r.sentiment, status:r.status, platform:r.platform,
  respondedBy:r.responded_by, response:r.response, createdAt:r.created_at,
});

/* ─── LOYALTY ENDPOINTS ─── */
router.get("/crm/loyalty", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM crm_loyalty ORDER BY points_balance DESC`);
    const stats = await q(`SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE tier='Platinum') as platinum,
      COUNT(*) FILTER (WHERE tier='Gold') as gold,
      COUNT(*) FILTER (WHERE tier='Silver') as silver,
      COUNT(*) FILTER (WHERE tier='Bronze') as bronze,
      COALESCE(SUM(points_balance),0) as total_points,
      COALESCE(SUM(total_spend),0) as total_spend
      FROM crm_loyalty`);
    res.json({ members: rows.map(mapLoy), stats: stats.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/crm/loyalty/transactions", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM crm_loyalty_transactions ORDER BY created_at DESC LIMIT 50`);
    res.json(rows.map(r => ({ id:r.id, loyaltyId:r.loyalty_id, customerName:r.customer_name, type:r.type, points:Number(r.points), description:r.description, createdAt:r.created_at })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/crm/loyalty/adjust", async (req, res) => {
  try {
    const { loyaltyId, type, points, description } = req.body;
    const id = `lt-${Date.now()}`;
    const { rows: lRows } = await q(`SELECT * FROM crm_loyalty WHERE id=$1`, [loyaltyId]);
    if (!lRows[0]) return res.status(404).json({ error: "Member not found" });
    const delta = type === "Redeemed" ? -Math.abs(points) : Math.abs(points);
    const newBalance = Math.max(0, Number(lRows[0].points_balance) + delta);
    const newEarned = type === "Earned" || type === "Bonus" ? Number(lRows[0].points_earned) + Math.abs(points) : lRows[0].points_earned;
    const newRedeemed = type === "Redeemed" ? Number(lRows[0].points_redeemed) + Math.abs(points) : lRows[0].points_redeemed;
    // Recalculate tier
    const tier = newBalance >= 10000 ? "Platinum" : newBalance >= 5000 ? "Gold" : newBalance >= 2000 ? "Silver" : "Bronze";
    await q(
      `UPDATE crm_loyalty SET points_balance=$1, points_earned=$2, points_redeemed=$3, tier=$4, last_activity=CURRENT_DATE, updated_at=NOW() WHERE id=$5`,
      [newBalance, newEarned, newRedeemed, tier, loyaltyId]
    );
    await q(`INSERT INTO crm_loyalty_transactions (id,loyalty_id,customer_name,type,points,description) VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, loyaltyId, lRows[0].customer_name, type, delta, description || `${type} adjustment`]);
    const { rows: updated } = await q(`SELECT * FROM crm_loyalty WHERE id=$1`, [loyaltyId]);
    res.json(mapLoy(updated[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── MEMBERSHIP ENDPOINTS ─── */
router.get("/crm/membership/plans", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM crm_membership_plans ORDER BY price_monthly`);
    res.json(rows.map(mapPlan));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/crm/membership", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM crm_memberships ORDER BY created_at DESC`);
    const stats = await q(`SELECT
      COUNT(*) as total,
      COUNT(*) FILTER (WHERE status='Active') as active,
      COUNT(*) FILTER (WHERE status='Expired') as expired,
      COUNT(*) FILTER (WHERE status='Expiring') as expiring,
      COALESCE(SUM(amount_paid),0) as total_revenue
      FROM crm_memberships`);
    res.json({ memberships: rows.map(mapMem), stats: stats.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/crm/membership", async (req, res) => {
  try {
    const b = req.body;
    const id = `mem-${Date.now()}`;
    const { rows } = await q(
      `INSERT INTO crm_memberships (id,customer_id,customer_name,phone,plan_id,plan_name,start_date,end_date,status,billing_cycle,amount_paid,branch)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [id,b.customerId||"",b.customerName,b.phone||"",b.planId,b.planName,b.startDate,b.endDate,b.status||"Active",b.billingCycle||"Monthly",b.amountPaid||0,b.branch||"Restaurant 1"]
    );
    res.status(201).json(mapMem(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/crm/membership/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const { rows } = await q(`UPDATE crm_memberships SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *`, [status, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapMem(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── FEEDBACK ENDPOINTS ─── */
router.get("/crm/feedback", async (req, res) => {
  try {
    const { sentiment, status, rating, category } = req.query as Record<string,string>;
    const conds: string[] = []; const params: any[] = []; let idx = 1;
    if (sentiment && sentiment !== "all") { conds.push(`sentiment=$${idx++}`); params.push(sentiment); }
    if (status && status !== "all") { conds.push(`status=$${idx++}`); params.push(status); }
    if (rating && rating !== "all") { conds.push(`rating=$${idx++}`); params.push(Number(rating)); }
    if (category && category !== "all") { conds.push(`category=$${idx++}`); params.push(category); }
    const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM crm_feedback ${where} ORDER BY created_at DESC`, params);
    const stats = await q(`SELECT
      COUNT(*) as total,
      ROUND(AVG(rating),1) as avg_rating,
      COUNT(*) FILTER (WHERE sentiment='Positive') as positive,
      COUNT(*) FILTER (WHERE sentiment='Neutral') as neutral,
      COUNT(*) FILTER (WHERE sentiment='Negative') as negative,
      COUNT(*) FILTER (WHERE status='New') as unreviewed
      FROM crm_feedback`);
    res.json({ feedback: rows.map(mapFb), stats: stats.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/crm/feedback/:id/status", async (req, res) => {
  try {
    const { status, respondedBy, response } = req.body;
    const { rows } = await q(
      `UPDATE crm_feedback SET status=$1,responded_by=$2,response=$3,updated_at=NOW() WHERE id=$4 RETURNING *`,
      [status, respondedBy||"", response||"", req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapFb(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
