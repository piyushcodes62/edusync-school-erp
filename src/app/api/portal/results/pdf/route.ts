import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { generateMarksheetPdf } from "@/lib/pdf";
import { pdfLimiter, rateLimitResponse } from "@/lib/rate-limit";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  const pdfLimit = await pdfLimiter.check(`pdf-portal-results:${auth.user.id}`);
  if (!pdfLimit.allowed) return rateLimitResponse(pdfLimit);

  try {
    const url = new URL(req.url);
    const termIdParam = url.searchParams.get("termId") || undefined;
    const studentId = url.searchParams.get("studentId") || undefined;

    const data = await convexQuery(
      convexInternal.dataPortal.getPortalResultsData,
      {
        userId: auth.user.id,
        studentId,
        termId: termIdParam,
      }
    );

    if (data.terms.length === 0) {
      return NextResponse.json(
        { error: "No published marks found for this student/term" },
        { status: 404 }
      );
    }

    const activeTermGroup = data.terms[data.terms.length - 1]!;
    const pdfBytes = await generateMarksheetPdf(
      {
        schoolId: data.student.schoolId,
        name: data.student.name,
        dob: data.student.dob,
        gender: "",
        parentName: "",
        parentWhatsapp: "",
      },
      {
        displayName: data.student.classDisplayName,
        academicYear: data.student.academicYear,
      },
      {
        name: activeTermGroup.term.name,
        academicYear: activeTermGroup.term.academicYear,
      },
      activeTermGroup.marks.map((m) => ({
        subjectName: m.subjectName,
        subjectCode: m.subjectCode,
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        remarks: m.remarks,
      })),
      {
        schoolName: data.schoolName || getEnv().SCHOOL_NAME,
        schoolCode: "SCH",
      }
    );

    const safeSchoolId = data.student.schoolId.replace(/[^A-Za-z0-9_-]/g, "");

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="marksheet-${safeSchoolId}.pdf"`,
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
