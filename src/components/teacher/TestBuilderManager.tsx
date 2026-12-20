"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  QuizQuestionItem,
  QuizTestItem,
  TeacherAssignedClass,
  TestAnalyticsResponse,
} from "./types";

interface TestBuilderManagerProps {
  classes: TeacherAssignedClass[];
}

function createEmptyQuestion(): QuizQuestionItem {
  return {
    prompt: "",
    options: ["", "", "", ""],
    correctOption: 0,
    explanation: "",
    marks: 1,
  };
}

export function TestBuilderManager({ classes }: TestBuilderManagerProps) {
  const [tests, setTests] = useState<QuizTestItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Builder state
  const [showForm, setShowForm] = useState<boolean>(false);
  const [editingTest, setEditingTest] = useState<QuizTestItem | null>(null);
  const [formClassId, setFormClassId] = useState<string>(classes[0]?.id ?? "");
  const [formSubjectId, setFormSubjectId] = useState<string>(
    classes[0]?.subjects[0]?.id ?? ""
  );
  const [title, setTitle] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [durationMinutes, setDurationMinutes] = useState<string>("15");
  const [passingScorePct, setPassingScorePct] = useState<string>("40");
  const [maxAttempts, setMaxAttempts] = useState<string>("1");
  const [isPublished, setIsPublished] = useState<boolean>(false);
  const [questions, setQuestions] = useState<QuizQuestionItem[]>([
    createEmptyQuestion(),
  ]);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Analytics state
  const [analyticsData, setAnalyticsData] =
    useState<TestAnalyticsResponse | null>(null);
  const [loadingAnalyticsId, setLoadingAnalyticsId] = useState<string | null>(
    null
  );

  const selectedFormClass = useMemo(
    () => classes.find((c) => c.id === formClassId) ?? classes[0],
    [classes, formClassId]
  );

  useEffect(() => {
    if (selectedFormClass && !editingTest) {
      const hasSub = selectedFormClass.subjects.some(
        (s) => s.id === formSubjectId
      );
      if (!hasSub) {
        setFormSubjectId(selectedFormClass.subjects[0]?.id ?? "");
      }
    }
  }, [selectedFormClass, formSubjectId, editingTest]);

  const loadTests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classId", filterClassId);
      const query = params.toString();
      const res = await fetch(`/api/teacher/tests${query ? `?${query}` : ""}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load tests");
      }
      setTests(Array.isArray(data.tests) ? data.tests : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tests");
    } finally {
      setLoading(false);
    }
  }, [filterClassId]);

  useEffect(() => {
    void loadTests();
  }, [loadTests]);

  const resetForm = () => {
    setEditingTest(null);
    setFormClassId(classes[0]?.id ?? "");
    setFormSubjectId(classes[0]?.subjects[0]?.id ?? "");
    setTitle("");
    setDescription("");
    setDurationMinutes("15");
    setPassingScorePct("40");
    setMaxAttempts("1");
    setIsPublished(false);
    setQuestions([createEmptyQuestion()]);
  };

  const openCreateForm = () => {
    resetForm();
    setAnalyticsData(null);
    setError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const openEditForm = (test: QuizTestItem) => {
    setEditingTest(test);
    setFormClassId(test.classId);
    setFormSubjectId(test.subjectId);
    setTitle(test.title);
    setDescription(test.description ?? "");
    setDurationMinutes(String(test.durationMinutes));
    setPassingScorePct(String(test.passingScorePct));
    setMaxAttempts(String(test.maxAttempts));
    setIsPublished(test.isPublished);
    setQuestions(
      test.questions.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        options: [
          q.options[0] ?? "",
          q.options[1] ?? "",
          q.options[2] ?? "",
          q.options[3] ?? "",
        ],
        correctOption: q.correctOption,
        explanation: q.explanation,
        marks: q.marks,
        sortOrder: q.sortOrder,
      }))
    );
    setAnalyticsData(null);
    setError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const updateQuestion = (
    idx: number,
    patch: Partial<QuizQuestionItem>
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  };

  const updateQuestionOption = (
    qIdx: number,
    optIdx: 0 | 1 | 2 | 3,
    value: string
  ) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts: [string, string, string, string] = [...q.options] as [
          string,
          string,
          string,
          string,
        ];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      })
    );
  };

  const addQuestion = () => {
    setQuestions((prev) => [...prev, createEmptyQuestion()]);
  };

  const removeQuestion = (idx: number) => {
    if (questions.length <= 1) {
      setError("A test must contain at least 1 question.");
      return;
    }
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const parsedDuration = Number(durationMinutes);
    const parsedPass = Number(passingScorePct);
    const parsedAttempts = Number(maxAttempts);

    if (!title.trim()) {
      setError("Test title is required.");
      return;
    }
    if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 300) {
      setError("Duration must be between 1 and 300 minutes.");
      return;
    }
    if (!Number.isInteger(parsedPass) || parsedPass < 0 || parsedPass > 100) {
      setError("Passing score percentage must be between 0 and 100.");
      return;
    }
    if (!Number.isInteger(parsedAttempts) || parsedAttempts < 1 || parsedAttempts > 10) {
      setError("Max attempts must be between 1 and 10.");
      return;
    }

    const questionsLocked = Boolean(
      editingTest && (editingTest.attemptCount ?? 0) > 0
    );

    if (!questionsLocked) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        if (!q) continue;
        if (!q.prompt.trim()) {
          setError(`Question ${i + 1}: prompt is required.`);
          return;
        }
        if (q.options.some((o) => !o.trim())) {
          setError(`Question ${i + 1}: all 4 options must be filled.`);
          return;
        }
        if (!q.explanation.trim()) {
          setError(`Question ${i + 1}: explanation is required.`);
          return;
        }
        if (!Number.isInteger(q.marks) || q.marks < 1 || q.marks > 100) {
          setError(`Question ${i + 1}: marks must be between 1 and 100.`);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const formattedQuestions = questions.map((q, idx) => ({
        prompt: q.prompt.trim(),
        options: q.options.map((o) => o.trim()),
        correctOption: q.correctOption,
        explanation: q.explanation.trim(),
        marks: q.marks,
        sortOrder: idx + 1,
      }));

      const url = editingTest
        ? `/api/teacher/tests/${editingTest.id}`
        : "/api/teacher/tests";
      const method = editingTest ? "PATCH" : "POST";

      const payload = editingTest
        ? {
            title: title.trim(),
            description: description.trim() ? description.trim() : null,
            durationMinutes: parsedDuration,
            passingScorePct: parsedPass,
            maxAttempts: parsedAttempts,
            isPublished,
            ...(questionsLocked ? {} : { questions: formattedQuestions }),
          }
        : {
            classId: formClassId,
            subjectId: formSubjectId,
            title: title.trim(),
            description: description.trim() ? description.trim() : null,
            durationMinutes: parsedDuration,
            passingScorePct: parsedPass,
            maxAttempts: parsedAttempts,
            isPublished,
            questions: formattedQuestions,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to save test");
      }

      setSuccessMsg(
        editingTest
          ? `Updated test "${data.test.title}".`
          : `Created test "${data.test.title}".`
      );
      setShowForm(false);
      resetForm();
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save test");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePublish = async (test: QuizTestItem) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/teacher/tests/${test.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: !test.isPublished }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to update test");
      }
      setSuccessMsg(
        `"${test.title}" is now ${!test.isPublished ? "Published" : "Draft"}.`
      );
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update test");
    }
  };

  const handleDeleteTest = async (test: QuizTestItem) => {
    if (!window.confirm(`Delete test "${test.title}" and all its attempts?`)) {
      return;
    }
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/teacher/tests/${test.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete test");
      }
      if (analyticsData?.test.id === test.id) {
        setAnalyticsData(null);
      }
      setSuccessMsg(`Deleted test "${test.title}".`);
      await loadTests();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete test");
    }
  };

  const handleViewAnalytics = async (testId: string) => {
    setLoadingAnalyticsId(testId);
    setError(null);
    try {
      const res = await fetch(`/api/teacher/tests/${testId}/analytics`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load test analytics");
      }
      setAnalyticsData(data as TestAnalyticsResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load test analytics"
      );
    } finally {
      setLoadingAnalyticsId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="test-filter-class"
            className="text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Filter Class:
          </label>
          <select
            id="test-filter-class"
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">All Assigned Classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.displayName}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          Create Timed MCQ Test
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Analytics Panel */}
      {analyticsData && (
        <div className="space-y-4 rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                Test Analytics
              </p>
              <h3 className="text-lg font-bold text-slate-900">
                {analyticsData.test.title} —{" "}
                {analyticsData.test.schoolClass.displayName} (
                {analyticsData.test.subject.name})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setAnalyticsData(null)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close analytics panel"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-500">Class Average</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {analyticsData.analytics.averagePercentage}%
              </p>
              <p className="text-xs text-slate-500">
                {analyticsData.analytics.averageScore} /{" "}
                {analyticsData.test.totalMarks} marks
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-500">Pass Rate</p>
              <p className="mt-1 text-xl font-bold text-emerald-700">
                {analyticsData.analytics.passRatePct}%
              </p>
              <p className="text-xs text-slate-500">
                {analyticsData.analytics.passCount} passed /{" "}
                {analyticsData.analytics.submittedCount} submitted
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-500">
                High / Low Score
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {analyticsData.analytics.highestPercentage}% /{" "}
                {analyticsData.analytics.lowestPercentage}%
              </p>
              <p className="text-xs text-slate-500">
                Passing threshold: {analyticsData.test.passingScorePct}%
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-500">
                Total Attempts
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {analyticsData.analytics.totalAttempts}
              </p>
              <p className="text-xs text-slate-500">
                {analyticsData.analytics.inProgressCount} in progress
              </p>
            </div>
          </div>

          {analyticsData.attempts.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No student attempts recorded for this test yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Score</th>
                    <th className="px-4 py-2.5">Result</th>
                    <th className="px-4 py-2.5">Tab Switches</th>
                    <th className="px-4 py-2.5">Submitted At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analyticsData.attempts.map((att) => (
                    <tr key={att.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {att.studentName}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {att.schoolId}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            att.status === "SUBMITTED"
                              ? "bg-slate-100 text-slate-700"
                              : "bg-sky-50 text-sky-700"
                          }`}
                        >
                          {att.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {att.score} / {att.totalMarks} ({att.percentage}%)
                      </td>
                      <td className="px-4 py-2.5">
                        {att.status === "SUBMITTED" ? (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              att.passed
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {att.passed ? "PASS" : "FAIL"}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                            att.tabSwitchCount > 0
                              ? "bg-amber-100 text-amber-800"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {att.tabSwitchCount}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {att.submittedAt
                          ? new Date(att.submittedAt).toLocaleString()
                          : "In progress"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Test Builder Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-xl border border-indigo-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              {editingTest ? "Edit MCQ Test" : "Build New Timed MCQ Test"}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close test form"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Class
              </label>
              <select
                value={formClassId}
                disabled={Boolean(editingTest)}
                onChange={(e) => setFormClassId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
              >
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Subject
              </label>
              <select
                value={formSubjectId}
                disabled={Boolean(editingTest)}
                onChange={(e) => setFormSubjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100"
              >
                {(selectedFormClass?.subjects ?? []).map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} ({sub.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Test Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Chapter 3 Assessment"
                maxLength={200}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Duration (Minutes)
              </label>
              <input
                type="number"
                required
                min={1}
                max={300}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Passing Score (%)
              </label>
              <input
                type="number"
                required
                min={0}
                max={100}
                value={passingScorePct}
                onChange={(e) => setPassingScorePct(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Max Attempts
              </label>
              <input
                type="number"
                required
                min={1}
                max={10}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Instructions / Description (optional)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Read each question carefully. Tab switching is monitored."
              maxLength={2000}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Publish test to students immediately
          </label>

          {/* Dynamic Questions List */}
          {editingTest && (editingTest.attemptCount ?? 0) > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
              This test already has {editingTest.attemptCount} student attempt(s).
              Questions cannot be modified after attempts start, though you can
              still update title, duration, passing score, max attempts, or
              publish status.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  Questions ({questions.length})
                </h4>
                <button
                  type="button"
                  onClick={addQuestion}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Question
                </button>
              </div>

              {questions.map((q, qIdx) => (
                <div
                  key={qIdx}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                      Question {qIdx + 1}
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        Marks:
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={q.marks}
                          onChange={(e) =>
                            updateQuestion(qIdx, {
                              marks: Math.max(1, Number(e.target.value) || 1),
                            })
                          }
                          className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </label>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeQuestion(qIdx)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <input
                      type="text"
                      required
                      value={q.prompt}
                      onChange={(e) =>
                        updateQuestion(qIdx, { prompt: e.target.value })
                      }
                      placeholder="Enter question prompt..."
                      maxLength={2000}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {([0, 1, 2, 3] as const).map((optIdx) => (
                      <div
                        key={optIdx}
                        className={`flex items-center gap-2 rounded-lg border bg-white px-3 py-2 ${
                          q.correctOption === optIdx
                            ? "border-emerald-400 ring-1 ring-emerald-400"
                            : "border-slate-200"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`correct-opt-${qIdx}`}
                          checked={q.correctOption === optIdx}
                          onChange={() =>
                            updateQuestion(qIdx, { correctOption: optIdx })
                          }
                          aria-label={`Mark Option ${String.fromCharCode(65 + optIdx)} as correct for Question ${qIdx + 1}`}
                          className="h-4 w-4 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className="text-xs font-bold text-slate-500">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <input
                          type="text"
                          required
                          value={q.options[optIdx]}
                          onChange={(e) =>
                            updateQuestionOption(qIdx, optIdx, e.target.value)
                          }
                          placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                          maxLength={500}
                          className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <input
                      type="text"
                      required
                      value={q.explanation}
                      onChange={(e) =>
                        updateQuestion(qIdx, { explanation: e.target.value })
                      }
                      placeholder="Explanation shown to students after submission..."
                      maxLength={2000}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingTest ? "Update Test" : "Create Test"}
            </button>
          </div>
        </form>
      )}

      {/* Tests List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading tests...
        </div>
      ) : tests.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white py-12 text-center">
          <ClipboardList className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-600">
            No MCQ tests created yet.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {tests.map((test) => {
            const totalMarks = test.questions.reduce(
              (sum, q) => sum + q.marks,
              0
            );
            return (
              <div
                key={test.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                        {test.schoolClass.displayName}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {test.subject.name}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        test.isPublished
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {test.isPublished ? "Published" : "Draft"}
                    </span>
                  </div>

                  <h4 className="text-base font-bold text-slate-900">
                    {test.title}
                  </h4>
                  {test.description && (
                    <p className="text-sm text-slate-600">{test.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {test.durationMinutes} mins
                    </span>
                    <span>
                      {test.questions.length} Qs ({totalMarks} marks)
                    </span>
                    <span>Pass: {test.passingScorePct}%</span>
                    <span>Max Attempts: {test.maxAttempts}</span>
                    <span className="font-semibold text-indigo-700">
                      {test.attemptCount ?? 0} attempt(s)
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => void handleViewAnalytics(test.id)}
                    disabled={loadingAnalyticsId === test.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    {loadingAnalyticsId === test.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BarChart3 className="h-3.5 w-3.5" />
                    )}
                    View Analytics
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleTogglePublish(test)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {test.isPublished ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Unpublish
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Publish
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(test)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTest(test)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
