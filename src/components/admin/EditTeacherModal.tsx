"use client";

import React, { useState } from "react";
import { Edit3, Trash2, X } from "lucide-react";
import { extractApiError } from "./format";
import { SchoolClassItem, SubjectItem, TeacherItem } from "./types";

interface EditTeacherModalProps {
  teacher: TeacherItem;
  classes: SchoolClassItem[];
  subjects: SubjectItem[];
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export default function EditTeacherModal({
  teacher,
  classes,
  subjects,
  onClose,
  onSuccess,
  onNotify,
}: EditTeacherModalProps) {
  const [name, setName] = useState(teacher.name);
  const [email, setEmail] = useState(teacher.email);
  const [phone, setPhone] = useState(teacher.phone ?? "");
  const [qualification, setQualification] = useState(teacher.qualification ?? "");
  const [designation, setDesignation] = useState(teacher.designation ?? "");
  const [assignments, setAssignments] = useState(
    teacher.teacherAssignments.map((a) => ({
      classId: a.classId,
      subjectId: a.subjectId,
      isClassTeacher: a.isClassTeacher,
    }))
  );
  const [addClassId, setAddClassId] = useState(classes[0]?.id ?? "");
  const [addSubjectId, setAddSubjectId] = useState(
    subjects.find((s) => s.classId === classes[0]?.id)?.id ?? ""
  );
  const [addIsClassTeacher, setAddIsClassTeacher] = useState(false);
  const [saving, setSaving] = useState(false);

  const classSubjects = subjects.filter((s) => s.classId === addClassId);

  const handleAddPair = () => {
    if (!addClassId || !addSubjectId) return;
    if (assignments.some((a) => a.classId === addClassId && a.subjectId === addSubjectId)) {
      return;
    }
    setAssignments((prev) => [
      ...prev,
      { classId: addClassId, subjectId: addSubjectId, isClassTeacher: addIsClassTeacher },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/teachers/${teacher.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: name,
          email,
          phone: phone || null,
          qualification: qualification || null,
          designation: designation || null,
          assignments,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      onSuccess();
      onNotify("success", `Teacher profile updated for ${name}.`);
      onClose();
    } catch {
      onNotify("error", "Network error updating teacher");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Edit3 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Edit Teacher Profile</h3>
              <p className="text-xs text-slate-500">
                Changing email immediately revokes existing teacher login sessions.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">
              Full Name *
              <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Email *
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Phone (10-digit or E.164)
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Qualification
              <input placeholder="e.g. M.Sc., B.Ed." value={qualification} onChange={(e) => setQualification(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-medium text-slate-700 sm:col-span-2">
              Designation
              <input placeholder="e.g. Senior Mathematics Teacher" value={designation} onChange={(e) => setDesignation(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
          </div>

          <div className="border-t border-slate-200 pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Class &amp; Subject Assignments
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={addClassId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setAddClassId(cid);
                  setAddSubjectId(subjects.find((s) => s.classId === cid)?.id ?? "");
                }}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.displayName}</option>
                ))}
              </select>
              <select
                value={addSubjectId}
                onChange={(e) => setAddSubjectId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {classSubjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1 text-xs">
                <input type="checkbox" checked={addIsClassTeacher} onChange={(e) => setAddIsClassTeacher(e.target.checked)} />
                Class Teacher
              </label>
              <button type="button" onClick={handleAddPair} className="rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700">
                + Add
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {assignments.map((a) => {
                const c = classes.find((x) => x.id === a.classId);
                const s = subjects.find((x) => x.id === a.subjectId);
                return (
                  <span key={`${a.classId}:${a.subjectId}`} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                    {c?.displayName ?? a.classId} · {s?.name ?? a.subjectId}
                    {a.isClassTeacher ? " ★" : ""}
                    <button
                      type="button"
                      onClick={() => setAssignments((prev) => prev.filter((x) => !(x.classId === a.classId && x.subjectId === a.subjectId)))}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
