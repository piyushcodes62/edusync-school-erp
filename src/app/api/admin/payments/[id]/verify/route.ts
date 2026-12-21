import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import {
  ADMISSION_STATUSES,
  AUDIT_ACTIONS,
  INVOICE_STATUSES,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  ROLES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import {
  PaymentError,
  isPaymentError,
  settlePaymentTransaction,
} from "@/lib/payments";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import { idParamSchema } from "@/lib/validators";

const verifyPaymentSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-verify:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid payment transaction ID" },
      { status: 400 }
    );
  }
  const transactionId = parsedId.data;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsedBody = verifyPaymentSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        error:
          parsedBody.error.issues[0]?.message ?? "Invalid verification payload",
      },
      { status: 400 }
    );
  }

  const { decision, reason } = parsedBody.data;

  try {
    if (decision === "APPROVE") {
      const result = await settlePaymentTransaction({
        transactionId,
        verifiedByUserId: auth.user.id,
        req,
      });

      return NextResponse.json({
        settled: true,
        alreadySettled: result.alreadySettled,
        schoolId: result.schoolId ?? null,
        studentId: result.studentId ?? null,
        tempPassword: result.tempPassword ?? null,
        transaction: result.transaction,
      });
    }

    // REJECT path
    const rejectionReason = reason && reason.length > 0 ? reason : "Payment verification rejected by administrator";
    const now = new Date();

    const updatedTx = await withSqliteRetry(() =>
      prisma.$transaction(async (txClient) => {
        const existingTx = await txClient.paymentTransaction.findUnique({
          where: { id: transactionId },
        });

        if (!existingTx) {
          throw new PaymentError(404, "Payment transaction not found");
        }

        if (existingTx.status === PAYMENT_STATUSES.PAID) {
          throw new PaymentError(
            409,
            "Cannot reject a transaction that is already paid"
          );
        }

        if (
          existingTx.status !== PAYMENT_STATUSES.UNDER_REVIEW &&
          existingTx.status !== PAYMENT_STATUSES.INITIATED
        ) {
          throw new PaymentError(
            409,
            "Transaction cannot be rejected in its current state"
          );
        }

        const updatedCount = await txClient.paymentTransaction.updateMany({
          where: {
            id: transactionId,
            status: {
              in: [PAYMENT_STATUSES.UNDER_REVIEW, PAYMENT_STATUSES.INITIATED],
            },
          },
          data: {
            status: PAYMENT_STATUSES.REJECTED,
            rejectionReason,
            verifiedByUserId: auth.user.id,
            verifiedAt: now,
          },
        });

        if (updatedCount.count === 0) {
          throw new PaymentError(
            409,
            "Payment transaction state changed concurrently"
          );
        }

        if (
          existingTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
          existingTx.admissionId
        ) {
          await txClient.admissionApplication.updateMany({
            where: {
              id: existingTx.admissionId,
              status: {
                in: [
                  ADMISSION_STATUSES.UNDER_REVIEW,
                  ADMISSION_STATUSES.PENDING_PAYMENT,
                ],
              },
            },
            data: {
              status: ADMISSION_STATUSES.PENDING_PAYMENT,
              rejectionReason,
            },
          });
        } else if (
          existingTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE &&
          existingTx.feeInvoiceId
        ) {
          await txClient.feeInvoice.updateMany({
            where: {
              id: existingTx.feeInvoiceId,
              status: INVOICE_STATUSES.UNDER_REVIEW,
            },
            data: {
              status: INVOICE_STATUSES.PENDING,
            },
          });
        }

        return txClient.paymentTransaction.findUniqueOrThrow({
          where: { id: transactionId },
        });
      })
    );

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorRole: auth.user.role,
      action: AUDIT_ACTIONS.PAYMENT_REJECTED,
      targetEntity: "PaymentTransaction",
      targetId: updatedTx.id,
      details: {
        targetType: updatedTx.targetType,
        admissionId: updatedTx.admissionId,
        feeInvoiceId: updatedTx.feeInvoiceId,
        utrNumber: updatedTx.utrNumber,
        reason: rejectionReason,
      },
      req,
    });

    return NextResponse.json({
      settled: false,
      rejected: true,
      transaction: updatedTx,
    });
  } catch (err) {
    if (isPaymentError(err)) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    throw err;
  }
}
