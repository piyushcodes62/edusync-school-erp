import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, INVOICE_STATUSES, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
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

  const ctxData = await convexQuery(
    convexInternal.dataAdmin.getInvoiceReminderContext,
    { feeInvoiceId: parsed.data.feeInvoiceId }
  );

  if (!ctxData) {
    return NextResponse.json(
      { error: "Fee invoice not found" },
      { status: 404 }
    );
  }

  const { invoice, student, settings } = ctxData;

  if (invoice.status === INVOICE_STATUSES.PAID) {
    return NextResponse.json(
      { error: "Fee invoice is already paid" },
      { status: 409 }
    );
  }

  const env = getEnv();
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
    parentWhatsapp: student.parentWhatsapp,
    parentName: student.parentName,
    studentName: student.name,
    schoolId: student.schoolId,
    billingMonth: invoice.billingMonth,
    breakdown: invoice.breakdownItems,
    totalAmountInr: invoice.totalAmountInr,
    dueDate: invoice.dueDate,
    qrImageDataUrl: upi.qrDataUrl,
    upiDeepLink: upi.upiUri,
    schoolName,
    feeInvoiceId: invoice.id,
  });

  await convexMutation(convexInternal.dataAdmin.markInvoiceReminded, {
    feeInvoiceId: invoice.id,
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.WHATSAPP_BROADCAST,
    targetEntity: "FeeInvoice",
    targetId: invoice.id,
    details: {
      type: "INDIVIDUAL_FEE_REMINDER",
      studentId: student.id,
      schoolId: student.schoolId,
      whatsAppLogId: log.id,
    },
    req,
  });

  return NextResponse.json({ ok: true, log });
}
