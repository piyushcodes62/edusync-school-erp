"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import type { StudyModuleItem, TeacherAssignedClass } from "./types";

interface ModulePublisherProps {
  classes: TeacherAssignedClass[];
}

export function ModulePublisher({ classes }: ModulePublisherProps) {
  const [modules, setModules] = useState<StudyModuleItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form state
  const [showForm, setShowForm] = useState<boolean>(false);
  const [editingModule, setEditingModule] = useState<StudyModuleItem | null>(
    null
  );
  const [formClassId, setFormClassId] = useState<string>(classes[0]?.id ?? "");
  const [formSubjectId, setFormSubjectId] = useState<string>(
    classes[0]?.subjects[0]?.id ?? ""
  );
  const [title, setTitle] = useState<string>("");
  const [chapter, setChapter] = useState<string>("");
  const [description, setDescription] = useState<string>("");
  const [notesContent, setNotesContent] = useState<string>("");
  const [pdfFileId, setPdfFileId] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState<boolean>(false);
  const [videoUrl, setVideoUrl] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<string>("0");
  const [isPublished, setIsPublished] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const selectedFormClass = useMemo(
    () => classes.find((c) => c.id === formClassId) ?? classes[0],
    [classes, formClassId]
  );

  useEffect(() => {
    if (selectedFormClass && !editingModule) {
      const hasSub = selectedFormClass.subjects.some(
        (s) => s.id === formSubjectId
      );
      if (!hasSub) {
        setFormSubjectId(selectedFormClass.subjects[0]?.id ?? "");
      }
    }
  }, [selectedFormClass, formSubjectId, editingModule]);

  const loadModules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classId", filterClassId);
      const query = params.toString();
      const res = await fetch(
        `/api/teacher/modules${query ? `?${query}` : ""}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load modules");
      }
      setModules(Array.isArray(data.modules) ? data.modules : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load modules");
    } finally {
      setLoading(false);
    }
  }, [filterClassId]);

  useEffect(() => {
    void loadModules();
  }, [loadModules]);

  const resetForm = () => {
    setEditingModule(null);
    setFormClassId(classes[0]?.id ?? "");
    setFormSubjectId(classes[0]?.subjects[0]?.id ?? "");
    setTitle("");
    setChapter("");
    setDescription("");
    setNotesContent("");
    setPdfFileId(null);
    setPdfFileName(null);
    setVideoUrl("");
    setSortOrder("0");
    setIsPublished(true);
  };

  const openCreateForm = () => {
    resetForm();
    setError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const openEditForm = (mod: StudyModuleItem) => {
    setEditingModule(mod);
    setFormClassId(mod.classId);
    setFormSubjectId(mod.subjectId);
    setTitle(mod.title);
    setChapter(mod.chapter);
    setDescription(mod.description);
    setNotesContent(mod.notesContent);
    setPdfFileId(mod.pdfFileId);
    setPdfFileName(mod.pdfFileId ? "Attached PDF Document" : null);
    setVideoUrl(mod.videoUrl ?? "");
    setSortOrder(String(mod.sortOrder));
    setIsPublished(mod.isPublished);
    setError(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.type !== "application/pdf") {
      setError("Only PDF files are supported for module attachments.");
      e.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("PDF file must be 5 MB or smaller.");
      e.target.value = "";
      return;
    }

    setUploadingPdf(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", "MODULE_PDF");

      const res = await fetch("/api/files/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "PDF upload failed");
      }
      setPdfFileId(data.file.id);
      setPdfFileName(data.file.originalName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF upload failed");
    } finally {
      setUploadingPdf(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !chapter.trim() || !description.trim() || !notesContent.trim()) {
      setError("Title, Chapter, Description, and Study Notes are required.");
      return;
    }

    const parsedOrder = Number(sortOrder);
    if (!Number.isInteger(parsedOrder) || parsedOrder < 0) {
      setError("Sort order must be a non-negative integer.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const url = editingModule
        ? `/api/teacher/modules/${editingModule.id}`
        : "/api/teacher/modules";
      const method = editingModule ? "PATCH" : "POST";

      const payload = editingModule
        ? {
            title: title.trim(),
            chapter: chapter.trim(),
            description: description.trim(),
            notesContent: notesContent.trim(),
            pdfFileId: pdfFileId ?? null,
            videoUrl: videoUrl.trim() ? videoUrl.trim() : null,
            isPublished,
            sortOrder: parsedOrder,
          }
        : {
            classId: formClassId,
            subjectId: formSubjectId,
            title: title.trim(),
            chapter: chapter.trim(),
            description: description.trim(),
            notesContent: notesContent.trim(),
            pdfFileId: pdfFileId ?? null,
            videoUrl: videoUrl.trim() ? videoUrl.trim() : null,
            isPublished,
            sortOrder: parsedOrder,
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to save study module");
      }

      setSuccessMsg(
        editingModule
          ? `Updated module "${data.module.title}".`
          : `Created module "${data.module.title}".`
      );
      setShowForm(false);
      resetForm();
      await loadModules();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save study module"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePublish = async (mod: StudyModuleItem) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/teacher/modules/${mod.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: !mod.isPublished }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to update publish status");
      }
      setSuccessMsg(
        `"${mod.title}" is now ${!mod.isPublished ? "Published" : "Unpublished (Draft)"}.`
      );
      await loadModules();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update module"
      );
    }
  };

  const handleDelete = async (mod: StudyModuleItem) => {
    if (!window.confirm(`Delete module "${mod.title}"?`)) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/teacher/modules/${mod.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to delete module");
      }
      setSuccessMsg(`Deleted module "${mod.title}".`);
      await loadModules();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete module"
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="module-filter-class"
            className="text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Filter Class:
          </label>
          <select
            id="module-filter-class"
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
          New Study Module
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

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-indigo-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-base font-bold text-slate-900">
              {editingModule ? "Edit Study Module" : "Publish New Study Module"}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close module form"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Class
              </label>
              <select
                value={formClassId}
                disabled={Boolean(editingModule)}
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
                disabled={Boolean(editingModule)}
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
                Chapter
              </label>
              <input
                type="text"
                required
                value={chapter}
                onChange={(e) => setChapter(e.target.value)}
                placeholder="e.g. Chapter 4: Decimals"
                maxLength={150}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Sort Order
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Module Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Introduction to Decimal Place Value"
                maxLength={200}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                YouTube Video URL (optional, youtube.com / youtu.be)
              </label>
              <input
                type="url"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                maxLength={500}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Short Description
            </label>
            <textarea
              required
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief overview of learning objectives..."
              maxLength={2000}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Rich Study Notes
            </label>
            <textarea
              required
              rows={5}
              value={notesContent}
              onChange={(e) => setNotesContent(e.target.value)}
              placeholder="Key formulas, step-by-step concepts, and revision points..."
              maxLength={20000}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          {/* PDF Attachment + Publish Toggle */}
          <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                {uploadingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                ) : (
                  <Upload className="h-4 w-4 text-indigo-600" />
                )}
                <span>{uploadingPdf ? "Uploading PDF..." : "Upload PDF (max 5MB)"}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handlePdfUpload}
                  disabled={uploadingPdf}
                  className="hidden"
                />
              </label>

              {pdfFileId && (
                <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                  <FileText className="h-3.5 w-3.5" />
                  <a
                    href={`/api/files/${pdfFileId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline"
                  >
                    {pdfFileName ?? "View Uploaded PDF"}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfFileId(null);
                      setPdfFileName(null);
                    }}
                    className="ml-1 text-indigo-500 hover:text-indigo-800"
                    aria-label="Remove attached PDF"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Publish immediately to students
            </label>
          </div>

          <div className="flex justify-end gap-2.5">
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
              disabled={submitting || uploadingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingModule ? "Save Changes" : "Create Module"}
            </button>
          </div>
        </form>
      )}

      {/* Module List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          Loading study modules...
        </div>
      ) : modules.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white py-12 text-center">
          <BookOpen className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-medium text-slate-600">
            No study modules published yet.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {modules.map((mod) => (
            <div
              key={mod.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300"
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                      {mod.schoolClass.displayName}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {mod.subject.name}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      mod.isPublished
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {mod.isPublished ? "Published" : "Draft"}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {mod.chapter}
                  </p>
                  <h4 className="text-base font-bold text-slate-900">
                    {mod.title}
                  </h4>
                </div>

                <p className="text-sm text-slate-600">{mod.description}</p>

                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 whitespace-pre-line line-clamp-4">
                  {mod.notesContent}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                  {mod.pdfFileId && (
                    <a
                      href={`/api/files/${mod.pdfFileId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Open PDF
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {mod.videoUrl && (
                    <a
                      href={mod.videoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-rose-600 hover:text-rose-800"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Video Lesson
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {typeof mod.completedCount === "number" && (
                    <span className="text-slate-500">
                      {mod.completedCount} student(s) completed
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => void handleTogglePublish(mod)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {mod.isPublished ? (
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
                  onClick={() => openEditForm(mod)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(mod)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
