import crypto from "node:crypto";
import { recordAuditLog } from "@/lib/audit";
import { generateTempPassword, hashPassword } from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  PAYMENT_METHODS,
  PAYMENT_TARGET_TYPES,
  PaymentMethod,
  ROLES,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { UpiPaymentData, buildUpiPaymentData } from "@/lib/upi";
import { utrSchema } from "@/lib/validators";
import {
  sendAdmissionConfirmed,
  sendFeeReceiptConfirmed,
} from "@/lib/whatsapp";

export interface PaymentTransaction {
  id: string;
  targetType: string;
  admissionId: string | null;
  feeInvoiceId: string | null;
  amountInr: number;
  method: string;
  status: string;
  utrNumber: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  idempotencyKey: string;
  proofFileId: string | null;
  verifiedByUserId: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  rawWebhookJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export class PaymentError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.code = code;
  }
}

export function isPaymentError(err: unknown): err is PaymentError {
  return err instanceof PaymentError;
}

function rethrowAsPaymentError(err: unknown): never {
  if (err instanceof PaymentError) throw err;
  const mapped = mapConvexError(err);
  let code = mapped.code;
  let message = mapped.message;
  if (message.startsWith("PARENT_EMAIL_CONFLICTS_WITH_STAFF_ACCOUNT:")) {
    code = "PARENT_EMAIL_CONFLICTS_WITH_STAFF_ACCOUNT";
    message = message.replace(
      "PARENT_EMAIL_CONFLICTS_WITH_STAFF_ACCOUNT:",
      ""
    ).trim();
  }
  throw new PaymentError(mapped.status, message, code);
}

export function verifyRazorpaySignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  const trimmedSecret = secret.trim();
  if (!trimmedSecret || !signatureHeader || !signatureHeader.trim()) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", trimmedSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedHex = signatureHeader.trim().toLowerCase();
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const providedBuf = Buffer.from(providedHex, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyCashfreeSignature(
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  secret: string
): boolean {
  const trimmedSecret = secret.trim();
  if (
    !trimmedSecret ||
    !timestampHeader ||
    !timestampHeader.trim() ||
    !signatureHeader ||
    !signatureHeader.trim()
  ) {
    return false;
  }

  const signedPayload = `${timestampHeader}${rawBody}`;
  const expectedBase64 = crypto
    .createHmac("sha256", trimmedSecret)
    .update(signedPayload, "utf8")
    .digest("base64");

  const providedBase64 = signatureHeader.trim();
  const expectedBuf = Buffer.from(expectedBase64, "utf8");
  const providedBuf = Buffer.from(providedBase64, "utf8");

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export interface InitiateFeeInvoicePaymentInput {
  feeInvoiceId: string;
  parentUserId: string;
  method?: PaymentMethod;
}

export async function initiateFeeInvoicePayment(
  input: InitiateFeeInvoicePaymentInput
): Promise<{
  transaction: PaymentTransaction;
  upi: UpiPaymentData;
}> {
  const env = getEnv();
  const method = input.method ?? PAYMENT_METHODS.UPI_UTR;

  try {
    const res = await convexMutation(
      convexInternal.dataAdmissionsPayments.initiateFeeInvoicePaymentTx,
      {
        feeInvoiceId: input.feeInvoiceId,
        parentUserId: input.parentUserId,
        method,
        idempotencyKey: crypto.randomUUID(),
      }
    );

    const upi = await buildUpiPaymentData({
      upiId: res.settings?.upiId ?? env.SCHOOL_UPI_ID,
      payeeName: res.settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
      amountInr: res.totalAmountInr,
      reference: res.invoiceRef,
    });

    return {
      transaction: res.transaction,
      upi,
    };
  } catch (err) {
    rethrowAsPaymentError(err);
  }
}

export interface CreateAdmissionPaymentTransactionInput {
  admissionId: string;
  method?: PaymentMethod;
}

export async function createAdmissionPaymentTransaction(
  input: CreateAdmissionPaymentTransactionInput
): Promise<PaymentTransaction> {
  const method = input.method ?? PAYMENT_METHODS.UPI_UTR;
  try {
    return await convexMutation(
      convexInternal.dataAdmissionsPayments.createAdmissionPaymentTransactionTx,
      {
        admissionId: input.admissionId,
        method,
        idempotencyKey: crypto.randomUUID(),
      }
    );
  } catch (err) {
    rethrowAsPaymentError(err);
  }
}

export interface SubmitUtrInput {
  transactionId?: string;
  targetType?: "FEE_INVOICE" | "ADMISSION";
  feeInvoiceId?: string;
  admissionId?: string;
  utrNumber: string;
  proofFileId?: string | null;
  parentUserId?: string | null;
  req?: Request | null;
}

export async function submitUtrForTransaction(
  input: SubmitUtrInput
): Promise<PaymentTransaction> {
  const parsedUtr = utrSchema.safeParse(input.utrNumber);
  if (!parsedUtr.success) {
    throw new PaymentError(
      400,
      parsedUtr.error.issues[0]?.message ?? "Invalid UTR number"
    );
  }
  const normalizedUtr = parsedUtr.data;

  let updatedTx: PaymentTransaction;
  try {
    updatedTx = await convexMutation(
      convexInternal.dataAdmissionsPayments.submitUtrAtomic,
      {
        transactionId: input.transactionId,
        targetType: input.targetType,
        feeInvoiceId: input.feeInvoiceId,
        admissionId: input.admissionId,
        utrNumber: normalizedUtr,
        proofFileId: input.proofFileId ?? undefined,
        parentUserId: input.parentUserId ?? undefined,
        idempotencyKey: crypto.randomUUID(),
      }
    );
  } catch (err) {
    rethrowAsPaymentError(err);
  }

  await recordAuditLog({
    actorUserId: input.parentUserId ?? null,
    actorRole: input.parentUserId ? ROLES.PARENT_STUDENT : null,
    action: AUDIT_ACTIONS.PAYMENT_UTR_SUBMITTED,
    targetEntity: "PaymentTransaction",
    targetId: updatedTx.id,
    details: {
      targetType: updatedTx.targetType,
      utrNumber: normalizedUtr,
      amountInr: updatedTx.amountInr,
      admissionId: updatedTx.admissionId,
      feeInvoiceId: updatedTx.feeInvoiceId,
    },
    req: input.req ?? null,
  });

  return updatedTx;
}

export interface SettlePaymentInput {
  transactionId: string;
  method?: PaymentMethod;
  gatewayPaymentId?: string | null;
  rawWebhookJson?: string | null;
  verifiedByUserId?: string | null;
  req?: Request | null;
}

export interface SettlePaymentResult {
  alreadySettled: boolean;
  schoolId?: string | null;
  studentId?: string | null;
  tempPassword?: string | null;
  transaction: PaymentTransaction;
}

export async function settlePaymentTransaction(
  input: SettlePaymentInput
): Promise<SettlePaymentResult> {
  const env = getEnv();
  const candidateTempPassword = generateTempPassword(12);
  const candidatePasswordHash = await hashPassword(candidateTempPassword);

  let outcome;
  try {
    outcome = await convexMutation(
      convexInternal.dataAdmissionsPayments.settleTransactionAtomic,
      {
        transactionId: input.transactionId,
        method: input.method,
        gatewayPaymentId: input.gatewayPaymentId ?? undefined,
        rawWebhookJson: input.rawWebhookJson ?? undefined,
        verifiedByUserId: input.verifiedByUserId ?? undefined,
        candidatePasswordHash,
        defaultSchoolName: env.SCHOOL_NAME,
      }
    );
  } catch (err) {
    rethrowAsPaymentError(err);
  }

  const exposedTempPassword = outcome.createdParentAccount
    ? candidateTempPassword
    : null;

  if (!outcome.alreadySettled && outcome.notification) {
    const actorRole = input.verifiedByUserId ? ROLES.ADMIN : null;
    const settlementAction = input.verifiedByUserId
      ? AUDIT_ACTIONS.PAYMENT_VERIFIED
      : AUDIT_ACTIONS.WEBHOOK_SETTLED;

    if (outcome.notification.admission) {
      const adm = outcome.notification.admission;
      try {
        await sendAdmissionConfirmed({
          parentWhatsapp: adm.parentWhatsapp,
          parentName: adm.parentName,
          studentName: adm.studentName,
          schoolId: adm.schoolId,
          classDisplayName: adm.classDisplayName,
          portalUrl: `${env.APP_URL}/login`,
          tempPassword: exposedTempPassword,
          schoolName: outcome.notification.schoolName,
          admissionId: adm.id,
        });
      } catch {
        // Non-fatal
      }

      await recordAuditLog({
        actorUserId: input.verifiedByUserId ?? null,
        actorRole,
        action: AUDIT_ACTIONS.SCHOOL_ID_ISSUED,
        targetEntity: "Student",
        targetId: adm.studentId,
        details: {
          schoolId: adm.schoolId,
          admissionId: adm.id,
        },
        req: input.req ?? null,
      });

      await recordAuditLog({
        actorUserId: input.verifiedByUserId ?? null,
        actorRole,
        action: settlementAction,
        targetEntity: "PaymentTransaction",
        targetId: outcome.transaction.id,
        details: {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          amountInr: outcome.transaction.amountInr,
          method: outcome.transaction.method,
          schoolId: adm.schoolId,
          admissionId: adm.id,
        },
        req: input.req ?? null,
      });
    } else if (outcome.notification.feeInvoice) {
      const inv = outcome.notification.feeInvoice;
      try {
        await sendFeeReceiptConfirmed({
          parentWhatsapp: inv.parentWhatsapp,
          parentName: inv.parentName,
          studentName: inv.studentName,
          schoolId: inv.schoolId,
          invoiceRef: inv.invoiceRef,
          amountInr: inv.amountInr,
          billingMonth: inv.billingMonth,
          schoolName: outcome.notification.schoolName,
          feeInvoiceId: inv.id,
        });
      } catch {
        // Non-fatal
      }

      await recordAuditLog({
        actorUserId: input.verifiedByUserId ?? null,
        actorRole,
        action: settlementAction,
        targetEntity: "PaymentTransaction",
        targetId: outcome.transaction.id,
        details: {
          targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
          feeInvoiceId: inv.id,
          invoiceRef: inv.invoiceRef,
          amountInr: outcome.transaction.amountInr,
          method: outcome.transaction.method,
        },
        req: input.req ?? null,
      });
    }
  }

  return {
    alreadySettled: outcome.alreadySettled,
    schoolId: outcome.schoolId,
    studentId: outcome.studentId,
    tempPassword: exposedTempPassword,
    transaction: outcome.transaction,
  };
}
