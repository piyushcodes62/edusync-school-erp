import { NextResponse } from "next/server";
import { requireAuth, verifyReceiptToken } from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { getClientIp, pdfLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const pdfLimit = await pdfLimiter.check(`pdf-adm-id:${getClientIp(req)}`);
  if (!pdfLimit.allowed) return rateLimitResponse(pdfLimit);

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

  const data = await convexQuery(
    convexInternal.dataAdmissionsPayments.getAdmissionReceiptAndIdData,
    { admissionId }
  );

  if (!data) {
    return NextResponse.json(
      { error: "Admission application not found" },
      { status: 404 }
    );
  }

  const { admission, linkedParentUserId, studentAdmittedAt, settings } = data;

  if (
    admission.status !== ADMISSION_STATUSES.CONFIRMED ||
    !admission.studentId ||
    !admission.schoolId
  ) {
    if (!hasValidToken && authUser && authUser.role !== ROLES.ADMIN) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.json(
      { error: "Student ID card is only available after confirmation" },
      { status: 409 }
    );
  }

  if (!hasValidToken && authUser) {
    if (authUser.role === ROLES.ADMIN) {
      // allowed
    } else if (authUser.role === ROLES.PARENT_STUDENT) {
      if (!linkedParentUserId || linkedParentUserId !== authUser.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    } else {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const env = getEnv();
  const pdfBytes = await generateStudentIdCardPdf(
    {
      schoolId: admission.schoolId,
      name: admission.studentName,
      dob: admission.dob,
      gender: admission.gender,
      parentName: admission.parentName,
      parentWhatsapp: admission.parentWhatsapp,
      address: admission.address,
      admittedAt: studentAdmittedAt ?? admission.updatedAt,
    },
    {
      displayName: admission.classDisplayName,
      academicYear: admission.academicYear,
    },
    {
      schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
      schoolCode: settings?.schoolCode ?? "SCH",
    }
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="id-card-${admission.schoolId}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
