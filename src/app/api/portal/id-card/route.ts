import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const settings = await prisma.schoolSettings.findUnique({
      where: { id: "default" },
    });

    const pdfBytes = await generateStudentIdCardPdf(
      student,
      student.schoolClass,
      {
        schoolName: settings?.schoolName ?? getEnv().SCHOOL_NAME,
        schoolCode: settings?.schoolCode ?? "SCH",
      }
    );

    const safeSchoolId = student.schoolId.replace(/[^A-Za-z0-9_-]/g, "");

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
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/id-card error:", err);
    return NextResponse.json(
      { error: "Failed to generate student ID card" },
      { status: 500 }
    );
  }
}
