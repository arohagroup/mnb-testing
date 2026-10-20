import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const q = (sql: string, params: any[] = []) => pool.query(sql, params);
const seedDemoData = false;

/* ─── TABLE SETUP ─── */
async function init() {
  // Platforms table
  await q(`
    CREATE TABLE IF NOT EXISTS delivery_platforms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      store_id TEXT DEFAULT '',
      api_key TEXT DEFAULT '',
      webhook_url TEXT DEFAULT '',
      status TEXT DEFAULT 'Connected',
      sync_status TEXT DEFAULT 'Pending',
      last_sync TEXT DEFAULT 'Never',
      logo TEXT DEFAULT '',
      color TEXT DEFAULT 'bg-blue-600',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Orders table
  await q(`
    CREATE TABLE IF NOT EXISTS delivery_orders (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      order_number TEXT NOT NULL,
      customer_name TEXT DEFAULT '',
      customer_phone TEXT DEFAULT '',
      customer_address TEXT DEFAULT '',
      items JSONB DEFAULT '[]',
      subtotal NUMERIC(10,2) DEFAULT 0,
      delivery_fee NUMERIC(10,2) DEFAULT 0,
      total NUMERIC(10,2) DEFAULT 0,
      status TEXT DEFAULT 'Pending',
      driver_name TEXT DEFAULT '',
      driver_phone TEXT DEFAULT '',
      estimated_delivery TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      branch TEXT DEFAULT 'Restaurant 1',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Menu sync items table
  await q(`
    CREATE TABLE IF NOT EXISTS delivery_menu_items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT DEFAULT '',
      price NUMERIC(10,2) DEFAULT 0,
      available BOOLEAN DEFAULT true,
      sync_talabat TEXT DEFAULT 'Pending',
      sync_jahez TEXT DEFAULT 'Pending',
      last_synced_talabat TEXT DEFAULT 'Never',
      last_synced_jahez TEXT DEFAULT 'Never',
      image_url TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  /* ─── SEED PLATFORMS ─── */
  const { rows: pCount } = await q(`SELECT COUNT(*) FROM delivery_platforms`);
  if (seedDemoData && Number(pCount[0].count) === 0) {
    const seeds = [
      { id: "talabat", name: "Talabat", store_id: "TLB-BH-40291", api_key: "tlbt_live_8f92********************", webhook_url: "https://api.alzain-group.bh/webhooks/talabat", status: "Connected", sync_status: "Synced",   last_sync: "Just now",   logo: "T", color: "bg-orange-500" },
      { id: "jahez",   name: "Jahez",   store_id: "JHZ-99201",    api_key: "jhz_sk_3391********************",  webhook_url: "https://api.alzain-group.bh/webhooks/jahez",   status: "Connected", sync_status: "Pending", last_sync: "5 mins ago", logo: "J", color: "bg-red-500"    },
    ];
    for (const s of seeds) {
      await q(
        `INSERT INTO delivery_platforms (id,name,store_id,api_key,webhook_url,status,sync_status,last_sync,logo,color)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [s.id,s.name,s.store_id,s.api_key,s.webhook_url,s.status,s.sync_status,s.last_sync,s.logo,s.color]
      );
    }
  }

  /* ─── SEED ORDERS ─── */
  const { rows: oCount } = await q(`SELECT COUNT(*) FROM delivery_orders`);
  if (seedDemoData && Number(oCount[0].count) === 0) {
    const statuses = ["Delivered","Delivered","Delivered","Delivered","Out for Delivery","Preparing","Pending","Cancelled"];
    const platforms = ["talabat","talabat","talabat","jahez","jahez","talabat","jahez","talabat"];
    const customers = [
      ["Ahmed Al-Rashidi","+973-3312-8821","Villa 12, Block 318, Riffa"],
      ["Fatima Al-Dosari","+973-3445-9012","Apt 4B, Al-Hidd Tower, Muharraq"],
      ["Mohammed Hassan","+973-3567-1234","House 7, Road 44, Isa Town"],
      ["Sarah Al-Khalifa","+973-3678-2345","Flat 22, Seef Residence, Seef"],
      ["Omar Abdulrahman","+973-3789-3456","Villa 88, Block 522, Hamad Town"],
      ["Layla Mahmoud","+973-3890-4567","Apt 11, Al-Juffair Heights"],
      ["Khalid Al-Zain","+973-3901-5678","House 3, Road 12, Sitra"],
      ["Noura Al-Buainain","+973-3012-6789","Villa 56, Block 215, Budaiya"],
      ["Yusuf Al-Musawi","+973-3123-7890","Flat 8, Manama Center, Manama"],
      ["Reem Hassan","+973-3234-8901","Apt 33, Al-Adliya Gardens"],
      ["Tariq Al-Madani","+973-3345-9012","Villa 19, Block 712, Janabiyah"],
      ["Hessa Al-Najjar","+973-3456-0123","House 5, Road 27, Tubli"],
      ["Faisal Al-Qasim","+973-3567-1234","Flat 14, Seef Mall Tower"],
      ["Maryam Al-Bakr","+973-3678-2345","Villa 44, Block 433, Mahooz"],
      ["Jassim Al-Kuwari","+973-3789-3456","Apt 7, Diplomatic Area Tower"],
      ["Dana Al-Khalili","+973-3890-4567","House 22, Road 66, Zallaq"],
      ["Rashid Al-Subaie","+973-3901-5678","Villa 33, Block 811, Saar"],
      ["Noor Al-Fardan","+973-3012-6789","Flat 19, Al-Seef District"],
      ["Hamad Al-Thani","+973-3123-7890","Villa 77, Block 115, Durrat"],
      ["Aisha Al-Mannai","+973-3234-8901","Apt 6, Juffair Towers"],
    ];
    const menuCombos = [
      [{name:"Chicken Shawarma",qty:2,price:2.5},{name:"Garlic Sauce",qty:1,price:0.5}],
      [{name:"Beef Burger",qty:1,price:3.5},{name:"French Fries",qty:1,price:1.0},{name:"Soft Drink",qty:1,price:0.75}],
      [{name:"Mixed Grill Platter",qty:1,price:8.5},{name:"Hummus",qty:1,price:1.2}],
      [{name:"Chicken Mandi",qty:2,price:5.0},{name:"Salad",qty:1,price:1.0}],
      [{name:"Vegetable Biryani",qty:1,price:3.2},{name:"Raita",qty:1,price:0.5}],
      [{name:"Lamb Chops",qty:1,price:7.5},{name:"Grilled Vegetables",qty:1,price:2.0}],
      [{name:"Fish & Chips",qty:2,price:4.0},{name:"Coleslaw",qty:1,price:0.75}],
      [{name:"Caesar Salad",qty:1,price:2.8},{name:"Garlic Bread",qty:1,price:0.9}],
      [{name:"Pasta Carbonara",qty:1,price:3.8},{name:"Tiramisu",qty:1,price:2.0}],
      [{name:"Chicken Tikka",qty:2,price:3.5},{name:"Naan Bread",qty:2,price:0.6}],
    ];
    const drivers = [
      ["Ali Hassan","+973-3901-0011"],["Mohammed Karim","+973-3901-0022"],
      ["Ibrahim Sayed","+973-3901-0033"],["Ahmed Noor","+973-3901-0044"],
      ["Salim Al-Farsi","+973-3901-0055"],
    ];
    const branches = ["Restaurant 1","Restaurant 2","Restaurant 3"];
    const orderDays = [
      "2026-08-11","2026-08-11","2026-08-11","2026-08-10","2026-08-10",
      "2026-08-10","2026-08-09","2026-08-09","2026-08-08","2026-08-08",
      "2026-08-07","2026-08-07","2026-08-06","2026-08-06","2026-08-05",
      "2026-08-05","2026-08-04","2026-08-04","2026-08-03","2026-08-03",
    ];
    const times = ["08:45","09:20","10:15","11:30","12:05","13:40","14:20","15:55","17:10","18:30","19:45","20:15","21:00","21:35","22:10"];

    for (let i = 0; i < 20; i++) {
      const cust = customers[i];
      const combo = menuCombos[i % menuCombos.length];
      const subtotal = combo.reduce((s, x) => s + x.qty * x.price, 0);
      const deliveryFee = 0.5;
      const total = subtotal + deliveryFee;
      const status = statuses[i % statuses.length];
      const platform = platforms[i % platforms.length];
      const driver = status !== "Pending" && status !== "Cancelled" ? drivers[i % drivers.length] : ["",""];
      const day = orderDays[i];
      const time = times[i % times.length];
      const est = status === "Delivered" ? "Delivered" : status === "Out for Delivery" ? "15 mins" : status === "Preparing" ? "30 mins" : status === "Pending" ? "Awaiting" : "—";
      await q(
        `INSERT INTO delivery_orders (id,platform,order_number,customer_name,customer_phone,customer_address,items,subtotal,delivery_fee,total,status,driver_name,driver_phone,estimated_delivery,branch,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT DO NOTHING`,
        [
          `DO-${String(i+1).padStart(3,"0")}`,
          platform,
          `${platform === "talabat" ? "TLB" : "JHZ"}-${2000+i}`,
          cust[0], cust[1], cust[2],
          JSON.stringify(combo),
          subtotal, deliveryFee, total,
          status,
          driver[0], driver[1], est,
          branches[i % branches.length],
          `${day}T${time}:00+03:00`
        ]
      );
    }
  }

  /* ─── SEED MENU ITEMS ─── */
  const { rows: mCount } = await q(`SELECT COUNT(*) FROM delivery_menu_items`);
  if (seedDemoData && Number(mCount[0].count) === 0) {
    const menuItems = [
      { id:"mi-001", name:"Chicken Shawarma",      category:"Wraps & Sandwiches", price:2.50, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
      { id:"mi-002", name:"Beef Burger",            category:"Burgers",            price:3.50, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
      { id:"mi-003", name:"Mixed Grill Platter",    category:"Grills",             price:8.50, sync_t:"Synced",      sync_j:"Pending",     lt:"2026-08-11 08:00", lj:"Never"           },
      { id:"mi-004", name:"Chicken Mandi",          category:"Rice Dishes",        price:5.00, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-10 18:00", lj:"2026-08-10 18:00" },
      { id:"mi-005", name:"Vegetable Biryani",      category:"Rice Dishes",        price:3.20, sync_t:"Synced",      sync_j:"Failed",      lt:"2026-08-09 12:00", lj:"Never"           },
      { id:"mi-006", name:"Lamb Chops",             category:"Grills",             price:7.50, sync_t:"Pending",     sync_j:"Not Listed",  lt:"Never",            lj:"Never"           },
      { id:"mi-007", name:"Fish & Chips",           category:"Seafood",            price:4.00, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
      { id:"mi-008", name:"Caesar Salad",           category:"Salads",             price:2.80, sync_t:"Synced",      sync_j:"Pending",     lt:"2026-08-11 08:00", lj:"Never"           },
      { id:"mi-009", name:"Pasta Carbonara",        category:"Pasta",              price:3.80, sync_t:"Not Listed",  sync_j:"Not Listed",  lt:"Never",            lj:"Never"           },
      { id:"mi-010", name:"Chicken Tikka",          category:"Indian Cuisine",     price:3.50, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-10 18:00", lj:"2026-08-10 18:00" },
      { id:"mi-011", name:"French Fries",           category:"Sides",              price:1.00, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
      { id:"mi-012", name:"Garlic Bread",           category:"Sides",              price:0.90, sync_t:"Synced",      sync_j:"Failed",      lt:"2026-08-11 08:00", lj:"Never"           },
      { id:"mi-013", name:"Hummus",                 category:"Starters",           price:1.20, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
      { id:"mi-014", name:"Tiramisu",               category:"Desserts",           price:2.00, sync_t:"Not Listed",  sync_j:"Not Listed",  lt:"Never",            lj:"Never"           },
      { id:"mi-015", name:"Soft Drink",             category:"Beverages",          price:0.75, sync_t:"Synced",      sync_j:"Synced",      lt:"2026-08-11 08:00", lj:"2026-08-11 08:00" },
    ];
    for (const m of menuItems) {
      await q(
        `INSERT INTO delivery_menu_items (id,name,category,price,available,sync_talabat,sync_jahez,last_synced_talabat,last_synced_jahez)
         VALUES ($1,$2,$3,$4,true,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [m.id,m.name,m.category,m.price,m.sync_t,m.sync_j,m.lt,m.lj]
      );
    }
  }
}
if (process.env.NODE_ENV !== "production") init().catch(console.error);

/* ─── MAPPERS ─── */
function mapPlatform(r: any) {
  return { id:r.id,name:r.name,storeId:r.store_id,apiKey:r.api_key,webhookUrl:r.webhook_url,status:r.status,syncStatus:r.sync_status,lastSync:r.last_sync,logo:r.logo,color:r.color };
}
function mapOrder(r: any) {
  return {
    id:r.id, platform:r.platform, orderNumber:r.order_number,
    customerName:r.customer_name, customerPhone:r.customer_phone, customerAddress:r.customer_address,
    items:r.items, subtotal:Number(r.subtotal), deliveryFee:Number(r.delivery_fee), total:Number(r.total),
    status:r.status, driverName:r.driver_name, driverPhone:r.driver_phone,
    estimatedDelivery:r.estimated_delivery, branch:r.branch,
    createdAt:r.created_at,
  };
}
function mapMenuItem(r: any) {
  return {
    id:r.id, name:r.name, category:r.category, price:Number(r.price), available:r.available,
    syncTalabat:r.sync_talabat, syncJahez:r.sync_jahez,
    lastSyncedTalabat:r.last_synced_talabat, lastSyncedJahez:r.last_synced_jahez,
  };
}

/* ─── PLATFORM ENDPOINTS (existing) ─── */
router.get("/delivery-platforms", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM delivery_platforms ORDER BY created_at`);
    res.json(rows.map(mapPlatform));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/delivery-platforms", async (req, res) => {
  try {
    const b = req.body;
    const id = b.name.toLowerCase().replace(/\s+/g, "-");
    const { rows } = await q(
      `INSERT INTO delivery_platforms (id,name,store_id,api_key,webhook_url,status,sync_status,last_sync,logo,color)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name RETURNING *`,
      [id,b.name,b.storeId??"",b.apiKey??"",b.webhookUrl??"",b.status??"Connected",b.syncStatus??"Pending","Just now",b.name.charAt(0).toUpperCase(),b.color??"bg-blue-600"]
    );
    res.status(201).json(mapPlatform(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.put("/delivery-platforms/:id", async (req, res) => {
  try {
    const b = req.body;
    const { rows } = await q(
      `UPDATE delivery_platforms SET name=$1,store_id=$2,api_key=$3,webhook_url=$4,status=$5,sync_status=$6,last_sync=$7,updated_at=NOW() WHERE id=$8 RETURNING *`,
      [b.name,b.storeId??"",b.apiKey??"",b.webhookUrl??"",b.status,b.syncStatus??"Pending",b.lastSync??"Just now",req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapPlatform(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── PLATFORM STATS (Talabat / Jahez) ─── */
router.get("/delivery/platform/:platform/stats", async (req, res) => {
  try {
    const { platform } = req.params;
    const [pRow, statsRow, topRow, ratingRow] = await Promise.all([
      q(`SELECT * FROM delivery_platforms WHERE id=$1`, [platform]),
      q(`SELECT
          COUNT(*) FILTER (WHERE DATE(created_at AT TIME ZONE 'Asia/Bahrain') = CURRENT_DATE) AS today_orders,
          COALESCE(SUM(total) FILTER (WHERE DATE(created_at AT TIME ZONE 'Asia/Bahrain') = CURRENT_DATE),0) AS today_revenue,
          COUNT(*) FILTER (WHERE status='Delivered') AS completed,
          COUNT(*) FILTER (WHERE status='Cancelled') AS cancelled,
          COUNT(*) AS total_orders,
          COALESCE(SUM(total),0) AS total_revenue,
          COALESCE(AVG(total),0) AS avg_order_value
         FROM delivery_orders WHERE platform=$1`, [platform]),
      q(`SELECT item->>'name' as item_name, SUM((item->>'qty')::int) as qty
         FROM delivery_orders, jsonb_array_elements(items) as item
         WHERE platform=$1 GROUP BY item->>'name' ORDER BY qty DESC LIMIT 5`, [platform]),
      q(`SELECT
          COUNT(*) FILTER (WHERE status='Delivered')::float / NULLIF(COUNT(*),0) * 5 AS rating
         FROM delivery_orders WHERE platform=$1`, [platform]),
    ]);
    const stats = statsRow.rows[0];
    res.json({
      platform: pRow.rows[0] ? mapPlatform(pRow.rows[0]) : null,
      todayOrders: Number(stats.today_orders),
      todayRevenue: Number(stats.today_revenue),
      totalOrders: Number(stats.total_orders),
      totalRevenue: Number(stats.total_revenue),
      avgOrderValue: Number(Number(stats.avg_order_value).toFixed(2)),
      completed: Number(stats.completed),
      cancelled: Number(stats.cancelled),
      rating: Number((Number(ratingRow.rows[0]?.rating) || 4.2).toFixed(1)),
      topItems: topRow.rows.map(r => ({ name: r.item_name, qty: Number(r.qty) })),
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── DELIVERY ORDERS ─── */
router.get("/delivery/orders", async (req, res) => {
  try {
    const { platform, status, date } = req.query as Record<string, string>;
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;
    if (platform && platform !== "all") { conditions.push(`platform=$${idx++}`); params.push(platform); }
    if (status && status !== "all") { conditions.push(`status=$${idx++}`); params.push(status); }
    if (date) { conditions.push(`DATE(created_at AT TIME ZONE 'Asia/Bahrain')=$${idx++}`); params.push(date); }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await q(`SELECT * FROM delivery_orders ${where} ORDER BY created_at DESC`, params);
    const summary = await q(`SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE status='Delivered') AS delivered,
      COUNT(*) FILTER (WHERE status='Cancelled') AS cancelled,
      COUNT(*) FILTER (WHERE status IN ('Pending','Accepted','Preparing','Out for Delivery')) AS active,
      COALESCE(SUM(total) FILTER (WHERE status='Delivered'),0) AS revenue
      FROM delivery_orders ${where}`, params);
    res.json({ orders: rows.map(mapOrder), summary: summary.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.patch("/delivery/orders/:id/status", async (req, res) => {
  try {
    const { status } = req.body;
    const { rows } = await q(
      `UPDATE delivery_orders SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapOrder(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── MENU SYNC ─── */
router.get("/delivery/menu-sync", async (_req, res) => {
  try {
    const { rows } = await q(`SELECT * FROM delivery_menu_items ORDER BY category, name`);
    const summary = await q(`SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE sync_talabat='Synced' AND sync_jahez='Synced') AS fully_synced,
      COUNT(*) FILTER (WHERE sync_talabat='Failed' OR sync_jahez='Failed') AS failed,
      COUNT(*) FILTER (WHERE sync_talabat='Pending' OR sync_jahez='Pending') AS pending,
      COUNT(*) FILTER (WHERE sync_talabat='Not Listed' AND sync_jahez='Not Listed') AS not_listed
      FROM delivery_menu_items`);
    res.json({ items: rows.map(mapMenuItem), summary: summary.rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/delivery/menu-sync/:itemId/:platform", async (req, res) => {
  try {
    const { itemId, platform } = req.params;
    const col = platform === "talabat" ? "sync_talabat" : "sync_jahez";
    const tsCol = platform === "talabat" ? "last_synced_talabat" : "last_synced_jahez";
    const now = new Date().toISOString().replace("T"," ").substring(0,16);
    const { rows } = await q(
      `UPDATE delivery_menu_items SET ${col}='Synced', ${tsCol}=$1, updated_at=NOW() WHERE id=$2 RETURNING *`,
      [now, itemId]
    );
    if (!rows[0]) return res.status(404).json({ error:"Not found" });
    res.json(mapMenuItem(rows[0]));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/delivery/menu-sync/all/:platform", async (req, res) => {
  try {
    const { platform } = req.params;
    const col = platform === "talabat" ? "sync_talabat" : "sync_jahez";
    const tsCol = platform === "talabat" ? "last_synced_talabat" : "last_synced_jahez";
    const now = new Date().toISOString().replace("T"," ").substring(0,16);
    await q(`UPDATE delivery_menu_items SET ${col}='Synced', ${tsCol}=$1, updated_at=NOW() WHERE ${col}!='Not Listed'`, [now]);
    const { rows } = await q(`SELECT * FROM delivery_menu_items ORDER BY category, name`);
    res.json({ items: rows.map(mapMenuItem) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

/* ─── DELIVERY ANALYTICS ─── */
router.get("/delivery/analytics", async (_req, res) => {
  try {
    const [dailyRow, platformRow, topRow, statusRow] = await Promise.all([
      q(`SELECT
          DATE(created_at AT TIME ZONE 'Asia/Bahrain') as day,
          platform,
          COUNT(*) as orders,
          COALESCE(SUM(total) FILTER (WHERE status='Delivered'),0) as revenue
         FROM delivery_orders
         WHERE created_at >= NOW() - INTERVAL '14 days'
         GROUP BY day, platform ORDER BY day`),
      q(`SELECT
          platform,
          COUNT(*) as total_orders,
          COUNT(*) FILTER (WHERE status='Delivered') as delivered,
          COUNT(*) FILTER (WHERE status='Cancelled') as cancelled,
          COALESCE(SUM(total) FILTER (WHERE status='Delivered'),0) as revenue,
          COALESCE(AVG(total),0) as avg_order
         FROM delivery_orders GROUP BY platform`),
      q(`SELECT platform, item->>'name' as item_name, SUM((item->>'qty')::int) as qty
         FROM delivery_orders, jsonb_array_elements(items) as item
         WHERE status='Delivered'
         GROUP BY platform, item->>'name' ORDER BY qty DESC LIMIT 10`),
      q(`SELECT status, COUNT(*) as count FROM delivery_orders GROUP BY status ORDER BY count DESC`),
    ]);
    res.json({
      daily: dailyRow.rows.map(r => ({ day:r.day, platform:r.platform, orders:Number(r.orders), revenue:Number(r.revenue) })),
      byPlatform: platformRow.rows.map(r => ({
        platform:r.platform, totalOrders:Number(r.total_orders),
        delivered:Number(r.delivered), cancelled:Number(r.cancelled),
        revenue:Number(r.revenue), avgOrder:Number(Number(r.avg_order).toFixed(2)),
      })),
      topItems: topRow.rows.map(r => ({ platform:r.platform, name:r.item_name, qty:Number(r.qty) })),
      byStatus: statusRow.rows.map(r => ({ status:r.status, count:Number(r.count) })),
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
