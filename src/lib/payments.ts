import crypto from "node:crypto";
import { PaymentTransaction } from "@prisma/client";
import { recordAuditLog } from "@/lib/audit";
import { generateTempPassword, hashPassword } from "@/lib/auth";
import {
  ADMISSION_STATUSES,
  AUDIT_ACTIONS,
  INVOICE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  PaymentMethod,
  ROLES,
  STUDENT_STATUSES,
  UPLOAD_PURPOSES,
} from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import { UpiPaymentData, buildUpiPaymentData } from "@/lib/upi";
import { utrSchema } from "@/lib/validators";
import {
  sendAdmissionConfirmed,
  sendFeeReceiptConfirmed,
} from "@/lib/whatsapp";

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

async function getSchoolPaymentConfig(): Promise<{
  schoolName: string;
  schoolCode: string;
  upiId: string;
  payeeName: string;
}> {
  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });
  return {
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    schoolCode: settings?.schoolCode ?? "SCH",
    upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
    payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
  };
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
  const method = input.method ?? PAYMENT_METHODS.UPI_UTR;

  const invoice = await prisma.feeInvoice.findUnique({
    where: { id: input.feeInvoiceId },
    include: {
      student: true,
    },
  });

  if (!invoice) {
    throw new PaymentError(404, "Fee invoice not found");
  }
  if (invoice.student.parentUserId !== input.parentUserId) {
    throw new PaymentError(403, "Forbidden: invoice access denied");
  }
  if (invoice.status === INVOICE_STATUSES.PAID) {
    throw new PaymentError(409, "Fee invoice is already paid");
  }

  const transaction = await withSqliteRetry(async () => {
    const existing = await prisma.paymentTransaction.findFirst({
      where: {
        targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
        feeInvoiceId: invoice.id,
        status: PAYMENT_STATUSES.INITIATED,
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      if (
        existing.amountInr !== invoice.totalAmountInr ||
        existing.method !== method
      ) {
        return prisma.paymentTransaction.update({
          where: { id: existing.id },
          data: {
            amountInr: invoice.totalAmountInr,
            method,
          },
        });
      }
      return existing;
    }

    return prisma.paymentTransaction.create({
      data: {
        targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
        feeInvoiceId: invoice.id,
        amountInr: invoice.totalAmountInr,
        method,
        status: PAYMENT_STATUSES.INITIATED,
        idempotencyKey: crypto.randomUUID(),
      },
    });
  });

  const cfg = await getSchoolPaymentConfig();
  const upi = await buildUpiPaymentData({
    upiId: cfg.upiId,
    payeeName: cfg.payeeName,
    amountInr: invoice.totalAmountInr,
    reference: invoice.invoiceRef,
  });

  return { transaction, upi };
}

export interface CreateAdmissionPaymentTransactionInput {
  admissionId: string;
  method?: PaymentMethod;
}

export async function createAdmissionPaymentTransaction(
  input: CreateAdmissionPaymentTransactionInput
): Promise<PaymentTransaction> {
  const method = input.method ?? PAYMENT_METHODS.UPI_UTR;

  return withSqliteRetry(() =>
    prisma.$transaction(async (txClient) => {
      const admission = await txClient.admissionApplication.findUnique({
        where: { id: input.admissionId },
        select: { id: true, status: true, feeAmountInr: true },
      });

      if (!admission) {
        throw new PaymentError(404, "Admission application not found");
      }
      if (admission.status === ADMISSION_STATUSES.CONFIRMED) {
        throw new PaymentError(409, "Admission is already confirmed");
      }
      if (admission.status === ADMISSION_STATUSES.UNDER_REVIEW) {
        throw new PaymentError(
          409,
          "A UTR has already been submitted and is under review"
        );
      }
      if (admission.status === ADMISSION_STATUSES.REJECTED) {
        throw new PaymentError(
          409,
          "Admission application has already been rejected"
        );
      }
      if (admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
        throw new PaymentError(
          409,
          "Admission application is not awaiting payment"
        );
      }

      return txClient.paymentTransaction.create({
        data: {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          admissionId: admission.id,
          amountInr: admission.feeAmountInr,
          method,
          status: PAYMENT_STATUSES.INITIATED,
          idempotencyKey: crypto.randomUUID(),
        },
      });
    })
  );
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

  // Enforce global uniqueness of UTR before mutation
  const duplicateUtr = await prisma.paymentTransaction.findUnique({
    where: { utrNumber: normalizedUtr },
  });
  if (duplicateUtr) {
    throw new PaymentError(409, "This UTR number has already been submitted");
  }

  let resolvedTxId = input.transactionId;
  let needsFreshAdmissionTx = false;
  let targetAdmission: {
    id: string;
    status: string;
    feeAmountInr: number;
  } | null = null;

  if (!resolvedTxId) {
    if (
      input.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE &&
      input.feeInvoiceId
    ) {
      if (!input.parentUserId) {
        throw new PaymentError(401, "Authentication required for fee payment");
      }

      const initiated = await initiateFeeInvoicePayment({
        feeInvoiceId: input.feeInvoiceId,
        parentUserId: input.parentUserId,
        method: PAYMENT_METHODS.UPI_UTR,
      });
      resolvedTxId = initiated.transaction.id;
    } else if (
      input.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
      input.admissionId
    ) {
      const admission = await prisma.admissionApplication.findUnique({
        where: { id: input.admissionId },
        select: { id: true, status: true, feeAmountInr: true },
      });
      if (!admission) {
        throw new PaymentError(404, "Admission application not found");
      }
      if (admission.status === ADMISSION_STATUSES.CONFIRMED) {
        throw new PaymentError(409, "Admission is already confirmed");
      }
      if (admission.status === ADMISSION_STATUSES.UNDER_REVIEW) {
        throw new PaymentError(
          409,
          "A UTR has already been submitted and is under review"
        );
      }
      if (admission.status === ADMISSION_STATUSES.REJECTED) {
        throw new PaymentError(
          409,
          "Admission application has already been rejected"
        );
      }
      if (admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
        throw new PaymentError(
          409,
          "Admission application is not awaiting payment"
        );
      }
      needsFreshAdmissionTx = true;
      targetAdmission = admission;
    } else {
      throw new PaymentError(
        400,
        "Either transactionId, feeInvoiceId, or admissionId is required"
      );
    }
  }

  const txRecord = resolvedTxId
    ? await prisma.paymentTransaction.findUnique({
        where: { id: resolvedTxId },
        include: {
          admission: {
            select: { id: true, status: true, feeAmountInr: true },
          },
          feeInvoice: {
            select: {
              id: true,
              status: true,
              studentId: true,
              student: { select: { parentUserId: true } },
            },
          },
        },
      })
    : null;

  if (resolvedTxId && !txRecord) {
    throw new PaymentError(404, "Payment transaction not found");
  }

  if (txRecord) {
    if (txRecord.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
      if (!txRecord.feeInvoice) {
        throw new PaymentError(404, "Fee invoice not found");
      }
      if (
        input.parentUserId &&
        txRecord.feeInvoice.student.parentUserId !== input.parentUserId
      ) {
        throw new PaymentError(403, "Forbidden: invoice access denied");
      }
      if (txRecord.feeInvoice.status === INVOICE_STATUSES.PAID) {
        throw new PaymentError(409, "Fee invoice is already paid");
      }
      if (txRecord.status === PAYMENT_STATUSES.PAID) {
        throw new PaymentError(409, "Payment transaction is already paid");
      }
      if (txRecord.status === PAYMENT_STATUSES.UNDER_REVIEW) {
        throw new PaymentError(
          409,
          "A UTR has already been submitted and is under review"
        );
      }
      if (txRecord.status !== PAYMENT_STATUSES.INITIATED) {
        throw new PaymentError(
          409,
          "Payment transaction cannot accept UTR in its current state"
        );
      }
    } else if (txRecord.targetType === PAYMENT_TARGET_TYPES.ADMISSION) {
      if (!txRecord.admission) {
        throw new PaymentError(404, "Admission application not found");
      }
      if (txRecord.admission.status === ADMISSION_STATUSES.CONFIRMED) {
        throw new PaymentError(409, "Admission is already confirmed");
      }
      if (txRecord.admission.status === ADMISSION_STATUSES.UNDER_REVIEW) {
        throw new PaymentError(
          409,
          "A UTR has already been submitted and is under review"
        );
      }
      if (txRecord.admission.status === ADMISSION_STATUSES.REJECTED) {
        throw new PaymentError(
          409,
          "Admission application has already been rejected"
        );
      }
      if (txRecord.admission.status !== ADMISSION_STATUSES.PENDING_PAYMENT) {
        throw new PaymentError(
          409,
          "Admission application is not awaiting payment"
        );
      }
      if (txRecord.status === PAYMENT_STATUSES.PAID) {
        throw new PaymentError(409, "Payment transaction is already paid");
      }
      if (txRecord.status === PAYMENT_STATUSES.UNDER_REVIEW) {
        throw new PaymentError(
          409,
          "A UTR has already been submitted and is under review"
        );
      }
      if (
        txRecord.status === PAYMENT_STATUSES.REJECTED ||
        txRecord.status === PAYMENT_STATUSES.FAILED
      ) {
        needsFreshAdmissionTx = true;
        targetAdmission = txRecord.admission;
      } else if (txRecord.status !== PAYMENT_STATUSES.INITIATED) {
        throw new PaymentError(
          409,
          "Payment transaction cannot accept UTR in its current state"
        );
      }
    } else {
      throw new PaymentError(400, "Unsupported payment targetType");
    }
  }

  const effectiveTargetType =
    txRecord?.targetType ?? PAYMENT_TARGET_TYPES.ADMISSION;

  if (input.proofFileId) {
    const file = await prisma.uploadedFile.findUnique({
      where: { id: input.proofFileId },
    });
    if (!file) {
      throw new PaymentError(400, "Invalid proofFileId");
    }

    if (effectiveTargetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
      if (file.purpose !== UPLOAD_PURPOSES.PAYMENT_PROOF) {
        throw new PaymentError(400, "Invalid proofFileId");
      }
      const targetStudentId = txRecord?.feeInvoice?.studentId;
      if (
        !input.parentUserId ||
        file.uploadedByUserId !== input.parentUserId ||
        (file.ownerStudentId && file.ownerStudentId !== targetStudentId)
      ) {
        throw new PaymentError(403, "Forbidden: proof file access denied");
      }
    } else if (effectiveTargetType === PAYMENT_TARGET_TYPES.ADMISSION) {
      if (file.purpose === UPLOAD_PURPOSES.MODULE_PDF) {
        throw new PaymentError(400, "Invalid proofFileId");
      }
      if (file.ownerStudentId !== null || file.uploadedByUserId !== null) {
        throw new PaymentError(403, "Forbidden: proof file access denied");
      }
    }
  }

  const updatedTx = await withSqliteRetry(() =>
    prisma.$transaction(async (txClient) => {
      if (needsFreshAdmissionTx && targetAdmission) {
        const admUpdated = await txClient.admissionApplication.updateMany({
          where: {
            id: targetAdmission.id,
            status: ADMISSION_STATUSES.PENDING_PAYMENT,
          },
          data: { status: ADMISSION_STATUSES.UNDER_REVIEW },
        });
        if (admUpdated.count === 0) {
          throw new PaymentError(
            409,
            "Admission application is not awaiting payment"
          );
        }

        const freshAdmission =
          await txClient.admissionApplication.findUniqueOrThrow({
            where: { id: targetAdmission.id },
            select: { id: true, feeAmountInr: true },
          });

        const freshTx = await txClient.paymentTransaction.create({
          data: {
            targetType: PAYMENT_TARGET_TYPES.ADMISSION,
            admissionId: freshAdmission.id,
            amountInr: freshAdmission.feeAmountInr,
            method: PAYMENT_METHODS.UPI_UTR,
            status: PAYMENT_STATUSES.INITIATED,
            idempotencyKey: crypto.randomUUID(),
          },
        });

        await txClient.paymentTransaction.updateMany({
          where: {
            id: freshTx.id,
            status: PAYMENT_STATUSES.INITIATED,
          },
          data: {
            status: PAYMENT_STATUSES.UNDER_REVIEW,
            method: PAYMENT_METHODS.UPI_UTR,
            utrNumber: normalizedUtr,
            proofFileId: input.proofFileId ?? null,
          },
        });

        return txClient.paymentTransaction.findUniqueOrThrow({
          where: { id: freshTx.id },
        });
      }

      if (!txRecord) {
        throw new PaymentError(404, "Payment transaction not found");
      }

      const txCount = await txClient.paymentTransaction.updateMany({
        where: {
          id: txRecord.id,
          status: PAYMENT_STATUSES.INITIATED,
        },
        data: {
          status: PAYMENT_STATUSES.UNDER_REVIEW,
          method: PAYMENT_METHODS.UPI_UTR,
          utrNumber: normalizedUtr,
          proofFileId: input.proofFileId ?? txRecord.proofFileId,
        },
      });

      if (txCount.count === 0) {
        throw new PaymentError(
          409,
          "Payment transaction state changed concurrently"
        );
      }

      if (
        txRecord.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
        txRecord.admissionId
      ) {
        const admUpdated = await txClient.admissionApplication.updateMany({
          where: {
            id: txRecord.admissionId,
            status: ADMISSION_STATUSES.PENDING_PAYMENT,
          },
          data: { status: ADMISSION_STATUSES.UNDER_REVIEW },
        });
        if (admUpdated.count === 0) {
          throw new PaymentError(
            409,
            "Admission application is not awaiting payment"
          );
        }
      } else if (
        txRecord.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE &&
        txRecord.feeInvoiceId
      ) {
        await txClient.feeInvoice.updateMany({
          where: {
            id: txRecord.feeInvoiceId,
            status: { in: [INVOICE_STATUSES.PENDING, INVOICE_STATUSES.OVERDUE] },
          },
          data: { status: INVOICE_STATUSES.UNDER_REVIEW },
        });
        if (input.proofFileId && txRecord.feeInvoice?.studentId) {
          const fileUpdated = await txClient.uploadedFile.updateMany({
            where: {
              id: input.proofFileId,
              OR: [
                { ownerStudentId: null },
                { ownerStudentId: txRecord.feeInvoice.studentId },
              ],
            },
            data: { ownerStudentId: txRecord.feeInvoice.studentId },
          });
          if (fileUpdated.count === 0) {
            throw new PaymentError(403, "Forbidden: proof file access denied");
          }
        }
      }

      const fresh = await txClient.paymentTransaction.findUniqueOrThrow({
        where: { id: txRecord.id },
      });
      return fresh;
    })
  );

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

interface SettlementNotificationContext {
  targetType: string;
  schoolName: string;
  admission?: {
    id: string;
    parentWhatsapp: string;
    parentName: string;
    studentName: string;
    classDisplayName: string;
    schoolId: string;
    studentId: string;
    tempPassword: string | null;
  };
  feeInvoice?: {
    id: string;
    invoiceRef: string;
    amountInr: number;
    billingMonth: string;
    parentWhatsapp: string;
    parentName: string;
    studentName: string;
    schoolId: string;
  };
}

export async function settlePaymentTransaction(
  input: SettlePaymentInput
): Promise<SettlePaymentResult> {
  const env = getEnv();

  const txOutcome = await withSqliteRetry(() =>
    prisma.$transaction(async (txClient) => {
      const existingTx = await txClient.paymentTransaction.findUnique({
        where: { id: input.transactionId },
      });

      if (!existingTx) {
        throw new PaymentError(404, "Payment transaction not found");
      }

      if (existingTx.status === PAYMENT_STATUSES.PAID) {
        let existingAdmission: {
          schoolId: string | null;
          studentId: string | null;
        } | null = null;
        if (
          existingTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
          existingTx.admissionId
        ) {
          existingAdmission = await txClient.admissionApplication.findUnique({
            where: { id: existingTx.admissionId },
            select: { schoolId: true, studentId: true },
          });
        }
        return {
          alreadySettled: true,
          schoolId: existingAdmission?.schoolId ?? null,
          studentId: existingAdmission?.studentId ?? null,
          tempPassword: null,
          transaction: existingTx,
          notification: null as SettlementNotificationContext | null,
        };
      }

      if (input.gatewayPaymentId) {
        const duplicateGatewayTx = await txClient.paymentTransaction.findFirst({
          where: {
            gatewayPaymentId: input.gatewayPaymentId,
            id: { not: input.transactionId },
            status: PAYMENT_STATUSES.PAID,
          },
          select: { id: true },
        });
        if (duplicateGatewayTx) {
          throw new PaymentError(
            409,
            "Gateway payment ID has already been redeemed for another transaction"
          );
        }
      }

      const now = new Date();
      const updatedCount = await txClient.paymentTransaction.updateMany({
        where: {
          id: input.transactionId,
          status: {
            in: [PAYMENT_STATUSES.INITIATED, PAYMENT_STATUSES.UNDER_REVIEW],
          },
        },
        data: {
          status: PAYMENT_STATUSES.PAID,
          method: input.method ?? existingTx.method,
          gatewayPaymentId:
            input.gatewayPaymentId ?? existingTx.gatewayPaymentId,
          rawWebhookJson: input.rawWebhookJson ?? existingTx.rawWebhookJson,
          verifiedByUserId:
            input.verifiedByUserId ?? existingTx.verifiedByUserId,
          verifiedAt: now,
        },
      });

      if (updatedCount.count === 0) {
        const reRead = await txClient.paymentTransaction.findUnique({
          where: { id: input.transactionId },
        });
        if (reRead?.status === PAYMENT_STATUSES.PAID) {
          let existingAdmission: {
            schoolId: string | null;
            studentId: string | null;
          } | null = null;
          if (
            reRead.targetType === PAYMENT_TARGET_TYPES.ADMISSION &&
            reRead.admissionId
          ) {
            existingAdmission = await txClient.admissionApplication.findUnique({
              where: { id: reRead.admissionId },
              select: { schoolId: true, studentId: true },
            });
          }
          return {
            alreadySettled: true,
            schoolId: existingAdmission?.schoolId ?? null,
            studentId: existingAdmission?.studentId ?? null,
            tempPassword: null,
            transaction: reRead,
            notification: null as SettlementNotificationContext | null,
          };
        }
        throw new PaymentError(
          409,
          "Transaction cannot be settled from its current state"
        );
      }

      const settledTx = await txClient.paymentTransaction.findUniqueOrThrow({
        where: { id: input.transactionId },
      });

      const settings = await txClient.schoolSettings.findUnique({
        where: { id: "default" },
      });
      const schoolName = settings?.schoolName ?? env.SCHOOL_NAME;
      const schoolCode = settings?.schoolCode ?? "SCH";

      if (settledTx.targetType === PAYMENT_TARGET_TYPES.ADMISSION) {
        if (!settledTx.admissionId) {
          throw new PaymentError(400, "Transaction missing admissionId");
        }

        const admission = await txClient.admissionApplication.findUnique({
          where: { id: settledTx.admissionId },
          include: { schoolClass: true },
        });

        if (!admission) {
          throw new PaymentError(404, "Admission application not found");
        }

        if (admission.status === ADMISSION_STATUSES.CONFIRMED) {
          throw new PaymentError(
            409,
            "Admission application has already been confirmed"
          );
        }

        if (admission.status === ADMISSION_STATUSES.REJECTED) {
          throw new PaymentError(
            409,
            "Admission application has already been rejected"
          );
        }

        const normalizedEmail = admission.parentEmail.toLowerCase().trim();
        const existingUser = await txClient.user.findUnique({
          where: { email: normalizedEmail },
        });

        if (existingUser && existingUser.role !== ROLES.PARENT_STUDENT) {
          throw new PaymentError(
            409,
            "Parent email belongs to a staff account",
            "PARENT_EMAIL_CONFLICTS_WITH_STAFF_ACCOUNT"
          );
        }

        const admUpdated = await txClient.admissionApplication.updateMany({
          where: {
            id: admission.id,
            status: {
              in: [
                ADMISSION_STATUSES.PENDING_PAYMENT,
                ADMISSION_STATUSES.UNDER_REVIEW,
              ],
            },
          },
          data: { status: ADMISSION_STATUSES.CONFIRMED },
        });

        if (admUpdated.count === 0) {
          const reReadAdm = await txClient.admissionApplication.findUnique({
            where: { id: admission.id },
          });
          if (reReadAdm?.status === ADMISSION_STATUSES.CONFIRMED) {
            return {
              alreadySettled: true,
              schoolId: reReadAdm.schoolId,
              studentId: reReadAdm.studentId,
              tempPassword: null,
              transaction: settledTx,
              notification: null as SettlementNotificationContext | null,
            };
          }
          throw new PaymentError(
            409,
            "Admission application cannot be confirmed"
          );
        }

        const year = now.getFullYear();
        const seq = await txClient.schoolIdSequence.upsert({
          where: { year },
          update: { lastSeq: { increment: 1 } },
          create: { year, lastSeq: 1 },
        });
        const schoolId = `${schoolCode}-${year}-${String(seq.lastSeq).padStart(
          4,
          "0"
        )}`;

        let parentUserId: string;
        let tempPassword: string | null = null;

        if (!existingUser) {
          tempPassword = generateTempPassword(12);
          const passwordHash = await hashPassword(tempPassword);
          const createdUser = await txClient.user.create({
            data: {
              email: normalizedEmail,
              name: admission.parentName,
              phone: admission.parentWhatsapp,
              passwordHash,
              role: ROLES.PARENT_STUDENT,
              isActive: true,
              mustChangePassword: true,
            },
          });
          parentUserId = createdUser.id;
        } else {
          parentUserId = existingUser.id;
        }

        const student = await txClient.student.create({
          data: {
            schoolId,
            name: admission.studentName,
            dob: admission.dob,
            gender: admission.gender,
            classId: admission.classId,
            parentUserId,
            parentName: admission.parentName,
            parentWhatsapp: admission.parentWhatsapp,
            parentEmail: normalizedEmail,
            address: admission.address,
            photoFileId: admission.photoFileId,
            birthCertFileId: admission.birthCertFileId,
            status: STUDENT_STATUSES.ACTIVE,
            admittedAt: now,
          },
        });

        await txClient.admissionApplication.update({
          where: { id: admission.id },
          data: {
            status: ADMISSION_STATUSES.CONFIRMED,
            schoolId,
            studentId: student.id,
          },
        });

        const fileIdsToBackfill = [
          admission.birthCertFileId,
          admission.photoFileId,
          settledTx.proofFileId,
        ].filter((id): id is string => Boolean(id));

        if (fileIdsToBackfill.length > 0) {
          await txClient.uploadedFile.updateMany({
            where: {
              id: { in: fileIdsToBackfill },
              OR: [
                { ownerStudentId: null },
                { ownerStudentId: student.id },
              ],
            },
            data: { ownerStudentId: student.id },
          });
        }

        return {
          alreadySettled: false,
          schoolId,
          studentId: student.id,
          tempPassword,
          transaction: settledTx,
          notification: {
            targetType: PAYMENT_TARGET_TYPES.ADMISSION,
            schoolName,
            admission: {
              id: admission.id,
              parentWhatsapp: admission.parentWhatsapp,
              parentName: admission.parentName,
              studentName: admission.studentName,
              classDisplayName: admission.schoolClass.displayName,
              schoolId,
              studentId: student.id,
              tempPassword,
            },
          } satisfies SettlementNotificationContext,
        };
      }

      if (settledTx.targetType === PAYMENT_TARGET_TYPES.FEE_INVOICE) {
        if (!settledTx.feeInvoiceId) {
          throw new PaymentError(400, "Transaction missing feeInvoiceId");
        }

        const invoiceUpdate = await txClient.feeInvoice.updateMany({
          where: {
            id: settledTx.feeInvoiceId,
            status: { not: INVOICE_STATUSES.PAID },
          },
          data: {
            status: INVOICE_STATUSES.PAID,
            paidAt: now,
          },
        });

        const invoice = await txClient.feeInvoice.findUnique({
          where: { id: settledTx.feeInvoiceId },
          include: { student: true },
        });

        if (!invoice) {
          throw new PaymentError(404, "Fee invoice not found");
        }

        if (invoiceUpdate.count === 0) {
          throw new PaymentError(409, "Fee invoice has already been paid");
        }

        if (settledTx.proofFileId) {
          await txClient.uploadedFile.updateMany({
            where: {
              id: settledTx.proofFileId,
              OR: [
                { ownerStudentId: null },
                { ownerStudentId: invoice.studentId },
              ],
            },
            data: { ownerStudentId: invoice.studentId },
          });
        }

        return {
          alreadySettled: false,
          schoolId: invoice.student.schoolId,
          studentId: invoice.studentId,
          tempPassword: null,
          transaction: settledTx,
          notification: {
            targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
            schoolName,
            feeInvoice: {
              id: invoice.id,
              invoiceRef: invoice.invoiceRef,
              amountInr: invoice.totalAmountInr,
              billingMonth: invoice.billingMonth,
              parentWhatsapp: invoice.student.parentWhatsapp,
              parentName: invoice.student.parentName,
              studentName: invoice.student.name,
              schoolId: invoice.student.schoolId,
            },
          } satisfies SettlementNotificationContext,
        };
      }

      throw new PaymentError(400, "Unsupported payment targetType");
    })
  );

  if (!txOutcome.alreadySettled && txOutcome.notification) {
    const notification: SettlementNotificationContext = txOutcome.notification;
    const actorRole = input.verifiedByUserId ? ROLES.ADMIN : null;
    const settlementAction = input.verifiedByUserId
      ? AUDIT_ACTIONS.PAYMENT_VERIFIED
      : AUDIT_ACTIONS.WEBHOOK_SETTLED;

    if (notification.admission) {
      const adm = notification.admission;
      try {
        await sendAdmissionConfirmed({
          parentWhatsapp: adm.parentWhatsapp,
          parentName: adm.parentName,
          studentName: adm.studentName,
          schoolId: adm.schoolId,
          classDisplayName: adm.classDisplayName,
          portalUrl: `${env.APP_URL}/login`,
          tempPassword: adm.tempPassword,
          schoolName: notification.schoolName,
          admissionId: adm.id,
        });
      } catch {
        // Non-fatal: WhatsApp failure must not roll back settled admission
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
        targetId: txOutcome.transaction.id,
        details: {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          amountInr: txOutcome.transaction.amountInr,
          method: txOutcome.transaction.method,
          schoolId: adm.schoolId,
          admissionId: adm.id,
        },
        req: input.req ?? null,
      });
    } else if (notification.feeInvoice) {
      const inv = notification.feeInvoice;
      try {
        await sendFeeReceiptConfirmed({
          parentWhatsapp: inv.parentWhatsapp,
          parentName: inv.parentName,
          studentName: inv.studentName,
          schoolId: inv.schoolId,
          invoiceRef: inv.invoiceRef,
          amountInr: inv.amountInr,
          billingMonth: inv.billingMonth,
          schoolName: notification.schoolName,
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
        targetId: txOutcome.transaction.id,
        details: {
          targetType: PAYMENT_TARGET_TYPES.FEE_INVOICE,
          feeInvoiceId: inv.id,
          invoiceRef: inv.invoiceRef,
          amountInr: txOutcome.transaction.amountInr,
          method: txOutcome.transaction.method,
        },
        req: input.req ?? null,
      });
    }
  }

  return {
    alreadySettled: txOutcome.alreadySettled,
    schoolId: txOutcome.schoolId,
    studentId: txOutcome.studentId,
    tempPassword: txOutcome.tempPassword,
    transaction: txOutcome.transaction,
  };
}
