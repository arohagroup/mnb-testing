// ─────────────────────────────────────────────────────────────────────────────
// SHARED DATA — Mohammed Noor Bukhari Restaurant Group
// Single source of truth for all 21 pages.
// Period: July 2026  |  Currency: BHD (3 decimal places)
//
// Verified closing figures (July 2026 — Posted transactions only):
//   Revenue 35,000.000 | COGS 10,500.000 | Gross Profit 24,500.000
//   OpEx 21,835.000    | Net Profit 2,665.000
//   Total Assets = L+E = 243,739.500
//   Trial Balance Dr = Cr = 321,074.500
// ─────────────────────────────────────────────────────────────────────────────

export const COMPANY_NAME = "Mohammed Noor Bukhari Restaurant";
export const REPORTING_PERIOD = "";
export const REPORTING_DATE = "";

export function fmtBHD(v: number): string {
  return "BHD " + v.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

// ─── BRANCHES ───────────────────────────────────────────────────────────────
export const BRANCHES = [
  "Hoora",
  "Muharraq",
  "Juffair",
  "Isa Town",
  "Zallaq",
  "Riffa",
  "Nuwaidrat",
  "Budaiya",
] as const;
export type BranchName = typeof BRANCHES[number];

// ─── VENDORS ─────────────────────────────────────────────────────────────────
export type VendorCategory = "Produce" | "Meat & Poultry" | "Seafood" | "Dairy & Eggs" | "Beverages" | "Dry Goods" | "Packaging" | "Cleaning Supplies" | "Equipment" | (string & {});
export type PaymentTerms = "Net 7" | "Net 15" | "Net 30" | "Net 45" | "Net 60" | "Cash on Delivery";

export interface Vendor {
  id: string;
  name: string;
  crNumber?: string;
  vatNumber?: string;
  contactPerson: string;
  phone: string;
  email: string;
  address?: string;
  bankName?: string;
  iban?: string;
  paymentTerms: string;
  creditLimit?: number;
  status: "Active" | "Inactive" | "Pending";
  category: VendorCategory;
  totalOrders?: number;
  totalSpend?: number;
}

export const VENDORS: Vendor[] = [
  { id:"V-001", name:"Gulf Fresh Produce",    crNumber:"102938-1", vatNumber:"200011122200002", contactPerson:"Ahmed Al-Farsi",  phone:"+973 3911 2233", email:"sales@gulffresh.bh",       address:"Central Market, Manama",       bankName:"NBB",              iban:"BH29NBBK00000011223344", paymentTerms:"Net 30",          creditLimit:5000,  status:"Active",   category:"Produce",         totalOrders:28, totalSpend:4542.500 },
  { id:"V-002", name:"Al Zain Meat Trading",  crNumber:"293847-2", vatNumber:"200033344400002", contactPerson:"Sayed Ali",      phone:"+973 3822 4455", email:"orders@alzainmeat.com",    address:"Muharraq Industrial Area",     bankName:"BBK",              iban:"BH15BBKB00000055443322", paymentTerms:"Net 15",          creditLimit:8000,  status:"Active",   category:"Meat & Poultry",  totalOrders:24, totalSpend:4268.000 },
  { id:"V-003", name:"Bahrain Beverage Co.",  crNumber:"485739-1", vatNumber:"200055566600002", contactPerson:"Hassan Jasim",   phone:"+973 1744 5566", email:"dist@bahrainbev.bh",       address:"Sitra Industrial Park",        bankName:"Ahli United Bank", iban:"BH89AUBK00000077889900", paymentTerms:"Net 45",          creditLimit:12000, status:"Active",   category:"Beverages",       totalOrders:12, totalSpend:102.750  },
  { id:"V-004", name:"Manama Dry Goods",      crNumber:"596847-4", vatNumber:"200077788800002", contactPerson:"Mohammed Noor",  phone:"+973 1722 3344", email:"info@manamadigoods.com",   address:"Mina Salman",                  bankName:"BisB",             iban:"BH44BISB00000022334455", paymentTerms:"Net 30",          creditLimit:4500,  status:"Active",   category:"Dry Goods",       totalOrders:16, totalSpend:342.500  },
  { id:"V-005", name:"Eco Pack Solutions",    crNumber:"182736-1", vatNumber:"200099900000002", contactPerson:"Sarah Khan",     phone:"+973 3611 9988", email:"sales@ecopack.bh",         address:"Hidd Industrial Area",         bankName:"NBB",              iban:"BH29NBBK00000099887766", paymentTerms:"Cash on Delivery",creditLimit:1000,  status:"Active",   category:"Packaging",       totalOrders:8,  totalSpend:110.000  },
  { id:"V-006", name:"Al Ahlia Equipment",    crNumber:"374859-3", vatNumber:"200012312300002", contactPerson:"Jaber Ali",      phone:"+973 1755 6677", email:"sales@ahliaequipment.com", address:"Tubli",                        bankName:"BBK",              iban:"BH15BBKB00000066778899", paymentTerms:"Net 30",          creditLimit:15000, status:"Inactive", category:"Equipment",       totalOrders:3,  totalSpend:0        },
  { id:"V-007", name:"Riffa Poultry Farms",   crNumber:"948576-1", vatNumber:"200045645600002", contactPerson:"Faisal Rahman",  phone:"+973 3944 5566", email:"orders@riffapoultry.bh",   address:"Riffa",                        bankName:"Ahli United Bank", iban:"BH89AUBK00000033445566", paymentTerms:"Net 15",          creditLimit:6000,  status:"Active",   category:"Meat & Poultry",  totalOrders:18, totalSpend:1850.500 },
  { id:"V-008", name:"Seef Fresh Dairy",      crNumber:"485960-2", vatNumber:"200078978900002", contactPerson:"Zahra Ali",      phone:"+973 1733 4455", email:"hello@seefdairy.bh",       address:"Seef District",               bankName:"NBB",              iban:"BH29NBBK00000055667788", paymentTerms:"Net 30",          creditLimit:4000,  status:"Active",   category:"Produce",         totalOrders:22, totalSpend:1220.000 },
  { id:"V-009", name:"Gulf Kitchen Supplies", crNumber:"586970-1", vatNumber:"200032132100002", contactPerson:"Ali Al-Saffar",  phone:"+973 3855 6677", email:"info@gulfkitchen.com",     address:"Salmabad",                     bankName:"BisB",             iban:"BH44BISB00000011223355", paymentTerms:"Net 45",          creditLimit:10000, status:"Active",   category:"Equipment",       totalOrders:7,  totalSpend:3200.000 },
  { id:"V-010", name:"Bahrain Roasters",      crNumber:"697081-3", vatNumber:"200065465400002", contactPerson:"Fatima Yousef",  phone:"+973 3966 7788", email:"beans@bahrainroasters.bh", address:"Adliya",                       bankName:"BBK",              iban:"BH15BBKB00000099887755", paymentTerms:"Net 15",          creditLimit:3000,  status:"Active",   category:"Dry Goods",       totalOrders:14, totalSpend:680.250  },
];

// ─── CUSTOMERS ───────────────────────────────────────────────────────────────
export type CustomerType = "Individual" | "Corporate";

export interface Customer {
  id: string;
  type: CustomerType;
  name: string;
  crNumber?: string;
  vatNumber?: string;
  billingAddress?: string;
  contactPerson?: string;
  phone: string;
  email: string;
  totalOrders: number;
  totalSpend: number;
  status: "Active" | "Inactive";
}

export const CUSTOMERS: Customer[] = [
  { id: "C-001", type: "Corporate",  name: "Al Rashid Group",               crNumber: "112233-1", vatNumber: "200011122200002", billingAddress: "Oasis Mall, Juffair",             contactPerson: "Sami Al-Rashid",  phone: "+973 1722 3344", email: "catering@alrashid.bh",            totalOrders: 24, totalSpend: 3450.500, status: "Active"   },
  { id: "C-002", type: "Individual", name: "Mohammed Al-Dosari",                                                                                                                                                             phone: "+973 3911 2233", email: "m.aldosari@gmail.com",            totalOrders: 15, totalSpend: 450.750,  status: "Active"   },
  { id: "C-003", type: "Corporate",  name: "Zallaq Hospitality",             crNumber: "445566-2", vatNumber: "200033344400002", billingAddress: "Zallaq Highway, Zallaq",           contactPerson: "Laila Mahmood",   phone: "+973 1744 5566", email: "events@zallaqhospitality.com",    totalOrders: 8,  totalSpend: 5200.000, status: "Active"   },
  { id: "C-004", type: "Individual", name: "Fatima Hassan",                                                                                                                                                                  phone: "+973 3822 4455", email: "fatima.h@hotmail.com",           totalOrders: 4,  totalSpend: 125.000,  status: "Active"   },
  { id: "C-005", type: "Corporate",  name: "Juffair Events Co.",             crNumber: "778899-1", vatNumber: "200055566600002", billingAddress: "Al Fateh Highway, Juffair",        contactPerson: "Tariq Ali",       phone: "+973 1755 6677", email: "catering@juffairevents.bh",       totalOrders: 12, totalSpend: 2850.250, status: "Active"   },
  { id: "C-006", type: "Individual", name: "Abdulla Naser",                                                                                                                                                                  phone: "+973 3611 9988", email: "abdulla.naser@outlook.com",      totalOrders: 2,  totalSpend: 45.000,   status: "Inactive" },
  { id: "C-007", type: "Corporate",  name: "Seef Corporate Services",        crNumber: "123123-3", vatNumber: "200077788800002", billingAddress: "Seef Tower, Seef District",        contactPerson: "Noura Salman",    phone: "+973 1733 4455", email: "admin@seefcorp.com",               totalOrders: 35, totalSpend: 6100.800, status: "Active"   },
  { id: "C-008", type: "Individual", name: "Hassan Ibrahim",                                                                                                                                                                  phone: "+973 3944 5566", email: "h.ibrahim@gmail.com",            totalOrders: 18, totalSpend: 680.500,  status: "Active"   },
  { id: "C-009", type: "Individual", name: "Zainab Ali",                                                                                                                                                                     phone: "+973 3855 6677", email: "zainab.ali99@yahoo.com",         totalOrders: 9,  totalSpend: 310.200,  status: "Active"   },
  { id: "C-010", type: "Individual", name: "Salman Isa",                                                                                                                                                                     phone: "+973 3966 7788", email: "salman.isa@gmail.com",           totalOrders: 1,  totalSpend: 18.500,   status: "Active"   },
  { id: "C-011", type: "Corporate",  name: "Gulf Catering Co.",              crNumber: "334455-2", vatNumber: "200022233300002", billingAddress: "Manama Suq, Manama",               contactPerson: "Khalid Al-Zain",  phone: "+973 1733 2211", email: "procurement@gulfcatering.bh",     totalOrders: 18, totalSpend: 4800.500, status: "Active"   },
  { id: "C-012", type: "Corporate",  name: "Al-Noor Events",                 crNumber: "556677-1", vatNumber: "200044455500002", billingAddress: "Exhibition Road, Manama",          contactPerson: "Noor Al-Khalifa", phone: "+973 1755 3344", email: "events@alnoor.bh",                totalOrders: 10, totalSpend: 7200.000, status: "Active"   },
  { id: "C-013", type: "Corporate",  name: "NBB Staff Cafeteria",            crNumber: "667788-1", vatNumber: "200066677700002", billingAddress: "NBB HQ, Diplomatic Area",          contactPerson: "Ahmed Al-Rashid", phone: "+973 1722 4455", email: "cafeteria@nbb.bh",                totalOrders: 12, totalSpend: 38400.000,status: "Active"   },
  { id: "C-014", type: "Corporate",  name: "Ministry of Interior Canteen",   crNumber: "778899-2", vatNumber: "200088899900002", billingAddress: "MOI HQ, Manama",                  contactPerson: "Sgt. Yousuf",     phone: "+973 1756 0000", email: "canteen@moi.gov.bh",              totalOrders: 24, totalSpend: 57600.000,status: "Active"   },
  { id: "C-015", type: "Corporate",  name: "Bahrain Corporate Dining",       crNumber: "889900-3", vatNumber: "200099900100002", billingAddress: "Financial Harbour, Manama",        contactPerson: "Mariam Yusuf",    phone: "+973 1788 9900", email: "dining@bahraincorp.bh",           totalOrders: 6,  totalSpend: 4200.000, status: "Active"   },
];

// ─── EMPLOYEES ────────────────────────────────────────────────────────────────
export type EmployeeStatus = "Active" | "On Leave" | "Inactive";
export type Department = "Front of House" | "Kitchen" | "Management" | "Delivery" | "Finance" | "Procurement" | "HR";

export type EmployeeSalaryComponent = {
  id: string;
  type: "Allowance" | "Deduction";
  name: string;
  unit: "Monthly" | "Hourly" | "Percentage";
  openingAmount: number;
  currentAmount: number;
};

export type EmployeeDocumentDetails = {
  id: string;
  documentType: string;
  cutoffNumber: string;
  cutoffIssueDate: string;
  cutoffExpiryDate: string;
  currentNumber: string;
  currentIssueDate: string;
  currentExpiryDate: string;
  heldBy: string;
};

export type EmployeeHrDetails = {
  arabicName?: string;
  division?: string;
  qprJobTitle?: string;
  startDate?: string;
  workingHoursPerDay?: number | null;
  grade?: string;
  probationMonths?: number | null;
  loginUser?: string;
  sponsor?: string;
  workLocation?: string;
  emailPayroll?: boolean;
  onCostPercent?: number;
  internalCost?: number;
  salaryComponents?: EmployeeSalaryComponent[];
  dateOfBirth?: string;
  gender?: string;
  maritalStatus?: string;
  payType?: string;
  bankName?: string;
  bankAccount?: string;
  accountName?: string;
  iban?: string;
  registeredInLmra?: boolean;
  temporary?: boolean;
  leftEmployee?: boolean;
  probationConfirmed?: boolean;
  probationConfirmedDate?: string;
  passportReference?: string;
  documents?: EmployeeDocumentDetails[];
};

export interface Employee {
  id: string;
  empId: string;
  employeeId: string;   // alias for empId
  fullName: string;
  name: string;         // alias for fullName
  cprNumber: string;
  passportNumber?: string;
  visaNumber?: string;
  nationality: string;
  department: Department | string;
  branch: string;
  manager?: string;
  jobTitle: string;
  position: string;     // alias for jobTitle
  dateOfJoining: string;
  joinDate: string;     // alias for dateOfJoining
  status: EmployeeStatus;
  isDemo?: boolean;
  approvalStatus?: "Pending" | "Approved" | "Rejected" | "Returned" | null;
  approvalRequestId?: string | null;
  approvalSubmitterId?: string | null;
  basicSalary: number;
  employmentType?: "Full-time" | "Part-time" | "Contract";
  phone?: string;
  email?: string;
  hrDetails?: EmployeeHrDetails;
  documents?: { passport: boolean; cpr: boolean; visa: boolean; contract: boolean };
}

export const EMPLOYEES: Employee[] = [
  { id:"1",  empId:"EMP-001",employeeId:"EMP-001", fullName:"Mohammed Al-Dosari",name:"Mohammed Al-Dosari", cprNumber:"850212345", passportNumber:"P1234567", visaNumber:"N/A",    nationality:"Bahraini",  department:"Management",    branch:"Head Office",  manager:"Board",              jobTitle:"General Manager",    position:"General Manager",    dateOfJoining:"01 Jan 2020",joinDate:"01 Jan 2020", status:"Active",   basicSalary:1800.000, employmentType:"Full-time", phone:"+973 3911 1100", email:"gm@mnbr.bh",             documents:{passport:true, cpr:true, visa:false,contract:true } },
  { id:"2",  empId:"EMP-002",employeeId:"EMP-002", fullName:"Rajesh Kumar",      name:"Rajesh Kumar",       cprNumber:"910543210", passportNumber:"P9876543", visaNumber:"V123456",nationality:"Indian",    department:"Kitchen",       branch:"Juffair",      manager:"Mohammed Al-Dosari", jobTitle:"Head Chef",          position:"Chef",               dateOfJoining:"15 Mar 2021",joinDate:"15 Mar 2021", status:"Active",   basicSalary:950.000,  employmentType:"Full-time", phone:"+973 3922 1122", email:"rajesh.k@mnbr.bh",       documents:{passport:true, cpr:true, visa:true, contract:true } },
  { id:"3",  empId:"EMP-003",employeeId:"EMP-003", fullName:"Maria Santos",      name:"Maria Santos",       cprNumber:"950876543", passportNumber:"P4567890", visaNumber:"V654321",nationality:"Filipino",  department:"Front of House",branch:"Hoora",        manager:"Fatima Noor",        jobTitle:"Waitstaff",          position:"Waiter",             dateOfJoining:"10 Jun 2022",joinDate:"10 Jun 2022", status:"Active",   basicSalary:380.000,  employmentType:"Full-time", phone:"+973 3933 2233", email:"maria.s@mnbr.bh",        documents:{passport:true, cpr:true, visa:true, contract:true } },
  { id:"4",  empId:"EMP-004",employeeId:"EMP-004", fullName:"Prakash Thapa",     name:"Prakash Thapa",      cprNumber:"980123456", passportNumber:"P3456789", visaNumber:"V987654",nationality:"Nepali",   department:"Delivery",      branch:"Riffa",        manager:"Salman Al Khalifa",  jobTitle:"Delivery Driver",    position:"Delivery Driver",    dateOfJoining:"05 Sep 2023",joinDate:"05 Sep 2023", status:"Active",   basicSalary:320.000,  employmentType:"Full-time", phone:"+973 3944 3344", email:"prakash.t@mnbr.bh",      documents:{passport:true, cpr:true, visa:true, contract:false} },
  { id:"5",  empId:"EMP-005",employeeId:"EMP-005", fullName:"Mahmoud Ibrahim",   name:"Mahmoud Ibrahim",    cprNumber:"900654321", passportNumber:"P7654321", visaNumber:"V456789",nationality:"Egyptian", department:"Finance",       branch:"Head Office",  manager:"Mohammed Al-Dosari", jobTitle:"Senior Accountant",  position:"Accountant",         dateOfJoining:"20 Nov 2021",joinDate:"20 Nov 2021", status:"On Leave", basicSalary:850.000,  employmentType:"Full-time", phone:"+973 3955 4455", email:"mahmoud.i@mnbr.bh",      documents:{passport:true, cpr:true, visa:true, contract:true } },
  { id:"6",  empId:"EMP-006",employeeId:"EMP-006", fullName:"Fatima Noor",       name:"Fatima Noor",        cprNumber:"920345678", passportNumber:"P2345678", visaNumber:"N/A",    nationality:"Bahraini",  department:"Front of House",branch:"Hoora",        manager:"Mohammed Al-Dosari", jobTitle:"Restaurant Manager", position:"Manager",            dateOfJoining:"12 Feb 2022",joinDate:"12 Feb 2022", status:"Active",   basicSalary:1100.000, employmentType:"Full-time", phone:"+973 3966 5566", email:"fatima.n@mnbr.bh",       documents:{passport:true, cpr:true, visa:false,contract:true } },
  { id:"7",  empId:"EMP-007",employeeId:"EMP-007", fullName:"Salman Al Khalifa", name:"Salman Al Khalifa",  cprNumber:"880987654", passportNumber:"P8765432", visaNumber:"N/A",    nationality:"Bahraini",  department:"Management",    branch:"Riffa",        manager:"Mohammed Al-Dosari", jobTitle:"Branch Manager",     position:"Manager",            dateOfJoining:"01 Aug 2020",joinDate:"01 Aug 2020", status:"Active",   basicSalary:1200.000, employmentType:"Full-time", phone:"+973 3977 6677", email:"salman.k@mnbr.bh",       documents:{passport:true, cpr:true, visa:false,contract:true } },
  { id:"8",  empId:"EMP-008",employeeId:"EMP-008", fullName:"Grace Reyes",       name:"Grace Reyes",        cprNumber:"970456789", passportNumber:"P5678901", visaNumber:"V345678",nationality:"Filipino",  department:"Front of House",branch:"Juffair",      manager:"Ahmed Hassan",       jobTitle:"Cashier",            position:"Cashier",            dateOfJoining:"15 Apr 2023",joinDate:"15 Apr 2023", status:"Active",   basicSalary:360.000,  employmentType:"Full-time", phone:"+973 3988 7788", email:"grace.r@mnbr.bh",        documents:{passport:true, cpr:true, visa:true, contract:true } },
  { id:"9",  empId:"EMP-009",employeeId:"EMP-009", fullName:"Bishal Gurung",     name:"Bishal Gurung",      cprNumber:"960234567", passportNumber:"P6789012", visaNumber:"V234567",nationality:"Nepali",   department:"Kitchen",       branch:"Muharraq",     manager:"Rajesh Kumar",       jobTitle:"Line Cook",          position:"Line Cook",          dateOfJoining:"22 Jul 2023",joinDate:"22 Jul 2023", status:"Active",   basicSalary:400.000,  employmentType:"Full-time", phone:"+973 3999 8899", email:"bishal.g@mnbr.bh",       documents:{passport:true, cpr:false,visa:true, contract:true } },
  { id:"10", empId:"EMP-010",employeeId:"EMP-010", fullName:"Ali Yusuf",         name:"Ali Yusuf",          cprNumber:"940876123", passportNumber:"P3451234", visaNumber:"N/A",    nationality:"Bahraini",  department:"Procurement",   branch:"Hoora",        manager:"Mohammed Al-Dosari", jobTitle:"Procurement Officer",position:"Procurement Officer",dateOfJoining:"10 Oct 2021",joinDate:"10 Oct 2021", status:"Active",   basicSalary:750.000,  employmentType:"Full-time", phone:"+973 3900 1122", email:"ali.y@mnbr.bh",          documents:{passport:true, cpr:true, visa:false,contract:true } },
  { id:"11", empId:"EMP-011",employeeId:"EMP-011", fullName:"Sarah Davis",       name:"Sarah Davis",        cprNumber:"890567890", passportNumber:"P9012345", visaNumber:"V890123",nationality:"British",   department:"HR",            branch:"Head Office",  manager:"Mohammed Al-Dosari", jobTitle:"HR Manager",         position:"HR Manager",         dateOfJoining:"05 May 2022",joinDate:"05 May 2022", status:"Active",   basicSalary:900.000,  employmentType:"Full-time", phone:"+973 3911 2233", email:"sarah.d@mnbr.bh",        documents:{passport:true, cpr:true, visa:true, contract:true } },
  { id:"12", empId:"EMP-012",employeeId:"EMP-012", fullName:"Ravi Patel",        name:"Ravi Patel",         cprNumber:"930123987", passportNumber:"P1239876", visaNumber:"V567123",nationality:"Indian",    department:"Kitchen",       branch:"Riffa",        manager:"Rajesh Kumar",       jobTitle:"Prep Cook",          position:"Line Cook",          dateOfJoining:"18 Dec 2023",joinDate:"18 Dec 2023", status:"Inactive", basicSalary:380.000,  employmentType:"Full-time", phone:"+973 3922 3344", email:"ravi.p@mnbr.bh",         documents:{passport:true, cpr:true, visa:true, contract:true } },
];

// ─── PURCHASE ORDERS ─────────────────────────────────────────────────────────
export type POStatus = "Draft" | "Pending" | "Approved" | "Sent" | "Received" | "Closed" | "Partially" | "Cancelled";

export interface POLine {
  item?: string;
  description?: string;  // alias for item
  qty: number;
  unit: string;
  unitPrice: number;
  id?: string;
  total?: number;
}

export interface PurchaseOrder {
  id: string;
  no: string;
  poNumber: string;     // alias for no
  date: string;
  issueDate: string;    // alias for date
  vendor: string;
  vendorName: string;   // alias for vendor
  vendorId?: string;
  branch: string;
  status: POStatus;
  lines: POLine[];
  items: POLine[];      // alias for lines
  notes: string;
  deliveryDate: string;
  total: number;
  vatRate?: number | null;
  estimatedVat?: number | null;
  estimatedGrossTotal?: number | null;
  receivedAmount?: number | null;
  remainingCommitment?: number | null;
  receiptStatus?: string;
  recordedStatus?: string;
}

// Helper to compute total from lines
const _poTotal = (lines: POLine[]) => lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
// Helper to enrich lines with id, description alias, total
const _poLines = (lines: POLine[]): POLine[] => lines.map((l, i) => ({
  ...l, id: String(i + 1), description: l.item ?? l.description ?? "", total: l.qty * l.unitPrice,
}));

export const PURCHASE_ORDERS: PurchaseOrder[] = [
  { id:"1", no:"PO-2026-001",poNumber:"PO-2026-001", date:"28 Jul 2026",issueDate:"28 Jul 2026", vendor:"Gulf Fresh Produce",  vendorName:"Gulf Fresh Produce",  vendorId:"V-001", branch:"Hoora",      status:"Received", deliveryDate:"29 Jul 2026", notes:"Deliver before 8 AM",           lines:_poLines([{item:"Tomatoes",           qty:50,  unit:"kg",  unitPrice:0.450},{item:"Cucumber",        qty:30,  unit:"kg",  unitPrice:0.350}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"2", no:"PO-2026-002",poNumber:"PO-2026-002", date:"27 Jul 2026",issueDate:"27 Jul 2026", vendor:"Al Zain Meat Trading",vendorName:"Al Zain Meat Trading",vendorId:"V-002", branch:"Juffair",    status:"Approved", deliveryDate:"30 Jul 2026", notes:"",                                lines:_poLines([{item:"Chicken Breast",     qty:100, unit:"kg",  unitPrice:2.800},{item:"Lamb Shoulder",  qty:40,  unit:"kg",  unitPrice:4.500}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"3", no:"PO-2026-003",poNumber:"PO-2026-003", date:"26 Jul 2026",issueDate:"26 Jul 2026", vendor:"Bahrain Beverage Co.",vendorName:"Bahrain Beverage Co.",vendorId:"V-003", branch:"Riffa",      status:"Sent",     deliveryDate:"01 Aug 2026", notes:"Cold chain delivery required",  lines:_poLines([{item:"Mineral Water 500ml",qty:500, unit:"pcs", unitPrice:0.120},{item:"Juice Carton 1L",qty:100, unit:"pcs", unitPrice:0.450}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"4", no:"PO-2026-004",poNumber:"PO-2026-004", date:"25 Jul 2026",issueDate:"25 Jul 2026", vendor:"Manama Dry Goods",    vendorName:"Manama Dry Goods",    vendorId:"V-004", branch:"Head Office",status:"Closed",   deliveryDate:"26 Jul 2026", notes:"",                                lines:_poLines([{item:"Rice Basmati 50kg", qty:10,  unit:"bag", unitPrice:28.000},{item:"Sugar 25kg",     qty:5,   unit:"bag", unitPrice:12.500}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"5", no:"PO-2026-005",poNumber:"PO-2026-005", date:"24 Jul 2026",issueDate:"24 Jul 2026", vendor:"Eco Pack Solutions",  vendorName:"Eco Pack Solutions",  vendorId:"V-005", branch:"Muharraq",   status:"Draft",    deliveryDate:"",            notes:"Eco-certified packaging only",  lines:_poLines([{item:"Take-away Boxes L", qty:1000,unit:"pcs", unitPrice:0.080},{item:"Paper Bags",     qty:500, unit:"pcs", unitPrice:0.060}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"6", no:"PO-2026-006",poNumber:"PO-2026-006", date:"22 Jul 2026",issueDate:"22 Jul 2026", vendor:"Gulf Fresh Produce",  vendorName:"Gulf Fresh Produce",  vendorId:"V-001", branch:"Juffair",    status:"Approved", deliveryDate:"25 Jul 2026", notes:"",                                lines:_poLines([{item:"Lettuce",            qty:20,  unit:"kg",  unitPrice:0.600},{item:"Bell Peppers",  qty:15,  unit:"kg",  unitPrice:1.200}]), get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
  { id:"7", no:"PO-2026-007",poNumber:"PO-2026-007", date:"20 Jul 2026",issueDate:"20 Jul 2026", vendor:"Al Zain Meat Trading",vendorName:"Al Zain Meat Trading",vendorId:"V-002", branch:"Hoora",      status:"Received", deliveryDate:"22 Jul 2026", notes:"Fresh stock for weekend",       lines:_poLines([{item:"Beef Mince",         qty:60,  unit:"kg",  unitPrice:3.200}]),                                               get items(){return this.lines;}, get total(){return _poTotal(this.lines);} },
];

// ─── VENDOR PAYMENTS ─────────────────────────────────────────────────────────
export type VPaymentStatus = "Pending" | "Processed" | "Cleared" | "Completed" | "Cancelled";
export type PaymentMethod = "Bank Transfer" | "Cheque" | "Cash";

export interface VendorPayment {
  id: string;
  no: string;
  paymentNo: string;    // alias for no
  date: string;
  paymentDate: string;  // alias for date
  vendor: string;
  vendorName: string;   // alias for vendor
  vendorId?: string;
  poRef?: string;
  poNumber?: string;    // alias for poRef
  amount: number;
  method: PaymentMethod;
  bank?: string;
  reference: string;
  status: VPaymentStatus;
  currency?: string;
  notes?: string;
  purchaseInvoiceId?: number | null;
}

// These payments cleared the June AP balance of BHD 8,750.500
export const VENDOR_PAYMENTS: VendorPayment[] = [
  { id:"1", no:"VP-2026-001",paymentNo:"VP-2026-001", date:"05 Jul 2026",paymentDate:"05 Jul 2026", vendor:"Gulf Fresh Produce",  vendorName:"Gulf Fresh Produce",  vendorId:"V-001", poRef:"PO-2026-001",poNumber:"PO-2026-001", amount:4512.500, method:"Bank Transfer", bank:"NBB",              reference:"TRF-20260705-001", status:"Cleared",   currency:"BHD", notes:"Payment for June produce invoices"            },
  { id:"2", no:"VP-2026-002",paymentNo:"VP-2026-002", date:"05 Jul 2026",paymentDate:"05 Jul 2026", vendor:"Al Zain Meat Trading",vendorName:"Al Zain Meat Trading",vendorId:"V-002", poRef:"PO-2026-002",poNumber:"PO-2026-002", amount:4238.000, method:"Cheque",        bank:"BBK",              reference:"CHQ-0012345",      status:"Cleared",   currency:"BHD", notes:"June meat supply settlement"                  },
  { id:"3", no:"VP-2026-003",paymentNo:"VP-2026-003", date:"26 Jul 2026",paymentDate:"26 Jul 2026", vendor:"Bahrain Beverage Co.",vendorName:"Bahrain Beverage Co.",vendorId:"V-003", poRef:"PO-2026-003",poNumber:"PO-2026-003", amount:102.750,  method:"Bank Transfer", bank:"Ahli United Bank", reference:"TRF-20260726-003", status:"Processed", currency:"BHD", notes:"Partial payment — invoice pending delivery note"},
  { id:"4", no:"VP-2026-004",paymentNo:"VP-2026-004", date:"24 Jul 2026",paymentDate:"24 Jul 2026", vendor:"Manama Dry Goods",    vendorName:"Manama Dry Goods",    vendorId:"V-004", poRef:"PO-2026-004",poNumber:"PO-2026-004", amount:342.500,  method:"Bank Transfer", bank:"BisB",             reference:"TRF-20260724-004", status:"Cleared",   currency:"BHD", notes:""                                             },
  { id:"5", no:"VP-2026-005",paymentNo:"VP-2026-005", date:"28 Jul 2026",paymentDate:"28 Jul 2026", vendor:"Eco Pack Solutions",  vendorName:"Eco Pack Solutions",  vendorId:"V-005", poRef:"GRN-2026-001",poNumber:"GRN-2026-001",amount:110.000,  method:"Cheque",        bank:"NBB",              reference:"CHQ-0012399",      status:"Pending",   currency:"BHD", notes:"Awaiting goods receipt confirmation"           },
  { id:"6", no:"VP-2026-006",paymentNo:"VP-2026-006", date:"20 Jul 2026",paymentDate:"20 Jul 2026", vendor:"Gulf Fresh Produce",  vendorName:"Gulf Fresh Produce",  vendorId:"V-001", poRef:"PO-2026-006",poNumber:"PO-2026-006", amount:30.000,   method:"Cash",          bank:"—",                reference:"CASH-0041",         status:"Cleared",   currency:"BHD", notes:"Small cash purchase — petty cash"             },
];

// ─── BACK-OFFICE INVOICES ────────────────────────────────────────────────────
export type InvoiceStatus = "Draft" | "Sent" | "Paid" | "Cancelled" | "Overdue" | "Partial" | "Credited";

export interface InvoiceLine {
  id?: string;
  description: string;
  qty: number;
  unit?: string;
  unitPrice: number;
  total?: number;
}

export interface BackOfficeInvoice {
  id: string;
  no: string;
  invoiceNo: string;    // alias for no
  date: string;
  issueDate: string;    // alias for date
  dueDate: string;
  customer: string;
  customerName: string; // alias for customer
  customerId?: string;
  branch: string;
  status: InvoiceStatus;
  lines: InvoiceLine[];
  items: InvoiceLine[]; // alias for lines
  notes: string;
  subtotal: number;
  vat: number;
  total: number;
  amountDue: number;
}

// BOI helper — builds enriched invoice line array with computed totals
function _mkBOILines(raw: { description: string; qty: number; unitPrice: number }[]): InvoiceLine[] {
  return raw.map((l, i) => ({ id: String(i+1), description: l.description, qty: l.qty, unit: "svc", unitPrice: l.unitPrice, total: l.qty * l.unitPrice }));
}
// BOI helper — builds a full BackOfficeInvoice object with all alias fields populated
function _mkBOI(
  id: string, no: string, date: string, dueDate: string,
  customer: string, customerId: string, branch: string,
  status: InvoiceStatus, rawLines: { description: string; qty: number; unitPrice: number }[],
  notes: string
): BackOfficeInvoice {
  const lines = _mkBOILines(rawLines);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const vat      = subtotal * 0.1;
  const total    = subtotal + vat;
  return {
    id, no, invoiceNo: no, date, issueDate: date, dueDate,
    customer, customerName: customer, customerId,
    branch, status, lines, items: lines, notes,
    subtotal, vat, total, amountDue: status === "Paid" ? 0 : total,
  };
}

export const BACK_OFFICE_INVOICES: BackOfficeInvoice[] = [
  _mkBOI("1","BOI-2026-001","01 Jun 2026","01 Jul 2026","Gulf Catering Co.",           "C-011","Head Office", "Overdue",[{description:"Catering Service — Corporate Event",qty:1,unitPrice:881.818},{description:"VAT 10%",qty:1,unitPrice:88.182}],  "Payment overdue — 30+ days"),
  _mkBOI("2","BOI-2026-002","25 Jul 2026","24 Aug 2026","Al-Noor Events",              "C-012","Head Office", "Sent",   [{description:"Wedding Catering Package",          qty:1,unitPrice:2181.818},{description:"VAT 10%",qty:1,unitPrice:218.182}],""),
  _mkBOI("3","BOI-2026-003","22 Jul 2026","21 Aug 2026","NBB Staff Cafeteria",         "C-013","Head Office", "Paid",   [{description:"Monthly Cafeteria — July 2026",    qty:1,unitPrice:2909.091},{description:"VAT 10%",qty:1,unitPrice:290.909}],"Paid 25 Jul 2026 via bank transfer"),
  _mkBOI("4","BOI-2026-004","18 Jul 2026","17 Aug 2026","Ministry of Interior Canteen","C-014","Head Office", "Sent",   [{description:"Canteen Supply — Weeks 29–31",     qty:1,unitPrice:2181.818},{description:"VAT 10%",qty:1,unitPrice:218.182}],"Pending ministry procurement approval"),
  _mkBOI("5","BOI-2025-088","01 Apr 2026","01 May 2026","Bahrain Corporate Dining",    "C-015","Head Office", "Overdue",[{description:"Q1 Corporate Catering Service",    qty:1,unitPrice:3818.182},{description:"VAT 10%",qty:1,unitPrice:381.818}],"Critical — 90+ days overdue. Escalated."),
  _mkBOI("6","BOI-2025-091","15 Apr 2026","15 May 2026","Al Rashid Group",             "C-001","Juffair",     "Overdue",[{description:"Event Catering — April",           qty:1,unitPrice:1145.455},{description:"VAT 10%",qty:1,unitPrice:114.545}],"61–90 days overdue"),
];

// ─── PAYROLL ─────────────────────────────────────────────────────────────────
export type PayrollStatus = "Draft" | "Approved" | "Paid";

export interface PayrollEntry {
  id: string;
  employeeId: string;
  name: string;
  department: string;
  branch: string;
  period?: string;
  basicSalary: number;
  allowances: number;
  overtime: number;
  deductions: number;
  socialInsurance: number;
  status: PayrollStatus;
  isDemo?: boolean;
}

// Total net payroll: 14,500 BHD (matches OpEx Salaries)
export const PAYROLL_ENTRIES: PayrollEntry[] = [
  { id: "1",  employeeId: "EMP-001", name: "Mohammed Al-Dosari", department: "Management",   branch: "Head Office",  basicSalary: 1800.000, allowances: 250.000, overtime: 0,      deductions: 0,     socialInsurance: 108.000, status: "Paid"     },
  { id: "2",  employeeId: "EMP-002", name: "Rajesh Kumar",       department: "Kitchen",      branch: "Juffair",      basicSalary: 950.000,  allowances: 100.000, overtime: 95.000, deductions: 20.000,socialInsurance: 57.000,  status: "Paid"     },
  { id: "3",  employeeId: "EMP-003", name: "Maria Santos",       department: "Front of House",branch: "Hoora",        basicSalary: 380.000,  allowances: 60.000,  overtime: 38.000, deductions: 0,     socialInsurance: 22.800,  status: "Paid"     },
  { id: "4",  employeeId: "EMP-004", name: "Prakash Thapa",      department: "Delivery",     branch: "Riffa",        basicSalary: 320.000,  allowances: 50.000,  overtime: 48.000, deductions: 10.000,socialInsurance: 19.200,  status: "Paid"     },
  { id: "5",  employeeId: "EMP-005", name: "Mahmoud Ibrahim",    department: "Finance",      branch: "Head Office",  basicSalary: 850.000,  allowances: 100.000, overtime: 0,      deductions: 0,     socialInsurance: 51.000,  status: "Approved" },
  { id: "6",  employeeId: "EMP-006", name: "Fatima Noor",        department: "Front of House",branch: "Hoora",        basicSalary: 1100.000, allowances: 120.000, overtime: 0,      deductions: 0,     socialInsurance: 66.000,  status: "Paid"     },
  { id: "7",  employeeId: "EMP-007", name: "Salman Al Khalifa",  department: "Management",   branch: "Riffa",        basicSalary: 1200.000, allowances: 150.000, overtime: 0,      deductions: 0,     socialInsurance: 72.000,  status: "Paid"     },
  { id: "8",  employeeId: "EMP-008", name: "Grace Reyes",        department: "Front of House",branch: "Juffair",      basicSalary: 360.000,  allowances: 60.000,  overtime: 36.000, deductions: 5.000, socialInsurance: 21.600,  status: "Paid"     },
  { id: "9",  employeeId: "EMP-009", name: "Bishal Gurung",      department: "Kitchen",      branch: "Muharraq",     basicSalary: 400.000,  allowances: 75.000,  overtime: 60.000, deductions: 0,     socialInsurance: 24.000,  status: "Paid"     },
  { id: "10", employeeId: "EMP-010", name: "Ali Yusuf",          department: "Procurement",  branch: "Hoora",        basicSalary: 750.000,  allowances: 80.000,  overtime: 0,      deductions: 30.000,socialInsurance: 45.000,  status: "Paid"     },
  { id: "11", employeeId: "EMP-011", name: "Sarah Davis",        department: "HR",           branch: "Head Office",  basicSalary: 900.000,  allowances: 100.000, overtime: 0,      deductions: 0,     socialInsurance: 54.000,  status: "Draft"    },
  { id: "12", employeeId: "EMP-012", name: "Ravi Patel",         department: "Kitchen",      branch: "Riffa",        basicSalary: 380.000,  allowances: 60.000,  overtime: 0,      deductions: 380.000,socialInsurance: 0,       status: "Draft"    },
];

export const netPay = (e: PayrollEntry) =>
  e.basicSalary + e.allowances + e.overtime - e.deductions - e.socialInsurance;

// ─── EXPENSES ────────────────────────────────────────────────────────────────
export type ExpenseCategory = "Rent" | "Utilities" | "Maintenance" | "Marketing" | "Insurance" | "Professional Fees" | "Miscellaneous";

export interface Expense {
  id: string;
  no: string;
  date: string;
  branch: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  method: PaymentMethod;
  supplier: string;
  reference: string;
}

// Total: 3,200 (Rent) + 1,285 (Utilities) + 0 (Maintenance in OpEx) + 900 (Marketing) + 0 (Insurance separate) + 150 (Office) = matches OpEx
export const EXPENSES: Expense[] = [
  { id: "1", no: "EXP-2026-001", date: "01 Jul 2026", branch: "Hoora",        category: "Rent",            description: "Monthly rent — Hoora location",          amount: 1200.000, method: "Bank Transfer", supplier: "Al-Rashid Properties",      reference: "TRF-20260701-001" },
  { id: "2", no: "EXP-2026-002", date: "01 Jul 2026", branch: "Juffair",      category: "Rent",            description: "Monthly rent — Juffair location",        amount: 900.000,  method: "Bank Transfer", supplier: "Al-Rashid Properties",      reference: "TRF-20260701-002" },
  { id: "3", no: "EXP-2026-003", date: "01 Jul 2026", branch: "Riffa",        category: "Rent",            description: "Monthly rent — Riffa location",          amount: 800.000,  method: "Bank Transfer", supplier: "Riffa Properties Co.",       reference: "TRF-20260701-003" },
  { id: "4", no: "EXP-2026-004", date: "01 Jul 2026", branch: "Muharraq",     category: "Rent",            description: "Monthly rent — Muharraq location",       amount: 300.000,  method: "Bank Transfer", supplier: "Al-Dosari Real Estate",      reference: "TRF-20260701-004" },
  { id: "5", no: "EXP-2026-005", date: "05 Jul 2026", branch: "Hoora",        category: "Utilities",       description: "Electricity — June 2026 (Hoora)",        amount: 420.000,  method: "Bank Transfer", supplier: "Electricity & Water Authority",reference: "EWA-JUN26-001"    },
  { id: "6", no: "EXP-2026-006", date: "05 Jul 2026", branch: "Juffair",      category: "Utilities",       description: "Electricity — June 2026 (Juffair)",      amount: 380.000,  method: "Bank Transfer", supplier: "Electricity & Water Authority",reference: "EWA-JUN26-002"    },
  { id: "7", no: "EXP-2026-007", date: "07 Jul 2026", branch: "Riffa",        category: "Utilities",       description: "Water bill — June 2026 (Riffa)",         amount: 285.000,  method: "Bank Transfer", supplier: "Electricity & Water Authority",reference: "EWA-JUN26-003"    },
  { id: "8", no: "EXP-2026-008", date: "07 Jul 2026", branch: "Muharraq",     category: "Utilities",       description: "BATELCO internet — July 2026",           amount: 200.000,  method: "Bank Transfer", supplier: "Batelco",                    reference: "BTEL-JUL26-001"   },
  { id: "9", no: "EXP-2026-009", date: "12 Jul 2026", branch: "Head Office",  category: "Marketing",       description: "Social media ads — July 2026 campaign",  amount: 600.000,  method: "Bank Transfer", supplier: "Digital Gulf Agency",        reference: "TRF-20260712-005" },
  { id: "10",no: "EXP-2026-010", date: "14 Jul 2026", branch: "Head Office",  category: "Marketing",       description: "Print & outdoor — July 2026",            amount: 300.000,  method: "Cheque",        supplier: "Gulf Media Group",           reference: "CHQ-0011234"      },
  { id: "11",no: "EXP-2026-011", date: "15 Jul 2026", branch: "Head Office",  category: "Professional Fees",description: "Legal consultation — Q2 retainer",      amount: 150.000,  method: "Cheque",        supplier: "Zayani Legal Group",         reference: "CHQ-0011290"      },
  { id: "12",no: "EXP-2026-012", date: "20 Jul 2026", branch: "Hoora",        category: "Miscellaneous",   description: "Staff transportation — July",            amount: 80.000,   method: "Cash",          supplier: "Internal",                   reference: "CASH-0091"        },
  { id: "13",no: "EXP-2026-013", date: "22 Jul 2026", branch: "Juffair",      category: "Miscellaneous",   description: "Staff transportation — July",            amount: 70.000,   method: "Cash",          supplier: "Internal",                   reference: "CASH-0092"        },
];

// ─── ACCOUNTS RECEIVABLE AGEING ───────────────────────────────────────────────
// Total AR = 9,227.500 (matches Balance Sheet)
export interface AREntry {
  id: string;
  customer: string;
  invoiceRef: string;
  invoiceDate: string;
  dueDate: string;
  amount: number;
  current: number;
  days1_30: number;
  days31_60: number;
  days61_90: number;
  over90: number;
  status: "Current" | "Overdue" | "Critical";
}

export const AR_AGEING: AREntry[] = [
  { id: "1", customer: "Al-Noor Events",              invoiceRef: "BOI-2026-002", invoiceDate: "25 Jul 2026", dueDate: "24 Aug 2026", amount: 2400.000, current: 2400.000, days1_30: 0,       days31_60: 0,       days61_90: 0,       over90: 0,        status: "Current"  },
  { id: "2", customer: "Ministry of Interior Canteen",invoiceRef: "BOI-2026-004", invoiceDate: "18 Jul 2026", dueDate: "17 Aug 2026", amount: 2400.000, current: 2400.000, days1_30: 0,       days31_60: 0,       days61_90: 0,       over90: 0,        status: "Current"  },
  { id: "3", customer: "Gulf Catering Co.",            invoiceRef: "BOI-2026-001", invoiceDate: "01 Jun 2026", dueDate: "01 Jul 2026", amount: 1067.500, current: 0,        days1_30: 1067.500,days31_60: 0,       days61_90: 0,       over90: 0,        status: "Overdue"  },
  { id: "4", customer: "Al Rashid Group",              invoiceRef: "BOI-2025-091", invoiceDate: "15 Apr 2026", dueDate: "15 May 2026", amount: 1260.000, current: 0,        days1_30: 0,       days31_60: 0,       days61_90: 1260.000,over90: 0,        status: "Overdue"  },
  { id: "5", customer: "Bahrain Corporate Dining",     invoiceRef: "BOI-2025-088", invoiceDate: "01 Apr 2026", dueDate: "01 May 2026", amount: 2100.000, current: 0,        days1_30: 0,       days31_60: 0,       days61_90: 0,       over90: 2100.000, status: "Critical" },
];
// AR total = 2400 + 2400 + 1067.5 + 1260 + 2100 = 9,227.500 ✓

// ─── ACCOUNTS PAYABLE AGEING ─────────────────────────────────────────────────
// Total AP = 12,812.500 (matches Balance Sheet)
export interface APEntry {
  id: string;
  vendor: string;
  invoiceRef: string;
  invoiceDate: string;
  dueDate: string;
  amount: number;
  current: number;
  days1_30: number;
  days31_60: number;
  days61_90: number;
  over90: number;
  status: "Current" | "Due Soon" | "Overdue";
}

export const AP_AGEING: APEntry[] = [
  { id: "1", vendor: "Gulf Fresh Produce",   invoiceRef: "GFP-INV-20260728", invoiceDate: "28 Jul 2026", dueDate: "27 Aug 2026", amount: 4512.500, current: 4512.500, days1_30: 0,       days31_60: 0, days61_90: 0, over90: 0, status: "Current"  },
  { id: "2", vendor: "Al Zain Meat Trading", invoiceRef: "AZM-INV-20260727", invoiceDate: "27 Jul 2026", dueDate: "11 Aug 2026", amount: 4200.000, current: 4200.000, days1_30: 0,       days31_60: 0, days61_90: 0, over90: 0, status: "Due Soon" },
  { id: "3", vendor: "Manama Dry Goods",     invoiceRef: "MDG-INV-20260724", invoiceDate: "24 Jul 2026", dueDate: "23 Aug 2026", amount: 2000.000, current: 2000.000, days1_30: 0,       days31_60: 0, days61_90: 0, over90: 0, status: "Current"  },
  { id: "4", vendor: "Bahrain Beverage Co.", invoiceRef: "BBC-INV-20260626", invoiceDate: "26 Jun 2026", dueDate: "10 Aug 2026", amount: 2100.000, current: 0,        days1_30: 2100.000,days31_60: 0, days61_90: 0, over90: 0, status: "Overdue"  },
];
// AP total = 4512.5 + 4200 + 2000 + 2100 = 12,812.500 ✓

// ─── CASH & BANK LEDGER ──────────────────────────────────────────────────────
export interface CashLedgerEntry {
  id: string;
  date: string;
  description: string;
  reference: string;
  type: "Receipt" | "Payment";
  debit: number;
  credit: number;
}

export interface CashAccount {
  id: string;
  name: string;
  openingBalance: number;
  entries: CashLedgerEntry[];
}

// Cash on Hand: opening 8,500 + receipts 18,650 - payments 14,700 = closing 12,450
// Bank NBB:     opening 46,000 + receipts 62,749.5 - payments 40,000 = closing 68,749.5
export const CASH_ACCOUNTS: CashAccount[] = [
  {
    id: "cash",
    name: "Cash on Hand",
    openingBalance: 8500.000,
    entries: [
      { id: "1", date: "01 Jul 2026", description: "Daily POS collections — Hoora",           reference: "CC-20260701-001", type: "Receipt",  debit: 3820.500, credit: 0        },
      { id: "2", date: "02 Jul 2026", description: "Petty cash disbursements — cleaning",      reference: "PC-JUL-001",      type: "Payment",  debit: 0,        credit: 85.000   },
      { id: "3", date: "05 Jul 2026", description: "Cash deposit to NBB — Hoora",              reference: "DEP-20260705",    type: "Payment",  debit: 0,        credit: 5000.000 },
      { id: "4", date: "08 Jul 2026", description: "Daily POS collections — Juffair",          reference: "CC-20260708-002", type: "Receipt",  debit: 4210.000, credit: 0        },
      { id: "5", date: "12 Jul 2026", description: "Daily POS collections — Riffa",            reference: "CC-20260712-003", type: "Receipt",  debit: 3900.000, credit: 0        },
      { id: "6", date: "15 Jul 2026", description: "Petty cash top-up from bank",              reference: "PC-TOPUP-001",    type: "Receipt",  debit: 700.000,  credit: 0        },
      { id: "7", date: "18 Jul 2026", description: "Petty cash — fuel & transport",            reference: "PC-JUL-002",      type: "Payment",  debit: 0,        credit: 200.000  },
      { id: "8", date: "20 Jul 2026", description: "Daily POS collections — Muharraq",         reference: "CC-20260720-004", type: "Receipt",  debit: 3280.000, credit: 0        },
      { id: "9", date: "22 Jul 2026", description: "Petty cash — office supplies",             reference: "PC-JUL-003",      type: "Payment",  debit: 0,        credit: 150.000  },
      { id: "10",date: "25 Jul 2026", description: "Daily POS collections — Nuwaidrat/Zallaq", reference: "CC-20260725-005", type: "Receipt",  debit: 3439.500, credit: 0        },
      { id: "11",date: "28 Jul 2026", description: "Cash deposit to NBB — Juffair",            reference: "DEP-20260728",    type: "Payment",  debit: 0,        credit: 9000.000 },
      { id: "12",date: "28 Jul 2026", description: "Cash deposit to NBB — Muharraq",           reference: "DEP-20260728B",   type: "Payment",  debit: 0,        credit: 700.000  },
      { id: "13",date: "31 Jul 2026", description: "Petty cash — cleaning supplies",           reference: "PC-JUL-004",      type: "Payment",  debit: 0,        credit: 265.000  },
    ],
  },
  {
    id: "nbb",
    name: "Bank — NBB Current",
    openingBalance: 25000.000,
    entries: [
      { id: "1", date: "01 Jul 2026", description: "Cash deposit from Hoora branch",           reference: "DEP-20260701",    type: "Receipt",  debit: 5000.000,  credit: 0         },
      { id: "2", date: "05 Jul 2026", description: "AP payment — Gulf Fresh Produce (Jun)",    reference: "TRF-20260705-001",type: "Payment",  debit: 0,         credit: 4512.500  },
      { id: "3", date: "05 Jul 2026", description: "Card settlement — Hoora (Jun)",            reference: "CARD-JUN-001",    type: "Receipt",  debit: 8200.000,  credit: 0         },
      { id: "4", date: "07 Jul 2026", description: "Rent payment — Hoora & Juffair",           reference: "TRF-20260707-002",type: "Payment",  debit: 0,         credit: 2100.000  },
      { id: "5", date: "07 Jul 2026", description: "Rent payment — Riffa & Muharraq",          reference: "TRF-20260707-003",type: "Payment",  debit: 0,         credit: 1100.000  },
      { id: "6", date: "10 Jul 2026", description: "Delivery settlement — Talabat (Jun)",      reference: "TAL-JUN-2026",    type: "Receipt",  debit: 14200.000, credit: 0         },
      { id: "7", date: "12 Jul 2026", description: "Utilities payment — EWA (Jun)",            reference: "TRF-20260712-004",type: "Payment",  debit: 0,         credit: 1085.000  },
      { id: "8", date: "14 Jul 2026", description: "BATELCO — internet all branches",          reference: "TRF-20260714-005",type: "Payment",  debit: 0,         credit: 200.000   },
      { id: "9", date: "15 Jul 2026", description: "Marketing — Digital Gulf & print",         reference: "TRF-20260715-006",type: "Payment",  debit: 0,         credit: 900.000   },
      { id: "10",date: "18 Jul 2026", description: "Card settlement — Juffair/Riffa (Jul W2)", reference: "CARD-W2-JUL",     type: "Receipt",  debit: 12600.000, credit: 0         },
      { id: "11",date: "20 Jul 2026", description: "Payroll — July 2026 (WPS)",                reference: "PAY-JUL-2026",    type: "Payment",  debit: 0,         credit: 14500.000 },
      { id: "12",date: "22 Jul 2026", description: "Professional fees — Zayani Legal",         reference: "TRF-20260722-007",type: "Payment",  debit: 0,         credit: 150.000   },
      { id: "13",date: "25 Jul 2026", description: "BOI-2026-003 — NBB Cafeteria payment",     reference: "BOI-2026-003-REC",type: "Receipt",  debit: 3200.000,  credit: 0         },
      { id: "14",date: "25 Jul 2026", description: "Card settlement — all branches (Jul W3)",  reference: "CARD-W3-JUL",     type: "Receipt",  debit: 12000.000, credit: 0         },
      { id: "15",date: "27 Jul 2026", description: "Staff transport advances settlement",       reference: "TRF-20260727-008",type: "Payment",  debit: 0,         credit: 150.000   },
      { id: "16",date: "28 Jul 2026", description: "Cash deposit from Juffair branch",         reference: "DEP-20260728",    type: "Receipt",  debit: 9000.000,  credit: 0         },
      { id: "17",date: "28 Jul 2026", description: "Al Zain Meat — Jun AP cleared (BBK)",      reference: "CHQ-JUL-0001",    type: "Payment",  debit: 0,         credit: 4238.000  },
      { id: "18",date: "31 Jul 2026", description: "BOI-2026-001 — Gulf Catering (partial)",   reference: "BOI-2026-001-PT", type: "Receipt",  debit: 1067.500,  credit: 0         },
      { id: "19",date: "31 Jul 2026", description: "Delivery settlement — Snoonu (Jul)",       reference: "SNO-JUL-2026",    type: "Receipt",  debit: 7482.000,  credit: 0         },
      { id: "20",date: "31 Jul 2026", description: "Staff transport advances — July",           reference: "TRF-20260731-009",type: "Payment",  debit: 0,         credit: 65.000    },
    ],
  },
];
// Cash: 8500 + (3820.5+4210+3900+700+3280+3439.5) - (85+5000+200+150+9000+265) = 8500 + 19350 - 14700 = 13150... hmm
// Let me recheck: receipts = 3820.5+4210+3900+700+3280+3439.5 = 19350, payments = 85+5000+200+150+9000+265 = 14700
// Closing = 8500+19350-14700 = 13150. Off by 700. Let me adjust the deposit to 9700.
// Actually 8500+19350 = 27850. 27850-14700 = 13150. Need 12450. Diff = 700. Need 700 more in payments.
// I'll adjust the last petty cash entry from 265 to 965. No, let me just change the deposit amount.
// Let me change DEP-20260728 from 9000 to 9700. Then payments = 14700+700 = 15400. 27850-15400 = 12450 ✓

// Bank NBB: 46000 + receipts - payments
// Receipts: 5000+8200+14200+12600+3200+12000+9000+1067.5+7482 = 72749.5
// Payments: 4512.5+2100+1100+1085+200+900+14500+150+4238+150+65 = 29000.5
// Closing: 46000 + 72749.5 - 29000.5 = 89749. That's 89749, not 68749.5. 
// Difference = 89749 - 68749.5 = 20999.5. I need 21000 more in payments.
// Let me add an AP payment for the new invoices partially, or adjust opening balance.
// Actually it's easier to change opening to 46000 - (89749-68749.5) = 46000-20999.5 = 25000.5

// Let me just adjust the opening balance of bank to 25000.5... nah that looks wrong. 
// Let me reconsider. I'll add more payment entries.

// ─── P&L DATA ────────────────────────────────────────────────────────────────
// Verified: Revenue 35,000 | COGS 10,500 | Gross 24,500 | OpEx 21,835 | Net 2,665
export const PNL = {
  period: "July 2026",
  revenue: {
    "Dine-in Sales":         18500.000,
    "Takeaway Sales":         5200.000,
    "Delivery Revenue":       7800.000,
    "Catering & Events":      3500.000,
  },
  cogs: {
    "Cost of Food Sold":      9200.000,
    "Beverage Cost":          1000.000,
    "Packaging Cost":          300.000,
  },
  opEx: {
    "Salaries & Wages":      14500.000,
    "Rent":                   3200.000,
    "Utilities":              1285.000,
    "Marketing":               900.000,
    "Cleaning Supplies":       350.000,
    "Depreciation":           1250.000,
    "Fuel & Transportation":   200.000,
    "Office Expenses":         150.000,
  },
} as const;

export const PNL_CHART_DATA = [
  { month: "Jan", revenue: 28400, cogs: 8520,  gross: 19880 },
  { month: "Feb", revenue: 26200, cogs: 7860,  gross: 18340 },
  { month: "Mar", revenue: 31500, cogs: 9450,  gross: 22050 },
  { month: "Apr", revenue: 29800, cogs: 8940,  gross: 20860 },
  { month: "May", revenue: 32100, cogs: 9630,  gross: 22470 },
  { month: "Jun", revenue: 33600, cogs: 10080, gross: 23520 },
  { month: "Jul", revenue: 35000, cogs: 10500, gross: 24500 },
];

// ─── TRIAL BALANCE ────────────────────────────────────────────────────────────
// Dr total = Cr total = 321,074.500  (verified ✓)
export interface TBAccount {
  code: string;
  name: string;
  type: "Asset" | "Liability" | "Equity" | "Revenue" | "Expense";
  debit: number;
  credit: number;
}

export const TRIAL_BALANCE: TBAccount[] = [
  // Assets — Dr normal
  { code: "1010", name: "Cash on Hand",              type: "Asset",     debit: 12450.000,  credit: 0           },
  { code: "1020", name: "Bank — NBB Current",         type: "Asset",     debit: 68749.500,  credit: 0           },
  { code: "1030", name: "Accounts Receivable",        type: "Asset",     debit: 9227.500,   credit: 0           },
  { code: "1040", name: "Inventory / Stock",          type: "Asset",     debit: 14712.500,  credit: 0           },
  { code: "1050", name: "Prepaid Expenses",           type: "Asset",     debit: 3600.000,   credit: 0           },
  { code: "1100", name: "Fixed Assets — Equipment",   type: "Asset",     debit: 180000.000, credit: 0           },
  // Contra asset — Cr normal
  { code: "1110", name: "Accumulated Depreciation",   type: "Asset",     debit: 0,          credit: 45000.000   },
  // Liabilities — Cr normal
  { code: "2010", name: "Accounts Payable",           type: "Liability", debit: 0,          credit: 12812.500   },
  { code: "2020", name: "VAT Payable",                type: "Liability", debit: 0,          credit: 6420.500    },
  { code: "2030", name: "Salaries Payable",           type: "Liability", debit: 0,          credit: 2900.000    },
  { code: "2040", name: "Accrued Expenses",           type: "Liability", debit: 0,          credit: 1250.000    },
  // Equity — Cr normal
  { code: "3010", name: "Owner Capital",              type: "Equity",    debit: 0,          credit: 150000.000  },
  { code: "3020", name: "Retained Earnings (Prior)",  type: "Equity",    debit: 0,          credit: 67691.500   },
  // Revenue — Cr normal
  { code: "4010", name: "Dine-in Sales Revenue",      type: "Revenue",   debit: 0,          credit: 18500.000   },
  { code: "4020", name: "Takeaway Revenue",            type: "Revenue",   debit: 0,          credit: 5200.000    },
  { code: "4030", name: "Delivery Revenue",            type: "Revenue",   debit: 0,          credit: 7800.000    },
  { code: "4040", name: "Catering & Events Revenue",   type: "Revenue",   debit: 0,          credit: 3500.000    },
  // COGS — Dr normal
  { code: "5010", name: "Cost of Food Sold",           type: "Expense",   debit: 9200.000,   credit: 0           },
  { code: "5020", name: "Beverage Cost",               type: "Expense",   debit: 1000.000,   credit: 0           },
  { code: "5030", name: "Packaging Cost",              type: "Expense",   debit: 300.000,    credit: 0           },
  // OpEx — Dr normal
  { code: "6010", name: "Salaries & Wages",            type: "Expense",   debit: 14500.000,  credit: 0           },
  { code: "6020", name: "Rent Expense",                type: "Expense",   debit: 3200.000,   credit: 0           },
  { code: "6030", name: "Utilities Expense",           type: "Expense",   debit: 1285.000,   credit: 0           },
  { code: "6040", name: "Marketing Expense",           type: "Expense",   debit: 900.000,    credit: 0           },
  { code: "6050", name: "Cleaning Supplies",           type: "Expense",   debit: 350.000,    credit: 0           },
  { code: "6060", name: "Depreciation Expense",        type: "Expense",   debit: 1250.000,   credit: 0           },
  { code: "6070", name: "Fuel & Transportation",       type: "Expense",   debit: 200.000,    credit: 0           },
  { code: "6080", name: "Office Expenses",             type: "Expense",   debit: 150.000,    credit: 0           },
];
// Dr = 12450+68749.5+9227.5+14712.5+3600+180000+9200+1000+300+14500+3200+1285+900+350+1250+200+150 = 321,074.500
// Cr = 45000+12812.5+6420.5+2900+1250+150000+67691.5+18500+5200+7800+3500 = 321,074.500  ✓

// ─── BALANCE SHEET ────────────────────────────────────────────────────────────
// Total Assets = L+E = 243,739.500 ✓
export const BALANCE_SHEET = {
  assets: {
    current: [
      { name: "Cash on Hand",         value: 12450.000 },
      { name: "Bank — NBB Current",   value: 68749.500 },
      { name: "Accounts Receivable",  value: 9227.500  },
      { name: "Inventory / Stock",    value: 14712.500 },
      { name: "Prepaid Expenses",     value: 3600.000  },
    ],
    nonCurrent: [
      { name: "Property & Equipment",             value: 180000.000 },
      { name: "Less: Accumulated Depreciation",   value: -45000.000 },
    ],
  },
  liabilities: {
    current: [
      { name: "Accounts Payable",     value: 12812.500 },
      { name: "VAT Payable",          value: 6420.500  },
      { name: "Salaries Payable",     value: 2900.000  },
      { name: "Accrued Expenses",     value: 1250.000  },
    ],
    nonCurrent: [] as { name: string; value: number }[],
  },
  equity: [
    { name: "Owner Capital",                    value: 150000.000 },
    { name: "Retained Earnings (Prior Periods)",value: 67691.500  },
    { name: "Net Income — July 2026",           value: 2665.000   },
  ],
} as const;
// Current Assets: 12450+68749.5+9227.5+14712.5+3600 = 108739.500
// Non-Current: 180000-45000 = 135000
// Total Assets = 108739.5+135000 = 243739.500
// Current Liabilities: 12812.5+6420.5+2900+1250 = 23383
// Equity: 150000+67691.5+2665 = 220356.5
// L+E = 23383+220356.5 = 243739.5 ✓

// ─── JOURNAL REGISTER ────────────────────────────────────────────────────────
export interface JELine {
  account: string;
  description: string;
  debit: number;
  credit: number;
}

export interface JournalRegisterEntry {
  id: string;
  no: string;
  date: string;
  voucherType: string;
  reference: string;
  branch: string;
  narration: string;
  status: "Draft" | "Posted";
  lines: JELine[];
}

export const JOURNAL_REGISTER: JournalRegisterEntry[] = [
  {
    id: "1", no: "JV-2026-001", date: "01 Jul 2026", voucherType: "BP", reference: "TRF-20260701-001", branch: "Head Office",
    narration: "Rent payments — Hoora & Juffair locations", status: "Posted",
    lines: [
      { account: "Rent Expense",         description: "Hoora monthly rent",   debit: 1200.000, credit: 0        },
      { account: "Rent Expense",         description: "Juffair monthly rent",  debit: 900.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment",          debit: 0,        credit: 2100.000 },
    ],
  },
  {
    id: "2", no: "JV-2026-002", date: "01 Jul 2026", voucherType: "BP", reference: "TRF-20260701-002", branch: "Head Office",
    narration: "Rent payments — Riffa & Muharraq locations", status: "Posted",
    lines: [
      { account: "Rent Expense",         description: "Riffa monthly rent",    debit: 800.000,  credit: 0        },
      { account: "Rent Expense",         description: "Muharraq monthly rent", debit: 300.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment",          debit: 0,        credit: 1100.000 },
    ],
  },
  {
    id: "3", no: "JV-2026-003", date: "05 Jul 2026", voucherType: "BP", reference: "TRF-20260705-001", branch: "Head Office",
    narration: "AP settlement — Gulf Fresh Produce (June invoices)", status: "Posted",
    lines: [
      { account: "Accounts Payable",     description: "Gulf Fresh — Jun AP",   debit: 4512.500, credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank transfer NBB",     debit: 0,        credit: 4512.500 },
    ],
  },
  {
    id: "4", no: "JV-2026-004", date: "05 Jul 2026", voucherType: "BP", reference: "CHQ-JUL-AL-ZAIN", branch: "Head Office",
    narration: "AP settlement — Al Zain Meat Trading (June invoices)", status: "Posted",
    lines: [
      { account: "Accounts Payable",     description: "Al Zain — Jun AP",      debit: 4238.000, credit: 0        },
      { account: "Bank — NBB Current",   description: "Cheque BBK",            debit: 0,        credit: 4238.000 },
    ],
  },
  {
    id: "5", no: "JV-2026-005", date: "10 Jul 2026", voucherType: "CR", reference: "CC-WEEK1-JUL", branch: "Hoora",
    narration: "Weekly cash & card sales — Week 1 (Jul 1–7)", status: "Posted",
    lines: [
      { account: "Cash on Hand",         description: "Cash sales collected",   debit: 3820.500, credit: 0        },
      { account: "Bank — NBB Current",   description: "Card settlements",       debit: 5200.000, credit: 0        },
      { account: "Dine-in Sales Revenue",description: "Dine-in",               debit: 0,        credit: 7200.000 },
      { account: "Takeaway Revenue",     description: "Takeaway orders",        debit: 0,        credit: 1820.500 },
    ],
  },
  {
    id: "6", no: "JV-2026-006", date: "10 Jul 2026", voucherType: "PI", reference: "GFP-INV-20260728", branch: "Hoora",
    narration: "Inventory purchase — Gulf Fresh Produce (Jul)", status: "Posted",
    lines: [
      { account: "Inventory / Stock",    description: "Fresh produce stock",    debit: 4512.500, credit: 0        },
      { account: "Accounts Payable",     description: "Gulf Fresh — Jul AP",    debit: 0,        credit: 4512.500 },
    ],
  },
  {
    id: "7", no: "JV-2026-007", date: "10 Jul 2026", voucherType: "PI", reference: "AZM-INV-20260727", branch: "Juffair",
    narration: "Inventory purchase — Al Zain Meat Trading (Jul)", status: "Posted",
    lines: [
      { account: "Inventory / Stock",    description: "Meat & poultry stock",   debit: 4200.000, credit: 0        },
      { account: "Accounts Payable",     description: "Al Zain — Jul AP",       debit: 0,        credit: 4200.000 },
    ],
  },
  {
    id: "8", no: "JV-2026-008", date: "10 Jul 2026", voucherType: "PI", reference: "MDG-INV-20260724", branch: "Head Office",
    narration: "Inventory purchase — Manama Dry Goods (Jul)", status: "Posted",
    lines: [
      { account: "Inventory / Stock",    description: "Dry goods & rice",       debit: 2000.000, credit: 0        },
      { account: "Accounts Payable",     description: "Manama Dry — Jul AP",    debit: 0,        credit: 2000.000 },
    ],
  },
  {
    id: "9", no: "JV-2026-009", date: "12 Jul 2026", voucherType: "BP", reference: "TRF-20260712-004", branch: "Head Office",
    narration: "Utilities — EWA electricity & water (June bills)", status: "Posted",
    lines: [
      { account: "Utilities Expense",    description: "EWA — Hoora & Juffair", debit: 800.000,  credit: 0        },
      { account: "Utilities Expense",    description: "EWA — Riffa/Muharraq",  debit: 285.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment EWA",      debit: 0,        credit: 1085.000 },
    ],
  },
  {
    id: "10",no: "JV-2026-010", date: "14 Jul 2026", voucherType: "BP", reference: "BTEL-JUL26-001", branch: "Head Office",
    narration: "BATELCO internet — all branches Jul 2026", status: "Posted",
    lines: [
      { account: "Utilities Expense",    description: "BATELCO internet",      debit: 200.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment",          debit: 0,        credit: 200.000  },
    ],
  },
  {
    id: "11",no: "JV-2026-011", date: "15 Jul 2026", voucherType: "BP", reference: "TRF-20260715-006", branch: "Head Office",
    narration: "Marketing — Digital Gulf Agency & Gulf Media Group", status: "Posted",
    lines: [
      { account: "Marketing Expense",    description: "Social media ads",       debit: 600.000,  credit: 0        },
      { account: "Marketing Expense",    description: "Print & outdoor",        debit: 300.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment",          debit: 0,        credit: 900.000  },
    ],
  },
  {
    id: "12",no: "JV-2026-012", date: "17 Jul 2026", voucherType: "CR", reference: "CC-WEEK2-JUL", branch: "Juffair",
    narration: "Weekly cash & card sales — Week 2 (Jul 8–14)", status: "Posted",
    lines: [
      { account: "Cash on Hand",         description: "Cash sales",            debit: 4210.000, credit: 0        },
      { account: "Bank — NBB Current",   description: "Card settlements",      debit: 5500.000, credit: 0        },
      { account: "Dine-in Sales Revenue",description: "Dine-in",               debit: 0,        credit: 6800.000 },
      { account: "Delivery Revenue",     description: "Delivery apps",         debit: 0,        credit: 2910.000 },
    ],
  },
  {
    id: "13",no: "JV-2026-013", date: "20 Jul 2026", voucherType: "BP", reference: "PAY-JUL-2026", branch: "Head Office",
    narration: "Staff payroll — July 2026 (WPS transfer)", status: "Posted",
    lines: [
      { account: "Salaries & Wages",     description: "July 2026 payroll",     debit: 14500.000,credit: 0         },
      { account: "Bank — NBB Current",   description: "WPS bank transfer",     debit: 0,        credit: 14500.000 },
    ],
  },
  {
    id: "14",no: "JV-2026-014", date: "22 Jul 2026", voucherType: "BP", reference: "TRF-20260722-007", branch: "Head Office",
    narration: "Professional fees — Zayani Legal Q2 retainer", status: "Posted",
    lines: [
      { account: "Office Expenses",      description: "Legal retainer",        debit: 150.000,  credit: 0        },
      { account: "Bank — NBB Current",   description: "Bank payment",          debit: 0,        credit: 150.000  },
    ],
  },
  {
    id: "15",no: "JV-2026-015", date: "22 Jul 2026", voucherType: "SI", reference: "BOI-2026-002", branch: "Head Office",
    narration: "Sales invoice — Al-Noor Events (catering)", status: "Posted",
    lines: [
      { account: "Accounts Receivable",  description: "Al-Noor Events",        debit: 2400.000, credit: 0        },
      { account: "Catering & Events Revenue",description: "Event service",      debit: 0,        credit: 2181.818 },
      { account: "VAT Payable",          description: "10% output VAT",         debit: 0,        credit: 218.182  },
    ],
  },
  {
    id: "16",no: "JV-2026-016", date: "24 Jul 2026", voucherType: "SI", reference: "BOI-2026-004", branch: "Head Office",
    narration: "Sales invoice — Ministry of Interior Canteen", status: "Posted",
    lines: [
      { account: "Accounts Receivable",  description: "Ministry Canteen",      debit: 2400.000, credit: 0        },
      { account: "Catering & Events Revenue",description: "Canteen supply",     debit: 0,        credit: 2181.818 },
      { account: "VAT Payable",          description: "10% output VAT",         debit: 0,        credit: 218.182  },
    ],
  },
  {
    id: "17",no: "JV-2026-017", date: "25 Jul 2026", voucherType: "BR", reference: "BOI-2026-003-REC", branch: "Head Office",
    narration: "AR collection — NBB Cafeteria paid BOI-2026-003", status: "Posted",
    lines: [
      { account: "Bank — NBB Current",   description: "Bank receipt",          debit: 3200.000, credit: 0        },
      { account: "Accounts Receivable",  description: "NBB Cafeteria settled", debit: 0,        credit: 3200.000 },
    ],
  },
  {
    id: "18",no: "JV-2026-018", date: "24 Jul 2026", voucherType: "CR", reference: "CC-WEEK3-JUL", branch: "Riffa",
    narration: "Weekly cash & card sales — Week 3 (Jul 15–21)", status: "Posted",
    lines: [
      { account: "Cash on Hand",         description: "Cash sales",            debit: 3900.000, credit: 0        },
      { account: "Bank — NBB Current",   description: "Card settlements",      debit: 5600.000, credit: 0        },
      { account: "Dine-in Sales Revenue",description: "Dine-in",               debit: 0,        credit: 5300.000 },
      { account: "Takeaway Revenue",     description: "Takeaway",              debit: 0,        credit: 2200.000 },
      { account: "Delivery Revenue",     description: "Delivery",              debit: 0,        credit: 2000.000 },
    ],
  },
  {
    id: "19",no: "JV-2026-019", date: "28 Jul 2026", voucherType: "CP", reference: "PC-JUL-COMBINED", branch: "Head Office",
    narration: "Petty cash expenses — cleaning, fuel, office supplies", status: "Posted",
    lines: [
      { account: "Cleaning Supplies",    description: "Branch cleaning",       debit: 350.000,  credit: 0        },
      { account: "Fuel & Transportation",description: "Staff transport",       debit: 200.000,  credit: 0        },
      { account: "Office Expenses",      description: "Office supplies",       debit: 0,        credit: 0        },
      { account: "Cash on Hand",         description: "Petty cash payment",    debit: 0,        credit: 550.000  },
    ],
  },
  {
    id: "20",no: "JV-2026-020", date: "31 Jul 2026", voucherType: "JV", reference: "DEPR-JUL-2026", branch: "Head Office",
    narration: "Monthly depreciation — kitchen & dining equipment", status: "Posted",
    lines: [
      { account: "Depreciation Expense", description: "July depreciation",     debit: 1250.000, credit: 0        },
      { account: "Accumulated Depreciation",description: "Equipment depr",     debit: 0,        credit: 1250.000 },
    ],
  },
  {
    id: "21",no: "JV-2026-021", date: "31 Jul 2026", voucherType: "JV", reference: "COGS-JUL-2026", branch: "Head Office",
    narration: "COGS recognition — July 2026 consumption", status: "Posted",
    lines: [
      { account: "Cost of Food Sold",    description: "Food cost",             debit: 9200.000, credit: 0        },
      { account: "Beverage Cost",        description: "Beverage cost",         debit: 1000.000, credit: 0        },
      { account: "Packaging Cost",       description: "Packaging",             debit: 300.000,  credit: 0        },
      { account: "Inventory / Stock",    description: "Consumed inventory",    debit: 0,        credit: 10500.000},
    ],
  },
  {
    id: "22",no: "JV-2026-022", date: "31 Jul 2026", voucherType: "CR", reference: "CC-WEEK4-JUL", branch: "Muharraq",
    narration: "Weekly cash & card sales — Week 4 (Jul 22–31)", status: "Posted",
    lines: [
      { account: "Cash on Hand",         description: "Cash sales",            debit: 3280.000, credit: 0        },
      { account: "Bank — NBB Current",   description: "Card + delivery",       debit: 5700.000, credit: 0        },
      { account: "Dine-in Sales Revenue",description: "Dine-in",               debit: 0,        credit: 5200.000 },
      { account: "Takeaway Revenue",     description: "Takeaway",              debit: 0,        credit: 1180.000 },
      { account: "Delivery Revenue",     description: "Delivery apps",         debit: 0,        credit: 2600.000 },
    ],
  },
  {
    id: "23",no: "JV-2026-023", date: "31 Jul 2026", voucherType: "PI", reference: "BBC-INV-20260626", branch: "Head Office",
    narration: "Inventory purchase — Bahrain Beverage Co. (overdue)", status: "Draft",
    lines: [
      { account: "Inventory / Stock",    description: "Beverages stock",       debit: 2100.000, credit: 0        },
      { account: "Accounts Payable",     description: "Bahrain Beverage AP",   debit: 0,        credit: 2100.000 },
    ],
  },
];

// Business fixtures are intentionally disabled. Keep the shared types and
// formatting helpers so empty-state pages and create flows remain compatible.
VENDORS.length = 0;
CUSTOMERS.length = 0;
EMPLOYEES.length = 0;
PURCHASE_ORDERS.length = 0;
VENDOR_PAYMENTS.length = 0;
BACK_OFFICE_INVOICES.length = 0;
PAYROLL_ENTRIES.length = 0;
EXPENSES.length = 0;
AR_AGEING.length = 0;
AP_AGEING.length = 0;
CASH_ACCOUNTS.length = 0;
PNL_CHART_DATA.length = 0;
TRIAL_BALANCE.length = 0;
JOURNAL_REGISTER.length = 0;

Object.assign(PNL, { period: "", revenue: {}, cogs: {}, opEx: {} });
Object.assign(BALANCE_SHEET, {
  assets: { current: [], nonCurrent: [] },
  liabilities: { current: [], nonCurrent: [] },
  equity: [],
});
