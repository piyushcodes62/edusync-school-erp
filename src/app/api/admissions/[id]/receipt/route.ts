import { NextResponse } from "next/server";
import { requireAuth, verifyReceiptToken } from "@/lib/auth";
import { ADMISSION_STATUSES, PAYMENT_STATUSES, ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateAdmissionReceiptPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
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
  const admissionId = parsedId.data;

  const url = new URL(req.url);
  const tokenParam = url.searchParams.get("token");
  const hasValidToken = tokenParam
    ? await verifyReceiptToken(tokenParam, admissionId)
    : false;

  let authUser: { id: string; role: string } | null = null;
  if (!hasValidToken) {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    authUser = auth.user;
  }

  const admission = await prisma.admissionApplication.findUnique({
    where: { id: admissionId },
    include: {
      schoolClass: {
        select: { displayName: true, academicYear: true },
      },
      transactions: {
        where: { status: PAYMENT_STATUSES.PAID },
        orderBy: { verifiedAt: "desc" },
        take: 1,
      },
    },
  });

  if (!admission) {
    return NextResponse.json(
      { error: "Admission application not found" },
      { status: 404 }
    );
  }

  if (!hasValidToken && authUser) {
    if (authUser.role === ROLES.ADMIN) {
      // allowed
    } else if (authUser.role === ROLES.PARENT_STUDENT) {
      if (!admission.studentId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const student = await prisma.student.findUnique({
        where: { id: admission.studentId },
        select: { parentUserId: true },
      });
      if (!student || student.parentUserId !== authUser.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  if (
    admission.status !== ADMISSION_STATUSES.CONFIRMED ||
    !admission.schoolId
  ) {
    return NextResponse.json(
      { error: "Admission receipt is only available after confirmation" },
      { status: 409 }
    );
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
  });

  const paidTx = admission.transactions[0] ?? null;
  const pdfBytes = await generateAdmissionReceiptPdf(
    {
      id: admission.id,
      applicationNumber: admission.applicationNumber,
      studentName: admission.studentName,
      dob: admission.dob,
      gender: admission.gender,
      parentName: admission.parentName,
      parentWhatsapp: admission.parentWhatsapp,
      parentEmail: admission.parentEmail,
      feeAmountInr: admission.feeAmountInr,
      schoolId: admission.schoolId,
      schoolClass: {
        displayName: admission.schoolClass.displayName,
      },
    },
    paidTx
      ? {
          id: paidTx.id,
          amountInr: paidTx.amountInr,
          method: paidTx.method,
          status: paidTx.status,
          utrNumber: paidTx.utrNumber,
          gatewayPaymentId: paidTx.gatewayPaymentId,
          verifiedAt: paidTx.verifiedAt,
        }
      : null,
    {
      schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
      schoolCode: settings?.schoolCode ?? "SCH",
    }
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="admission-receipt-${admission.schoolId}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
