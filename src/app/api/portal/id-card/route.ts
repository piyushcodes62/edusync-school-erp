import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { pdfLimiter, rateLimitResponse } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  const pdfLimit = await pdfLimiter.check(`pdf-portal-id:${auth.user.id}`);
  if (!pdfLimit.allowed) return rateLimitResponse(pdfLimit);

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const data = await convexQuery(
      convexInternal.dataPortal.getPortalIdCardData,
      {
        userId: auth.user.id,
        studentId,
      }
    );

    const pdfBytes = await generateStudentIdCardPdf(
      {
        schoolId: data.student.schoolId,
        name: data.student.name,
        dob: data.student.dob,
        gender: data.student.gender,
        parentName: data.student.parentName,
        parentWhatsapp: data.student.parentWhatsapp,
        admittedAt: data.student.admittedAt,
      },
      {
        displayName: data.student.classDisplayName,
        academicYear: data.student.academicYear,
      },
      {
        schoolName: data.settings?.schoolName ?? getEnv().SCHOOL_NAME,
        schoolCode: data.settings?.schoolCode ?? "SCH",
      }
    );

    const safeSchoolId = data.student.schoolId.replace(/[^A-Za-z0-9_-]/g, "");

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="id-card-${safeSchoolId}.pdf"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
