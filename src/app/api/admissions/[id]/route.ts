import { NextResponse } from "next/server";
import {
  createReceiptToken,
  getSessionUserFromRequest,
  verifyAdmissionAccessCookie,
} from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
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

  const statusData = await convexQuery(
    convexInternal.dataAdmissionsPayments.getAdmissionStatusData,
    { admissionId: parsedId.data }
  );

  if (!statusData) {
    return NextResponse.json(
      { error: "Admission application not found" },
      { status: 404 }
    );
  }

  const { admission: application, linkedParentUserId, latestTransaction, settings } =
    statusData;

  if (!hasAccessCookie && sessionUser) {
    const isAdmin = sessionUser.role === ROLES.ADMIN;
    const isOwningParent =
      !isAdmin &&
      sessionUser.role === ROLES.PARENT_STUDENT &&
      Boolean(linkedParentUserId && linkedParentUserId === sessionUser.id);
    if (!isAdmin && !isOwningParent) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const env = getEnv();
  const upiId = settings?.upiId ?? env.SCHOOL_UPI_ID;
  const payeeName = settings?.payeeName ?? env.SCHOOL_PAYEE_NAME;

  const upi = await buildUpiPaymentData({
    upiId,
    payeeName,
    amountInr: application.feeAmountInr,
    reference: application.applicationNumber,
  });

  const receiptToken =
    application.status === ADMISSION_STATUSES.CONFIRMED
      ? await createReceiptToken(application.id)
      : null;

  return NextResponse.json({
    id: application.id,
    applicationNumber: application.applicationNumber,
    studentName: application.studentName,
    classId: application.classId,
    classDisplayName: application.schoolClass?.displayName ?? "",
    feeAmountInr: application.feeAmountInr,
    status: application.status,
    schoolId: application.schoolId,
    rejectionReason: application.rejectionReason,
    latestTransactionId: latestTransaction?.id ?? null,
    latestTransactionStatus: latestTransaction?.status ?? null,
    latestTransactionMethod: latestTransaction?.method ?? null,
    upi: {
      upiUri: upi.upiUri,
      upiDeepLink: upi.upiDeepLink,
      qrDataUrl: upi.qrDataUrl,
      qrImageDataUrl: upi.qrImageDataUrl,
      upiId,
      payeeName,
    },
    receiptToken,
  });
}
