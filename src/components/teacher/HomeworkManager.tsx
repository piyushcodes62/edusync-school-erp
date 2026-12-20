"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookMarked,
  Calendar,
  CheckCircle2,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import type { HomeworkItem, TeacherAssignedClass } from "./types";

interface HomeworkManagerProps {
  classes: TeacherAssignedClass[];
}

function getDefaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function HomeworkManager({ classes }: HomeworkManagerProps) {
  const [homeworkList, setHomeworkList] = useState<HomeworkItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [classId, setClassId] = useState<string>(classes[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState<string>(
    classes[0]?.subjects[0]?.id ?? ""
  );
  const [title, setTitle] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>(getDefaultDueDate);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === classId) ?? classes[0],
    [classes, classId]
  );

  useEffect(() => {
    if (selectedClass) {
      const hasSub = selectedClass.subjects.some((s) => s.id === subjectId);
      if (!hasSub) {
        setSubjectId(selectedClass.subjects[0]?.id ?? "");
      }
    }
  }, [selectedClass, subjectId]);

  const loadHomework = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classId", filterClassId);
      const q = params.toString();
      const res = await fetch(`/api/teacher/homework${q ? `?${q}` : ""}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load homework");
      }
      setHomeworkList(Array.isArray(data.homework) ? data.homework : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load homework");
    } finally {
      setLoading(false);
    }
  }, [filterClassId]);

  useEffect(() => {
    void loadHomework();
  }, [loadHomework]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim() || !dueDate) {
      setError("Title, description, and due date are required.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/teacher/homework", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId,
          subjectId,
          title: title.trim(),
          description: description.trim(),
          dueDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to post homework");
      }
      setTitle("");
      setDescription("");
      setSuccessMsg(`Posted homework "${data.homework.title}".`);
      await loadHomework();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post homework");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (hw: HomeworkItem) => {
    if (!window.confirm(`Delete homework "${hw.title}"?`)) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/teacher/homework?id=${encodeURIComponent(hw.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete homework");
      }
      setSuccessMsg(`Deleted homework "${hw.title}".`);
      await loadHomework();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete homework"
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Post Homework Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h3 className="text-base font-bold text-slate-900">
          Assign Daily Homework
        </h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Class
            </label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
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
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              {(selectedClass?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name} ({sub.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Due Date
            </label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Homework Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Exercise 4.1 Questions 1-8"
              maxLength={200}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Instructions
          </label>
          <textarea
            required
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Write instructions and submission notes..."
            maxLength={2000}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || classes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Post Homework
          </button>
        </div>
      </form>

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

      {/* Filter & List */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-bold text-slate-900">
            Assigned Homework ({homeworkList.length})
          </h4>
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            aria-label="Filter homework by class"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
          >
            <option value="">All Assigned Classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.displayName}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            Loading homework...
          </div>
        ) : homeworkList.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            <BookMarked className="mx-auto mb-2 h-7 w-7 text-slate-300" />
            No homework posted yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {homeworkList.map((hw) => (
              <div
                key={hw.id}
                className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-start"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                      {hw.schoolClass.displayName}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {hw.subject.name}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                      <Calendar className="h-3 w-3" />
                      Due: {hw.dueDate}
                    </span>
                  </div>
                  <h5 className="font-semibold text-slate-900">{hw.title}</h5>
                  <p className="text-sm text-slate-600">{hw.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDelete(hw)}
                  className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
