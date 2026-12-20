import { NextResponse } from "next/server";
import {
  createReceiptToken,
  getSessionUserFromRequest,
  verifyAdmissionAccessCookie,
} from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { buildUpiPaymentData } from "@/lib/upi";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const parsedId = idParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Invalid admission ID" },
      { status: 400 }
    );
  }

  const hasAccessCookie = await verifyAdmissionAccessCookie(req, parsedId.data);
  const sessionUser = hasAccessCookie
    ? null
    : await getSessionUserFromRequest(req);

  if (!hasAccessCookie && !sessionUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const application = await prisma.admissionApplication.findUnique({
    where: { id: parsedId.data },
    include: {
      schoolClass: {
        select: { displayName: true, academicYear: true },
      },
      transactions: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          method: true,
          utrNumber: true,
          rejectionReason: true,
          verifiedAt: true,
        },
      },
    },
  });

  if (!application) {
    return NextResponse.json(
      { error: "Admission application not found" },
      { status: 404 }
    );
  }

  if (!hasAccessCookie && sessionUser) {
    const isAdmin = sessionUser.role === ROLES.ADMIN;
    let isOwningParent = false;
    if (
      !isAdmin &&
      sessionUser.role === ROLES.PARENT_STUDENT &&
      application.studentId
    ) {
      const linkedStudent = await prisma.student.findUnique({
        where: { id: application.studentId },
        select: { parentUserId: true },
      });
      isOwningParent = linkedStudent?.parentUserId === sessionUser.id;
    }
    if (!isAdmin && !isOwningParent) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const upi = await buildUpiPaymentData({
    upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
    payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
    amountInr: application.feeAmountInr,
    reference: application.applicationNumber,
  });

  const latestTx = application.transactions[0] ?? null;
  const receiptToken =
    application.status === ADMISSION_STATUSES.CONFIRMED
      ? await createReceiptToken(application.id)
      : null;

  return NextResponse.json({
    id: application.id,
    applicationNumber: application.applicationNumber,
    studentName: application.studentName,
    classId: application.classId,
    classDisplayName: application.schoolClass.displayName,
    feeAmountInr: application.feeAmountInr,
    status: application.status,
    schoolId: application.schoolId,
    rejectionReason: application.rejectionReason,
    latestTransactionId: latestTx?.id ?? null,
    latestTransactionStatus: latestTx?.status ?? null,
    latestTransactionMethod: latestTx?.method ?? null,
    upi: {
      upiUri: upi.upiUri,
      upiDeepLink: upi.upiDeepLink,
      qrDataUrl: upi.qrDataUrl,
      qrImageDataUrl: upi.qrImageDataUrl,
      upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
      payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
    },
    receiptToken,
  });
}
