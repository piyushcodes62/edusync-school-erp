"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  PlayCircle,
} from "lucide-react";

interface StudyModuleItem {
  id: string;
  classId: string;
  subjectId: string;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; name: string };
  title: string;
  chapter: string;
  description: string;
  notesContent: string;
  pdfFileId: string | null;
  videoUrl: string | null;
  sortOrder: number;
  createdAt: string;
  completed: boolean;
  completedAt: string | null;
}

interface SubjectProgressItem {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  totalModules: number;
  completedModules: number;
  progressPct: number;
}

interface ModulesResponse {
  student: {
    id: string;
    schoolId: string;
    name: string;
    classDisplayName: string;
  };
  modules: StudyModuleItem[];
  subjectProgress: SubjectProgressItem[];
}

function getSafeYoutubeEmbedUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return null;
    const allowedHosts = [
      "www.youtube.com",
      "youtube.com",
      "www.youtube-nocookie.com",
    ];
    if (!allowedHosts.includes(parsed.hostname)) return null;
    if (!parsed.pathname.startsWith("/embed/")) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function PortalModulesClient() {
  const [data, setData] = useState<ModulesResponse | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("ALL");
  const [expandedModuleId, setExpandedModuleId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const studentIdRef = useRef<string>("");

  const loadModules = useCallback(async (sidOverride?: string) => {
    const sid = (sidOverride ?? studentIdRef.current).trim();
    const qs = sid ? `?studentId=${encodeURIComponent(sid)}` : "";
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/modules${qs}`);
      const json = (await res.json().catch(() => ({}))) as ModulesResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load study modules");
      }
      setData(json);
      if (json.modules.length > 0) {
        setExpandedModuleId((prev) => prev ?? json.modules[0]!.id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load study modules"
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
    void loadModules(sid);
  }, [loadModules]);

  async function handleToggleComplete(mod: StudyModuleItem) {
    if (togglingId) return;
    setTogglingId(mod.id);
    setError(null);
    const sid = (studentIdRef.current || data?.student.id || "").trim();
    try {
      const res = await fetch(
        `/api/portal/modules/${encodeURIComponent(mod.id)}/progress`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            completed: !mod.completed,
            ...(sid ? { studentId: sid } : {}),
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to update progress");
      }
      await loadModules();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update module progress"
      );
    } finally {
      setTogglingId(null);
    }
  }

  const filteredModules = useMemo(() => {
    const mods = data?.modules ?? [];
    if (selectedSubjectId === "ALL") return mods;
    return mods.filter((m) => m.subjectId === selectedSubjectId);
  }, [data, selectedSubjectId]);

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Loading study modules...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  const subjectProgress = data?.subjectProgress ?? [];

  return (
    <div className="space-y-6">
      {/* Header + Per-Subject Progress Bars */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-indigo-600" />
              <span>Learning Modules</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              {data?.student.name} • {data?.student.classDisplayName} — Study
              notes, PDFs, and video lessons
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Subject Progress Cards */}
        {subjectProgress.length > 0 && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {subjectProgress.map((sp) => {
              const isSelected = selectedSubjectId === sp.subjectId;
              return (
                <button
                  key={sp.subjectId}
                  type="button"
                  onClick={() =>
                    setSelectedSubjectId(isSelected ? "ALL" : sp.subjectId)
                  }
                  className={`rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-100"
                      : "border-slate-200 bg-slate-50/60 hover:border-indigo-200 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {sp.subjectName}
                    </span>
                    <span className="font-mono text-xs font-bold text-indigo-700">
                      {sp.progressPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all"
                      style={{ width: `${sp.progressPct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {sp.completedModules} of {sp.totalModules} modules completed
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {/* Filter pills */}
        {subjectProgress.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedSubjectId("ALL")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                selectedSubjectId === "ALL"
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              All Subjects ({data?.modules.length ?? 0})
            </button>
            {subjectProgress.map((sp) => (
              <button
                key={sp.subjectId}
                type="button"
                onClick={() => setSelectedSubjectId(sp.subjectId)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  selectedSubjectId === sp.subjectId
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {sp.subjectName} ({sp.totalModules})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Modules List */}
      {filteredModules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No published modules available for this subject yet.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredModules.map((mod) => {
            const isExpanded = expandedModuleId === mod.id;
            const safeVideoUrl = getSafeYoutubeEmbedUrl(mod.videoUrl);

            return (
              <article
                key={mod.id}
                className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden"
              >
                {/* Module Header */}
                <div className="flex flex-col gap-3 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedModuleId(isExpanded ? null : mod.id)
                    }
                    className="text-left flex-1 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="rounded bg-indigo-50 px-2 py-0.5 text-indigo-700">
                        {mod.subject.name}
                      </span>
                      <span className="text-slate-500">{mod.chapter}</span>
                    </div>
                    <h2 className="mt-1.5 text-base sm:text-lg font-bold text-slate-900">
                      {mod.title}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-slate-600">
                      {mod.description}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={togglingId === mod.id}
                      onClick={() => handleToggleComplete(mod)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition disabled:opacity-60 ${
                        mod.completed
                          ? "bg-emerald-100 text-emerald-800 border border-emerald-200 hover:bg-emerald-200"
                          : "bg-slate-900 text-white hover:bg-slate-800"
                      }`}
                    >
                      {mod.completed ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          <span>Completed</span>
                        </>
                      ) : (
                        <>
                          <Circle className="h-4 w-4" />
                          <span>
                            {togglingId === mod.id
                              ? "Saving..."
                              : "Mark Completed"}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedModuleId(isExpanded ? null : mod.id)
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {isExpanded ? "Hide Lesson" : "Open Lesson"}
                    </button>
                  </div>
                </div>

                {/* Expanded Lesson Body */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/50 p-4 sm:p-6 space-y-5">
                    {/* PDF Attachment (opens in new tab — never iframe) */}
                    {mod.pdfFileId && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                        <div className="flex items-center gap-2.5 text-sm font-semibold text-indigo-950">
                          <FileText className="h-5 w-5 text-indigo-600" />
                          <span>Chapter Study PDF Attachment</span>
                        </div>
                        <a
                          href={`/api/files/${encodeURIComponent(
                            mod.pdfFileId
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open / Download PDF</span>
                        </a>
                      </div>
                    )}

                    {/* Study Notes (plain text escaped safely by React) */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">
                        Study Notes
                      </h3>
                      <div className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                        {mod.notesContent}
                      </div>
                    </div>

                    {/* Embedded YouTube Lesson */}
                    {safeVideoUrl && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1.5 mb-3">
                          <PlayCircle className="h-4 w-4 text-rose-600" />
                          <span>Video Lesson</span>
                        </h3>
                        <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
                          <iframe
                            src={safeVideoUrl}
                            title={`${mod.title} Video Lesson`}
                            className="h-full w-full border-0"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
