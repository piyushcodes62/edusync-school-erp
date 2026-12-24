import { v } from "convex/values";
import { internalQuery } from "./lib/server";
import { EXAM_MARK_STATUSES, computeGrade } from "./constants";

function extractLast4Digits(phone: string): string {
  return phone.replace(/\D/g, "").slice(-4);
}

/**
 * Multi-factor verified public results lookup (internalQuery called only by verified
 * server route after CSRF + Upstash rate limiting). Returns zero internal DB IDs.
 */
export const verifyPublicResultLookup = internalQuery({
  args: {
    schoolId: v.string(),
    dob: v.string(),
    parentPhoneLast4: v.string(),
    termName: v.optional(v.string()),
    academicYear: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const normalizedId = args.schoolId.trim().toUpperCase();
    const student = await ctx.db
      .query("students")
      .withIndex("by_school_id", (q) => q.eq("schoolId", normalizedId))
      .unique();

    if (
      !student ||
      student.status !== "ACTIVE" ||
      student.dob !== args.dob.trim() ||
      extractLast4Digits(student.parentWhatsapp) !== args.parentPhoneLast4.trim()
    ) {
      return null;
    }

    const schoolClass = await ctx.db.get(student.classId);
    if (!schoolClass) return null;

    const publishedMarks = await ctx.db
      .query("examMarks")
      .withIndex("by_student_status", (q) =>
        q.eq("studentId", student._id).eq("status", EXAM_MARK_STATUSES.PUBLISHED)
      )
      .take(100);

    if (publishedMarks.length === 0) return null;

    const termCache = new Map<string, { name: string; academicYear: string; createdAt: number }>();
    const subjectCache = new Map<string, { name: string; code: string }>();

    for (const mark of publishedMarks) {
      if (!termCache.has(mark.examTermId)) {
        const term = await ctx.db.get(mark.examTermId);
        if (term) {
          termCache.set(mark.examTermId, {
            name: term.name,
            academicYear: term.academicYear,
            createdAt: term.createdAt,
          });
        }
      }
      if (!subjectCache.has(mark.subjectId)) {
        const subject = await ctx.db.get(mark.subjectId);
        if (subject) {
          subjectCache.set(mark.subjectId, { name: subject.name, code: subject.code });
        }
      }
    }

    const sortedTerms = Array.from(termCache.entries())
      .map(([termId, info]) => ({ termId, ...info }))
      .sort((a, b) => b.createdAt - a.createdAt);

    const activeTerm =
      args.termName && args.academicYear
        ? sortedTerms.find(
            (t) => t.name === args.termName && t.academicYear === args.academicYear
          ) ?? null
        : sortedTerms[0] ?? null;

    if (!activeTerm) return null;

    const filtered = publishedMarks.filter((m) => m.examTermId === activeTerm.termId);
    if (filtered.length === 0) return null;

    let totalObtained = 0;
    let totalMax = 0;
    const marks = filtered.map((m) => {
      const subj = subjectCache.get(m.subjectId);
      totalObtained += m.marksObtained;
      totalMax += m.maxMarks;
      return {
        examTermName: activeTerm.name,
        subjectName: subj?.name ?? "Subject",
        subjectCode: subj?.code ?? "",
        marksObtained: m.marksObtained,
        maxMarks: m.maxMarks,
        grade: m.grade,
        remarks: m.remarks ?? null,
        publishedAt: m.publishedAt ?? null,
      };
    });

    const percentage =
      totalMax > 0 ? Number(((totalObtained / totalMax) * 100).toFixed(1)) : 0;

    const settings = await ctx.db
      .query("schoolSettings")
      .withIndex("by_singleton_key", (q) => q.eq("singletonKey", "default"))
      .unique();

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      student: {
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: schoolClass.displayName,
        academicYear: schoolClass.academicYear,
      },
      terms: sortedTerms.map(({ name, academicYear }) => ({ name, academicYear })),
      selectedTerm: {
        name: activeTerm.name,
        academicYear: activeTerm.academicYear,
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
  },
});
