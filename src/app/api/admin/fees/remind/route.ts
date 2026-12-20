import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, INVOICE_STATUSES, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { rateLimitResponse, whatsappBlastLimiter } from "@/lib/rate-limit";
import { buildUpiPaymentData } from "@/lib/upi";
import { idParamSchema } from "@/lib/validators";
import { sendMonthlyFeeNotice } from "@/lib/whatsapp";

const remindSchema = z
  .object({
    feeInvoiceId: idParamSchema,
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rl = await whatsappBlastLimiter.check(`admin-remind:${auth.user.id}`);
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = remindSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
      { status: 400 }
    );
  }

  const invoice = await prisma.feeInvoice.findUnique({
    where: { id: parsed.data.feeInvoiceId },
    include: { student: true },
  });

  if (!invoice) {
    return NextResponse.json(
      { error: "Fee invoice not found" },
      { status: 404 }
    );
  }

  if (invoice.status === INVOICE_STATUSES.PAID) {
    return NextResponse.json(
      { error: "Fee invoice is already paid" },
      { status: 409 }
    );
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const schoolName = settings?.schoolName ?? env.SCHOOL_NAME;
  const upiId = settings?.upiId ?? env.SCHOOL_UPI_ID;
  const payeeName = settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

  const upi = await buildUpiPaymentData({
    upiId,
    payeeName,
    amountInr: invoice.totalAmountInr,
    reference: invoice.invoiceRef,
  });

  const log = await sendMonthlyFeeNotice({
    parentWhatsapp: invoice.student.parentWhatsapp,
    parentName: invoice.student.parentName,
    studentName: invoice.student.name,
    schoolId: invoice.student.schoolId,
    billingMonth: invoice.billingMonth,
    breakdown: invoice.breakdownJson,
    totalAmountInr: invoice.totalAmountInr,
    dueDate: invoice.dueDate,
    qrImageDataUrl: upi.qrDataUrl,
    upiDeepLink: upi.upiUri,
    schoolName,
    feeInvoiceId: invoice.id,
  });

  await prisma.feeInvoice.update({
    where: { id: invoice.id },
    data: { lastReminderAt: new Date() },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
    targetEntity: "FeeInvoice",
    targetId: invoice.id,
    details: {
      type: "INDIVIDUAL_FEE_REMINDER",
      studentId: invoice.studentId,
      schoolId: invoice.student.schoolId,
      whatsAppLogId: log.id,
    },
    req,
  });

  return NextResponse.json({ ok: true, log });
}
