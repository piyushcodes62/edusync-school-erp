"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  EyeOff,
  Play,
  Send,
  ShieldAlert,
  XCircle,
} from "lucide-react";

interface AvailableTestItem {
  id: string;
  classId: string;
  subjectId: string;
  title: string;
  description: string | null;
  durationMinutes: number;
  passingScorePct: number;
  maxAttempts: number;
  createdAt: string;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; name: string };
  questionCount: number;
  totalMarks: number;
  attemptsUsed: number;
  hasActiveAttempt: boolean;
  activeAttemptId: string | null;
  canStart: boolean;
}

interface PastAttemptItem {
  id: string;
  testId: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  startedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  score: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  tabSwitchCount: number;
}

interface TestsListResponse {
  student: {
    id: string;
    schoolId: string;
    name: string;
    classDisplayName: string;
  };
  tests: AvailableTestItem[];
  attempts: PastAttemptItem[];
}

interface ActiveQuestion {
  id: string;
  prompt: string;
  options: string[];
  marks: number;
  sortOrder: number;
}

interface ActiveTestSession {
  testId: string;
  attemptId: string;
  resumed: boolean;
  startedAt: string;
  expiresAt: string;
  durationMinutes: number;
  passingScorePct: number;
  title: string;
  description: string | null;
  tabSwitchCount: number;
  questions: ActiveQuestion[];
}

interface ReviewQuestionItem {
  questionId: string;
  prompt: string;
  options: string[];
  selectedOption: number | null;
  correctOption: number;
  isCorrect: boolean;
  marks: number;
  earnedMarks: number;
  explanation: string;
}

interface SubmittedResult {
  testTitle: string;
  attemptId: string;
  status: string;
  submittedAt: string;
  score: number;
  totalMarks: number;
  percentage: number;
  passed: boolean;
  passingScorePct: number;
  tabSwitchCount: number;
  review: ReviewQuestionItem[];
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
      2,
      "0"
    )}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function PortalTestsClient() {
  const [data, setData] = useState<TestsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);

  // Active test runner state
  const [activeSession, setActiveSession] = useState<ActiveTestSession | null>(
    null
  );
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [tabSwitchCount, setTabSwitchCount] = useState<number>(0);
  const [tabWarningBanner, setTabWarningBanner] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] =
    useState<SubmittedResult | null>(null);

  const answersRef = useRef<Record<string, number>>({});
  const submittingRef = useRef(false);
  const studentIdRef = useRef<string>("");

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  const loadTests = useCallback(async (sidOverride?: string) => {
    const sid = (sidOverride ?? studentIdRef.current).trim();
    const qs = sid ? `?studentId=${encodeURIComponent(sid)}` : "";
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/tests${qs}`);
      const json = (await res.json().catch(() => ({}))) as TestsListResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load online tests");
      }
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load online tests"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const sid =
      new URLSearchParams(window.location.search).get("studentId")?.trim() ??
      "";
    studentIdRef.current = sid;
    void loadTests(sid);
  }, [loadTests]);

  const submitActiveTest = useCallback(async () => {
    if (!activeSession || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    const sid = (studentIdRef.current || data?.student.id || "").trim();

    try {
      const res = await fetch(
        `/api/tests/${encodeURIComponent(activeSession.testId)}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            attemptId: activeSession.attemptId,
            ...(sid ? { studentId: sid } : {}),
            answers: answersRef.current,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as Omit<
        SubmittedResult,
        "testTitle"
      > & { error?: string; message?: string };

      if (!res.ok) {
        throw new Error(json.message ?? json.error ?? "Failed to submit test");
      }

      setSubmittedResult({
        ...json,
        testTitle: activeSession.title,
      });
      setActiveSession(null);
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test submission failed");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [activeSession, data?.student.id, loadTests]);

  // Countdown timer synced to server expiresAt
  useEffect(() => {
    if (!activeSession) return;

    const computeRemaining = () =>
      Math.max(
        0,
        Math.floor(
          (new Date(activeSession.expiresAt).getTime() - Date.now()) / 1000
        )
      );

    const initial = computeRemaining();
    setSecondsLeft(initial);
    if (initial <= 0) {
      void submitActiveTest();
      return;
    }

    const timer = window.setInterval(() => {
      const rem = computeRemaining();
      setSecondsLeft(rem);
      if (rem <= 0) {
        window.clearInterval(timer);
        void submitActiveTest();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeSession, submitActiveTest]);

  // Anti-cheat tab-switch detection via visibilitychange
  useEffect(() => {
    if (!activeSession) return;

    const handleVisibilityChange = () => {
      if (document.hidden && !submittingRef.current) {
        setTabWarningBanner(true);
        const sid = (studentIdRef.current || data?.student.id || "").trim();
        void fetch(
          `/api/tests/${encodeURIComponent(activeSession.testId)}/tab-switch`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              attemptId: activeSession.attemptId,
              ...(sid ? { studentId: sid } : {}),
            }),
          }
        )
          .then((res) => (res.ok ? res.json() : null))
          .then((json: { tabSwitchCount?: number } | null) => {
            if (json && typeof json.tabSwitchCount === "number") {
              setTabSwitchCount(json.tabSwitchCount);
            } else {
              setTabSwitchCount((c) => c + 1);
            }
          })
          .catch(() => {
            setTabSwitchCount((c) => c + 1);
          });
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeSession, data?.student.id]);

  async function handleStartTest(testId: string) {
    if (startingId) return;
    setStartingId(testId);
    setError(null);
    setSubmittedResult(null);
    const sid = (studentIdRef.current || data?.student.id || "").trim();

    try {
      const res = await fetch(
        `/api/tests/${encodeURIComponent(testId)}/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sid ? { studentId: sid } : {}),
        }
      );
      const json = (await res.json().catch(() => ({}))) as Omit<
        ActiveTestSession,
        "testId"
      > & { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Unable to start test");
      }

      setAnswers({});
      setCurrentIdx(0);
      setTabSwitchCount(json.tabSwitchCount ?? 0);
      setTabWarningBanner((json.tabSwitchCount ?? 0) > 0);
      setActiveSession({
        ...json,
        testId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start test");
    } finally {
      setStartingId(null);
    }
  }

  // 1. Active Timed MCQ Test Runner View
  if (activeSession) {
    const questions = activeSession.questions;
    const currentQuestion = questions[currentIdx] ?? questions[0];
    const answeredCount = Object.keys(answers).length;
    const isUrgent = secondsLeft <= 60;

    return (
      <div className="space-y-5">
        {/* Top Sticky Runner Bar */}
        <div className="sticky top-16 z-20 rounded-2xl border border-slate-200 bg-white p-4 shadow-md">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                {activeSession.title}
              </h1>
              <p className="text-xs text-slate-500">
                Answered {answeredCount} of {questions.length} • Pass:{" "}
                {activeSession.passingScorePct}%
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                  tabSwitchCount > 0
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span>Tab Switches: {tabSwitchCount}</span>
              </div>

              <div
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 font-mono text-sm font-extrabold ${
                  isUrgent
                    ? "border-rose-300 bg-rose-600 text-white animate-pulse"
                    : "border-indigo-200 bg-indigo-50 text-indigo-800"
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>{formatCountdown(secondsLeft)}</span>
              </div>
            </div>
          </div>

          {tabWarningBanner && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Tab/window switch detected and recorded ({tabSwitchCount}).
                Please stay on this test page until submission.
              </span>
            </div>
          )}

          {error && (
            <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
        </div>

        <div className="grid gap-6 lg:grid-cols-4">
          {/* Question Card */}
          <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            {currentQuestion && (
              <>
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>
                    Question {currentIdx + 1} of {questions.length}
                  </span>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                    {currentQuestion.marks} mark
                    {currentQuestion.marks > 1 ? "s" : ""}
                  </span>
                </div>

                <h2 className="mt-3 text-base sm:text-lg font-bold text-slate-900">
                  {currentQuestion.prompt}
                </h2>

                <div className="mt-5 space-y-3">
                  {currentQuestion.options.map((optText, optIdx) => {
                    const selected = answers[currentQuestion.id] === optIdx;
                    return (
                      <label
                        key={`${currentQuestion.id}-opt-${optIdx}`}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 text-sm transition ${
                          selected
                            ? "border-indigo-600 bg-indigo-50/70 text-indigo-950 ring-2 ring-indigo-100"
                            : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`question-${currentQuestion.id}`}
                          value={optIdx}
                          checked={selected}
                          onChange={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQuestion.id]: optIdx,
                            }))
                          }
                          className="h-4 w-4 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="font-semibold text-xs text-slate-500 mr-1">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <span className="flex-1">{optText}</span>
                      </label>
                    );
                  })}
                </div>

                {/* Prev / Next / Submit Controls */}
                <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Previous</span>
                  </button>

                  <div className="flex items-center gap-2">
                    {currentIdx < questions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setCurrentIdx((i) =>
                            Math.min(questions.length - 1, i + 1)
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                      >
                        <span>Next Question</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitActiveTest()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{submitting ? "Submitting..." : "Submit Test"}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Question Navigator Grid */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm h-fit">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Question Navigator
            </h3>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isAnswered = answers[q.id] !== undefined;
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-9 rounded-lg text-xs font-bold transition ${
                      isCurrent
                        ? "bg-indigo-600 text-white ring-2 ring-indigo-200"
                        : isAnswered
                        ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 space-y-1.5 text-[11px] text-slate-500">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-indigo-600" />
                <span>Current Question</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-emerald-100 border border-emerald-300" />
                <span>Answered</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-slate-100" />
                <span>Unanswered</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. Post-Submission Result & Answer Key Review View
  if (submittedResult) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                Test Submitted & Graded
              </p>
              <h1 className="mt-1 text-xl font-extrabold text-slate-900">
                {submittedResult.testTitle}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => setSubmittedResult(null)}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Back to All Tests
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Score</p>
              <p className="mt-0.5 text-xl font-extrabold text-slate-900">
                {submittedResult.score} / {submittedResult.totalMarks}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Percentage</p>
              <p className="mt-0.5 text-xl font-extrabold text-indigo-700">
                {submittedResult.percentage}%
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Result</p>
              <p className="mt-1">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    submittedResult.passed
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {submittedResult.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  <span>{submittedResult.passed ? "PASSED" : "FAILED"}</span>
                </span>
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">Tab Switches</p>
              <p className="mt-0.5 text-xl font-extrabold text-slate-900">
                {submittedResult.tabSwitchCount}
              </p>
            </div>
          </div>
        </div>

        {/* Answer Key Review */}
        <div className="space-y-4">
          <h2 className="text-base font-bold text-slate-900">
            Answer Key & Explanations
          </h2>
          {submittedResult.review.map((item, idx) => (
            <div
              key={item.questionId}
              className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-bold text-slate-900">
                  {idx + 1}. {item.prompt}
                </p>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    item.isCorrect
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-800"
                  }`}
                >
                  {item.earnedMarks} / {item.marks}
                </span>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {item.options.map((opt, optIdx) => {
                  const isCorrectOpt = optIdx === item.correctOption;
                  const isSelectedOpt = optIdx === item.selectedOption;
                  const style = isCorrectOpt
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold"
                    : isSelectedOpt
                    ? "border-rose-300 bg-rose-50 text-rose-900"
                    : "border-slate-200 bg-slate-50/50 text-slate-600";

                  return (
                    <div
                      key={`${item.questionId}-rev-${optIdx}`}
                      className={`rounded-xl border px-3 py-2 text-xs ${style}`}
                    >
                      <span className="font-bold mr-1.5">
                        {String.fromCharCode(65 + optIdx)}.
                      </span>
                      <span>{opt}</span>
                      {isCorrectOpt && (
                        <span className="ml-2 text-[10px] font-bold uppercase text-emerald-700">
                          (Correct)
                        </span>
                      )}
                      {isSelectedOpt && !isCorrectOpt && (
                        <span className="ml-2 text-[10px] font-bold uppercase text-rose-700">
                          (Your Answer)
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="mt-3 rounded-xl bg-indigo-50/60 px-3 py-2 text-xs text-indigo-950">
                <span className="font-bold">Explanation:</span>{" "}
                {item.explanation}
              </p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 3. Default Available Tests & Attempt History View
  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading online tests...
      </div>
    );
  }

  const tests = data?.tests ?? [];
  const attempts = data?.attempts ?? [];
  const testById = new Map(tests.map((t) => [t.id, t]));

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-indigo-600" />
          <span>Online Timed Tests</span>
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-slate-500">
          {data?.student.name} • {data?.student.classDisplayName} — Server-timed
          MCQ assessments with instant grading
        </p>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Available Tests */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">
          Published Assessments
        </h2>
        {tests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            No published tests available right now.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {tests.map((t) => (
              <div
                key={t.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700">
                      {t.subject.name}
                    </span>
                    <span className="font-mono text-slate-500">
                      {t.durationMinutes} mins • {t.totalMarks} marks
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-slate-900">
                    {t.title}
                  </h3>
                  {t.description && (
                    <p className="mt-1 text-xs text-slate-600">
                      {t.description}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                    <span>{t.questionCount} questions</span>
                    <span>Pass: {t.passingScorePct}%</span>
                    <span>
                      Attempts: {t.attemptsUsed}/{t.maxAttempts}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100">
                  {t.canStart ? (
                    <button
                      type="button"
                      disabled={startingId === t.id}
                      onClick={() => handleStartTest(t.id)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>
                        {startingId === t.id
                          ? "Preparing Test..."
                          : t.hasActiveAttempt
                          ? "Resume Active Test"
                          : "Start Test"}
                      </span>
                    </button>
                  ) : (
                    <div className="rounded-xl bg-slate-100 px-3 py-2 text-center text-xs font-semibold text-slate-600">
                      Maximum attempts completed
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Past Attempt History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          Past Attempt History
        </h2>
        {attempts.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            No test attempts recorded yet.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Test</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Score</th>
                  <th className="px-3 py-2.5">Result</th>
                  <th className="px-3 py-2.5">Tab Switches</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attempts.map((att) => {
                  const test = testById.get(att.testId);
                  return (
                    <tr key={att.id}>
                      <td className="px-3 py-3 font-medium text-slate-900">
                        {test?.title ?? "Quiz Test"}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        {att.status}
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-800">
                        {att.score} / {att.totalMarks} ({att.percentage}%)
                      </td>
                      <td className="px-3 py-3">
                        {att.status === "SUBMITTED" ? (
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              att.passed
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {att.passed ? "PASS" : "FAIL"}
                          </span>
                        ) : (
                          <span className="text-amber-700 font-semibold">
                            In Progress
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-600">
                        {att.tabSwitchCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
