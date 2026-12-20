"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Save,
  Send,
} from "lucide-react";
import type { ExamTermItem, MarkRow, TeacherAssignedClass } from "./types";

interface MarksEntryManagerProps {
  classes: TeacherAssignedClass[];
  examTerms: ExamTermItem[];
}

interface EditableMarkRow extends MarkRow {
  marksInput: string;
  maxMarksInput: string;
  remarksInput: string;
}

function computePreviewGrade(marksObtained: number, maxMarks: number): string {
  if (maxMarks <= 0) return "F";
  const pct = (marksObtained / maxMarks) * 100;
  if (pct >= 90) return "A+";
  if (pct >= 80) return "A";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 40) return "D";
  return "F";
}

export function MarksEntryManager({
  classes,
  examTerms,
}: MarksEntryManagerProps) {
  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes[0]?.id ?? ""
  );
  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? classes[0],
    [classes, selectedClassId]
  );

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    classes[0]?.subjects[0]?.id ?? ""
  );
  const [selectedTermId, setSelectedTermId] = useState<string>(
    examTerms[0]?.id ?? ""
  );
  const [bulkMaxMarks, setBulkMaxMarks] = useState<string>("100");
  const [rows, setRows] = useState<EditableMarkRow[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (selectedClass) {
      const hasSubject = selectedClass.subjects.some(
        (s) => s.id === selectedSubjectId
      );
      if (!hasSubject) {
        setSelectedSubjectId(selectedClass.subjects[0]?.id ?? "");
      }
    }
  }, [selectedClass, selectedSubjectId]);

  useEffect(() => {
    if (!selectedTermId && examTerms[0]?.id) {
      setSelectedTermId(examTerms[0].id);
    }
  }, [examTerms, selectedTermId]);

  const loadMarks = useCallback(
    async (options?: { preserveSuccess?: boolean }) => {
      if (!selectedClassId || !selectedSubjectId || !selectedTermId) return;
      setLoading(true);
      setError(null);
      if (!options?.preserveSuccess) {
        setSuccessMsg(null);
      }
    try {
      const params = new URLSearchParams({
        classId: selectedClassId,
        subjectId: selectedSubjectId,
        examTermId: selectedTermId,
      });
      const res = await fetch(`/api/teacher/marks?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load marks");
      }
      const loaded: MarkRow[] = Array.isArray(data.students)
        ? data.students
        : [];
      setRows(
        loaded.map((r) => ({
          ...r,
          marksInput:
            r.marksObtained !== null && r.marksObtained !== undefined
              ? String(r.marksObtained)
              : "",
          maxMarksInput: String(r.maxMarks ?? 100),
          remarksInput: r.remarks ?? "",
        }))
      );
      if (loaded[0]?.maxMarks) {
        setBulkMaxMarks(String(loaded[0].maxMarks));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load marks");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [selectedClassId, selectedSubjectId, selectedTermId]);

  useEffect(() => {
    void loadMarks();
  }, [loadMarks]);

  const updateRow = (
    studentId: string,
    patch: Partial<Pick<EditableMarkRow, "marksInput" | "maxMarksInput" | "remarksInput">>
  ) => {
    setError(null);
    setSuccessMsg(null);
    setRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, ...patch } : row
      )
    );
  };

  const applyBulkMaxMarks = () => {
    const parsed = Number(bulkMaxMarks);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
      setError("Max marks must be an integer between 1 and 1000.");
      return;
    }
    setError(null);
    setRows((prev) =>
      prev.map((row) => ({ ...row, maxMarksInput: String(parsed) }))
    );
  };

  const getRowValidationError = (row: EditableMarkRow): string | null => {
    if (row.marksInput.trim() === "") return null;
    const obtained = Number(row.marksInput);
    const max = Number(row.maxMarksInput);
    if (!Number.isInteger(max) || max < 1 || max > 1000) {
      return "Max marks must be 1–1000";
    }
    if (!Number.isInteger(obtained) || obtained < 0 || obtained > max) {
      return `Must be 0–${max}`;
    }
    return null;
  };

  const handleSubmit = async (action: "DRAFT" | "PUBLISH") => {
    if (!selectedClassId || !selectedSubjectId || !selectedTermId) return;

    const filledRows = rows.filter((r) => r.marksInput.trim() !== "");
    if (filledRows.length === 0) {
      setError("Enter marks for at least one student before saving.");
      return;
    }

    for (const row of filledRows) {
      const rowErr = getRowValidationError(row);
      if (rowErr) {
        setError(`Invalid marks for ${row.studentName}: ${rowErr}`);
        return;
      }
    }

    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const entries = filledRows.map((r) => ({
        studentId: r.studentId,
        marksObtained: Number(r.marksInput),
        maxMarks: Number(r.maxMarksInput),
        remarks: r.remarksInput.trim() ? r.remarksInput.trim() : null,
      }));

      const res = await fetch("/api/teacher/marks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId: selectedClassId,
          subjectId: selectedSubjectId,
          examTermId: selectedTermId,
          action,
          entries,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to save marks");
      }

      setSuccessMsg(
        action === "PUBLISH"
          ? `Published ${data.count} marksheet entry(ies). Results are now visible on /results and the Parent Portal.`
          : `Saved ${data.count} draft mark entry(ies).`
      );
      await loadMarks({ preserveSuccess: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save marks");
    } finally {
      setSaving(false);
    }
  };

  if (classes.length === 0 || examTerms.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        {classes.length === 0
          ? "No assigned classes or subjects found."
          : "No active exam terms configured by admin."}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Selection & Actions Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="marks-class"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Class
            </label>
            <select
              id="marks-class"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.displayName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="marks-subject"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Subject
            </label>
            <select
              id="marks-subject"
              value={selectedSubjectId}
              onChange={(e) => setSelectedSubjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              {(selectedClass?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name} ({sub.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="marks-term"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Exam Term
            </label>
            <select
              id="marks-term"
              value={selectedTermId}
              onChange={(e) => setSelectedTermId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              {examTerms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name} ({term.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="bulk-max-marks"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Max Marks (Bulk)
            </label>
            <div className="flex gap-2">
              <input
                id="bulk-max-marks"
                type="number"
                min={1}
                max={1000}
                value={bulkMaxMarks}
                onChange={(e) => setBulkMaxMarks(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={applyBulkMaxMarks}
                className="shrink-0 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Apply
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => void handleSubmit("DRAFT")}
            disabled={loading || saving || rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Draft
          </button>

          <button
            type="button"
            onClick={() => void handleSubmit("PUBLISH")}
            disabled={loading || saving || rows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Publish Results
          </button>
        </div>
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

      {/* Marks Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            Loading student marks...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No active students found for this class.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Marks Obtained</th>
                  <th className="px-4 py-3">Max Marks</th>
                  <th className="px-4 py-3">Grade</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const rowErr = getRowValidationError(row);
                  const obtained = Number(row.marksInput);
                  const max = Number(row.maxMarksInput);
                  const previewGrade =
                    row.marksInput.trim() !== "" && !rowErr
                      ? computePreviewGrade(obtained, max)
                      : row.grade ?? "—";

                  return (
                    <tr key={row.studentId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {row.studentName}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {row.schoolId}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          max={Number(row.maxMarksInput) || 1000}
                          step={1}
                          value={row.marksInput}
                          onChange={(e) =>
                            updateRow(row.studentId, {
                              marksInput: e.target.value,
                            })
                          }
                          placeholder="0"
                          aria-label={`Marks obtained for ${row.studentName}`}
                          className={`w-24 rounded-lg border px-2.5 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 ${
                            rowErr
                              ? "border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500/20"
                              : "border-slate-300 bg-white text-slate-900 focus:border-indigo-500 focus:ring-indigo-500/20"
                          }`}
                        />
                        {rowErr && (
                          <p className="mt-1 text-xs font-medium text-rose-600">
                            {rowErr}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          step={1}
                          value={row.maxMarksInput}
                          onChange={(e) =>
                            updateRow(row.studentId, {
                              maxMarksInput: e.target.value,
                            })
                          }
                          aria-label={`Max marks for ${row.studentName}`}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex min-w-[2.25rem] justify-center rounded-md px-2 py-0.5 text-xs font-bold ${
                            previewGrade === "F"
                              ? "bg-rose-100 text-rose-700"
                              : previewGrade === "—"
                              ? "bg-slate-100 text-slate-400"
                              : "bg-indigo-50 text-indigo-700"
                          }`}
                        >
                          {previewGrade}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        {row.status === "PUBLISHED" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                            <FileCheck2 className="h-3.5 w-3.5" />
                            Published
                          </span>
                        ) : row.status === "DRAFT" ? (
                          <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                            Draft
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                            Not Entered
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={row.remarksInput}
                          onChange={(e) =>
                            updateRow(row.studentId, {
                              remarksInput: e.target.value,
                            })
                          }
                          placeholder="Teacher remarks..."
                          maxLength={300}
                          aria-label={`Remarks for ${row.studentName}`}
                          className="w-full min-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
