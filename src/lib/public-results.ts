import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  STUDENT_STATUSES,
  computeGrade,
} from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
import { isoDateSchema, schoolIdSchema } from "@/lib/validators";

export const UNIFORM_RESULTS_NOT_FOUND =
  "No published results found matching the provided verification details";

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
} as const;

export const publicResultLookupSchema = z
  .object({
    schoolId: schoolIdSchema,
    dob: isoDateSchema,
    parentPhoneLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Last 4 digits of registered parent mobile are required"),
    termRef: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{16}$/i, "Invalid term reference")
      .optional(),
  })
  .strict();

export function computePublicTermRef(termId: string): string {
  return crypto
    .createHmac("sha256", getEnv().SESSION_SECRET)
    .update(`public-term:${termId}`, "utf8")
    .digest("hex")
    .slice(0, 16);
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractLast4Digits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-4);
}

export function methodNotAllowedResultsResponse(): NextResponse {
  return NextResponse.json(
    {
      error:
        "Method Not Allowed: use POST for results verification. Sensitive verification fields must not be passed in URLs.",
    },
    {
      status: 405,
      headers: {
        Allow: "POST",
        ...PRIVATE_NO_STORE_HEADERS,
      },
    }
  );
}

export async function verifyAndLoadPublicResults(
  input: z.infer<typeof publicResultLookupSchema>
) {
  const env = getEnv();
  const { settings, student, marks: publishedMarks } = await convexQuery(
    convexInternal.dataPortal.loadStudentForPublicResults,
    { schoolId: input.schoolId }
  );

  const actualLast4 = student ? extractLast4Digits(student.parentWhatsapp) : "";
  const dobMatches = student ? safeEqualStrings(input.dob, student.dob) : false;
  const phoneMatches =
    student && actualLast4.length === 4
      ? safeEqualStrings(input.parentPhoneLast4, actualLast4)
      : false;

  if (
    !student ||
    student.status !== STUDENT_STATUSES.ACTIVE ||
    !dobMatches ||
    !phoneMatches
  ) {
    return null;
  }

  if (publishedMarks.length === 0) {
    return null;
  }

  const termMap = new Map<
    string,
    { termId: string; termRef: string; name: string; academicYear: string }
  >();
  for (const m of publishedMarks) {
    const termRef = computePublicTermRef(m.examTermId);
    if (!termMap.has(termRef)) {
      termMap.set(termRef, {
        termId: m.examTermId,
        termRef,
        name: m.examTermName,
        academicYear: m.examTermAcademicYear,
      });
    }
  }

  const termEntries = Array.from(termMap.values());
  const requestedTermRef = input.termRef?.toLowerCase();
  const selectedTerm = requestedTermRef
    ? termEntries.find((t) => t.termRef === requestedTermRef) ?? null
    : termEntries[0] ?? null;

  if (!selectedTerm) {
    return null;
  }

  const filteredMarks = publishedMarks.filter(
    (m) => m.examTermId === selectedTerm.termId
  );

  if (filteredMarks.length === 0) {
    return null;
  }

  let totalObtained = 0;
  let totalMax = 0;
  const marks = filteredMarks.map((m) => {
    totalObtained += m.marksObtained;
    totalMax += m.maxMarks;
    return {
      examTermName: m.examTermName,
      subjectName: m.subjectName,
      subjectCode: m.subjectCode,
      marksObtained: m.marksObtained,
      maxMarks: m.maxMarks,
      grade: m.grade,
      remarks: m.remarks,
      publishedAt: m.publishedAt,
    };
  });

  const percentage =
    totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;

  return {
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    schoolCode: settings?.schoolCode ?? "SCH",
    student: {
      schoolId: student.schoolId,
      name: student.name,
      classDisplayName: student.classDisplayName,
      academicYear: student.academicYear,
    },
    terms: termEntries.map(({ termRef, name, academicYear }) => ({
      termRef,
      name,
      academicYear,
    })),
    selectedTermRef: selectedTerm.termRef,
    selectedTerm: {
      name: selectedTerm.name,
      academicYear: selectedTerm.academicYear,
    },
    marks,
    summary: {
      totalObtained,
      totalMax,
      percentage,
      grade: computeGrade(totalObtained, totalMax),
      passed: totalMax > 0 && percentage >= 40,
      subjectCount: marks.length,
    },
  };
}
