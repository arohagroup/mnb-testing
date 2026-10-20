import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();
const seedDemoData = false;

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS product_mix_data (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      category      TEXT NOT NULL,
      branch        TEXT NOT NULL,
      qty_sold      INTEGER NOT NULL DEFAULT 0,
      selling_price NUMERIC(10,3) NOT NULL DEFAULT 0,
      recipe_cost   NUMERIC(10,3) NOT NULL DEFAULT 0,
      shift         TEXT NOT NULL DEFAULT '',
      channel       TEXT NOT NULL DEFAULT '',
      platform      TEXT
    )
  `);

  const seed = [
    // Restaurant 1 – Manama
    { id:"r1-1",  name:"Mixed Grill Platter",  category:"Grills",       branch:"Restaurant 1", qtySold:342, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r1-2",  name:"Chicken Machboos",      category:"Main Course",  branch:"Restaurant 1", qtySold:518, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r1-3",  name:"Hummus & Bread",        category:"Appetizers",   branch:"Restaurant 1", qtySold:620, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r1-4",  name:"Karak Tea",             category:"Beverages",    branch:"Restaurant 1", qtySold:890, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway",   platform:null },
    { id:"r1-5",  name:"Shawarma Wrap",         category:"Sandwiches",   branch:"Restaurant 1", qtySold:445, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery",   platform:"Talabat" },
    { id:"r1-6",  name:"Kunafa",                category:"Desserts",     branch:"Restaurant 1", qtySold:280, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r1-7",  name:"Fattoush Salad",        category:"Salads",       branch:"Restaurant 1", qtySold:195, sellingPrice:1.800, recipeCost:0.520, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r1-8",  name:"Grilled Hammour",       category:"Grills",       branch:"Restaurant 1", qtySold:156, sellingPrice:6.000, recipeCost:2.400, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r1-9",  name:"Lentil Soup",           category:"Soups",        branch:"Restaurant 1", qtySold:240, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In",    platform:null },
    // Restaurant 2 – Riffa
    { id:"r2-1",  name:"Lamb Ouzi",             category:"Main Course",  branch:"Restaurant 2", qtySold:225, sellingPrice:5.500, recipeCost:2.100, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r2-2",  name:"Chicken Tikka",         category:"Grills",       branch:"Restaurant 2", qtySold:380, sellingPrice:4.500, recipeCost:1.600, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r2-3",  name:"Lentil Soup",           category:"Soups",        branch:"Restaurant 2", qtySold:290, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r2-4",  name:"Arabic Coffee",         category:"Beverages",    branch:"Restaurant 2", qtySold:640, sellingPrice:0.300, recipeCost:0.050, shift:"Breakfast",  channel:"Dine In",    platform:null },
    { id:"r2-5",  name:"Shawarma Wrap",         category:"Sandwiches",   branch:"Restaurant 2", qtySold:520, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Takeaway",   platform:null },
    { id:"r2-6",  name:"Luqaimat",              category:"Desserts",     branch:"Restaurant 2", qtySold:310, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"Dine In",    platform:null },
    { id:"r2-7",  name:"Caesar Salad",          category:"Salads",       branch:"Restaurant 2", qtySold:175, sellingPrice:2.200, recipeCost:0.680, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r2-8",  name:"Grilled Prawns",        category:"Grills",       branch:"Restaurant 2", qtySold:140, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In",    platform:null },
    // Restaurant 3 – Muharraq
    { id:"r3-1",  name:"Mixed Grill Platter",  category:"Grills",       branch:"Restaurant 3", qtySold:290, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r3-2",  name:"Kabsa Rice",            category:"Main Course",  branch:"Restaurant 3", qtySold:460, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r3-3",  name:"Grilled Prawns",        category:"Grills",       branch:"Restaurant 3", qtySold:165, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r3-4",  name:"Fresh Orange Juice",    category:"Beverages",    branch:"Restaurant 3", qtySold:420, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In",    platform:null },
    { id:"r3-5",  name:"Hummus & Bread",        category:"Appetizers",   branch:"Restaurant 3", qtySold:510, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r3-6",  name:"Thareed",               category:"Main Course",  branch:"Restaurant 3", qtySold:180, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r3-7",  name:"Grilled Salmon",        category:"Grills",       branch:"Restaurant 3", qtySold:120, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In",    platform:null },
    // Restaurant 4 – Isa Town
    { id:"r4-1",  name:"Chicken Machboos",      category:"Main Course",  branch:"Restaurant 4", qtySold:480, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r4-2",  name:"Lamb Chops",            category:"Grills",       branch:"Restaurant 4", qtySold:145, sellingPrice:9.000, recipeCost:3.800, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r4-3",  name:"Karak Tea",             category:"Beverages",    branch:"Restaurant 4", qtySold:780, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway",   platform:null },
    { id:"r4-4",  name:"Fattoush Salad",        category:"Salads",       branch:"Restaurant 4", qtySold:215, sellingPrice:1.800, recipeCost:0.520, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r4-5",  name:"Kunafa",                category:"Desserts",     branch:"Restaurant 4", qtySold:265, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r4-6",  name:"Shawarma Wrap",         category:"Sandwiches",   branch:"Restaurant 4", qtySold:395, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery",   platform:"Jahez" },
    { id:"r4-7",  name:"Stuffed Vine Leaves",   category:"Appetizers",   branch:"Restaurant 4", qtySold:145, sellingPrice:2.500, recipeCost:0.850, shift:"Dinner",     channel:"Dine In",    platform:null },
    // Restaurant 5 – Hamad Town
    { id:"r5-1",  name:"Mixed Grill Platter",  category:"Grills",       branch:"Restaurant 5", qtySold:260, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r5-2",  name:"Kabsa Rice",            category:"Main Course",  branch:"Restaurant 5", qtySold:390, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r5-3",  name:"Lentil Soup",           category:"Soups",        branch:"Restaurant 5", qtySold:245, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r5-4",  name:"Arabic Coffee",         category:"Beverages",    branch:"Restaurant 5", qtySold:580, sellingPrice:0.300, recipeCost:0.050, shift:"Breakfast",  channel:"Dine In",    platform:null },
    { id:"r5-5",  name:"Luqaimat",              category:"Desserts",     branch:"Restaurant 5", qtySold:240, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"QR Ordering",platform:null },
    { id:"r5-6",  name:"Chicken Tikka",         category:"Grills",       branch:"Restaurant 5", qtySold:325, sellingPrice:4.500, recipeCost:1.600, shift:"Dinner",     channel:"Delivery",   platform:"Talabat" },
    // Restaurant 6 – Salmabad
    { id:"r6-1",  name:"Lamb Ouzi",             category:"Main Course",  branch:"Restaurant 6", qtySold:195, sellingPrice:5.500, recipeCost:2.100, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r6-2",  name:"Hummus & Bread",        category:"Appetizers",   branch:"Restaurant 6", qtySold:440, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r6-3",  name:"Grilled Hammour",       category:"Grills",       branch:"Restaurant 6", qtySold:130, sellingPrice:6.000, recipeCost:2.400, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r6-4",  name:"Caesar Salad",          category:"Salads",       branch:"Restaurant 6", qtySold:185, sellingPrice:2.200, recipeCost:0.680, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r6-5",  name:"Fresh Orange Juice",    category:"Beverages",    branch:"Restaurant 6", qtySold:360, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In",    platform:null },
    { id:"r6-6",  name:"Shawarma Wrap",         category:"Sandwiches",   branch:"Restaurant 6", qtySold:475, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"QR Ordering",platform:null },
    { id:"r6-7",  name:"Thareed",               category:"Main Course",  branch:"Restaurant 6", qtySold:155, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In",    platform:null },
    // Restaurant 7 – Budaiya
    { id:"r7-1",  name:"Chicken Machboos",      category:"Main Course",  branch:"Restaurant 7", qtySold:420, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r7-2",  name:"Mixed Grill Platter",  category:"Grills",       branch:"Restaurant 7", qtySold:310, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r7-3",  name:"Thareed",               category:"Main Course",  branch:"Restaurant 7", qtySold:160, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r7-4",  name:"Karak Tea",             category:"Beverages",    branch:"Restaurant 7", qtySold:720, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway",   platform:null },
    { id:"r7-5",  name:"Fattoush Salad",        category:"Salads",       branch:"Restaurant 7", qtySold:205, sellingPrice:1.800, recipeCost:0.520, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r7-6",  name:"Grilled Salmon",        category:"Grills",       branch:"Restaurant 7", qtySold:105, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r7-7",  name:"Kunafa",                category:"Desserts",     branch:"Restaurant 7", qtySold:295, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In",    platform:null },
    // Restaurant 8 – Amwaj
    { id:"r8-1",  name:"Grilled Prawns",        category:"Grills",       branch:"Restaurant 8", qtySold:210, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r8-2",  name:"Lamb Chops",            category:"Grills",       branch:"Restaurant 8", qtySold:168, sellingPrice:9.000, recipeCost:3.800, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r8-3",  name:"Kabsa Rice",            category:"Main Course",  branch:"Restaurant 8", qtySold:350, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In",    platform:null },
    { id:"r8-4",  name:"Stuffed Vine Leaves",   category:"Appetizers",   branch:"Restaurant 8", qtySold:180, sellingPrice:2.500, recipeCost:0.850, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r8-5",  name:"Fresh Orange Juice",    category:"Beverages",    branch:"Restaurant 8", qtySold:390, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In",    platform:null },
    { id:"r8-6",  name:"Grilled Salmon",        category:"Grills",       branch:"Restaurant 8", qtySold:145, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In",    platform:null },
    { id:"r8-7",  name:"Shawarma Wrap",         category:"Sandwiches",   branch:"Restaurant 8", qtySold:510, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery",   platform:"Talabat" },
    { id:"r8-8",  name:"Luqaimat",              category:"Desserts",     branch:"Restaurant 8", qtySold:220, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"Dine In",    platform:null },
  ];

  if (seedDemoData) for (const r of seed) {
    await pool.query(`
      INSERT INTO product_mix_data (id, name, category, branch, qty_sold, selling_price, recipe_cost, shift, channel, platform)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (id) DO NOTHING
    `, [r.id, r.name, r.category, r.branch, r.qtySold, r.sellingPrice, r.recipeCost, r.shift, r.channel, r.platform]);
  }
}

if (process.env.NODE_ENV !== "production") ensureTable().catch(console.error);

// GET /product-mix — optionally filter by branch, category, shift, channel, platform
router.get("/product-mix", async (req, res) => {
  try {
    const { branch, category, shift, channel, platform } = req.query as Record<string, string>;
    const conditions: string[] = [];
    const params: any[] = [];

    if (branch)   { params.push(branch);   conditions.push(`branch = $${params.length}`); }
    if (category) { params.push(category); conditions.push(`category = $${params.length}`); }
    if (shift)    { params.push(shift);    conditions.push(`shift = $${params.length}`); }
    if (channel)  { params.push(channel);  conditions.push(`channel = $${params.length}`); }
    if (platform) { params.push(platform); conditions.push(`platform = $${params.length}`); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await pool.query(
      `SELECT id, name, category, branch,
              qty_sold AS "qtySold",
              CAST(selling_price AS FLOAT) AS "sellingPrice",
              CAST(recipe_cost   AS FLOAT) AS "recipeCost",
              shift, channel, platform
       FROM product_mix_data ${where}
       ORDER BY branch, category, name`,
      params
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch product mix data" });
  }
});

export default router;
