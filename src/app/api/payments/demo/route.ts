import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createReceiptToken,
  getSessionUserFromRequest,
  requireAuth,
  verifyAdmissionAccessCookie,
} from "@/lib/auth";
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  ROLES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { isDemoPaymentsEnabled } from "@/lib/env";
import {
  createAdmissionPaymentTransaction,
  initiateFeeInvoicePayment,
  isPaymentError,
  settlePaymentTransaction,
} from "@/lib/payments";
import { prisma } from "@/lib/prisma";
import {
  getClientIp,
  paymentLimiter,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

const demoPaymentSchema = z
  .object({
    transactionId: idParamSchema.optional(),
    targetType: z
      .enum([PAYMENT_TARGET_TYPES.ADMISSION, PAYMENT_TARGET_TYPES.FEE_INVOICE])
      .optional(),
    feeInvoiceId: idParamSchema.optional(),
    admissionId: idParamSchema.optional(),
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await paymentLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  if (!isDemoPaymentsEnabled()) {
    return NextResponse.json(
      { error: "Demo payments are disabled in production" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = demoPaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payment payload" },
      { status: 400 }
    );
  }

  const { transactionId, targetType, feeInvoiceId, admissionId } = parsed.data;
  let resolvedTransactionId = transactionId;

  try {
    if (!resolvedTransactionId) {
      if (
        targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE &&
        feeInvoiceId
      ) {
        const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
        if (!auth.ok) return auth.response;

        const initiated = await initiateFeeInvoicePayment({
          feeInvoiceId,
          parentUserId: auth.user.id,
          method: PAYMENT_METHODS.DEMO,
        });
        resolvedTransactionId = initiated.transaction.id;
      } else if (
        targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
        admissionId
      ) {
        const hasCookie = await verifyAdmissionAccessCookie(req, admissionId);
        if (!hasCookie) {
          const sessionUser = await getSessionUserFromRequest(req);
          if (!sessionUser) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
          }
          if (sessionUser.role !== ROLES.ADMIN) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 });
          }
        }
        const createdTx = await createAdmissionPaymentTransaction({
          admissionId,
          method: PAYMENT_METHODS.DEMO,
        });
        resolvedTransactionId = createdTx.id;
      } else {
        return NextResponse.json(
          { error: "Either transactionId, feeInvoiceId, or admissionId is required" },
          { status: 400 }
        );
      }
    } else {
      const existingTx = await prisma.paymentTransaction.findUnique({
        where: { id: resolvedTransactionId },
        include: {
          feeInvoice: {
            include: {
              student: { select: { parentUserId: true } },
            },
          },
        },
      });

      if (!existingTx) {
        return NextResponse.json(
          { error: "Payment transaction not found" },
          { status: 404 }
        );
      }

      if (existingTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
        const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
        if (!auth.ok) return auth.response;

        if (existingTx.feeInvoice?.student.parentUserId !== auth.user.id) {
          return NextResponse.json(
            { error: "Forbidden: invoice access denied" },
            { status: 403 }
          );
        }
      } else if (existingTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION) {
        if (!existingTx.admissionId) {
          return NextResponse.json(
            { error: "Admission application not found" },
            { status: 404 }
          );
        }
        const hasCookie = await verifyAdmissionAccessCookie(
          req,
          existingTx.admissionId
        );
        if (!hasCookie) {
          const sessionUser = await getSessionUserFromRequest(req);
          if (!sessionUser) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
          }
          if (sessionUser.role !== ROLES.ADMIN) {
            return NextResponse.json({ error: "Forbidden" }, { status: 403 });
          }
        }
        if (
          existingTx.status === PAYMENT_STATUSES.REJECTED ||
          existingTx.status === PAYMENT_STATUSES.FAILED
        ) {
          const createdTx = await createAdmissionPaymentTransaction({
            admissionId: existingTx.admissionId,
            method: PAYMENT_METHODS.DEMO,
          });
          resolvedTransactionId = createdTx.id;
        }
      }
    }

    const result = await settlePaymentTransaction({
      transactionId: resolvedTransactionId,
      method: PAYMENT_METHODS.DEMO,
      req,
    });

    const receiptToken =
      result.transaction.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
      result.transaction.admissionId
        ? await createReceiptToken(result.transaction.admissionId)
        : null;

    return NextResponse.json({
      settled: true,
      alreadySettled: result.alreadySettled,
      schoolId: result.schoolId ?? null,
      studentId: result.studentId ?? null,
      tempPassword: result.tempPassword ?? null,
      receiptToken,
      transaction: {
        id: result.transaction.id,
        targetType: result.transaction.targetType,
        amountInr: result.transaction.amountInr,
        method: result.transaction.method,
        status: result.transaction.status,
      },
    });
  } catch (err) {
    if (isPaymentError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/payments/demo error:", err);
    return NextResponse.json(
      { error: "Demo payment settlement failed" },
      { status: 500 }
    );
  }
}
