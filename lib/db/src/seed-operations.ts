/**
 * Seed: orders, restaurant_tables, inventory_items
 * Today = 2026-08-11 (Sunday)
 */
import { db } from "./index.js";
import { orders, restaurantTables, inventoryItems } from "./schema/operations.js";

// ── helpers ──────────────────────────────────────────────────────────
const fmt3 = (n: number) => n.toFixed(3);

// ── CONFIG ───────────────────────────────────────────────────────────
const DAYS = [
  { date: "2026-08-05", name: "Mon" },
  { date: "2026-08-06", name: "Tue" },
  { date: "2026-08-07", name: "Wed" },
  { date: "2026-08-08", name: "Thu" },
  { date: "2026-08-09", name: "Fri" },
  { date: "2026-08-10", name: "Sat" },
  { date: "2026-08-11", name: "Sun" }, // today
];

/** Revenue targets (BHD) per location per day (Mon→Sun) */
const LOCATION_TARGETS: Record<string, number[]> = {
  "Hoora":                            [550,  480,  710,  660,  890, 1200,  737],
  "Muharraq":                         [490,  420,  630,  590,  790, 1050,  654],
  "Juffair":                          [460,  390,  590,  560,  740,  990,  614],
  "Isa Town":                         [420,  360,  540,  510,  670,  900,  557],
  "Zallaq":                           [380,  330,  490,  460,  610,  820,  507],
  "Riffa":                            [360,  310,  460,  440,  580,  770,  477],
  "Nuwaidrat":                        [320,  280,  410,  390,  520,  680,  427],
  "Mohammed Noor Bukhari Restaurant": [300,  260,  380,  360,  480,  640,  397],
};

const TABLE_NOS   = ["T-01","T-02","T-03","T-04","T-05","T-06","T-07","T-08","T-09","T-10"];
const HIST_STATUS = ["Served","Served","Served","Served"];          // past days
const TODAY_STATUS = ["Served","Served","Preparing","Ready","Preparing","Served"]; // today

// ── 1. ORDERS ─────────────────────────────────────────────────────────
async function seedOrders() {
  await db.delete(orders);

  const rows: (typeof orders.$inferInsert)[] = [];
  let seqId = 1;

  for (const [location, targets] of Object.entries(LOCATION_TARGETS)) {
    for (let di = 0; di < DAYS.length; di++) {
      const { date, name: dayOfWeek } = DAYS[di];
      const target = targets[di];
      const isToday = di === DAYS.length - 1;
      const statusPool = isToday ? TODAY_STATUS : HIST_STATUS;

      // Split target into 6 orders
      const splits = [0.22, 0.18, 0.20, 0.16, 0.14, 0.10];
      let allocated = 0;
      for (let oi = 0; oi < splits.length; oi++) {
        const isLast = oi === splits.length - 1;
        const amount = isLast
          ? Math.max(0.1, target - allocated)
          : Math.round(target * splits[oi] * 1000) / 1000;
        allocated += amount;
        rows.push({
          id: `ORD-${String(seqId).padStart(5, "0")}`,
          orderNo: `ORD-${String(seqId).padStart(5, "0")}`,
          date,
          dayOfWeek,
          location,
          tableNo: TABLE_NOS[(seqId - 1) % TABLE_NOS.length],
          amount: fmt3(amount),
          status: statusPool[oi % statusPool.length],
        });
        seqId++;
      }
    }
  }

  // Insert in batches of 200
  for (let i = 0; i < rows.length; i += 200) {
    await db.insert(orders).values(rows.slice(i, i + 200));
  }
  console.log(`✓ Seeded ${rows.length} orders`);
}

// ── 2. RESTAURANT TABLES ─────────────────────────────────────────────
async function seedTables() {
  await db.delete(restaurantTables);

  const rows: (typeof restaurantTables.$inferInsert)[] = [
    // ── Hoora (12 tables) ─────────────────────────────────
    { id:"hoora-t01", number:"01", zone:"Main Hall",  location:"Hoora", capacity:4, status:"Occupied",  bill:fmt3(45.5),  seated:"45m" },
    { id:"hoora-t02", number:"02", zone:"Main Hall",  location:"Hoora", capacity:2, status:"Available" },
    { id:"hoora-t03", number:"03", zone:"Main Hall",  location:"Hoora", capacity:4, status:"Reserved",  reservationName:"Al Rashid",  reservationTime:"19:30" },
    { id:"hoora-t04", number:"04", zone:"VIP Lounge", location:"Hoora", capacity:8, status:"Occupied",  bill:fmt3(220.0), seated:"1h 20m" },
    { id:"hoora-t05", number:"05", zone:"VIP Lounge", location:"Hoora", capacity:6, status:"Available" },
    { id:"hoora-t06", number:"06", zone:"VIP Lounge", location:"Hoora", capacity:4, status:"Reserved",  reservationName:"Al-Hamad",   reservationTime:"20:00" },
    { id:"hoora-t07", number:"07", zone:"Terrace",    location:"Hoora", capacity:4, status:"Occupied",  bill:fmt3(68.0),  seated:"35m" },
    { id:"hoora-t08", number:"08", zone:"Terrace",    location:"Hoora", capacity:2, status:"Available" },
    { id:"hoora-t09", number:"09", zone:"Terrace",    location:"Hoora", capacity:4, status:"Occupied",  bill:fmt3(92.0),  seated:"50m" },
    { id:"hoora-t10", number:"10", zone:"Terrace",    location:"Hoora", capacity:6, status:"Available" },
    { id:"hoora-t11", number:"11", zone:"Terrace",    location:"Hoora", capacity:4, status:"Occupied",  bill:fmt3(55.0),  seated:"25m" },
    { id:"hoora-t12", number:"12", zone:"Terrace",    location:"Hoora", capacity:4, status:"Reserved",  reservationName:"Johnson",    reservationTime:"19:00" },

    // ── Muharraq (10 tables) ──────────────────────────────
    { id:"muharraq-t01", number:"01", zone:"Main Hall",  location:"Muharraq", capacity:4, status:"Occupied",  bill:fmt3(38.0), seated:"30m" },
    { id:"muharraq-t02", number:"02", zone:"Main Hall",  location:"Muharraq", capacity:6, status:"Occupied",  bill:fmt3(95.0), seated:"1h" },
    { id:"muharraq-t03", number:"03", zone:"Main Hall",  location:"Muharraq", capacity:2, status:"Available" },
    { id:"muharraq-t04", number:"04", zone:"Main Hall",  location:"Muharraq", capacity:4, status:"Reserved",  reservationName:"Al-Dosari", reservationTime:"19:45" },
    { id:"muharraq-t05", number:"05", zone:"Main Hall",  location:"Muharraq", capacity:4, status:"Available" },
    { id:"muharraq-t06", number:"06", zone:"Terrace",    location:"Muharraq", capacity:4, status:"Occupied",  bill:fmt3(72.5), seated:"45m" },
    { id:"muharraq-t07", number:"07", zone:"Terrace",    location:"Muharraq", capacity:2, status:"Available" },
    { id:"muharraq-t08", number:"08", zone:"Terrace",    location:"Muharraq", capacity:6, status:"Occupied",  bill:fmt3(42.0), seated:"20m" },
    { id:"muharraq-t09", number:"09", zone:"Terrace",    location:"Muharraq", capacity:4, status:"Available" },
    { id:"muharraq-t10", number:"10", zone:"Terrace",    location:"Muharraq", capacity:4, status:"Reserved",  reservationName:"Hassan", reservationTime:"20:30" },

    // ── Juffair (10 tables) ───────────────────────────────
    { id:"juffair-t01", number:"01", zone:"Main Hall", location:"Juffair", capacity:4, status:"Occupied",  bill:fmt3(88.0), seated:"1h 5m" },
    { id:"juffair-t02", number:"02", zone:"Main Hall", location:"Juffair", capacity:6, status:"Available" },
    { id:"juffair-t03", number:"03", zone:"Main Hall", location:"Juffair", capacity:4, status:"Reserved",  reservationName:"Ali", reservationTime:"19:15" },
    { id:"juffair-t04", number:"04", zone:"Main Hall", location:"Juffair", capacity:2, status:"Available" },
    { id:"juffair-t05", number:"05", zone:"Rooftop",   location:"Juffair", capacity:4, status:"Occupied",  bill:fmt3(64.0), seated:"40m" },
    { id:"juffair-t06", number:"06", zone:"Rooftop",   location:"Juffair", capacity:6, status:"Occupied",  bill:fmt3(45.0), seated:"25m" },
    { id:"juffair-t07", number:"07", zone:"Rooftop",   location:"Juffair", capacity:4, status:"Available" },
    { id:"juffair-t08", number:"08", zone:"Rooftop",   location:"Juffair", capacity:4, status:"Reserved",  reservationName:"Khan",  reservationTime:"20:00" },
    { id:"juffair-t09", number:"09", zone:"Lounge",    location:"Juffair", capacity:8, status:"Occupied",  bill:fmt3(120.0),seated:"55m" },
    { id:"juffair-t10", number:"10", zone:"Lounge",    location:"Juffair", capacity:4, status:"Available" },

    // ── Isa Town (8 tables) ───────────────────────────────
    { id:"isatown-t01", number:"01", zone:"Main Hall", location:"Isa Town", capacity:4, status:"Occupied",  bill:fmt3(52.0), seated:"35m" },
    { id:"isatown-t02", number:"02", zone:"Main Hall", location:"Isa Town", capacity:2, status:"Available" },
    { id:"isatown-t03", number:"03", zone:"Main Hall", location:"Isa Town", capacity:6, status:"Occupied",  bill:fmt3(78.0), seated:"50m" },
    { id:"isatown-t04", number:"04", zone:"Main Hall", location:"Isa Town", capacity:4, status:"Reserved",  reservationName:"Salman", reservationTime:"19:00" },
    { id:"isatown-t05", number:"05", zone:"Garden",    location:"Isa Town", capacity:4, status:"Occupied",  bill:fmt3(35.0), seated:"20m" },
    { id:"isatown-t06", number:"06", zone:"Garden",    location:"Isa Town", capacity:4, status:"Available" },
    { id:"isatown-t07", number:"07", zone:"Garden",    location:"Isa Town", capacity:6, status:"Available" },
    { id:"isatown-t08", number:"08", zone:"Garden",    location:"Isa Town", capacity:4, status:"Reserved",  reservationName:"Ahmed", reservationTime:"20:15" },

    // ── Zallaq (8 tables) ─────────────────────────────────
    { id:"zallaq-t01", number:"01", zone:"Main Hall",  location:"Zallaq", capacity:4, status:"Occupied",  bill:fmt3(48.0), seated:"30m" },
    { id:"zallaq-t02", number:"02", zone:"Main Hall",  location:"Zallaq", capacity:2, status:"Available" },
    { id:"zallaq-t03", number:"03", zone:"Main Hall",  location:"Zallaq", capacity:4, status:"Reserved",  reservationName:"Ibrahim", reservationTime:"19:30" },
    { id:"zallaq-t04", number:"04", zone:"Beachfront", location:"Zallaq", capacity:6, status:"Occupied",  bill:fmt3(92.0), seated:"1h" },
    { id:"zallaq-t05", number:"05", zone:"Beachfront", location:"Zallaq", capacity:4, status:"Occupied",  bill:fmt3(55.0), seated:"45m" },
    { id:"zallaq-t06", number:"06", zone:"Beachfront", location:"Zallaq", capacity:4, status:"Available" },
    { id:"zallaq-t07", number:"07", zone:"Beachfront", location:"Zallaq", capacity:6, status:"Available" },
    { id:"zallaq-t08", number:"08", zone:"Beachfront", location:"Zallaq", capacity:4, status:"Reserved",  reservationName:"Khalil", reservationTime:"20:00" },

    // ── Riffa (8 tables) ──────────────────────────────────
    { id:"riffa-t01", number:"01", zone:"Main Hall", location:"Riffa", capacity:4, status:"Occupied",  bill:fmt3(55.0), seated:"40m" },
    { id:"riffa-t02", number:"02", zone:"Main Hall", location:"Riffa", capacity:2, status:"Available" },
    { id:"riffa-t03", number:"03", zone:"Main Hall", location:"Riffa", capacity:4, status:"Occupied",  bill:fmt3(38.0), seated:"20m" },
    { id:"riffa-t04", number:"04", zone:"Main Hall", location:"Riffa", capacity:6, status:"Reserved",  reservationName:"Zayed",  reservationTime:"19:00" },
    { id:"riffa-t05", number:"05", zone:"Patio",     location:"Riffa", capacity:4, status:"Available" },
    { id:"riffa-t06", number:"06", zone:"Patio",     location:"Riffa", capacity:4, status:"Occupied",  bill:fmt3(72.0), seated:"55m" },
    { id:"riffa-t07", number:"07", zone:"Patio",     location:"Riffa", capacity:2, status:"Available" },
    { id:"riffa-t08", number:"08", zone:"Patio",     location:"Riffa", capacity:4, status:"Available" },

    // ── Nuwaidrat (6 tables) ──────────────────────────────
    { id:"nuwaidrat-t01", number:"01", zone:"Main Hall", location:"Nuwaidrat", capacity:4, status:"Occupied",  bill:fmt3(35.0), seated:"30m" },
    { id:"nuwaidrat-t02", number:"02", zone:"Main Hall", location:"Nuwaidrat", capacity:2, status:"Available" },
    { id:"nuwaidrat-t03", number:"03", zone:"Main Hall", location:"Nuwaidrat", capacity:4, status:"Occupied",  bill:fmt3(28.0), seated:"15m" },
    { id:"nuwaidrat-t04", number:"04", zone:"Main Hall", location:"Nuwaidrat", capacity:6, status:"Available" },
    { id:"nuwaidrat-t05", number:"05", zone:"Patio",     location:"Nuwaidrat", capacity:4, status:"Reserved",  reservationName:"Farid", reservationTime:"19:30" },
    { id:"nuwaidrat-t06", number:"06", zone:"Patio",     location:"Nuwaidrat", capacity:4, status:"Available" },

    // ── Mohammed Noor Bukhari Restaurant (6 tables) ───────
    { id:"mnb-t01", number:"01", zone:"Main Hall", location:"Mohammed Noor Bukhari Restaurant", capacity:4, status:"Occupied",  bill:fmt3(88.0), seated:"50m" },
    { id:"mnb-t02", number:"02", zone:"Main Hall", location:"Mohammed Noor Bukhari Restaurant", capacity:6, status:"Available" },
    { id:"mnb-t03", number:"03", zone:"Main Hall", location:"Mohammed Noor Bukhari Restaurant", capacity:4, status:"Reserved",  reservationName:"VIP", reservationTime:"20:00" },
    { id:"mnb-t04", number:"04", zone:"Main Hall", location:"Mohammed Noor Bukhari Restaurant", capacity:2, status:"Occupied",  bill:fmt3(42.0), seated:"25m" },
    { id:"mnb-t05", number:"05", zone:"Terrace",   location:"Mohammed Noor Bukhari Restaurant", capacity:6, status:"Available" },
    { id:"mnb-t06", number:"06", zone:"Terrace",   location:"Mohammed Noor Bukhari Restaurant", capacity:4, status:"Occupied",  bill:fmt3(35.0), seated:"15m" },
  ];

  await db.insert(restaurantTables).values(rows);
  console.log(`✓ Seeded ${rows.length} restaurant tables`);
}

// ── 3. INVENTORY ITEMS ────────────────────────────────────────────────
async function seedInventory() {
  await db.delete(inventoryItems);

  const rows: (typeof inventoryItems.$inferInsert)[] = [
    // ── Hoora ─────────────────────────────────────────────
    { id:"inv-h01", item:"Wagyu Beef",      category:"Meat",      currentStock:"2 kg",   minStock:"15 kg",   unit:"kg",   location:"Hoora",     status:"Critical" },
    { id:"inv-h02", item:"Sparkling Water", category:"Beverages", currentStock:"24 btl", minStock:"100 btl", unit:"btl",  location:"Hoora",     status:"Low"      },
    { id:"inv-h03", item:"Basmati Rice",    category:"Dry Goods", currentStock:"40 kg",  minStock:"30 kg",   unit:"kg",   location:"Hoora",     status:"OK"       },
    { id:"inv-h04", item:"Cooking Oil",     category:"Cooking",   currentStock:"8 L",    minStock:"50 L",    unit:"L",    location:"Hoora",     status:"Critical" },

    // ── Muharraq ──────────────────────────────────────────
    { id:"inv-m01", item:"Lamb Cuts",       category:"Meat",      currentStock:"8 kg",   minStock:"25 kg",   unit:"kg",   location:"Muharraq",  status:"Low"      },
    { id:"inv-m02", item:"Fresh Herbs",     category:"Produce",   currentStock:"1.5 kg", minStock:"5 kg",    unit:"kg",   location:"Muharraq",  status:"Low"      },
    { id:"inv-m03", item:"Chicken Whole",   category:"Meat",      currentStock:"30 kg",  minStock:"20 kg",   unit:"kg",   location:"Muharraq",  status:"OK"       },

    // ── Juffair ───────────────────────────────────────────
    { id:"inv-j01", item:"Cooking Oil",     category:"Cooking",   currentStock:"12 L",   minStock:"50 L",    unit:"L",    location:"Juffair",   status:"Critical" },
    { id:"inv-j02", item:"Fresh Herbs",     category:"Produce",   currentStock:"2 kg",   minStock:"5 kg",    unit:"kg",   location:"Juffair",   status:"Low"      },
    { id:"inv-j03", item:"Tomatoes",        category:"Produce",   currentStock:"15 kg",  minStock:"10 kg",   unit:"kg",   location:"Juffair",   status:"OK"       },

    // ── Isa Town ──────────────────────────────────────────
    { id:"inv-i01", item:"Rice Stock",      category:"Dry Goods", currentStock:"18 kg",  minStock:"30 kg",   unit:"kg",   location:"Isa Town",  status:"Low"      },
    { id:"inv-i02", item:"Lamb Mince",      category:"Meat",      currentStock:"20 kg",  minStock:"15 kg",   unit:"kg",   location:"Isa Town",  status:"OK"       },

    // ── Zallaq ────────────────────────────────────────────
    { id:"inv-z01", item:"Chicken Stock",   category:"Cooking",   currentStock:"12 L",   minStock:"50 L",    unit:"L",    location:"Zallaq",    status:"Critical" },
    { id:"inv-z02", item:"Bread Rolls",     category:"Bakery",    currentStock:"40 pcs", minStock:"200 pcs", unit:"pcs",  location:"Zallaq",    status:"Low"      },
    { id:"inv-z03", item:"Soft Drinks",     category:"Beverages", currentStock:"36 cans",minStock:"120 cans",unit:"cans", location:"Zallaq",    status:"Low"      },

    // ── Riffa ─────────────────────────────────────────────
    { id:"inv-r01", item:"Soft Drinks",     category:"Beverages", currentStock:"48 cans",minStock:"120 cans",unit:"cans", location:"Riffa",     status:"Low"      },
    { id:"inv-r02", item:"Cooking Gas",     category:"Utilities", currentStock:"2 cyl",  minStock:"5 cyl",   unit:"cyl",  location:"Riffa",     status:"Low"      },
    { id:"inv-r03", item:"Flour",           category:"Dry Goods", currentStock:"25 kg",  minStock:"20 kg",   unit:"kg",   location:"Riffa",     status:"OK"       },

    // ── Nuwaidrat ─────────────────────────────────────────
    { id:"inv-n01", item:"Mineral Water",   category:"Beverages", currentStock:"60 btl", minStock:"50 btl",  unit:"btl",  location:"Nuwaidrat", status:"OK"       },

    // ── Mohammed Noor Bukhari Restaurant ──────────────────
    { id:"inv-b01", item:"Arabic Coffee",   category:"Beverages", currentStock:"2 kg",   minStock:"8 kg",    unit:"kg",   location:"Mohammed Noor Bukhari Restaurant", status:"Low" },
    { id:"inv-b02", item:"Dates",           category:"Dry Goods", currentStock:"3 kg",   minStock:"10 kg",   unit:"kg",   location:"Mohammed Noor Bukhari Restaurant", status:"Low" },
    { id:"inv-b03", item:"Cardamom",        category:"Spices",    currentStock:"500 g",  minStock:"200 g",   unit:"g",    location:"Mohammed Noor Bukhari Restaurant", status:"OK"  },
  ];

  await db.insert(inventoryItems).values(rows);
  console.log(`✓ Seeded ${rows.length} inventory items`);
}

// ── RUN ───────────────────────────────────────────────────────────────
await seedOrders();
await seedTables();
await seedInventory();
process.exit(0);
