import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import {
  isPaymentError,
  settlePaymentTransaction,
} from "@/lib/payments";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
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

    const rejectionReason =
      reason && reason.length > 0
        ? reason
        : "Payment verification rejected by administrator";

    const updatedTx = await convexMutation(
      convexInternal.dataAdmissionsPayments.rejectTransactionAtomic,
      {
        transactionId,
        reason: rejectionReason,
        verifiedByUserId: auth.user.id,
      }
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
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message, code: mapped.code },
      { status: mapped.status }
    );
  }
}
