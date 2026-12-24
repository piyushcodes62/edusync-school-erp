"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookMarked, CalendarClock, CheckSquare, Square } from "lucide-react";

interface HomeworkItem {
  id: string;
  title: string;
  description: string;
  dueDate: string;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; name: string };
}

interface TimetableEntryItem {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; name: string };
}

const DAY_NAMES: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
};

export function HomeworkTimetableTab({ studentId }: { studentId: string }) {
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [entries, setEntries] = useState<TimetableEntryItem[]>([]);
  const [subjectFilter, setSubjectFilter] = useState<string>("ALL");
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const storageKey = `skolora_hw_checked_${studentId}`;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (parsed && typeof parsed === "object") {
          setCheckedIds(parsed as Record<string, boolean>);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [hwRes, ttRes] = await Promise.all([
        fetch(
          `/api/portal/homework?studentId=${encodeURIComponent(studentId)}`
        ),
        fetch(
          `/api/portal/timetable?studentId=${encodeURIComponent(studentId)}`
        ),
      ]);

      if (!hwRes.ok) {
        const err = (await hwRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(err.error ?? "Failed to load homework");
      }
      if (!ttRes.ok) {
        const err = (await ttRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(err.error ?? "Failed to load timetable");
      }

      const hwJson = (await hwRes.json()) as { homework: HomeworkItem[] };
      const ttJson = (await ttRes.json()) as { entries: TimetableEntryItem[] };

      setHomework(hwJson.homework ?? []);
      setEntries(ttJson.entries ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load schedule data"
      );
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function toggleHomework(hwId: string) {
    setCheckedIds((prev) => {
      const next = { ...prev, [hwId]: !prev[hwId] };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const subjects = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const hw of homework) {
      map.set(hw.subject.id, { id: hw.subject.id, name: hw.subject.name });
    }
    return Array.from(map.values());
  }, [homework]);

  const filteredHomework = useMemo(() => {
    if (subjectFilter === "ALL") return homework;
    return homework.filter((h) => h.subject.id === subjectFilter);
  }, [homework, subjectFilter]);

  const groupedTimetable = useMemo(() => {
    const groups: Array<{
      day: number;
      label: string;
      slots: TimetableEntryItem[];
    }> = [];
    for (let day = 1; day <= 6; day++) {
      const slots = entries.filter((e) => e.dayOfWeek === day);
      if (slots.length > 0) {
        groups.push({
          day,
          label: DAY_NAMES[day] ?? `Day ${day}`,
          slots,
        });
      }
    }
    return groups;
  }, [entries]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading homework and weekly timetable...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Homework Checklist */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <BookMarked className="h-5 w-5 text-indigo-600" />
              <span>Homework Checklist</span>
            </h2>
            <p className="text-xs text-slate-500">
              Tap an assignment to track completion locally
            </p>
          </div>
          {subjects.length > 0 && (
            <select
              aria-label="Filter homework by subject"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="mt-4 space-y-3">
          {filteredHomework.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
              No homework posted for this selection.
            </div>
          ) : (
            filteredHomework.map((hw) => {
              const done = Boolean(checkedIds[hw.id]);
              return (
                <button
                  key={hw.id}
                  type="button"
                  onClick={() => toggleHomework(hw.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    done
                      ? "border-emerald-200 bg-emerald-50/50"
                      : "border-slate-200 bg-slate-50/40 hover:border-indigo-200 hover:bg-white"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {done ? (
                      <CheckSquare className="h-5 w-5 text-emerald-600" />
                    ) : (
                      <Square className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                        {hw.subject.name}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        Due: {hw.dueDate}
                      </span>
                    </div>
                    <p
                      className={`mt-1.5 text-sm font-bold ${
                        done ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {hw.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {hw.description}
                    </p>
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      Assigned by {hw.teacher.name}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Weekly Timetable */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-indigo-600" />
            <span>Weekly Class Timetable</span>
          </h2>
          <p className="text-xs text-slate-500">
            Monday to Saturday class schedule
          </p>
        </div>

        <div className="mt-4 space-y-4">
          {groupedTimetable.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
              No timetable slots configured yet.
            </div>
          ) : (
            groupedTimetable.map((group) => (
              <div
                key={group.day}
                className="rounded-xl border border-slate-200 overflow-hidden"
              >
                <div className="bg-slate-100 px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                  {group.label}
                </div>
                <div className="divide-y divide-slate-100 bg-white">
                  {group.slots.map((slot) => (
                    <div
                      key={slot.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {slot.subject.name}{" "}
                          <span className="font-mono text-xs text-slate-400">
                            ({slot.subject.code})
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {slot.teacher.name}
                          {slot.room ? ` • ${slot.room}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-indigo-50 px-2.5 py-1 font-mono text-xs font-semibold text-indigo-700">
                        {slot.startTime} - {slot.endTime}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
