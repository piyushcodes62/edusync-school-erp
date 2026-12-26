"use client";

import React, { useState } from "react";
import { Copy, Edit3, X } from "lucide-react";
import { extractApiError } from "./format";
import { AdminStudentItem, SchoolClassItem } from "./types";

interface EditStudentModalProps {
  student: AdminStudentItem;
  classes: SchoolClassItem[];
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export default function EditStudentModal({
  student,
  classes,
  onClose,
  onSuccess,
  onNotify,
}: EditStudentModalProps) {
  const [name, setName] = useState(student.name);
  const [dob, setDob] = useState(student.dob);
  const [gender, setGender] = useState(student.gender);
  const [classId, setClassId] = useState(student.classId);
  const [rollNumber, setRollNumber] = useState(student.rollNumber ?? "");
  const [bloodGroup, setBloodGroup] = useState(student.bloodGroup ?? "");
  const [address, setAddress] = useState(student.address ?? "");
  const [parentName, setParentName] = useState(student.parentName);
  const [parentWhatsapp, setParentWhatsapp] = useState(student.parentWhatsapp);
  const [parentEmail, setParentEmail] = useState(student.parentEmail);
  const [portalAccessEnabled, setPortalAccessEnabled] = useState(
    student.portalAccessEnabled ?? true
  );
  const [issueTempPassword, setIssueTempPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/students/${student.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: name,
          dob,
          gender,
          classId,
          rollNumber: rollNumber || null,
          bloodGroup: bloodGroup || null,
          address,
          parentName,
          parentWhatsapp,
          parentEmail,
          portalAccessEnabled,
          issueTempPassword: portalAccessEnabled && issueTempPassword,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const data = (await res.json()) as {
        parentSessionsRevoked?: boolean;
        oneTimeTempPassword?: string | null;
      };
      onSuccess();
      if (data.oneTimeTempPassword) {
        setTempPassword(data.oneTimeTempPassword);
        onNotify("success", "Student updated and new temporary password issued.");
      } else {
        onNotify(
          "success",
          data.parentSessionsRevoked
            ? "Student updated. Parent sessions were revoked because email/access changed."
            : "Student details updated cleanly."
        );
        onClose();
      }
    } catch {
      onNotify("error", "Network error updating student");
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
              <h3 className="text-lg font-semibold text-slate-900">
                Edit Student — {student.schoolId}
              </h3>
              <p className="text-xs text-slate-500">
                Class transfers preserve historical attendance, marks, and invoices.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        {tempPassword ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-semibold text-amber-900">
                One-Time Temporary Password ({parentEmail})
              </p>
              <code className="mt-2 block rounded-lg bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 ring-1 ring-amber-200">
                {tempPassword}
              </code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(tempPassword);
                  onNotify("success", "Password copied.");
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Password
              </button>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Full Name *
                <input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-slate-700">
                DOB *
                <input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Gender *
                <select value={gender} onChange={(e) => setGender(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Class / Section Transfer *
                <select value={classId} onChange={(e) => setClassId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName} ({c.academicYear})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Roll Number
                <input value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Blood Group
                <input value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                Address
                <input value={address} onChange={(e) => setAddress(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
            </div>

            <div className="border-t border-slate-200 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Parent Contact &amp; Portal Access
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-slate-700">
                  Parent Name *
                  <input required value={parentName} onChange={(e) => setParentName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Phone *
                  <input required value={parentWhatsapp} onChange={(e) => setParentWhatsapp(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Email (revokes old sessions) *
                  <input type="email" required value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={portalAccessEnabled}
                    onChange={(e) => setPortalAccessEnabled(e.target.checked)}
                  />
                  Portal Access Enabled
                </label>
                {portalAccessEnabled && (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={issueTempPassword}
                      onChange={(e) => setIssueTempPassword(e.target.checked)}
                    />
                    Issue fresh one-time temp password
                  </label>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
