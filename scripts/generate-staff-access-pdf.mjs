import fs from "node:fs";

const OUT = "RMS-Staff-Access-and-Credential-Handoff.pdf";
const W = 595.28;
const H = 841.89;
const M = 42;
const LOGIN = "https://rms.arohagroup.com/";
const LOGO_PATH = "scripts/restaurant-logo.jpg";

const staff = [
  ["Super Admin", "Owner / CEO", "admin_mnb", "ahmed.k@alzain-group.bh", "Leadership", "All 8 outlets", "Active", "/admin/users", "MnbAdmin@2026!"],
  ["General Manager", "Elena Rodriguez", "general_manager", "elena.r@alzain-group.bh", "Management", "All 8 outlets", "Active", "/dashboard", "mnb_gm@123"],
  ["Branch Manager", "Mohammed Al-Hassan", "branch_manager1", "m.hassan@alzain-group.bh", "Operations", "Hoora, Muharraq, Juffair", "Active", "/dashboard", "mnb_bm1@123"],
  ["Branch Manager", "Fatima Al-Dosari", "branch_manager2", "fatima.d@alzain-group.bh", "Operations", "Isa Town, Zallaq, Riffa", "Active", "/dashboard", "mnb_bm2@123"],
  ["Branch Manager", "Khalid Al-Zain", "branch_manager3", "khalid.z@alzain-group.bh", "Operations", "Nuwaidrat, Mohammed Noor Bukhari Restaurant", "Active", "/dashboard", "mnb_bm3@123"],
  ["Accountant", "Layla Mahmoud", "accountant", "layla.m@alzain-group.bh", "Finance", "All 8 outlets", "Active", "/finance/pnl", "mnb_acc@123"],
  ["HR Manager", "Omar Abdulrahman", "hr_manager", "omar.a@alzain-group.bh", "Human Resources", "All 8 outlets", "Active", "/hr/employees", "mnb_hr@123"],
  ["Cashier", "Sarah Al-Khalifa", "cashier1", "sarah.k@alzain-group.bh", "Operations", "Hoora, Muharraq, Juffair", "Active", "/pos-terminal", "mnb_cr1@123"],
  ["Cashier", "Yusuf Al-Musawi", "cashier2", "yusuf.m@alzain-group.bh", "Operations", "Isa Town, Zallaq, Riffa", "Active", "/pos-terminal", "mnb_cr2@123"],
  ["Kitchen Staff", "Noura Al-Buainain", "kitchen_staff", "noura.b@alzain-group.bh", "Kitchen", "Nuwaidrat, Mohammed Noor Bukhari Restaurant", "Active", "/kds", "mnb_ks@123"],
  ["Cashier", "Hessa Al-Najjar", "cashier3", "hessa.n@alzain-group.bh", "Operations", "Mohammed Noor Bukhari Restaurant", "Active", "/pos-terminal", "mnb_cr3@123"],
];

const rolePermissions = [
  ["Super Admin", "All modules", "/admin/users"],
  ["General Manager", "POS, Menu, Inventory, Finance, HR, CRM, Delivery, Reports, Analytics, Procurement, Admin", "/dashboard"],
  ["Branch Manager", "POS, Menu, Inventory, HR, CRM, Delivery, Reports, Procurement", "/dashboard"],
  ["Accountant", "Inventory, Finance, Reports, Analytics, Procurement", "/finance/pnl"],
  ["HR Manager", "HR, CRM", "/hr/employees"],
  ["Cashier", "POS, CRM", "/pos-terminal"],
  ["Kitchen Staff", "Inventory", "/kds"],
  ["Delivery Staff", "Delivery", "/delivery/orders"],
];

const outlets = [
  "Hoora", "Muharraq", "Juffair", "Isa Town",
  "Zallaq", "Riffa", "Nuwaidrat", "Mohammed Noor Bukhari Restaurant",
];

const objects = [];
const addObject = (body) => {
  objects.push(body);
  return objects.length;
};
const esc = (value) => String(value)
  .replaceAll("\\", "\\\\")
  .replaceAll("(", "\\(")
  .replaceAll(")", "\\)");
const color = (r, g, b) => `${r} ${g} ${b}`;
const wrap = (value, max) => {
  const words = String(value).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if ((line + " " + word).trim().length > max && line) {
      lines.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
};

function makePage(number) {
  const commands = [];
  const links = [];
  const page = {
    commands,
    links,
    text(x, y, value, size = 10, bold = false, fill = color(0.13, 0.17, 0.24)) {
      commands.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${fill} rg 1 0 0 1 ${x.toFixed(2)} ${(H - y).toFixed(2)} Tm (${esc(value)}) Tj ET`);
    },
    block(x, y, value, size = 10, max = 90, leading = 14, bold = false, fill = color(0.13, 0.17, 0.24)) {
      const lines = wrap(value, max);
      lines.forEach((line, index) => page.text(x, y + index * leading, line, size, bold, fill));
      return y + lines.length * leading;
    },
    rect(x, y, width, height, fill, stroke = null, radius = 0) {
      if (radius) {
        const k = 0.5522848;
        const c = radius * k;
        const py = H - y - height;
        commands.push(`${fill ? `${fill} rg` : ""} ${stroke ? `${stroke} RG 0.8 w` : ""} ${x + radius} ${py} m ${x + width - radius} ${py} l ${x + width - radius + c} ${py} ${x + width} ${py + radius - c} ${x + width} ${py + radius} c ${x + width} ${py + height - radius} l ${x + width} ${py + height - radius + c} ${x + width - radius + c} ${py + height} ${x + width - radius} ${py + height} c ${x + radius} ${py + height} l ${x + radius - c} ${py + height} ${x} ${py + height - radius + c} ${x} ${py + height - radius} c ${x} ${py + radius} l ${x} ${py + radius - c} ${x + radius - c} ${py} ${x + radius} ${py} c ${fill ? "f" : "S"}`);
      } else {
        commands.push(`${fill ? `${fill} rg` : ""} ${stroke ? `${stroke} RG 0.8 w` : ""} ${x} ${H - y - height} ${width} ${height} re ${fill ? "f" : "S"}`);
      }
    },
    line(x1, y1, x2, y2, stroke = color(0.86, 0.88, 0.92), width = 0.8) {
      commands.push(`${stroke} RG ${width} w ${x1} ${H - y1} m ${x2} ${H - y2} l S`);
    },
    link(x, y, width, height, url) {
      links.push({ x, y, width, height, url });
    },
    uri(x, y, value, url = LOGIN, size = 9, bold = false) {
      page.text(x, y, value, size, bold, color(0.78, 0.05, 0.12));
      page.link(x, y - size, Math.max(70, value.length * size * 0.51), size + 4, url);
    },
    image(name, x, y, width, height) {
      commands.push(`q ${width} 0 0 ${height} ${x} ${(H - y - height).toFixed(2)} cm /${name} Do Q`);
    },
  };
  page.rect(0, 0, W, H, color(1, 1, 1));
  page.rect(0, 0, W, 7, color(0.78, 0.05, 0.12));
  page.text(M, 34, "MOHAMMED NOOR BUKHARI RESTAURANT", 8, true, color(0.30, 0.34, 0.42));
  page.text(W - 92, 34, `PAGE ${String(number).padStart(2, "0")}`, 8, true, color(0.55, 0.58, 0.64));
  page.line(M, 48, W - M, 48);
  page.text(M, H - 28, "Confidential staff access handoff | Prepared 24 August 2026", 8, false, color(0.48, 0.51, 0.58));
  return page;
}

const pages = [];

{
  const p = makePage(1);
  p.image("Logo", M, 94, 96, 64);
  p.text(M, 204, "Staff Access &", 31, true, color(0.09, 0.12, 0.18));
  p.text(M, 240, "Credential Handoff", 31, true, color(0.78, 0.05, 0.12));
  p.text(M, 277, "Role-based sign-in guide for the Restaurant Management System", 12, false, color(0.35, 0.39, 0.46));
  p.rect(M, 329, W - 2 * M, 95, color(0.98, 0.95, 0.95), color(0.91, 0.75, 0.77), 10);
  p.text(M + 18, 357, "LOGIN PORTAL", 9, true, color(0.64, 0.08, 0.13));
  p.uri(M + 18, 387, LOGIN, LOGIN, 17, true);
  p.text(M + 18, 407, "Use the assigned username and the password provided separately by your administrator.", 9, false, color(0.38, 0.32, 0.34));
  p.text(M, 482, "What this document contains", 16, true, color(0.09, 0.12, 0.18));
  const bullets = [
     "Every staff username, password, role, status, and current outlet scope.",
    "A direct starting link for each role inside the RMS.",
    "The role permission summary for day-to-day access decisions.",
    "Administrator instructions for password handling and outlet changes.",
  ];
  bullets.forEach((item, i) => {
    p.rect(M, 516 + i * 38, 8, 8, color(0.78, 0.05, 0.12), null, 4);
    p.block(M + 18, 524 + i * 38, item, 10, 78, 13);
  });
  pages.push(p);
}

{
  const p = makePage(2);
  p.text(M, 82, "Staff credential directory", 21, true, color(0.09, 0.12, 0.18));
  p.block(M, 106, "Use this page to identify the correct account. The login URL is shared by every role; the starting link shows the primary area for that role.", 10, 90, 14, false, color(0.35, 0.39, 0.46));
  const startY = 152;
  const rowH = 91;
  staff.slice(0, 6).forEach((user, i) => {
    const y = startY + i * rowH;
     const [role, name, username, email, dept, scope, status, route, password] = user;
    p.rect(M, y, W - 2 * M, rowH - 10, i % 2 ? color(0.985, 0.987, 0.992) : color(1, 1, 1), color(0.89, 0.91, 0.94), 8);
     p.text(M + 14, y + 20, role, 11, true, color(0.10, 0.14, 0.21));
    p.text(M + 14, y + 42, `Username: ${username}`, 9, true, color(0.24, 0.29, 0.36));
     p.text(M + 14, y + 60, `Password: ${password}`, 8, false, color(0.55, 0.45, 0.18));
    p.text(342, y + 20, status, 8, true, status === "Active" ? color(0.08, 0.49, 0.26) : color(0.67, 0.20, 0.14));
    p.text(342, y + 38, scope, 8, false, color(0.29, 0.33, 0.40));
  });
  pages.push(p);
}

{
  const p = makePage(3);
  p.text(M, 82, "Staff credential directory", 21, true, color(0.09, 0.12, 0.18));
  p.block(M, 106, "Outlet access below is synchronized with the named outlet assignments in Administration.", 10, 90, 14, false, color(0.35, 0.39, 0.46));
  const startY = 152;
  const rowH = 91;
  staff.slice(6).forEach((user, i) => {
    const y = startY + i * rowH;
     const [role, name, username, email, dept, scope, status, route, password] = user;
    p.rect(M, y, W - 2 * M, rowH - 10, i % 2 ? color(0.985, 0.987, 0.992) : color(1, 1, 1), color(0.89, 0.91, 0.94), 8);
     p.text(M + 14, y + 20, role, 11, true, color(0.10, 0.14, 0.21));
    p.text(M + 14, y + 42, `Username: ${username}`, 9, true, color(0.24, 0.29, 0.36));
     p.text(M + 14, y + 60, `Password: ${password}`, 8, false, color(0.55, 0.45, 0.18));
    p.text(342, y + 20, status, 8, true, status === "Active" ? color(0.08, 0.49, 0.26) : color(0.67, 0.20, 0.14));
    p.text(342, y + 38, scope, 8, false, color(0.29, 0.33, 0.40));
  });
  pages.push(p);
}

{
  const p = makePage(4);
  p.text(M, 82, "Role-based access summary", 21, true, color(0.09, 0.12, 0.18));
  p.block(M, 106, "Each staff member signs in through the same portal, but the visible navigation and API access are controlled by the role permission template.", 10, 90, 14, false, color(0.35, 0.39, 0.46));
  let y = 154;
  rolePermissions.forEach(([role, permissions, route], i) => {
    const height = i === 1 || i === 2 ? 78 : 63;
    p.rect(M, y, W - 2 * M, height - 10, i % 2 ? color(0.985, 0.987, 0.992) : color(1, 1, 1), color(0.89, 0.91, 0.94), 8);
    p.text(M + 14, y + 21, role, 10.5, true, color(0.10, 0.14, 0.21));
    p.block(M + 14, y + 41, permissions, 8.5, i === 1 || i === 2 ? 84 : 92, 12, false, color(0.37, 0.41, 0.48));
    y += height;
  });
  pages.push(p);
}

{
  const p = makePage(5);
  p.text(M, 82, "Administrator handoff", 21, true, color(0.09, 0.12, 0.18));
  p.text(M, 118, "Login and password handling", 14, true, color(0.78, 0.05, 0.12));
  [
    "1. Open the login portal and enter the staff member's assigned username.",
    "2. If an account is inactive, open Administration > User Management and activate it.",
    "3. If a password is compromised, reset it through the administrator's secure credential process.",
  ].forEach((item, i) => p.block(M + 4, 149 + i * 30, item, 9.5, 86, 13));
  p.text(M, 290, "Canonical named outlets", 14, true, color(0.78, 0.05, 0.12));
  p.block(M, 316, "These are the eight outlet names available for multi-outlet staff assignments:", 9.5, 90, 13, false, color(0.35, 0.39, 0.46));
  outlets.forEach((outlet, i) => {
    const col = i < 4 ? 0 : 1;
    const row = i % 4;
    const x = M + col * 260;
    const y = 354 + row * 29;
    p.rect(x, y - 11, 8, 8, color(0.78, 0.05, 0.12), null, 4);
    p.text(x + 16, y, outlet, 9, false, color(0.18, 0.23, 0.30));
  });
  p.rect(M, 492, W - 2 * M, 100, color(0.96, 0.98, 1), color(0.79, 0.86, 0.94), 10);
  p.text(M + 16, 520, "Where to manage access", 11, true, color(0.12, 0.28, 0.46));
  p.uri(M + 16, 547, "Open User Management", `${LOGIN.replace(/\/$/, "")}/admin/users`, 10, true);
  p.block(M + 16, 570, "Use the Outlet Access selector to choose one or more named outlets. Select all 8 for group-wide access.", 9, 82, 12, false, color(0.30, 0.36, 0.44));
  p.text(M, 650, "Need help?", 14, true, color(0.09, 0.12, 0.18));
  p.block(M, 676, "Contact the system administrator for account activation, password reset, role changes, or outlet-access changes.", 10, 90, 14, false, color(0.35, 0.39, 0.46));
  p.uri(M, 728, LOGIN, LOGIN, 10, true);
  pages.push(p);
}

const catalogId = addObject("");
const pagesId = addObject("");
const fontRegularId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
const fontBoldId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
const logoImage = fs.readFileSync(LOGO_PATH);
const logoImageId = addObject(`<< /Type /XObject /Subtype /Image /Width 96 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoImage.length} >>\nstream\n${logoImage.toString("latin1")}\nendstream`);
const pageIds = [];

for (const page of pages) {
  const stream = page.commands.join("\n");
  const contentId = addObject(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  const annotationIds = page.links.map((link) => {
    const y1 = H - link.y - link.height;
    const y2 = H - link.y;
    return addObject(`<< /Type /Annot /Subtype /Link /Rect [${link.x.toFixed(2)} ${y1.toFixed(2)} ${(link.x + link.width).toFixed(2)} ${y2.toFixed(2)}] /Border [0 0 0] /A << /S /URI /URI (${esc(link.url)}) >> >>`);
  });
  const annots = annotationIds.length ? `/Annots [${annotationIds.map((id) => `${id} 0 R`).join(" ")}]` : "";
  const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> /XObject << /Logo ${logoImageId} 0 R >> >> /Contents ${contentId} 0 R ${annots} >>`);
  pageIds.push(pageId);
}

objects[pagesId - 1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R /PageMode /UseNone >>`;

let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
const offsets = [0];
objects.forEach((body, index) => {
  offsets.push(Buffer.byteLength(pdf, "latin1"));
  pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
});
const xrefOffset = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (let i = 1; i <= objects.length; i++) {
  pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info << /Title (Staff Access and Credential Handoff) /Author (Aroha Group) /Subject (Restaurant Management System role access) >> >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
fs.writeFileSync(OUT, Buffer.from(pdf, "latin1"));
console.log(`Wrote ${OUT}`);