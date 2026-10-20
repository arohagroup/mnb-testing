export const MENU_CATEGORIES = [
  "Grills", "Main Course", "Appetizers", "Salads", "Soups",
  "Beverages", "Desserts", "Sandwiches",
];

export const SHIFTS = ["Breakfast", "Lunch", "Dinner", "Late Night"];

export const SALES_CHANNELS = ["Dine In", "Takeaway", "QR Ordering", "Delivery"];

export const DELIVERY_PLATFORMS = ["Talabat", "Jahez"];

export const PM_BRANCHES = [
  "Restaurant 1", "Restaurant 2", "Restaurant 3", "Restaurant 4",
  "Restaurant 5", "Restaurant 6", "Restaurant 7", "Restaurant 8",
];

export interface RawProductRow {
  id: string;
  name: string;
  category: string;
  branch: string;
  qtySold: number;
  sellingPrice: number; // BHD
  recipeCost: number;   // BHD
  shift: string;
  channel: string;
  platform?: string;
}

export type MEClass = "Star" | "Puzzle" | "Plow Horse" | "Dog";

export interface EnrichedRow extends RawProductRow {
  revenue: number;
  cm: number;
  totalCM: number;
  salesMixPct: number;
  foodCostPct: number;
  grossMarginPct: number;
  meClass: MEClass;
}

export const RAW_PRODUCT_DATA: RawProductRow[] = [
  // Restaurant 1 – Manama
  { id:"r1-1",  name:"Mixed Grill Platter",   category:"Grills",      branch:"Restaurant 1", qtySold:342, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In" },
  { id:"r1-2",  name:"Chicken Machboos",       category:"Main Course", branch:"Restaurant 1", qtySold:518, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In" },
  { id:"r1-3",  name:"Hummus & Bread",         category:"Appetizers",  branch:"Restaurant 1", qtySold:620, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In" },
  { id:"r1-4",  name:"Karak Tea",              category:"Beverages",   branch:"Restaurant 1", qtySold:890, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway" },
  { id:"r1-5",  name:"Shawarma Wrap",          category:"Sandwiches",  branch:"Restaurant 1", qtySold:445, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery", platform:"Talabat" },
  { id:"r1-6",  name:"Kunafa",                 category:"Desserts",    branch:"Restaurant 1", qtySold:280, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In" },
  { id:"r1-7",  name:"Fattoush Salad",         category:"Salads",      branch:"Restaurant 1", qtySold:195, sellingPrice:1.800, recipeCost:0.520, shift:"Dinner",     channel:"Dine In" },
  { id:"r1-8",  name:"Grilled Hammour",        category:"Grills",      branch:"Restaurant 1", qtySold:156, sellingPrice:6.000, recipeCost:2.400, shift:"Dinner",     channel:"Dine In" },
  { id:"r1-9",  name:"Lentil Soup",            category:"Soups",       branch:"Restaurant 1", qtySold:240, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In" },
  // Restaurant 2 – Riffa
  { id:"r2-1",  name:"Lamb Ouzi",              category:"Main Course", branch:"Restaurant 2", qtySold:225, sellingPrice:5.500, recipeCost:2.100, shift:"Dinner",     channel:"Dine In" },
  { id:"r2-2",  name:"Chicken Tikka",          category:"Grills",      branch:"Restaurant 2", qtySold:380, sellingPrice:4.500, recipeCost:1.600, shift:"Dinner",     channel:"Dine In" },
  { id:"r2-3",  name:"Lentil Soup",            category:"Soups",       branch:"Restaurant 2", qtySold:290, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In" },
  { id:"r2-4",  name:"Arabic Coffee",          category:"Beverages",   branch:"Restaurant 2", qtySold:640, sellingPrice:0.300, recipeCost:0.050, shift:"Breakfast",  channel:"Dine In" },
  { id:"r2-5",  name:"Shawarma Wrap",          category:"Sandwiches",  branch:"Restaurant 2", qtySold:520, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Takeaway" },
  { id:"r2-6",  name:"Luqaimat",               category:"Desserts",    branch:"Restaurant 2", qtySold:310, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"Dine In" },
  { id:"r2-7",  name:"Caesar Salad",           category:"Salads",      branch:"Restaurant 2", qtySold:175, sellingPrice:2.200, recipeCost:0.680, shift:"Dinner",     channel:"Dine In" },
  { id:"r2-8",  name:"Grilled Prawns",         category:"Grills",      branch:"Restaurant 2", qtySold:140, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In" },
  // Restaurant 3 – Muharraq
  { id:"r3-1",  name:"Mixed Grill Platter",   category:"Grills",      branch:"Restaurant 3", qtySold:290, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In" },
  { id:"r3-2",  name:"Kabsa Rice",             category:"Main Course", branch:"Restaurant 3", qtySold:460, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In" },
  { id:"r3-3",  name:"Grilled Prawns",         category:"Grills",      branch:"Restaurant 3", qtySold:165, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In" },
  { id:"r3-4",  name:"Fresh Orange Juice",     category:"Beverages",   branch:"Restaurant 3", qtySold:420, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In" },
  { id:"r3-5",  name:"Hummus & Bread",         category:"Appetizers",  branch:"Restaurant 3", qtySold:510, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In" },
  { id:"r3-6",  name:"Thareed",                category:"Main Course", branch:"Restaurant 3", qtySold:180, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In" },
  { id:"r3-7",  name:"Grilled Salmon",         category:"Grills",      branch:"Restaurant 3", qtySold:120, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In" },
  // Restaurant 4 – Isa Town
  { id:"r4-1",  name:"Chicken Machboos",       category:"Main Course", branch:"Restaurant 4", qtySold:480, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In" },
  { id:"r4-2",  name:"Lamb Chops",             category:"Grills",      branch:"Restaurant 4", qtySold:145, sellingPrice:9.000, recipeCost:3.800, shift:"Dinner",     channel:"Dine In" },
  { id:"r4-3",  name:"Karak Tea",              category:"Beverages",   branch:"Restaurant 4", qtySold:780, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway" },
  { id:"r4-4",  name:"Fattoush Salad",         category:"Salads",      branch:"Restaurant 4", qtySold:215, sellingPrice:1.800, recipeCost:0.520, shift:"Lunch",      channel:"Dine In" },
  { id:"r4-5",  name:"Kunafa",                 category:"Desserts",    branch:"Restaurant 4", qtySold:265, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In" },
  { id:"r4-6",  name:"Shawarma Wrap",          category:"Sandwiches",  branch:"Restaurant 4", qtySold:395, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery", platform:"Jahez" },
  { id:"r4-7",  name:"Stuffed Vine Leaves",    category:"Appetizers",  branch:"Restaurant 4", qtySold:145, sellingPrice:2.500, recipeCost:0.850, shift:"Dinner",     channel:"Dine In" },
  // Restaurant 5 – Hamad Town
  { id:"r5-1",  name:"Mixed Grill Platter",   category:"Grills",      branch:"Restaurant 5", qtySold:260, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In" },
  { id:"r5-2",  name:"Kabsa Rice",             category:"Main Course", branch:"Restaurant 5", qtySold:390, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In" },
  { id:"r5-3",  name:"Lentil Soup",            category:"Soups",       branch:"Restaurant 5", qtySold:245, sellingPrice:1.200, recipeCost:0.320, shift:"Lunch",      channel:"Dine In" },
  { id:"r5-4",  name:"Arabic Coffee",          category:"Beverages",   branch:"Restaurant 5", qtySold:580, sellingPrice:0.300, recipeCost:0.050, shift:"Breakfast",  channel:"Dine In" },
  { id:"r5-5",  name:"Luqaimat",               category:"Desserts",    branch:"Restaurant 5", qtySold:240, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"QR Ordering" },
  { id:"r5-6",  name:"Chicken Tikka",          category:"Grills",      branch:"Restaurant 5", qtySold:325, sellingPrice:4.500, recipeCost:1.600, shift:"Dinner",     channel:"Delivery", platform:"Talabat" },
  // Restaurant 6 – Salmabad
  { id:"r6-1",  name:"Lamb Ouzi",              category:"Main Course", branch:"Restaurant 6", qtySold:195, sellingPrice:5.500, recipeCost:2.100, shift:"Dinner",     channel:"Dine In" },
  { id:"r6-2",  name:"Hummus & Bread",         category:"Appetizers",  branch:"Restaurant 6", qtySold:440, sellingPrice:1.500, recipeCost:0.380, shift:"Lunch",      channel:"Dine In" },
  { id:"r6-3",  name:"Grilled Hammour",        category:"Grills",      branch:"Restaurant 6", qtySold:130, sellingPrice:6.000, recipeCost:2.400, shift:"Dinner",     channel:"Dine In" },
  { id:"r6-4",  name:"Caesar Salad",           category:"Salads",      branch:"Restaurant 6", qtySold:185, sellingPrice:2.200, recipeCost:0.680, shift:"Dinner",     channel:"Dine In" },
  { id:"r6-5",  name:"Fresh Orange Juice",     category:"Beverages",   branch:"Restaurant 6", qtySold:360, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In" },
  { id:"r6-6",  name:"Shawarma Wrap",          category:"Sandwiches",  branch:"Restaurant 6", qtySold:475, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"QR Ordering" },
  { id:"r6-7",  name:"Thareed",                category:"Main Course", branch:"Restaurant 6", qtySold:155, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In" },
  // Restaurant 7 – Budaiya
  { id:"r7-1",  name:"Chicken Machboos",       category:"Main Course", branch:"Restaurant 7", qtySold:420, sellingPrice:3.500, recipeCost:1.200, shift:"Lunch",      channel:"Dine In" },
  { id:"r7-2",  name:"Mixed Grill Platter",   category:"Grills",      branch:"Restaurant 7", qtySold:310, sellingPrice:8.500, recipeCost:3.200, shift:"Dinner",     channel:"Dine In" },
  { id:"r7-3",  name:"Thareed",                category:"Main Course", branch:"Restaurant 7", qtySold:160, sellingPrice:4.000, recipeCost:1.500, shift:"Dinner",     channel:"Dine In" },
  { id:"r7-4",  name:"Karak Tea",              category:"Beverages",   branch:"Restaurant 7", qtySold:720, sellingPrice:0.500, recipeCost:0.080, shift:"Breakfast",  channel:"Takeaway" },
  { id:"r7-5",  name:"Fattoush Salad",         category:"Salads",      branch:"Restaurant 7", qtySold:205, sellingPrice:1.800, recipeCost:0.520, shift:"Lunch",      channel:"Dine In" },
  { id:"r7-6",  name:"Grilled Salmon",         category:"Grills",      branch:"Restaurant 7", qtySold:105, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In" },
  { id:"r7-7",  name:"Kunafa",                 category:"Desserts",    branch:"Restaurant 7", qtySold:295, sellingPrice:2.000, recipeCost:0.680, shift:"Dinner",     channel:"Dine In" },
  // Restaurant 8 – Amwaj
  { id:"r8-1",  name:"Grilled Prawns",         category:"Grills",      branch:"Restaurant 8", qtySold:210, sellingPrice:7.500, recipeCost:3.100, shift:"Dinner",     channel:"Dine In" },
  { id:"r8-2",  name:"Lamb Chops",             category:"Grills",      branch:"Restaurant 8", qtySold:168, sellingPrice:9.000, recipeCost:3.800, shift:"Dinner",     channel:"Dine In" },
  { id:"r8-3",  name:"Kabsa Rice",             category:"Main Course", branch:"Restaurant 8", qtySold:350, sellingPrice:4.500, recipeCost:1.700, shift:"Lunch",      channel:"Dine In" },
  { id:"r8-4",  name:"Stuffed Vine Leaves",    category:"Appetizers",  branch:"Restaurant 8", qtySold:180, sellingPrice:2.500, recipeCost:0.850, shift:"Dinner",     channel:"Dine In" },
  { id:"r8-5",  name:"Fresh Orange Juice",     category:"Beverages",   branch:"Restaurant 8", qtySold:390, sellingPrice:1.200, recipeCost:0.350, shift:"Breakfast",  channel:"Dine In" },
  { id:"r8-6",  name:"Grilled Salmon",         category:"Grills",      branch:"Restaurant 8", qtySold:145, sellingPrice:8.000, recipeCost:3.300, shift:"Dinner",     channel:"Dine In" },
  { id:"r8-7",  name:"Shawarma Wrap",          category:"Sandwiches",  branch:"Restaurant 8", qtySold:510, sellingPrice:1.800, recipeCost:0.650, shift:"Lunch",      channel:"Delivery", platform:"Talabat" },
  { id:"r8-8",  name:"Luqaimat",               category:"Desserts",    branch:"Restaurant 8", qtySold:220, sellingPrice:1.500, recipeCost:0.420, shift:"Late Night", channel:"Dine In" },
];

export interface Ingredient { name: string; unit: string; qty: number; costBHD: number; }

export const INGREDIENT_MAP: Record<string, Ingredient[]> = {
  "Mixed Grill Platter": [
    { name:"Chicken Breast",    unit:"g",   qty:300, costBHD:0.850 },
    { name:"Lamb Fillet",       unit:"g",   qty:200, costBHD:1.200 },
    { name:"Beef Kebab",        unit:"g",   qty:150, costBHD:0.750 },
    { name:"Grill Marinade",    unit:"g",   qty:50,  costBHD:0.200 },
    { name:"Steamed Rice",      unit:"g",   qty:200, costBHD:0.200 },
  ],
  "Chicken Machboos": [
    { name:"Whole Chicken",     unit:"g",   qty:600, costBHD:0.650 },
    { name:"Basmati Rice",      unit:"g",   qty:250, costBHD:0.250 },
    { name:"Machboos Spice",    unit:"g",   qty:30,  costBHD:0.150 },
    { name:"Onions & Tomatoes", unit:"g",   qty:150, costBHD:0.100 },
    { name:"Dried Lime (Loomi)",unit:"pcs", qty:2,   costBHD:0.050 },
  ],
  "Grilled Hammour": [
    { name:"Hammour Fillet",    unit:"g",   qty:350, costBHD:1.600 },
    { name:"Garlic & Herbs",    unit:"g",   qty:30,  costBHD:0.120 },
    { name:"Olive Oil",         unit:"ml",  qty:20,  costBHD:0.080 },
    { name:"Lemon",             unit:"pcs", qty:1,   costBHD:0.080 },
    { name:"Mixed Salad",       unit:"g",   qty:100, costBHD:0.220 },
    { name:"Baharat Spice",     unit:"g",   qty:15,  costBHD:0.100 },
  ],
  "Grilled Salmon": [
    { name:"Salmon Fillet",     unit:"g",   qty:250, costBHD:2.100 },
    { name:"Garlic Butter",     unit:"g",   qty:30,  costBHD:0.180 },
    { name:"Asparagus",         unit:"g",   qty:100, costBHD:0.350 },
    { name:"Lemon & Herbs",     unit:"g",   qty:20,  costBHD:0.080 },
    { name:"Mashed Potato",     unit:"g",   qty:150, costBHD:0.230 },
    { name:"Cream Sauce",       unit:"ml",  qty:60,  costBHD:0.160 },
  ],
  "Shawarma Wrap": [
    { name:"Chicken Shawarma",  unit:"g",   qty:150, costBHD:0.360 },
    { name:"Arabic Bread",      unit:"pcs", qty:1,   costBHD:0.100 },
    { name:"Garlic Sauce",      unit:"ml",  qty:30,  costBHD:0.080 },
    { name:"Pickles & Vegies",  unit:"g",   qty:60,  costBHD:0.080 },
    { name:"Fries",             unit:"g",   qty:100, costBHD:0.030 },
  ],
  "Kunafa": [
    { name:"Kunafa Dough",      unit:"g",   qty:150, costBHD:0.200 },
    { name:"Akkawi Cheese",     unit:"g",   qty:100, costBHD:0.280 },
    { name:"Simple Syrup",      unit:"ml",  qty:80,  costBHD:0.080 },
    { name:"Ghee",              unit:"g",   qty:30,  costBHD:0.090 },
    { name:"Pistachios",        unit:"g",   qty:15,  costBHD:0.030 },
  ],
  "Hummus & Bread": [
    { name:"Chickpeas",         unit:"g",   qty:100, costBHD:0.080 },
    { name:"Tahini",            unit:"g",   qty:30,  costBHD:0.090 },
    { name:"Olive Oil",         unit:"ml",  qty:15,  costBHD:0.060 },
    { name:"Arabic Bread",      unit:"pcs", qty:3,   costBHD:0.120 },
    { name:"Lemon & Garlic",    unit:"g",   qty:20,  costBHD:0.030 },
  ],
  "Karak Tea": [
    { name:"Black Tea",         unit:"g",   qty:5,   costBHD:0.020 },
    { name:"Evaporated Milk",   unit:"ml",  qty:100, costBHD:0.040 },
    { name:"Cardamom",          unit:"g",   qty:2,   costBHD:0.010 },
    { name:"Sugar",             unit:"g",   qty:15,  costBHD:0.010 },
  ],
};

// Month labels for trend charts
export const TREND_MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// Generate deterministic monthly trend based on product name hash
export function getMonthlyTrend(
  name: string,
  baseQty: number,
  baseRevenue: number,
): { month: string; qty: number; revenue: number }[] {
  void name;
  void baseQty;
  void baseRevenue;
  return [];
}

RAW_PRODUCT_DATA.length = 0;
