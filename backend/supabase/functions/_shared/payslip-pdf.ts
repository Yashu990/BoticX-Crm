import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { amountInWords, formatINR } from "./money.ts";

export interface PayslipLine {
  code?: string;
  label: string;
  amount: number;
}

export interface PayslipRow {
  currency?: string;
  reimbursements?: number;
  working_days?: number;
  month: number;
  year: number;
  total_days: number;
  paid_days: number;
  lop_days: number;
  employee_snapshot: Record<string, unknown>;
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  gross_earnings: number;
  total_deductions: number;
  net_pay: number;
}

export interface CompanyInfo {
  company_name: string;
  legal_name?: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  cin?: string | null;
  gstin?: string | null;
}

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const M = 40; // margin
const INK = rgb(0.13, 0.15, 0.2);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.82, 0.84, 0.88);
const FILL = rgb(0.95, 0.96, 0.98);
const ACCENT = rgb(0.13, 0.32, 0.67);

/** Standard PDF fonts only cover Latin-1; strip anything else. */
function safe(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  return String(value).replace(/[^\x20-\x7E -ÿ]/g, "").trim() || "-";
}

function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t + "...", size) > maxWidth) t = t.slice(0, -1);
  return t + "...";
}

function maskAccount(acc: unknown): string {
  const s = safe(acc);
  return s === "-" || s.length <= 4 ? s : "XXXX" + s.slice(-4);
}

function formatDate(iso: unknown): string {
  if (!iso) return "-";
  const d = new Date(String(iso));
  if (isNaN(d.getTime())) return safe(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildPayslipPdf(
  slip: PayslipRow,
  company: CompanyInfo,
  logoBytes?: Uint8Array | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const emp = slip.employee_snapshot ?? {};
  const period = `${MONTHS[slip.month - 1]} ${slip.year}`;
  const cur = safe(slip.currency || "INR");
  const reimb = Number(slip.reimbursements ?? 0);

  doc.setTitle(`Payslip ${period} - ${safe(emp.name)}`);
  doc.setAuthor(safe(company.company_name));

  const text = (p: PDFPage, s: string, x: number, y: number, size = 9, f = font, color = INK) =>
    p.drawText(s, { x, y, size, font: f, color });
  const textRight = (p: PDFPage, s: string, xRight: number, y: number, size = 9, f = font, color = INK) =>
    p.drawText(s, { x: xRight - f.widthOfTextAtSize(s, size), y, size, font: f, color });

  // ---- Header -------------------------------------------------------
  let y = PAGE_H - M;
  let textX = M;
  if (logoBytes && logoBytes.length > 8) {
    try {
      const isPng = logoBytes[0] === 0x89 && logoBytes[1] === 0x50;
      const img = isPng ? await doc.embedPng(logoBytes) : await doc.embedJpg(logoBytes);
      const h = 44;
      const w = Math.min((img.width / img.height) * h, 140);
      page.drawImage(img, { x: M, y: y - h, width: w, height: (w / img.width) * img.height });
      textX = M + w + 14;
    } catch {
      // ignore unreadable logo
    }
  }
  text(page, safe(company.legal_name || company.company_name), textX, y - 16, 16, bold);
  const addressLines = company.address ? wrap(safe(company.address), font, 8.5, PAGE_W - M - textX) : [];
  let ay = y - 30;
  for (const l of addressLines.slice(0, 2)) {
    text(page, l, textX, ay, 8.5, font, MUTED);
    ay -= 11;
  }
  const contact = [company.email, company.phone, company.website].filter(Boolean).map(safe).join("  |  ");
  if (contact) {
    text(page, fit(contact, font, 8.5, PAGE_W - M - textX), textX, ay, 8.5, font, MUTED);
    ay -= 11;
  }
  const reg = [company.cin && `CIN: ${safe(company.cin)}`, company.gstin && `GSTIN: ${safe(company.gstin)}`]
    .filter(Boolean).join("  |  ");
  if (reg) {
    text(page, reg, textX, ay, 8.5, font, MUTED);
    ay -= 11;
  }

  y = Math.min(ay, y - 52) - 8;
  page.drawLine({ start: { x: M, y }, end: { x: PAGE_W - M, y }, thickness: 1.2, color: ACCENT });

  y -= 24;
  const title = `Payslip for the month of ${period}`;
  text(page, title, (PAGE_W - bold.widthOfTextAtSize(title, 13)) / 2, y, 13, bold);

  // ---- Employee details ---------------------------------------------
  y -= 16;
  const detailsLeft: [string, string][] = [
    ["Employee Name", safe(emp.name)],
    ["Employee Code", safe(emp.emp_code)],
    ["Designation", safe(emp.designation)],
    ["Department", safe(emp.department)],
    ["Date of Joining", formatDate(emp.date_of_joining)],
    ["Calendar Days", String(slip.total_days)],
  ];
  const detailsRight: [string, string][] = [
    ["PAN", safe(emp.pan)],
    ["UAN", safe(emp.uan)],
    ["Bank Name", safe(emp.bank_name)],
    ["Bank A/c No.", maskAccount(emp.bank_account_number)],
    ["Paid Days", String(slip.paid_days)],
    ["LOP Days", String(slip.lop_days)],
  ];
  const rowH = 17;
  const boxH = detailsLeft.length * rowH + 10;
  const colW = (PAGE_W - 2 * M) / 2;
  page.drawRectangle({ x: M, y: y - boxH, width: PAGE_W - 2 * M, height: boxH, borderColor: LINE, borderWidth: 1 });
  page.drawLine({ start: { x: M + colW, y }, end: { x: M + colW, y: y - boxH }, thickness: 1, color: LINE });
  detailsLeft.forEach(([k, v], i) => {
    const ry = y - 17 - i * rowH;
    text(page, k, M + 10, ry, 9, font, MUTED);
    text(page, fit(v, bold, 9, colW - 115), M + 105, ry, 9, bold);
  });
  detailsRight.forEach(([k, v], i) => {
    const ry = y - 17 - i * rowH;
    text(page, k, M + colW + 10, ry, 9, font, MUTED);
    text(page, fit(v, bold, 9, colW - 115), M + colW + 105, ry, 9, bold);
  });
  y -= boxH + 20;

  // ---- Earnings / deductions table ----------------------------------
  const headerH = 22;
  const lineH = 18;
  const rows = Math.max(slip.earnings.length, slip.deductions.length, 1);
  const tableH = headerH + rows * lineH + 8 + headerH;
  const x1 = M, x2 = M + colW;
  const amtW = 90;

  page.drawRectangle({ x: M, y: y - tableH, width: PAGE_W - 2 * M, height: tableH, borderColor: LINE, borderWidth: 1 });
  page.drawRectangle({ x: M, y: y - headerH, width: PAGE_W - 2 * M, height: headerH, color: FILL });
  page.drawLine({ start: { x: x2, y }, end: { x: x2, y: y - tableH }, thickness: 1, color: LINE });

  text(page, "EARNINGS", x1 + 10, y - 15, 9, bold);
  textRight(page, `AMOUNT (${cur})`, x2 - 10, y - 15, 9, bold);
  text(page, "DEDUCTIONS", x2 + 10, y - 15, 9, bold);
  textRight(page, `AMOUNT (${cur})`, PAGE_W - M - 10, y - 15, 9, bold);

  let ry = y - headerH - 14;
  for (let i = 0; i < rows; i++) {
    const e = slip.earnings[i];
    const d = slip.deductions[i];
    if (e) {
      text(page, fit(safe(e.label), font, 9, colW - amtW - 20), x1 + 10, ry, 9);
      textRight(page, formatINR(Number(e.amount)), x2 - 10, ry, 9);
    }
    if (d) {
      text(page, fit(safe(d.label), font, 9, colW - amtW - 20), x2 + 10, ry, 9);
      textRight(page, formatINR(Number(d.amount)), PAGE_W - M - 10, ry, 9);
    }
    ry -= lineH;
  }

  const totalsY = y - tableH + headerH;
  page.drawRectangle({ x: M, y: y - tableH, width: PAGE_W - 2 * M, height: headerH, color: FILL });
  page.drawLine({ start: { x: M, y: totalsY }, end: { x: PAGE_W - M, y: totalsY }, thickness: 1, color: LINE });
  page.drawLine({ start: { x: x2, y: totalsY }, end: { x: x2, y: y - tableH }, thickness: 1, color: LINE });
  text(page, "Gross Earnings", x1 + 10, totalsY - 15, 9, bold);
  textRight(page, formatINR(Number(slip.gross_earnings)), x2 - 10, totalsY - 15, 9, bold);
  text(page, "Total Deductions", x2 + 10, totalsY - 15, 9, bold);
  textRight(page, formatINR(Number(slip.total_deductions)), PAGE_W - M - 10, totalsY - 15, 9, bold);
  y -= tableH + 20;

  if (reimb > 0) {
    text(page, "Reimbursements (added to net pay)", M + 12, y - 4, 9, font, MUTED);
    textRight(page, `${cur} ${formatINR(reimb)}`, PAGE_W - M - 12, y - 4, 9, bold);
    y -= 20;
  }

  // ---- Net pay -------------------------------------------------------
  const netBoxH = 52;
  page.drawRectangle({ x: M, y: y - netBoxH, width: PAGE_W - 2 * M, height: netBoxH, color: rgb(0.93, 0.96, 1), borderColor: ACCENT, borderWidth: 1 });
  text(page, "NET PAY", M + 12, y - 20, 10, bold, ACCENT);
  textRight(page, `${cur} ${formatINR(Number(slip.net_pay))}`, PAGE_W - M - 12, y - 21, 14, bold, ACCENT);
  text(page, fit(`In words: ${amountInWords(Number(slip.net_pay))}`, font, 9, PAGE_W - 2 * M - 24), M + 12, y - 40, 9, font, INK);
  y -= netBoxH + 30;

  // ---- Footer --------------------------------------------------------
  const note = "This is a computer-generated payslip and does not require a signature.";
  text(page, note, (PAGE_W - font.widthOfTextAtSize(note, 8)) / 2, M, 8, font, MUTED);

  return await doc.save();
}
