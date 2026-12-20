"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import type { TeacherAssignedClass, TimetableEntryItem } from "./types";

interface TimetableManagerProps {
  classes: TeacherAssignedClass[];
}

const DAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

export function TimetableManager({ classes }: TimetableManagerProps) {
  const [entries, setEntries] = useState<TimetableEntryItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [classId, setClassId] = useState<string>(classes[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState<string>(
    classes[0]?.subjects[0]?.id ?? ""
  );
  const [dayOfWeek, setDayOfWeek] = useState<number>(1);
  const [startTime, setStartTime] = useState<string>("09:00");
  const [endTime, setEndTime] = useState<string>("09:45");
  const [room, setRoom] = useState<string>("");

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

  const loadTimetable = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterClassId) params.set("classId", filterClassId);
      const q = params.toString();
      const res = await fetch(`/api/teacher/timetable${q ? `?${q}` : ""}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load timetable");
      }
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load timetable"
      );
    } finally {
      setLoading(false);
    }
  }, [filterClassId]);

  useEffect(() => {
    void loadTimetable();
  }, [loadTimetable]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (endTime <= startTime) {
      setError("End time must be after start time.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/teacher/timetable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classId,
          subjectId,
          dayOfWeek,
          startTime,
          endTime,
          room: room.trim() ? room.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to add timetable slot");
      }
      setRoom("");
      setSuccessMsg("Added weekly timetable slot.");
      await loadTimetable();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to add timetable slot"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (entryId: string) => {
    if (!window.confirm("Remove this timetable slot?")) return;
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/teacher/timetable/${entryId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to remove timetable slot");
      }
      setSuccessMsg("Removed timetable slot.");
      await loadTimetable();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to remove timetable slot"
      );
    }
  };

  const entriesByDay = useMemo(() => {
    const map = new Map<number, TimetableEntryItem[]>();
    for (const d of DAYS) {
      map.set(d.value, []);
    }
    for (const entry of entries) {
      const list = map.get(entry.dayOfWeek) ?? [];
      list.push(entry);
      map.set(entry.dayOfWeek, list);
    }
    return map;
  }, [entries]);

  return (
    <div className="space-y-5">
      {/* Add Timetable Slot Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h3 className="text-base font-bold text-slate-900">
          Add Class Timetable Slot
        </h3>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Class
            </label>
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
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
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {(selectedClass?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Day
            </label>
            <select
              value={dayOfWeek}
              onChange={(e) => setDayOfWeek(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {DAYS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Start Time
            </label>
            <input
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              End Time
            </label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Room (Optional)
            </label>
            <input
              type="text"
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="e.g. Room 201"
              maxLength={100}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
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
            Add Slot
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

      {/* Weekly Schedule */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CalendarDays className="h-4 w-4 text-indigo-600" />
            Weekly Timetable ({entries.length} slots)
          </h4>
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            aria-label="Filter timetable by class"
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
            Loading weekly timetable...
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {DAYS.map((day) => {
              const daySlots = entriesByDay.get(day.value) ?? [];
              return (
                <div
                  key={day.value}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <h5 className="mb-2.5 border-b border-slate-200 pb-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    {day.label}
                  </h5>

                  {daySlots.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-400">
                      No classes scheduled
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {daySlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 shadow-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                              <Clock className="h-3.5 w-3.5" />
                              {slot.startTime} – {slot.endTime}
                            </div>
                            <p className="text-sm font-semibold text-slate-900">
                              {slot.subject.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {slot.schoolClass.displayName} •{" "}
                              {slot.teacher.name}
                            </p>
                            {slot.room && (
                              <p className="inline-flex items-center gap-1 text-xs text-slate-500">
                                <MapPin className="h-3 w-3" />
                                {slot.room}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDelete(slot.id)}
                            aria-label={`Delete ${slot.subject.name} slot`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
