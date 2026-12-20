import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";

export interface PdfSchoolSettings {
  schoolName: string;
  schoolCode?: string;
}

export interface PdfAdmissionData {
  id: string;
  applicationNumber: string;
  studentName: string;
  dob: string;
  gender: string;
  parentName: string;
  parentWhatsapp: string;
  parentEmail: string;
  feeAmountInr: number;
  schoolId?: string | null;
  schoolClass: {
    displayName: string;
  };
}

export interface PdfPaymentData {
  id: string;
  amountInr: number;
  method: string;
  status: string;
  utrNumber?: string | null;
  gatewayPaymentId?: string | null;
  verifiedAt?: Date | string | null;
}

export interface PdfStudentData {
  schoolId: string;
  name: string;
  dob: string;
  gender: string;
  parentName: string;
  parentWhatsapp: string;
  address?: string;
  admittedAt?: Date | string;
}

export interface PdfSchoolClassData {
  displayName: string;
  academicYear?: string;
}

export interface PdfInvoiceData {
  invoiceRef: string;
  billingMonth: string;
  title: string;
  breakdownJson: string;
  baseAmountInr: number;
  lateFeeInr: number;
  totalAmountInr: number;
  paidAt?: Date | string | null;
}

export interface PdfExamTermData {
  name: string;
  academicYear?: string;
}

export interface PdfExamMarkRow {
  subjectName: string;
  subjectCode?: string;
  marksObtained: number;
  maxMarks: number;
  grade: string;
  remarks?: string | null;
}

/**
 * Standard Helvetica/Times fonts in pdf-lib only support WinAnsi (CP1252).
 * Sanitize non-WinAnsi characters (such as `₹`) to prevent encoding exceptions.
 */
export function toWinAnsiSafe(input: string): string {
  return input
    .replace(/\u20B9/g, "Rs. ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, "*")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

function formatDateDisplay(value?: Date | string | null): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function drawTextSafe(
  page: PDFPage,
  text: string,
  options: {
    x: number;
    y: number;
    size: number;
    font: PDFFont;
    color?: ReturnType<typeof rgb>;
  }
): void {
  page.drawText(toWinAnsiSafe(text), {
    x: options.x,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color ?? rgb(0.1, 0.14, 0.2),
  });
}

function drawKeyValueRow(
  page: PDFPage,
  label: string,
  value: string,
  y: number,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  xLabel = 50,
  xValue = 210
): number {
  drawTextSafe(page, label, {
    x: xLabel,
    y,
    size: 10.5,
    font: fontBold,
    color: rgb(0.28, 0.34, 0.42),
  });
  drawTextSafe(page, value, {
    x: xValue,
    y,
    size: 10.5,
    font: fontRegular,
    color: rgb(0.08, 0.11, 0.16),
  });
  return y - 22;
}

export async function generateAdmissionReceiptPdf(
  admission: PdfAdmissionData,
  payment: PdfPaymentData | null,
  settings: PdfSchoolSettings
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  // Header banner
  page.drawRectangle({
    x: 0,
    y: 745,
    width: 595.28,
    height: 96.89,
    color: rgb(0.09, 0.25, 0.48),
  });

  drawTextSafe(page, settings.schoolName, {
    x: 50,
    y: 800,
    size: 20,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  drawTextSafe(page, "OFFICIAL ADMISSION CONFIRMATION & PAYMENT RECEIPT", {
    x: 50,
    y: 774,
    size: 11,
    font: fontRegular,
    color: rgb(0.84, 0.91, 0.99),
  });

  let y = 705;
  drawTextSafe(page, "Student & Admission Details", {
    x: 50,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.09, 0.25, 0.48),
  });
  y -= 10;
  page.drawLine({
    start: { x: 50, y },
    end: { x: 545, y },
    thickness: 1,
    color: rgb(0.82, 0.86, 0.92),
  });
  y -= 24;

  y = drawKeyValueRow(
    page,
    "School ID:",
    admission.schoolId ?? "Pending",
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Application No:",
    admission.applicationNumber,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Student Name:",
    admission.studentName,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Class Admitted:",
    admission.schoolClass.displayName,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Date of Birth:",
    admission.dob,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Gender:",
    admission.gender,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Parent / Guardian:",
    admission.parentName,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Parent WhatsApp:",
    admission.parentWhatsapp,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Parent Email:",
    admission.parentEmail,
    y,
    fontBold,
    fontRegular
  );

  y -= 18;
  drawTextSafe(page, "Payment Summary", {
    x: 50,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.09, 0.25, 0.48),
  });
  y -= 10;
  page.drawLine({
    start: { x: 50, y },
    end: { x: 545, y },
    thickness: 1,
    color: rgb(0.82, 0.86, 0.92),
  });
  y -= 24;

  y = drawKeyValueRow(
    page,
    "Admission Fee Paid:",
    `Rs. ${payment?.amountInr ?? admission.feeAmountInr}.00`,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Payment Method:",
    payment?.method ?? "VERIFIED",
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Transaction Ref:",
    payment?.utrNumber ?? payment?.gatewayPaymentId ?? payment?.id ?? "N/A",
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Payment Status:",
    payment?.status ?? "PAID",
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Confirmed Date:",
    formatDateDisplay(payment?.verifiedAt),
    y,
    fontBold,
    fontRegular
  );

  drawTextSafe(
    page,
    "This is a system-generated receipt from EduSync School Management System.",
    {
      x: 50,
      y: 60,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    }
  );

  return doc.save();
}

export async function generateStudentIdCardPdf(
  student: PdfStudentData,
  schoolClass: PdfSchoolClassData,
  settings: PdfSchoolSettings
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // Credit-card / ID-card friendly landscape size (360 x 220 pt)
  const page = doc.addPage([360, 220]);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  // Card border & background
  page.drawRectangle({
    x: 6,
    y: 6,
    width: 348,
    height: 208,
    color: rgb(0.98, 0.99, 1),
    borderColor: rgb(0.09, 0.25, 0.48),
    borderWidth: 1.5,
  });

  // Top header bar
  page.drawRectangle({
    x: 6,
    y: 170,
    width: 348,
    height: 44,
    color: rgb(0.09, 0.25, 0.48),
  });

  drawTextSafe(page, settings.schoolName, {
    x: 18,
    y: 193,
    size: 13,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  drawTextSafe(page, "STUDENT IDENTITY CARD", {
    x: 18,
    y: 177,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.84, 0.91, 0.99),
  });

  // Student info
  let y = 148;
  drawTextSafe(page, student.name, {
    x: 18,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.07, 0.12, 0.2),
  });
  y -= 18;

  drawTextSafe(page, `School ID: ${student.schoolId}`, {
    x: 18,
    y,
    size: 10,
    font: fontBold,
    color: rgb(0.09, 0.25, 0.48),
  });
  y -= 16;

  drawTextSafe(page, `Class: ${schoolClass.displayName}`, {
    x: 18,
    y,
    size: 9.5,
    font: fontRegular,
  });
  y -= 15;

  drawTextSafe(page, `DOB: ${student.dob}  |  Gender: ${student.gender}`, {
    x: 18,
    y,
    size: 9,
    font: fontRegular,
  });
  y -= 15;

  drawTextSafe(page, `Guardian: ${student.parentName}`, {
    x: 18,
    y,
    size: 9,
    font: fontRegular,
  });
  y -= 15;

  drawTextSafe(page, `Contact: ${student.parentWhatsapp}`, {
    x: 18,
    y,
    size: 9,
    font: fontRegular,
  });

  // Embedded QR code for School ID verification
  const qrPayload = JSON.stringify({
    schoolId: student.schoolId,
    name: student.name,
    class: schoolClass.displayName,
  });
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    type: "png",
    width: 160,
    margin: 1,
  });
  const qrImage = await doc.embedPng(qrBuffer);
  page.drawImage(qrImage, {
    x: 262,
    y: 62,
    width: 78,
    height: 78,
  });

  drawTextSafe(page, student.schoolId, {
    x: 264,
    y: 48,
    size: 7.5,
    font: fontBold,
    color: rgb(0.28, 0.34, 0.42),
  });

  // Footer strip
  page.drawRectangle({
    x: 6,
    y: 6,
    width: 348,
    height: 20,
    color: rgb(0.92, 0.95, 0.99),
  });
  drawTextSafe(
    page,
    `Academic Year ${schoolClass.academicYear ?? "2026"} - Valid Digital School ID`,
    {
      x: 18,
      y: 12,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.25, 0.33, 0.44),
    }
  );

  return doc.save();
}

export async function generateFeeReceiptPdf(
  invoice: PdfInvoiceData,
  student: PdfStudentData,
  payment: PdfPaymentData | null,
  settings: PdfSchoolSettings
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({
    x: 0,
    y: 745,
    width: 595.28,
    height: 96.89,
    color: rgb(0.06, 0.35, 0.28),
  });

  drawTextSafe(page, settings.schoolName, {
    x: 50,
    y: 800,
    size: 20,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  drawTextSafe(page, "MONTHLY FEE PAYMENT RECEIPT", {
    x: 50,
    y: 774,
    size: 11,
    font: fontRegular,
    color: rgb(0.84, 0.96, 0.92),
  });

  let y = 705;
  y = drawKeyValueRow(
    page,
    "Receipt / Invoice Ref:",
    invoice.invoiceRef,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Billing Month:",
    invoice.billingMonth,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Student Name:",
    student.name,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "School ID:",
    student.schoolId,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Parent Name:",
    student.parentName,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Paid Date:",
    formatDateDisplay(invoice.paidAt ?? payment?.verifiedAt),
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Payment Method:",
    payment?.method ?? "VERIFIED",
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Transaction Ref:",
    payment?.utrNumber ?? payment?.gatewayPaymentId ?? payment?.id ?? "N/A",
    y,
    fontBold,
    fontRegular
  );

  y -= 16;
  drawTextSafe(page, "Fee Breakdown", {
    x: 50,
    y,
    size: 13,
    font: fontBold,
    color: rgb(0.06, 0.35, 0.28),
  });
  y -= 10;
  page.drawLine({
    start: { x: 50, y },
    end: { x: 545, y },
    thickness: 1,
    color: rgb(0.82, 0.86, 0.92),
  });
  y -= 24;

  let items: Array<{ label: string; amountInr: number }> = [];
  try {
    const parsed = JSON.parse(invoice.breakdownJson) as unknown;
    if (Array.isArray(parsed)) {
      items = parsed.filter(
        (x): x is { label: string; amountInr: number } =>
          Boolean(x) &&
          typeof x === "object" &&
          typeof (x as { label?: unknown }).label === "string" &&
          typeof (x as { amountInr?: unknown }).amountInr === "number"
      );
    }
  } catch {
    items = [];
  }

  if (items.length === 0) {
    items = [{ label: invoice.title, amountInr: invoice.baseAmountInr }];
    if (invoice.lateFeeInr > 0) {
      items.push({ label: "Late Fee", amountInr: invoice.lateFeeInr });
    }
  }

  for (const item of items) {
    drawTextSafe(page, item.label, {
      x: 50,
      y,
      size: 10.5,
      font: fontRegular,
    });
    drawTextSafe(page, `Rs. ${item.amountInr}.00`, {
      x: 430,
      y,
      size: 10.5,
      font: fontRegular,
    });
    y -= 20;
  }

  page.drawLine({
    start: { x: 50, y: y + 6 },
    end: { x: 545, y: y + 6 },
    thickness: 1,
    color: rgb(0.7, 0.75, 0.82),
  });
  y -= 14;

  drawTextSafe(page, "Total Paid", {
    x: 50,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.06, 0.35, 0.28),
  });
  drawTextSafe(page, `Rs. ${invoice.totalAmountInr}.00`, {
    x: 430,
    y,
    size: 12,
    font: fontBold,
    color: rgb(0.06, 0.35, 0.28),
  });

  drawTextSafe(
    page,
    "Status: PAID IN FULL - System-generated receipt via EduSync.",
    {
      x: 50,
      y: 60,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    }
  );

  return doc.save();
}

export async function generateMarksheetPdf(
  student: PdfStudentData,
  schoolClass: PdfSchoolClassData,
  term: PdfExamTermData,
  marks: PdfExamMarkRow[],
  settings: PdfSchoolSettings
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({
    x: 0,
    y: 745,
    width: 595.28,
    height: 96.89,
    color: rgb(0.14, 0.19, 0.38),
  });

  drawTextSafe(page, settings.schoolName, {
    x: 50,
    y: 800,
    size: 20,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  drawTextSafe(
    page,
    `STATEMENT OF MARKS - ${term.name.toUpperCase()} (${
      term.academicYear ?? schoolClass.academicYear ?? "2026"
    })`,
    {
      x: 50,
      y: 774,
      size: 11,
      font: fontRegular,
      color: rgb(0.86, 0.89, 0.99),
    }
  );

  let y = 705;
  y = drawKeyValueRow(
    page,
    "Student Name:",
    student.name,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "School ID:",
    student.schoolId,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Class:",
    schoolClass.displayName,
    y,
    fontBold,
    fontRegular
  );
  y = drawKeyValueRow(
    page,
    "Exam Term:",
    term.name,
    y,
    fontBold,
    fontRegular
  );

  y -= 16;

  // Table header
  page.drawRectangle({
    x: 50,
    y: y - 6,
    width: 495,
    height: 24,
    color: rgb(0.92, 0.94, 0.98),
  });
  drawTextSafe(page, "Subject", { x: 58, y: y + 2, size: 10, font: fontBold });
  drawTextSafe(page, "Marks", { x: 245, y: y + 2, size: 10, font: fontBold });
  drawTextSafe(page, "Max", { x: 310, y: y + 2, size: 10, font: fontBold });
  drawTextSafe(page, "Grade", { x: 365, y: y + 2, size: 10, font: fontBold });
  drawTextSafe(page, "Remarks", { x: 420, y: y + 2, size: 10, font: fontBold });

  y -= 28;

  let totalObtained = 0;
  let totalMax = 0;

  for (const row of marks) {
    if (y < 120) break;
    totalObtained += row.marksObtained;
    totalMax += row.maxMarks;

    const subjectLabel = row.subjectCode
      ? `${row.subjectName} (${row.subjectCode})`
      : row.subjectName;

    drawTextSafe(page, subjectLabel.slice(0, 28), {
      x: 58,
      y,
      size: 10,
      font: fontRegular,
    });
    drawTextSafe(page, String(row.marksObtained), {
      x: 245,
      y,
      size: 10,
      font: fontRegular,
    });
    drawTextSafe(page, String(row.maxMarks), {
      x: 310,
      y,
      size: 10,
      font: fontRegular,
    });
    drawTextSafe(page, row.grade, {
      x: 365,
      y,
      size: 10,
      font: fontBold,
    });
    drawTextSafe(page, (row.remarks ?? "-").slice(0, 22), {
      x: 420,
      y,
      size: 9.5,
      font: fontRegular,
    });

    page.drawLine({
      start: { x: 50, y: y - 7 },
      end: { x: 545, y: y - 7 },
      thickness: 0.5,
      color: rgb(0.88, 0.9, 0.94),
    });

    y -= 22;
  }

  y -= 10;
  const pct =
    totalMax > 0 ? ((totalObtained / totalMax) * 100).toFixed(1) : "0.0";
  const passed = totalMax > 0 && (totalObtained / totalMax) * 100 >= 40;

  page.drawRectangle({
    x: 50,
    y: y - 16,
    width: 495,
    height: 36,
    color: rgb(0.95, 0.97, 1),
    borderColor: rgb(0.75, 0.82, 0.92),
    borderWidth: 1,
  });

  drawTextSafe(
    page,
    `Total: ${totalObtained} / ${totalMax}    |    Percentage: ${pct}%    |    Result: ${
      passed ? "PASS" : "NEEDS IMPROVEMENT"
    }`,
    {
      x: 62,
      y: y - 2,
      size: 10.5,
      font: fontBold,
      color: rgb(0.14, 0.19, 0.38),
    }
  );

  drawTextSafe(
    page,
    `Issued on ${formatDateDisplay(new Date())} - EduSync Academic Records`,
    {
      x: 50,
      y: 60,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    }
  );

  return doc.save();
}
