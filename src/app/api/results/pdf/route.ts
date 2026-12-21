import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/csrf";
import { generateMarksheetPdf } from "@/lib/pdf";
import {
  PRIVATE_NO_STORE_HEADERS,
  UNIFORM_RESULTS_NOT_FOUND,
  methodNotAllowedResultsResponse,
  publicResultLookupSchema,
  verifyAndLoadPublicResults,
} from "@/lib/public-results";
import {
  getClientIp,
  rateLimitResponse,
  resultsLimiter,
} from "@/lib/rate-limit";

export async function GET() {
  return methodNotAllowedResultsResponse();
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await resultsLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const parsed = publicResultLookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid result verification input",
      },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const data = await verifyAndLoadPublicResults(parsed.data);
  if (!data) {
    return NextResponse.json(
      { error: UNIFORM_RESULTS_NOT_FOUND },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const pdfBytes = await generateMarksheetPdf(
    {
      schoolId: data.student.schoolId,
      name: data.student.name,
      dob: "",
      gender: "",
      parentName: "",
      parentWhatsapp: "",
    },
    {
      displayName: data.student.classDisplayName,
      academicYear: data.student.academicYear,
    },
    {
      name: data.selectedTerm.name,
      academicYear: data.selectedTerm.academicYear,
    },
    data.marks.map((m) => ({
      subjectName: m.subjectName,
      subjectCode: m.subjectCode,
      marksObtained: m.marksObtained,
      maxMarks: m.maxMarks,
      grade: m.grade,
      remarks: m.remarks,
    })),
    {
      schoolName: data.schoolName,
      schoolCode: data.schoolCode,
    }
  );

  const safeSchoolId = data.student.schoolId.replace(/[^A-Za-z0-9_-]/g, "");

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="marksheet-${safeSchoolId}.pdf"`,
      ...PRIVATE_NO_STORE_HEADERS,
    },
  });
}
