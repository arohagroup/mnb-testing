"use strict";
const { Pool } = require("pg");
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS recipes (
      id             SERIAL PRIMARY KEY,
      name           TEXT NOT NULL,
      menu_item      TEXT NOT NULL,
      prep_time_mins INTEGER NOT NULL DEFAULT 15,
      yield_portions INTEGER NOT NULL DEFAULT 1,
      selling_price  NUMERIC(10,3) NOT NULL DEFAULT 0,
      ingredients    JSONB NOT NULL DEFAULT '[]',
      created_at     TIMESTAMP DEFAULT NOW()
    )
  `);
  console.log("✓ recipes table created");

  // Realistic recipes aligned with MNB menu items
  const recipes = [
    {
      name: "Mixed Grill Platter",
      menu_item: "Mixed Grill Platter",
      prep_time_mins: 35,
      yield_portions: 1,
      selling_price: 8.500,
      ingredients: [
        { id:"ig1",  name:"Chicken Thigh",     quantity:180, unit:"g",   unitCost:0.006,  stockOnHand:5000 },
        { id:"ig2",  name:"Lamb Kofta",         quantity:120, unit:"g",   unitCost:0.011,  stockOnHand:3000 },
        { id:"ig3",  name:"Beef Seekh",         quantity:100, unit:"g",   unitCost:0.013,  stockOnHand:2500 },
        { id:"ig4",  name:"Mixed Spices",       quantity:8,   unit:"g",   unitCost:0.025,  stockOnHand:2000 },
        { id:"ig5",  name:"Vegetable Oil",      quantity:15,  unit:"ml",  unitCost:0.003,  stockOnHand:10000 },
        { id:"ig6",  name:"Pita Bread",         quantity:1,   unit:"pcs", unitCost:0.080,  stockOnHand:500 },
        { id:"ig7",  name:"Grilling Charcoal",  quantity:50,  unit:"g",   unitCost:0.002,  stockOnHand:20000 },
      ],
    },
    {
      name: "Chicken Machboos",
      menu_item: "Chicken Machboos",
      prep_time_mins: 50,
      yield_portions: 2,
      selling_price: 5.800,
      ingredients: [
        { id:"ig1",  name:"Whole Chicken",      quantity:800, unit:"g",   unitCost:0.005,  stockOnHand:4000 },
        { id:"ig2",  name:"Basmati Rice",       quantity:400, unit:"g",   unitCost:0.003,  stockOnHand:15000 },
        { id:"ig3",  name:"Onion",              quantity:100, unit:"g",   unitCost:0.001,  stockOnHand:10000 },
        { id:"ig4",  name:"Tomato",             quantity:80,  unit:"g",   unitCost:0.002,  stockOnHand:8000 },
        { id:"ig5",  name:"Loomi (Dried Lime)", quantity:3,   unit:"pcs", unitCost:0.050,  stockOnHand:1000 },
        { id:"ig6",  name:"Baharat Spice Mix",  quantity:10,  unit:"g",   unitCost:0.020,  stockOnHand:3000 },
        { id:"ig7",  name:"Ghee",               quantity:30,  unit:"ml",  unitCost:0.012,  stockOnHand:5000 },
        { id:"ig8",  name:"Rose Water",         quantity:5,   unit:"ml",  unitCost:0.008,  stockOnHand:2000 },
      ],
    },
    {
      name: "Grilled Hammour",
      menu_item: "Grilled Hammour",
      prep_time_mins: 25,
      yield_portions: 1,
      selling_price: 7.000,
      ingredients: [
        { id:"ig1",  name:"Hammour Fish Fillet",quantity:350, unit:"g",   unitCost:0.016,  stockOnHand:2000 },
        { id:"ig2",  name:"Lemon",              quantity:1,   unit:"pcs", unitCost:0.060,  stockOnHand:1000 },
        { id:"ig3",  name:"Garlic",             quantity:10,  unit:"g",   unitCost:0.005,  stockOnHand:3000 },
        { id:"ig4",  name:"Olive Oil",          quantity:20,  unit:"ml",  unitCost:0.010,  stockOnHand:5000 },
        { id:"ig5",  name:"Cumin",              quantity:3,   unit:"g",   unitCost:0.015,  stockOnHand:2000 },
        { id:"ig6",  name:"Coriander Seeds",    quantity:3,   unit:"g",   unitCost:0.012,  stockOnHand:2000 },
      ],
    },
    {
      name: "Grilled Prawns",
      menu_item: "Grilled Prawns",
      prep_time_mins: 20,
      yield_portions: 1,
      selling_price: 7.500,
      ingredients: [
        { id:"ig1",  name:"Tiger Prawns",       quantity:300, unit:"g",   unitCost:0.020,  stockOnHand:1500 },
        { id:"ig2",  name:"Butter",             quantity:25,  unit:"g",   unitCost:0.009,  stockOnHand:3000 },
        { id:"ig3",  name:"Garlic",             quantity:8,   unit:"g",   unitCost:0.005,  stockOnHand:3000 },
        { id:"ig4",  name:"Lemon",              quantity:1,   unit:"pcs", unitCost:0.060,  stockOnHand:1000 },
        { id:"ig5",  name:"Parsley",            quantity:5,   unit:"g",   unitCost:0.020,  stockOnHand:500 },
        { id:"ig6",  name:"Paprika",            quantity:3,   unit:"g",   unitCost:0.018,  stockOnHand:1000 },
      ],
    },
    {
      name: "Lamb Ouzi",
      menu_item: "Lamb Ouzi",
      prep_time_mins: 180,
      yield_portions: 4,
      selling_price: 9.000,
      ingredients: [
        { id:"ig1",  name:"Whole Leg of Lamb",  quantity:1200,unit:"g",   unitCost:0.009,  stockOnHand:2000 },
        { id:"ig2",  name:"Basmati Rice",       quantity:600, unit:"g",   unitCost:0.003,  stockOnHand:15000 },
        { id:"ig3",  name:"Onion",              quantity:150, unit:"g",   unitCost:0.001,  stockOnHand:10000 },
        { id:"ig4",  name:"Almonds",            quantity:50,  unit:"g",   unitCost:0.028,  stockOnHand:1000 },
        { id:"ig5",  name:"Raisins",            quantity:30,  unit:"g",   unitCost:0.012,  stockOnHand:1000 },
        { id:"ig6",  name:"Saffron",            quantity:0.5, unit:"g",   unitCost:4.000,  stockOnHand:50 },
        { id:"ig7",  name:"Cardamom",           quantity:5,   unit:"g",   unitCost:0.080,  stockOnHand:500 },
        { id:"ig8",  name:"Ghee",               quantity:40,  unit:"ml",  unitCost:0.012,  stockOnHand:5000 },
      ],
    },
    {
      name: "Biryani",
      menu_item: "Biryani",
      prep_time_mins: 60,
      yield_portions: 2,
      selling_price: 4.500,
      ingredients: [
        { id:"ig1",  name:"Chicken Leg Pieces", quantity:500, unit:"g",   unitCost:0.005,  stockOnHand:4000 },
        { id:"ig2",  name:"Basmati Rice",       quantity:350, unit:"g",   unitCost:0.003,  stockOnHand:15000 },
        { id:"ig3",  name:"Yogurt",             quantity:100, unit:"g",   unitCost:0.004,  stockOnHand:3000 },
        { id:"ig4",  name:"Fried Onion",        quantity:60,  unit:"g",   unitCost:0.008,  stockOnHand:2000 },
        { id:"ig5",  name:"Biryani Masala",     quantity:15,  unit:"g",   unitCost:0.022,  stockOnHand:2000 },
        { id:"ig6",  name:"Saffron",            quantity:0.3, unit:"g",   unitCost:4.000,  stockOnHand:50 },
        { id:"ig7",  name:"Mint Leaves",        quantity:10,  unit:"g",   unitCost:0.025,  stockOnHand:300 },
      ],
    },
    {
      name: "Hummus & Bread",
      menu_item: "Hummus & Bread",
      prep_time_mins: 10,
      yield_portions: 1,
      selling_price: 1.200,
      ingredients: [
        { id:"ig1",  name:"Chickpeas (boiled)", quantity:150, unit:"g",   unitCost:0.003,  stockOnHand:5000 },
        { id:"ig2",  name:"Tahini",             quantity:30,  unit:"g",   unitCost:0.012,  stockOnHand:3000 },
        { id:"ig3",  name:"Lemon Juice",        quantity:15,  unit:"ml",  unitCost:0.005,  stockOnHand:2000 },
        { id:"ig4",  name:"Garlic",             quantity:5,   unit:"g",   unitCost:0.005,  stockOnHand:3000 },
        { id:"ig5",  name:"Olive Oil",          quantity:10,  unit:"ml",  unitCost:0.010,  stockOnHand:5000 },
        { id:"ig6",  name:"Arabic Bread",       quantity:2,   unit:"pcs", unitCost:0.060,  stockOnHand:500 },
      ],
    },
    {
      name: "Grilled Salmon",
      menu_item: "Grilled Salmon",
      prep_time_mins: 20,
      yield_portions: 1,
      selling_price: 8.000,
      ingredients: [
        { id:"ig1",  name:"Salmon Fillet",      quantity:300, unit:"g",   unitCost:0.018,  stockOnHand:1000 },
        { id:"ig2",  name:"Lemon",              quantity:1,   unit:"pcs", unitCost:0.060,  stockOnHand:1000 },
        { id:"ig3",  name:"Dill",               quantity:5,   unit:"g",   unitCost:0.030,  stockOnHand:300 },
        { id:"ig4",  name:"Olive Oil",          quantity:15,  unit:"ml",  unitCost:0.010,  stockOnHand:5000 },
        { id:"ig5",  name:"Capers",             quantity:10,  unit:"g",   unitCost:0.040,  stockOnHand:500 },
        { id:"ig6",  name:"Black Pepper",       quantity:2,   unit:"g",   unitCost:0.020,  stockOnHand:1000 },
      ],
    },
    {
      name: "Chicken Tikka",
      menu_item: "Chicken Tikka",
      prep_time_mins: 30,
      yield_portions: 1,
      selling_price: 5.500,
      ingredients: [
        { id:"ig1",  name:"Chicken Breast",     quantity:250, unit:"g",   unitCost:0.006,  stockOnHand:5000 },
        { id:"ig2",  name:"Yogurt",             quantity:50,  unit:"g",   unitCost:0.004,  stockOnHand:3000 },
        { id:"ig3",  name:"Tikka Masala",       quantity:12,  unit:"g",   unitCost:0.025,  stockOnHand:1500 },
        { id:"ig4",  name:"Ginger-Garlic Paste",quantity:15,  unit:"g",   unitCost:0.010,  stockOnHand:2000 },
        { id:"ig5",  name:"Lemon Juice",        quantity:10,  unit:"ml",  unitCost:0.005,  stockOnHand:2000 },
        { id:"ig6",  name:"Vegetable Oil",      quantity:10,  unit:"ml",  unitCost:0.003,  stockOnHand:10000 },
      ],
    },
    {
      name: "Lamb Chops",
      menu_item: "Lamb Chops",
      prep_time_mins: 25,
      yield_portions: 1,
      selling_price: 9.500,
      ingredients: [
        { id:"ig1",  name:"Lamb Chops",         quantity:320, unit:"g",   unitCost:0.012,  stockOnHand:2000 },
        { id:"ig2",  name:"Rosemary",           quantity:4,   unit:"g",   unitCost:0.035,  stockOnHand:300 },
        { id:"ig3",  name:"Garlic",             quantity:8,   unit:"g",   unitCost:0.005,  stockOnHand:3000 },
        { id:"ig4",  name:"Olive Oil",          quantity:20,  unit:"ml",  unitCost:0.010,  stockOnHand:5000 },
        { id:"ig5",  name:"Black Pepper",       quantity:3,   unit:"g",   unitCost:0.020,  stockOnHand:1000 },
        { id:"ig6",  name:"Mint Sauce",         quantity:20,  unit:"ml",  unitCost:0.015,  stockOnHand:1000 },
      ],
    },
    {
      name: "Kabsa Rice",
      menu_item: "Kabsa Rice",
      prep_time_mins: 55,
      yield_portions: 3,
      selling_price: 4.200,
      ingredients: [
        { id:"ig1",  name:"Chicken Pieces",     quantity:600, unit:"g",   unitCost:0.005,  stockOnHand:4000 },
        { id:"ig2",  name:"Long Grain Rice",    quantity:400, unit:"g",   unitCost:0.002,  stockOnHand:15000 },
        { id:"ig3",  name:"Kabsa Spice Mix",    quantity:12,  unit:"g",   unitCost:0.020,  stockOnHand:2000 },
        { id:"ig4",  name:"Tomato Paste",       quantity:40,  unit:"g",   unitCost:0.006,  stockOnHand:3000 },
        { id:"ig5",  name:"Onion",              quantity:120, unit:"g",   unitCost:0.001,  stockOnHand:10000 },
        { id:"ig6",  name:"Almonds (toasted)",  quantity:30,  unit:"g",   unitCost:0.028,  stockOnHand:1000 },
        { id:"ig7",  name:"Raisins",            quantity:20,  unit:"g",   unitCost:0.012,  stockOnHand:1000 },
      ],
    },
    {
      name: "Mutabbal",
      menu_item: "Mutabbal",
      prep_time_mins: 15,
      yield_portions: 2,
      selling_price: 1.500,
      ingredients: [
        { id:"ig1",  name:"Eggplant",           quantity:200, unit:"g",   unitCost:0.002,  stockOnHand:3000 },
        { id:"ig2",  name:"Tahini",             quantity:25,  unit:"g",   unitCost:0.012,  stockOnHand:3000 },
        { id:"ig3",  name:"Yogurt",             quantity:30,  unit:"g",   unitCost:0.004,  stockOnHand:3000 },
        { id:"ig4",  name:"Lemon Juice",        quantity:10,  unit:"ml",  unitCost:0.005,  stockOnHand:2000 },
        { id:"ig5",  name:"Garlic",             quantity:5,   unit:"g",   unitCost:0.005,  stockOnHand:3000 },
        { id:"ig6",  name:"Pomegranate Seeds",  quantity:10,  unit:"g",   unitCost:0.040,  stockOnHand:500 },
      ],
    },
  ];

  let ok = 0;
  for (const r of recipes) {
    const { rows } = await pool.query(
      `INSERT INTO recipes(name,menu_item,prep_time_mins,yield_portions,selling_price,ingredients)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [r.name, r.menu_item, r.prep_time_mins, r.yield_portions, r.selling_price, JSON.stringify(r.ingredients)]
    );
    ok++;
  }
  console.log(`✓ ${ok} recipes seeded`);
  await pool.end();
  console.log("✓ Done");
}

run().catch(e => { console.error(e.message); process.exit(1); });
