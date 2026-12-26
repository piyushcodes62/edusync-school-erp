"use client";

import React, { useState } from "react";
import { CheckCircle2, Copy, UserPlus, X } from "lucide-react";
import { extractApiError } from "./format";
import { SchoolClassItem } from "./types";

interface AddLegacyStudentModalProps {
  classes: SchoolClassItem[];
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

export default function AddLegacyStudentModal({
  classes,
  onClose,
  onSuccess,
  onNotify,
}: AddLegacyStudentModalProps) {
  const [studentName, setStudentName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE" | "OTHER">("MALE");
  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [rollNumber, setRollNumber] = useState("");
  const [existingSchoolId, setExistingSchoolId] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [address, setAddress] = useState("");
  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [enablePortalAccess, setEnablePortalAccess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    schoolId: string;
    studentName: string;
    email: string;
    tempPassword: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName,
          dob,
          gender,
          classId,
          rollNumber: rollNumber || undefined,
          existingSchoolId: existingSchoolId || undefined,
          bloodGroup: bloodGroup || undefined,
          address: address || undefined,
          parentName,
          parentPhone,
          parentEmail,
          enablePortalAccess,
        }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const data = (await res.json()) as {
        student: { schoolId: string; name: string };
        linkedExistingSibling?: boolean;
        oneTimeCredentials?: { email: string; tempPassword: string } | null;
      };
      onSuccess();
      if (data.oneTimeCredentials) {
        setCreatedCreds({
          schoolId: data.student.schoolId,
          studentName: data.student.name,
          ...data.oneTimeCredentials,
        });
        onNotify("success", `Enrolled ${data.student.name} (${data.student.schoolId}).`);
      } else {
        onNotify(
          "success",
          data.linkedExistingSibling
            ? `Enrolled ${data.student.name} (${data.student.schoolId}) and linked to existing parent account.`
            : `Enrolled ${data.student.name} (${data.student.schoolId}). Portal login disabled until activated.`
        );
        onClose();
      }
    } catch {
      onNotify("error", "Network error enrolling student");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <UserPlus className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">
                Add Existing Student
              </h3>
              <p className="text-xs text-slate-500">
                Directly enroll a legacy student without admission fee checkout.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {createdCreds ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="h-5 w-5" />
                <p className="font-semibold">
                  Enrolled {createdCreds.studentName} ({createdCreds.schoolId})
                </p>
              </div>
              <p className="mt-1 text-xs text-emerald-700">
                Save these one-time credentials now. They are never stored in logs or shown again.
              </p>
              <div className="mt-3 space-y-1 rounded-lg bg-white p-3 text-sm font-mono text-slate-800 ring-1 ring-emerald-200">
                <p>Email: {createdCreds.email}</p>
                <p>Temp Password: {createdCreds.tempPassword}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `Email: ${createdCreds.email}\nPassword: ${createdCreds.tempPassword}`
                  );
                  onNotify("success", "Credentials copied.");
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Credentials
              </button>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Student Name *
                <input
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Date of Birth *
                <input
                  type="date"
                  required
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Gender *
                <select
                  value={gender}
                  onChange={(e) =>
                    setGender(e.target.value as "MALE" | "FEMALE" | "OTHER")
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Class *
                <select
                  required
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName} ({c.academicYear})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Existing School ID (optional)
                <input
                  placeholder="Auto-generated if blank"
                  value={existingSchoolId}
                  onChange={(e) => setExistingSchoolId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Roll Number (optional)
                <input
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Blood Group (optional)
                <input
                  placeholder="e.g. O+"
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Address (optional)
                <input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="border-t border-slate-200 pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Parent / Guardian Details
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-slate-700">
                  Parent Name *
                  <input
                    required
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Phone (10-digit or E.164) *
                  <input
                    required
                    placeholder="+919876543210"
                    value={parentPhone}
                    onChange={(e) => setParentPhone(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Parent Email *
                  <input
                    type="email"
                    required
                    value={parentEmail}
                    onChange={(e) => setParentEmail(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </label>
              </div>
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={enablePortalAccess}
                onChange={(e) => setEnablePortalAccess(e.target.checked)}
              />
              Enable Parent Portal Access immediately (issues a one-time temp password for new parent accounts)
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {submitting ? "Enrolling..." : "Enroll Student"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
