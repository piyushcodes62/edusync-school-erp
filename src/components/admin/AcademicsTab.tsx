"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  Check,
  Edit3,
  GraduationCap,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { extractApiError, formatInr, getStatusBadgeClass } from "./format";
import EditTeacherModal from "./EditTeacherModal";
import {
  ExamTermItem,
  SchoolClassItem,
  SubjectItem,
  TeacherItem,
} from "./types";

interface AcademicsTabProps {
  onNotify: (type: "success" | "error", message: string) => void;
}

interface AssignmentDraft {
  classId: string;
  subjectId: string;
  isClassTeacher: boolean;
}

export default function AcademicsTab({ onNotify }: AcademicsTabProps) {
  const [classes, setClasses] = useState<SchoolClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [terms, setTerms] = useState<ExamTermItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Class form
  const [clsName, setClsName] = useState("");
  const [clsSection, setClsSection] = useState("A");
  const [clsYear, setClsYear] = useState("2026");
  const [clsAdmFee, setClsAdmFee] = useState("2500");
  const [clsMonFee, setClsMonFee] = useState("1500");
  const [creatingClass, setCreatingClass] = useState(false);

  // Edit Class inline
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editAdmFee, setEditAdmFee] = useState("");
  const [editMonFee, setEditMonFee] = useState("");
  const [savingClass, setSavingClass] = useState(false);

  // Create Subject form
  const [subName, setSubName] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subClassId, setSubClassId] = useState("");
  const [creatingSubject, setCreatingSubject] = useState(false);

  // Create Exam Term form
  const [termName, setTermName] = useState("");
  const [termYear, setTermYear] = useState("2026");
  const [termActive, setTermActive] = useState(true);
  const [creatingTerm, setCreatingTerm] = useState(false);

  // Create Teacher form
  const [tName, setTName] = useState("");
  const [tEmail, setTEmail] = useState("");
  const [tPhone, setTPhone] = useState("");
  const [tPassword, setTPassword] = useState("");
  const [tAssignClassId, setTAssignClassId] = useState("");
  const [tAssignSubjectId, setTAssignSubjectId] = useState("");
  const [tIsClassTeacher, setTIsClassTeacher] = useState(false);
  const [tInitialAssignments, setTInitialAssignments] = useState<
    AssignmentDraft[]
  >([]);
  const [creatingTeacher, setCreatingTeacher] = useState(false);
  const [createdTempPassword, setCreatedTempPassword] = useState<{
    email: string;
    password: string;
  } | null>(null);

  // Manage teacher assignments
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [editAssignments, setEditAssignments] = useState<AssignmentDraft[]>([]);
  const [editClassId, setEditClassId] = useState("");
  const [editSubjectId, setEditSubjectId] = useState("");
  const [editIsClassTeacher, setEditIsClassTeacher] = useState(false);
  const [savingTeacherId, setSavingTeacherId] = useState<string | null>(null);
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<"ACTIVE" | "ARCHIVED" | "ALL">("ACTIVE");
  const [profileTeacher, setProfileTeacher] = useState<TeacherItem | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [clsRes, subRes, termRes, teaRes] = await Promise.all([
        fetch("/api/admin/classes", { cache: "no-store" }),
        fetch("/api/admin/subjects", { cache: "no-store" }),
        fetch("/api/admin/terms", { cache: "no-store" }),
        fetch("/api/admin/teachers", { cache: "no-store" }),
      ]);

      if (clsRes.ok) {
        const j = (await clsRes.json()) as { classes: SchoolClassItem[] };
        const list = j.classes ?? [];
        setClasses(list);
        if (list.length > 0 && !subClassId) {
          setSubClassId(list[0]!.id);
        }
      } else {
        onNotify("error", await extractApiError(clsRes));
      }

      if (subRes.ok) {
        const j = (await subRes.json()) as { subjects: SubjectItem[] };
        setSubjects(j.subjects ?? []);
      }

      if (termRes.ok) {
        const j = (await termRes.json()) as { terms: ExamTermItem[] };
        setTerms(j.terms ?? []);
      }

      if (teaRes.ok) {
        const j = (await teaRes.json()) as { teachers: TeacherItem[] };
        setTeachers(j.teachers ?? []);
      }
    } catch {
      onNotify("error", "Failed to load academic records");
    } finally {
      setLoading(false);
    }
  }, [onNotify, subClassId]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const subjectsByClass = useMemo(() => {
    const map = new Map<string, SubjectItem[]>();
    for (const s of subjects) {
      const list = map.get(s.classId) ?? [];
      list.push(s);
      map.set(s.classId, list);
    }
    return map;
  }, [subjects]);

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClass(true);
    try {
      const res = await fetch("/api/admin/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: clsName.trim(),
          section: clsSection.trim(),
          academicYear: clsYear.trim(),
          admissionFeeInr: Number(clsAdmFee),
          monthlyFeeInr: Number(clsMonFee),
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setClsName("");
      onNotify("success", "Class created successfully");
      await fetchAll();
    } catch {
      onNotify("error", "Failed to create class");
    } finally {
      setCreatingClass(false);
    }
  };

  const handleSaveClassFees = async (classId: string) => {
    setSavingClass(true);
    try {
      const res = await fetch(`/api/admin/classes/${classId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          admissionFeeInr: Number(editAdmFee),
          monthlyFeeInr: Number(editMonFee),
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setEditingClassId(null);
      onNotify("success", "Class fee structure updated");
      await fetchAll();
    } catch {
      onNotify("error", "Failed to update class fees");
    } finally {
      setSavingClass(false);
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subClassId) {
      onNotify("error", "Select a class first");
      return;
    }
    setCreatingSubject(true);
    try {
      const res = await fetch("/api/admin/subjects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: subName.trim(),
          code: subCode.trim().toUpperCase(),
          classId: subClassId,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setSubName("");
      setSubCode("");
      onNotify("success", "Subject created");
      await fetchAll();
    } catch {
      onNotify("error", "Failed to create subject");
    } finally {
      setCreatingSubject(false);
    }
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingTerm(true);
    try {
      const res = await fetch("/api/admin/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: termName.trim(),
          academicYear: termYear.trim(),
          isActive: termActive,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setTermName("");
      onNotify("success", "Exam term created");
      await fetchAll();
    } catch {
      onNotify("error", "Failed to create exam term");
    } finally {
      setCreatingTerm(false);
    }
  };

  const addDraftAssignment = () => {
    if (!tAssignClassId || !tAssignSubjectId) return;
    if (
      tInitialAssignments.some(
        (a) =>
          a.classId === tAssignClassId && a.subjectId === tAssignSubjectId
      )
    ) {
      return;
    }
    setTInitialAssignments((prev) => [
      ...prev,
      {
        classId: tAssignClassId,
        subjectId: tAssignSubjectId,
        isClassTeacher: tIsClassTeacher,
      },
    ]);
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingTeacher(true);
    setCreatedTempPassword(null);
    try {
      const payload: {
        name: string;
        email: string;
        phone?: string | null;
        password?: string;
        assignments: AssignmentDraft[];
      } = {
        name: tName.trim(),
        email: tEmail.trim(),
        assignments: tInitialAssignments,
      };
      if (tPhone.trim()) payload.phone = tPhone.trim();
      if (tPassword.trim()) payload.password = tPassword.trim();

      const res = await fetch("/api/admin/teachers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const json = (await res.json()) as {
        teacher: TeacherItem;
        tempPassword?: string;
      };
      if (json.tempPassword) {
        setCreatedTempPassword({
          email: json.teacher.email,
          password: json.tempPassword,
        });
      }
      setTName("");
      setTEmail("");
      setTPhone("");
      setTPassword("");
      setTInitialAssignments([]);
      onNotify("success", `Teacher account created for ${json.teacher.name}`);
      await fetchAll();
    } catch {
      onNotify("error", "Failed to create teacher");
    } finally {
      setCreatingTeacher(false);
    }
  };

  const startEditAssignments = (teacher: TeacherItem) => {
    setEditingTeacherId(teacher.id);
    setEditAssignments(
      teacher.teacherAssignments.map((a) => ({
        classId: a.classId,
        subjectId: a.subjectId,
        isClassTeacher: a.isClassTeacher,
      }))
    );
    const firstClassId = classes[0]?.id ?? "";
    setEditClassId(firstClassId);
    const firstSubId = (subjectsByClass.get(firstClassId) ?? [])[0]?.id ?? "";
    setEditSubjectId(firstSubId);
    setEditIsClassTeacher(false);
  };

  const addEditAssignment = () => {
    if (!editClassId || !editSubjectId) return;
    if (
      editAssignments.some(
        (a) => a.classId === editClassId && a.subjectId === editSubjectId
      )
    ) {
      return;
    }
    setEditAssignments((prev) => [
      ...prev,
      {
        classId: editClassId,
        subjectId: editSubjectId,
        isClassTeacher: editIsClassTeacher,
      },
    ]);
  };

  const handleSaveTeacherAssignments = async (teacherId: string) => {
    setSavingTeacherId(teacherId);
    try {
      const res = await fetch(`/api/admin/teachers/${teacherId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignments: editAssignments }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setEditingTeacherId(null);
      onNotify("success", "Teacher assignments updated");
      await fetchAll();
    } catch {
      onNotify("error", "Failed to save teacher assignments");
    } finally {
      setSavingTeacherId(null);
    }
  };

  const getClassLabel = (classId: string) =>
    classes.find((c) => c.id === classId)?.displayName ?? classId;
  const getSubjectLabel = (subjectId: string) => {
    const s = subjects.find((x) => x.id === subjectId);
    return s ? `${s.name} (${s.code})` : subjectId;
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Academics, Classes &amp; Teacher Management
          </h2>
          <p className="text-sm text-slate-500">
            Configure class fee schedules, subjects, exam terms, and teacher
            class-subject assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Classes & Fee Structure */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">
            Classes &amp; Fee Structure
          </h3>
        </div>

        <form
          onSubmit={handleCreateClass}
          className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-6"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600">
              Class Name
            </label>
            <input
              type="text"
              required
              value={clsName}
              onChange={(e) => setClsName(e.target.value)}
              placeholder="e.g. Grade 7"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Section
            </label>
            <input
              type="text"
              required
              value={clsSection}
              onChange={(e) => setClsSection(e.target.value)}
              placeholder="A"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Admission Fee (₹)
            </label>
            <input
              type="number"
              min={0}
              required
              value={clsAdmFee}
              onChange={(e) => setClsAdmFee(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Monthly Fee (₹)
            </label>
            <input
              type="number"
              min={0}
              required
              value={clsMonFee}
              onChange={(e) => setClsMonFee(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="w-20">
              <label className="block text-xs font-medium text-slate-600">
                Year
              </label>
              <input
                type="text"
                required
                pattern="\d{4}"
                value={clsYear}
                onChange={(e) => setClsYear(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={creatingClass}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Year</th>
                <th className="px-4 py-3">Admission Fee</th>
                <th className="px-4 py-3">Monthly Fee</th>
                <th className="px-4 py-3">Students / Subjects</th>
                <th className="px-4 py-3 text-right">Edit Fees</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classes.map((cls) => {
                const isEditing = editingClassId === cls.id;
                return (
                  <tr key={cls.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {cls.displayName}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {cls.academicYear}
                    </td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editAdmFee}
                          onChange={(e) => setEditAdmFee(e.target.value)}
                          className="w-28 rounded-lg border border-indigo-300 px-2 py-1 text-sm"
                        />
                      ) : (
                        formatInr(cls.admissionFeeInr)
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editMonFee}
                          onChange={(e) => setEditMonFee(e.target.value)}
                          className="w-28 rounded-lg border border-indigo-300 px-2 py-1 text-sm"
                        />
                      ) : (
                        formatInr(cls.monthlyFeeInr)
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {cls._count.students} students &middot;{" "}
                      {cls._count.subjects} subjects
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={savingClass}
                            onClick={() => void handleSaveClassFees(cls.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingClassId(null)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingClassId(cls.id);
                            setEditAdmFee(String(cls.admissionFeeInr));
                            setEditMonFee(String(cls.monthlyFeeInr));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit Fees
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Subjects & Exam Terms */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Subjects */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-semibold text-slate-900">
              Subjects
            </h3>
          </div>

          <form
            onSubmit={handleCreateSubject}
            className="mb-4 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4"
          >
            <select
              aria-label="Subject class"
              value={subClassId}
              onChange={(e) => setSubClassId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              placeholder="Subject name"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              value={subCode}
              onChange={(e) => setSubCode(e.target.value)}
              placeholder="Code (e.g. HIST)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm uppercase"
            />
            <button
              type="submit"
              disabled={creatingSubject}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </form>

          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
            {subjects.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <div>
                  <span className="font-medium text-slate-900">{sub.name}</span>
                  <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                    {sub.code}
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  {sub.schoolClass?.displayName ?? getClassLabel(sub.classId)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Exam Terms */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-semibold text-slate-900">
              Exam Terms
            </h3>
          </div>

          <form
            onSubmit={handleCreateTerm}
            className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
          >
            <input
              type="text"
              required
              value={termName}
              onChange={(e) => setTermName(e.target.value)}
              placeholder="e.g. Final Exam 2026"
              className="min-w-[160px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              pattern="\d{4}"
              value={termYear}
              onChange={(e) => setTermYear(e.target.value)}
              className="w-20 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-sm"
            />
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={termActive}
                onChange={(e) => setTermActive(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              Active
            </label>
            <button
              type="submit"
              disabled={creatingTerm}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Create Term
            </button>
          </form>

          <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
            {terms.map((term) => (
              <div
                key={term.id}
                className="flex items-center justify-between py-2.5 text-sm"
              >
                <div>
                  <span className="font-medium text-slate-900">
                    {term.name}
                  </span>
                  <span className="ml-2 text-xs text-slate-500">
                    AY {term.academicYear}
                  </span>
                </div>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                    term.isActive ? "ACTIVE" : "INACTIVE"
                  )}`}
                >
                  {term.isActive ? "ACTIVE" : "INACTIVE"}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Teachers Manager */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base font-semibold text-slate-900">
            Teachers &amp; Class-Subject Assignments
          </h3>
        </div>

        {createdTempPassword && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <strong>Teacher Created:</strong> {createdTempPassword.email}{" "}
            &middot; One-time temporary password:{" "}
            <code className="rounded bg-white px-2 py-0.5 font-mono font-bold">
              {createdTempPassword.password}
            </code>{" "}
            (User must change password on first login.)
          </div>
        )}

        <form
          onSubmit={handleCreateTeacher}
          className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              type="text"
              required
              value={tName}
              onChange={(e) => setTName(e.target.value)}
              placeholder="Full Name"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <input
              type="email"
              required
              value={tEmail}
              onChange={(e) => setTEmail(e.target.value)}
              placeholder="Email (teacher@skolora.school)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={tPhone}
              onChange={(e) => setTPhone(e.target.value)}
              placeholder="WhatsApp (+9198...)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={tPassword}
              onChange={(e) => setTPassword(e.target.value)}
              placeholder="Temp password (optional auto)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
            <span className="text-xs font-semibold text-slate-600">
              Assign Class/Subject:
            </span>
            <select
              aria-label="New teacher class"
              value={tAssignClassId}
              onChange={(e) => {
                const cid = e.target.value;
                setTAssignClassId(cid);
                const firstSub = (subjectsByClass.get(cid) ?? [])[0]?.id ?? "";
                setTAssignSubjectId(firstSub);
              }}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>

            <select
              aria-label="New teacher subject"
              value={tAssignSubjectId}
              onChange={(e) => setTAssignSubjectId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Select Subject</option>
              {(subjectsByClass.get(tAssignClassId) ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={tIsClassTeacher}
                onChange={(e) => setTIsClassTeacher(e.target.checked)}
              />
              Class Teacher
            </label>

            <button
              type="button"
              onClick={addDraftAssignment}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              + Add Pair
            </button>

            <div className="ml-auto">
              <button
                type="submit"
                disabled={creatingTeacher}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {creatingTeacher ? "Creating..." : "Create Teacher"}
              </button>
            </div>
          </div>

          {tInitialAssignments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {tInitialAssignments.map((a) => (
                <span
                  key={`${a.classId}:${a.subjectId}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                >
                  {getClassLabel(a.classId)} &rarr;{" "}
                  {getSubjectLabel(a.subjectId)}
                  {a.isClassTeacher && (
                    <span className="text-indigo-600">(Class Teacher)</span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setTInitialAssignments((prev) =>
                        prev.filter(
                          (x) =>
                            !(
                              x.classId === a.classId &&
                              x.subjectId === a.subjectId
                            )
                        )
                      )
                    }
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </form>

        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <select
            aria-label="Filter teachers by status"
            value={teacherStatusFilter}
            onChange={(e) =>
              setTeacherStatusFilter(e.target.value as "ACTIVE" | "ARCHIVED" | "ALL")
            }
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="ACTIVE">Active Teachers</option>
            <option value="ARCHIVED">Archived Teachers</option>
            <option value="ALL">All Teachers</option>
          </select>
        </div>

        <div className="divide-y divide-slate-100">
          {teachers
            .filter((t) =>
              teacherStatusFilter === "ALL"
                ? true
                : teacherStatusFilter === "ACTIVE"
                ? t.isActive
                : !t.isActive
            )
            .map((teacher) => {
            const isEditing = editingTeacherId === teacher.id;
            const isSaving = savingTeacherId === teacher.id;

            return (
              <div key={teacher.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {teacher.name}
                      </span>
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                          teacher.isActive ? "ACTIVE" : "INACTIVE"
                        )}`}
                      >
                        {teacher.isActive ? "ACTIVE" : "INACTIVE"}
                      </span>
                      {teacher.mustChangePassword && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200">
                          Temp Password Pending
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {teacher.email}
                      {teacher.phone ? ` · ${teacher.phone}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {teacher.teacherAssignments.length === 0 ? (
                        <span className="text-xs text-slate-400">
                          No class/subject assignments yet
                        </span>
                      ) : (
                        teacher.teacherAssignments.map((a) => (
                          <span
                            key={a.id}
                            className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                          >
                            {a.schoolClass.displayName} &middot;{" "}
                            {a.subject.name}
                            {a.isClassTeacher ? " ★" : ""}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => setProfileTeacher(teacher)}
                      className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Profile
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => startEditAssignments(teacher)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Assign Classes
                    </button>
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        void (async () => {
                          const action = teacher.isActive ? "archive" : "reactivate";
                          const reason = teacher.isActive
                            ? window.prompt("Archive reason (optional):", "Resigned / Left school") ?? ""
                            : undefined;
                          setSavingTeacherId(teacher.id);
                          try {
                            const res = await fetch(`/api/admin/teachers/${teacher.id}/archive`, {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ action, reason: reason || undefined }),
                            });
                            if (!res.ok) {
                              onNotify("error", await extractApiError(res));
                              return;
                            }
                            onNotify(
                              "success",
                              action === "archive"
                                ? `${teacher.name} archived; login revoked and active assignments cleared (history preserved).`
                                : `${teacher.name} reactivated cleanly.`
                            );
                            await fetchAll();
                          } catch {
                            onNotify("error", "Failed to update teacher status");
                          } finally {
                            setSavingTeacherId(null);
                          }
                        })();
                      }}
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        teacher.isActive
                          ? "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      }`}
                    >
                      {teacher.isActive ? (
                        <>
                          <UserX className="h-3.5 w-3.5" />
                          Offboard
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          Reactivate
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Edit teacher class"
                        value={editClassId}
                        onChange={(e) => {
                          const cid = e.target.value;
                          setEditClassId(cid);
                          const firstSub =
                            (subjectsByClass.get(cid) ?? [])[0]?.id ?? "";
                          setEditSubjectId(firstSub);
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Select Class</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Edit teacher subject"
                        value={editSubjectId}
                        onChange={(e) => setEditSubjectId(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Select Subject</option>
                        {(subjectsByClass.get(editClassId) ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>

                      <label className="inline-flex items-center gap-1 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={editIsClassTeacher}
                          onChange={(e) =>
                            setEditIsClassTeacher(e.target.checked)
                          }
                        />
                        Class Teacher
                      </label>

                      <button
                        type="button"
                        onClick={addEditAssignment}
                        className="rounded-xl bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50"
                      >
                        + Add Assignment
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {editAssignments.map((a) => (
                        <span
                          key={`${a.classId}:${a.subjectId}`}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                        >
                          {getClassLabel(a.classId)} &rarr;{" "}
                          {getSubjectLabel(a.subjectId)}
                          {a.isClassTeacher && " (Class Teacher)"}
                          <button
                            type="button"
                            onClick={() =>
                              setEditAssignments((prev) =>
                                prev.filter(
                                  (x) =>
                                    !(
                                      x.classId === a.classId &&
                                      x.subjectId === a.subjectId
                                    )
                                )
                              )
                            }
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>

                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingTeacherId(null)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          void handleSaveTeacherAssignments(teacher.id)
                        }
                        className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Save Assignments
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {profileTeacher && (
        <EditTeacherModal
          teacher={profileTeacher}
          classes={classes}
          subjects={subjects}
          onClose={() => setProfileTeacher(null)}
          onSuccess={() => void fetchAll()}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
