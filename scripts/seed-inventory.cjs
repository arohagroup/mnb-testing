// Seed comprehensive inventory_items data with unit_cost
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function run() {
  // Add unit_cost column if missing
  await pool.query(`ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(10,3) DEFAULT 0`);
  console.log('✓ unit_cost column ensured');

  // Clear existing items and reseed with proper location names + unit costs
  await pool.query(`DELETE FROM inventory_items`);

  // Location names that match what the frontend pages query
  const locations = [
    'Manama Branch',
    'Seef Branch',
    'Riffa Branch',
    'Muharraq Branch',
    'Hoora Branch',
    'Zallaq Branch',
    'Isa Town Branch',
    'Central Kitchen',
  ];

  // Master inventory list with realistic BHD unit costs
  const masterItems = [
    // Meat & Poultry
    { item: 'Chicken Breast',      category: 'Meat & Poultry', minStock: 20, unit: 'kg',    unitCost: 3.500 },
    { item: 'Lamb Shoulder',       category: 'Meat & Poultry', minStock: 15, unit: 'kg',    unitCost: 6.800 },
    { item: 'Beef Mince',          category: 'Meat & Poultry', minStock: 10, unit: 'kg',    unitCost: 4.200 },
    { item: 'Whole Chicken',       category: 'Meat & Poultry', minStock: 10, unit: 'pcs',   unitCost: 2.900 },
    // Seafood
    { item: 'Hammour Fillet',      category: 'Seafood',        minStock: 8,  unit: 'kg',    unitCost: 9.500 },
    { item: 'Shrimp (Peeled)',     category: 'Seafood',        minStock: 6,  unit: 'kg',    unitCost: 7.200 },
    // Vegetables
    { item: 'Tomatoes',            category: 'Vegetables',     minStock: 15, unit: 'kg',    unitCost: 0.450 },
    { item: 'Onions',              category: 'Vegetables',     minStock: 20, unit: 'kg',    unitCost: 0.300 },
    { item: 'Garlic',              category: 'Vegetables',     minStock: 5,  unit: 'kg',    unitCost: 1.200 },
    { item: 'Potatoes',            category: 'Vegetables',     minStock: 25, unit: 'kg',    unitCost: 0.350 },
    { item: 'Bell Peppers',        category: 'Vegetables',     minStock: 8,  unit: 'kg',    unitCost: 0.900 },
    // Dry Goods
    { item: 'Basmati Rice',        category: 'Dry Goods',      minStock: 50, unit: 'kg',    unitCost: 1.800 },
    { item: 'Vermicelli',          category: 'Dry Goods',      minStock: 10, unit: 'kg',    unitCost: 0.600 },
    { item: 'Chickpeas (Dried)',   category: 'Dry Goods',      minStock: 10, unit: 'kg',    unitCost: 0.750 },
    { item: 'Flour',               category: 'Dry Goods',      minStock: 30, unit: 'kg',    unitCost: 0.400 },
    // Spices
    { item: 'Cardamom',            category: 'Spices',         minStock: 3,  unit: 'kg',    unitCost: 18.000 },
    { item: 'Cinnamon',            category: 'Spices',         minStock: 2,  unit: 'kg',    unitCost: 8.500 },
    { item: 'Turmeric',            category: 'Spices',         minStock: 3,  unit: 'kg',    unitCost: 5.200 },
    { item: 'Cumin',               category: 'Spices',         minStock: 3,  unit: 'kg',    unitCost: 6.000 },
    // Dairy
    { item: 'Full Cream Milk',     category: 'Dairy',          minStock: 20, unit: 'ltr',   unitCost: 0.650 },
    { item: 'Labneh',              category: 'Dairy',          minStock: 5,  unit: 'kg',    unitCost: 2.200 },
    { item: 'Cooking Cream',       category: 'Dairy',          minStock: 10, unit: 'ltr',   unitCost: 1.400 },
    // Oils & Sauces
    { item: 'Sunflower Oil',       category: 'Oils & Sauces',  minStock: 20, unit: 'ltr',   unitCost: 1.100 },
    { item: 'Ghee (Samn)',         category: 'Oils & Sauces',  minStock: 10, unit: 'kg',    unitCost: 5.500 },
    { item: 'Tomato Paste',        category: 'Oils & Sauces',  minStock: 10, unit: 'kg',    unitCost: 1.800 },
    // Beverages
    { item: 'Mineral Water 500ml', category: 'Beverages',      minStock: 100,unit: 'btl',   unitCost: 0.120 },
    { item: 'Soft Drinks (Cans)',  category: 'Beverages',      minStock: 60, unit: 'pcs',   unitCost: 0.200 },
    { item: 'Fresh Lemon Juice',   category: 'Beverages',      minStock: 10, unit: 'ltr',   unitCost: 1.500 },
    // Bakery
    { item: 'Khubz (Flatbread)',   category: 'Bakery',         minStock: 50, unit: 'pcs',   unitCost: 0.080 },
    { item: 'Pita Bread',          category: 'Bakery',         minStock: 30, unit: 'pcs',   unitCost: 0.050 },
    // Packaging
    { item: 'Food Containers (L)', category: 'Packaging',      minStock: 200,unit: 'pcs',   unitCost: 0.090 },
    { item: 'Aluminium Foil Roll', category: 'Packaging',      minStock: 10, unit: 'rolls', unitCost: 1.200 },
  ];

  // Stock levels per branch — realistic variation
  const stockMultipliers = {
    'Manama Branch':   { low: 0.9, high: 3.5 },
    'Seef Branch':     { low: 0.5, high: 2.8 },
    'Riffa Branch':    { low: 1.0, high: 4.0 },
    'Muharraq Branch': { low: 0.3, high: 2.2 },
    'Hoora Branch':    { low: 0.8, high: 3.0 },
    'Zallaq Branch':   { low: 0.2, high: 1.8 },
    'Isa Town Branch': { low: 1.2, high: 3.8 },
    'Central Kitchen': { low: 2.0, high: 8.0 },
  };

  // Deterministic "random" based on item+location index
  function pseudoRand(seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
    return ((h >>> 0) % 1000) / 1000;
  }

  let counter = 0;
  const rows = [];

  for (const loc of locations) {
    const mult = stockMultipliers[loc];
    for (const item of masterItems) {
      counter++;
      const id = `INV-${String(counter).padStart(4, '0')}`;
      const r = pseudoRand(`${item.item}${loc}`);
      const range = mult.high - mult.low;
      const multiplier = mult.low + r * range;
      const currentStock = Math.max(0, Math.round(item.minStock * multiplier));
      let status;
      if (currentStock === 0)                        status = 'Critical';
      else if (currentStock < item.minStock * 0.5)  status = 'Critical';
      else if (currentStock < item.minStock)         status = 'Low';
      else                                           status = 'OK';

      rows.push([id, item.item, item.category, String(currentStock), String(item.minStock), item.unit, loc, status, item.unitCost]);
    }
  }

  for (const r of rows) {
    await pool.query(
      `INSERT INTO inventory_items(id,item,category,current_stock,min_stock,unit,location,status,unit_cost)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(id) DO UPDATE SET current_stock=EXCLUDED.current_stock, status=EXCLUDED.status, unit_cost=EXCLUDED.unit_cost`,
      r
    );
  }

  console.log(`✓ Seeded ${rows.length} inventory_items across ${locations.length} locations`);

  // Summary
  const { rows: summary } = await pool.query(`
    SELECT status, COUNT(*) cnt FROM inventory_items GROUP BY status ORDER BY status
  `);
  console.log('Status breakdown:', summary.map(r => `${r.status}:${r.cnt}`).join(' | '));

  const { rows: locSummary } = await pool.query(`
    SELECT location, COUNT(*) cnt FROM inventory_items GROUP BY location ORDER BY location
  `);
  console.log('Per location:', locSummary.map(r => `${r.location}:${r.cnt}`).join(' | '));

  await pool.end();
}

run().catch(e => { console.error(e); process.exit(1); });
