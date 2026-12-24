import { ConvexError, v } from "convex/values";
import { internalMutation } from "./lib/server";
import { getOwnedStudentOrThrow, requireAuthenticatedUser } from "./lib/rbac";
import { QUIZ_ATTEMPT_STATUSES } from "./constants";

const QUIZ_SUBMIT_GRACE_MS = 30_000;

/**
 * Starts or resumes a timed quiz attempt. Never returns correctOption or explanation.
 */
export const startQuizAttempt = internalMutation({
  args: {
    testId: v.id("quizTests"),
    studentId: v.optional(v.id("students")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    const test = await ctx.db.get(args.testId);
    if (!test || !test.isPublished || test.classId !== student.classId) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Test not accessible" });
    }

    const questions = await ctx.db
      .query("quizQuestions")
      .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
      .take(100);

    // Strip correctOption & explanation cleanly
    const safeQuestions = questions.map((q) => ({
      _id: q._id,
      prompt: q.prompt,
      options: q.options,
      marks: q.marks,
      sortOrder: q.sortOrder,
    }));

    const attempts = await ctx.db
      .query("quizAttempts")
      .withIndex("by_test_student_status", (q) =>
        q.eq("testId", test._id).eq("studentId", student._id)
      )
      .take(25);

    const active = attempts.find((a) => a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS);
    if (active) {
      return {
        attemptId: active._id,
        startedAt: active.startedAt,
        expiresAt: active.expiresAt,
        questions: safeQuestions,
      };
    }

    if (attempts.length >= test.maxAttempts) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Maximum allowed attempts reached for this test",
      });
    }

    const now = Date.now();
    const expiresAt = now + test.durationMinutes * 60_000;
    const totalMarks = questions.reduce((acc, q) => acc + q.marks, 0);

    const attemptId = await ctx.db.insert("quizAttempts", {
      testId: test._id,
      studentId: student._id,
      status: QUIZ_ATTEMPT_STATUSES.IN_PROGRESS,
      startedAt: now,
      expiresAt,
      score: 0,
      totalMarks,
      percentage: 0,
      passed: false,
      tabSwitchCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    return {
      attemptId,
      startedAt: now,
      expiresAt,
      questions: safeQuestions,
    };
  },
});

export const recordTabSwitch = internalMutation({
  args: {
    attemptId: v.id("quizAttempts"),
    studentId: v.optional(v.id("students")),
  },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.studentId !== student._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Attempt access denied" });
    }
    if (attempt.status !== QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
      return { tabSwitchCount: attempt.tabSwitchCount };
    }
    const nextCount = attempt.tabSwitchCount + 1;
    await ctx.db.patch(attempt._id, {
      tabSwitchCount: nextCount,
      updatedAt: Date.now(),
    });
    return { tabSwitchCount: nextCount };
  },
});

export const submitQuizAttempt = internalMutation({
  args: {
    attemptId: v.id("quizAttempts"),
    studentId: v.optional(v.id("students")),
    answers: v.array(
      v.object({
        questionId: v.id("quizQuestions"),
        selectedOption: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    const student = await getOwnedStudentOrThrow(ctx, user, args.studentId);
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.studentId !== student._id) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Attempt access denied" });
    }
    if (attempt.status !== QUIZ_ATTEMPT_STATUSES.IN_PROGRESS) {
      throw new ConvexError({ code: "CONFLICT", message: "Attempt already submitted" });
    }

    const now = Date.now();
    if (now > attempt.expiresAt + QUIZ_SUBMIT_GRACE_MS) {
      throw new ConvexError({
        code: "TIME_EXPIRED",
        message: "Submission window has expired",
      });
    }

    const test = await ctx.db.get(attempt.testId);
    if (!test) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Test not found" });
    }

    const questions = await ctx.db
      .query("quizQuestions")
      .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
      .take(100);

    const answerMap = new Map<string, number>();
    for (const a of args.answers) {
      answerMap.set(a.questionId, a.selectedOption);
    }

    let score = 0;
    let totalMarks = 0;
    const review = questions.map((q) => {
      const selected = answerMap.get(q._id);
      const isCorrect = selected === q.correctOption;
      totalMarks += q.marks;
      if (isCorrect) score += q.marks;
      return {
        questionId: q._id,
        prompt: q.prompt,
        selectedOption: selected ?? null,
        correctOption: q.correctOption,
        explanation: q.explanation,
        isCorrect,
        marksAwarded: isCorrect ? q.marks : 0,
      };
    });

    const percentage =
      totalMarks > 0 ? Math.round((score / totalMarks) * 10000) / 100 : 0;
    const passed = percentage >= test.passingScorePct;

    await ctx.db.patch(attempt._id, {
      status: QUIZ_ATTEMPT_STATUSES.SUBMITTED,
      submittedAt: now,
      answersJson: JSON.stringify(Object.fromEntries(answerMap)),
      score,
      totalMarks,
      percentage,
      passed,
      updatedAt: now,
    });

    return { score, totalMarks, percentage, passed, review };
  },
});
