import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  createAdmissionAccessToken,
  setAdmissionAccessCookie,
} from "@/lib/auth";
import {
  ADMISSION_STATUSES,
  AUDIT_ACTIONS,
  GENDERS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
  UPLOAD_PURPOSES,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import { prisma, withSqliteRetry } from "@/lib/prisma";
import {
  admissionLimiter,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { buildUpiPaymentData } from "@/lib/upi";
import {
  e164PhoneSchema,
  emailSchema,
  idParamSchema,
  isoDateSchema,
  nonEmptyStringSchema,
} from "@/lib/validators";

const createAdmissionSchema = z
  .object({
    studentName: nonEmptyStringSchema.max(120),
    dob: isoDateSchema,
    gender: z.enum([GENDERS.MALE, GENDERS.FEMALE, GENDERS.OTHER]),
    classId: idParamSchema,
    parentName: nonEmptyStringSchema.max(120),
    parentWhatsapp: e164PhoneSchema,
    parentEmail: emailSchema,
    address: nonEmptyStringSchema.max(500),
    birthCertFileId: idParamSchema.optional().nullable(),
    photoFileId: idParamSchema.optional().nullable(),
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await admissionLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = createAdmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid admission payload" },
      { status: 400 }
    );
  }

  const data = parsed.data;

  const schoolClass = await prisma.schoolClass.findUnique({
    where: { id: data.classId },
  });
  if (!schoolClass) {
    return NextResponse.json(
      { error: "Selected class was not found" },
      { status: 404 }
    );
  }

  if (data.birthCertFileId) {
    const birthCert = await prisma.uploadedFile.findUnique({
      where: { id: data.birthCertFileId },
    });
    if (
      !birthCert ||
      birthCert.purpose !== UPLOAD_PURPOSES.ADMISSION_DOC ||
      birthCert.ownerStudentId !== null ||
      birthCert.uploadedByUserId !== null
    ) {
      return NextResponse.json(
        { error: "Invalid birthCertFileId" },
        { status: 400 }
      );
    }

    const existingBirthCertRef = await prisma.admissionApplication.findFirst({
      where: {
        OR: [
          { birthCertFileId: data.birthCertFileId },
          { photoFileId: data.birthCertFileId },
        ],
      },
      select: { id: true },
    });
    if (existingBirthCertRef) {
      return NextResponse.json(
        { error: "birthCertFileId is already linked to another admission application" },
        { status: 409 }
      );
    }
  }

  if (data.photoFileId) {
    const photo = await prisma.uploadedFile.findUnique({
      where: { id: data.photoFileId },
    });
    if (
      !photo ||
      photo.purpose !== UPLOAD_PURPOSES.ADMISSION_PHOTO ||
      photo.ownerStudentId !== null ||
      photo.uploadedByUserId !== null
    ) {
      return NextResponse.json(
        { error: "Invalid photoFileId" },
        { status: 400 }
      );
    }

    const existingPhotoRef = await prisma.admissionApplication.findFirst({
      where: {
        OR: [
          { birthCertFileId: data.photoFileId },
          { photoFileId: data.photoFileId },
        ],
      },
      select: { id: true },
    });
    if (existingPhotoRef) {
      return NextResponse.json(
        { error: "photoFileId is already linked to another admission application" },
        { status: 409 }
      );
    }
  }

  const year = new Date().getFullYear();
  const applicationNumber = `APP-${year}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
  const feeAmountInr = schoolClass.admissionFeeInr;

  const { application, transaction } = await withSqliteRetry(() =>
    prisma.$transaction(async (tx) => {
      const app = await tx.admissionApplication.create({
        data: {
          applicationNumber,
          studentName: data.studentName,
          dob: data.dob,
          gender: data.gender,
          classId: schoolClass.id,
          parentName: data.parentName,
          parentWhatsapp: data.parentWhatsapp,
          parentEmail: data.parentEmail,
          address: data.address,
          birthCertFileId: data.birthCertFileId ?? null,
          photoFileId: data.photoFileId ?? null,
          feeAmountInr,
          status: ADMISSION_STATUSES.PENDING_PAYMENT,
          schoolId: null,
          studentId: null,
        },
        include: {
          schoolClass: {
            select: { id: true, displayName: true, academicYear: true },
          },
        },
      });

      const paymentTx = await tx.paymentTransaction.create({
        data: {
          targetType: PAYMENT_TARGET_TYPES.ADMISSION,
          admissionId: app.id,
          amountInr: feeAmountInr,
          method: PAYMENT_METHODS.UPI_UTR,
          status: PAYMENT_STATUSES.INITIATED,
          idempotencyKey: crypto.randomUUID(),
        },
      });

      return { application: app, transaction: paymentTx };
    })
  );

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const upi = await buildUpiPaymentData({
    upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
    payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
    amountInr: feeAmountInr,
    reference: application.applicationNumber,
  });

  await recordAuditLog({
    action: AUDIT_ACTIONS.ADMISSION_SUBMITTED,
    targetEntity: "AdmissionApplication",
    targetId: application.id,
    details: {
      applicationNumber: application.applicationNumber,
      classId: schoolClass.id,
      feeAmountInr,
    },
    req,
  });

  const admissionAccessToken = await createAdmissionAccessToken(application.id);

  const res = NextResponse.json(
    {
      application: {
        id: application.id,
        applicationNumber: application.applicationNumber,
        studentName: application.studentName,
        classId: application.classId,
        classDisplayName: application.schoolClass.displayName,
        feeAmountInr: application.feeAmountInr,
        status: application.status,
        schoolId: application.schoolId,
        createdAt: application.createdAt,
      },
      transaction: {
        id: transaction.id,
        targetType: transaction.targetType,
        amountInr: transaction.amountInr,
        method: transaction.method,
        status: transaction.status,
      },
      upi: {
        upiUri: upi.upiUri,
        upiDeepLink: upi.upiDeepLink,
        qrDataUrl: upi.qrDataUrl,
        qrImageDataUrl: upi.qrImageDataUrl,
        upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
        payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
      },
    },
    { status: 201 }
  );
  setAdmissionAccessCookie(res, admissionAccessToken);
  return res;
}
