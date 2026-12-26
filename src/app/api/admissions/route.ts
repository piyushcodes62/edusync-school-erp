import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  createAdmissionAccessToken,
  setAdmissionAccessCookie,
} from "@/lib/auth";
import {
  AUDIT_ACTIONS,
  GENDERS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PAYMENT_TARGET_TYPES,
} from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { getEnv } from "@/lib/env";
import {
  admissionLimiter,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit";
import { verifyTurnstileIfConfigured } from "@/lib/turnstile";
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
    turnstileToken: z.string().max(4096).optional().nullable(),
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
  const botCheck = await verifyTurnstileIfConfigured(
    data.turnstileToken ?? req.headers.get("cf-turnstile-response"),
    getClientIp(req)
  );
  if (!botCheck.ok) {
    return NextResponse.json({ error: botCheck.error }, { status: 403 });
  }

  const year = new Date().getFullYear();
  const applicationNumber = `APP-${year}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

  let created;
  try {
    created = await convexMutation(
      convexInternal.dataAdmissionsPayments.createAdmissionApplicationTx,
      {
        applicationNumber,
        studentName: data.studentName,
        dob: data.dob,
        gender: data.gender,
        classId: data.classId,
        parentName: data.parentName,
        parentWhatsapp: data.parentWhatsapp,
        parentEmail: data.parentEmail,
        address: data.address,
        birthCertFileId: data.birthCertFileId ?? undefined,
        photoFileId: data.photoFileId ?? undefined,
        idempotencyKey: crypto.randomUUID(),
      }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }

  const env = getEnv();
  const upiId = created.settings?.upiId ?? env.SCHOOL_UPI_ID;
  const payeeName = created.settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

  const upi = await buildUpiPaymentData({
    upiId,
    payeeName,
    amountInr: created.admission.feeAmountInr,
    reference: created.admission.applicationNumber,
  });

  await recordAuditLog({
    action: AUDIT_ACTIONS.ADMISSION_SUBMITTED,
    targetEntity: "AdmissionApplication",
    targetId: created.admission.id,
    details: {
      applicationNumber: created.admission.applicationNumber,
      classId: data.classId,
      feeAmountInr: created.admission.feeAmountInr,
    },
    req,
  });

  const admissionAccessToken = await createAdmissionAccessToken(
    created.admission.id
  );

  const res = NextResponse.json(
    {
      application: {
        id: created.admission.id,
        applicationNumber: created.admission.applicationNumber,
        studentName: created.admission.studentName,
        classId: data.classId,
        classDisplayName: created.admission.classDisplayName,
        feeAmountInr: created.admission.feeAmountInr,
        status: created.admission.status,
        schoolId: created.admission.schoolId,
        createdAt: created.admission.createdAt,
      },
      transaction: {
        id: created.transactionId,
        targetType: PAYMENT_TARGET_TYPES.ADMISSION,
        amountInr: created.admission.feeAmountInr,
        method: PAYMENT_METHODS.UPI_UTR,
        status: PAYMENT_STATUSES.INITIATED,
      },
      upi: {
        upiUri: upi.upiUri,
        upiDeepLink: upi.upiDeepLink,
        qrDataUrl: upi.qrDataUrl,
        qrImageDataUrl: upi.qrImageDataUrl,
        upiId,
        payeeName,
      },
    },
    { status: 201 }
  );
  setAdmissionAccessCookie(res, admissionAccessToken);
  return res;
}
