import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { generateStudentIdCardPdf } from "@/lib/pdf";
import { pdfLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const pdfLimit = await pdfLimiter.check(`pdf-admin-id:${auth.user.id}`);
  if (!pdfLimit.allowed) return rateLimitResponse(pdfLimit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid student ID" }, { status: 400 });
  }

  const data = await convexQuery(
    convexInternal.dataAdmin.getStudentIdCardData,
    { studentId: parsedId.data }
  );

  if (!data) {
    return NextResponse.json({ error: "Student not found" }, { status: 404 });
  }

  const env = getEnv();
  const pdfBytes = await generateStudentIdCardPdf(
    {
      schoolId: data.student.schoolId,
      name: data.student.name,
      dob: data.student.dob,
      gender: data.student.gender,
      parentName: data.student.parentName,
      parentWhatsapp: data.student.parentWhatsapp,
      address: data.student.address,
      admittedAt: data.student.admittedAt,
    },
    {
      displayName: data.student.classDisplayName,
      academicYear: data.student.academicYear,
    },
    {
      schoolName: data.settings?.schoolName ?? env.SCHOOL_NAME,
      schoolCode: data.settings?.schoolCode ?? "SCH",
    }
  );

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="id-card-${data.student.schoolId}.pdf"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
