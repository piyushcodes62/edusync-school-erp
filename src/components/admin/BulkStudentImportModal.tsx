"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Download, Upload, X } from "lucide-react";
import { buildSafeCsv } from "@/lib/csv";
import { extractApiError } from "./format";

interface BulkStudentImportModalProps {
  onClose: () => void;
  onSuccess: () => void;
  onNotify: (type: "success" | "error", message: string) => void;
}

interface PreviewRow {
  rowNumber: number;
  status: "valid" | "error";
  errors: string[];
  normalizedData: {
    studentName: string;
    dob: string;
    gender: string;
    classNameOrId: string;
    resolvedClassDisplayName: string | null;
    parentEmail: string;
    existingSchoolId?: string;
    linksExistingParent: boolean;
  };
}

interface CredentialRow {
  studentName: string;
  schoolId: string;
  parentEmail: string;
  tempPassword: string;
}

const TEMPLATE_CSV = buildSafeCsv(
  [
    "studentName",
    "dob",
    "gender",
    "className",
    "existingSchoolId",
    "rollNumber",
    "bloodGroup",
    "parentName",
    "parentPhone",
    "parentEmail",
    "address",
  ],
  [
    [
      "Ananya Sharma",
      "2016-04-12",
      "FEMALE",
      "Grade 5 - A",
      "",
      "12",
      "O+",
      "Ramesh Sharma",
      "9876543210",
      "ramesh.parent@example.com",
      "12 MG Road",
    ],
  ]
);

export default function BulkStudentImportModal({
  onClose,
  onSuccess,
  onNotify,
}: BulkStudentImportModalProps) {
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [enablePortalAccess, setEnablePortalAccess] = useState(false);
  const [preview, setPreview] = useState<{
    totalRows: number;
    validCount: number;
    errorCount: number;
    rows: PreviewRow[];
  } | null>(null);
  const [commitResult, setCommitResult] = useState<{
    importedCount: number;
    skippedCount: number;
    errors: Array<{ rowNumber: number; error: string }>;
    newlyCreatedCredentials: CredentialRow[];
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const downloadBlob = (content: string, name: string) => {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify("error", "CSV file exceeds 2 MB limit");
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    setCsvText(text);
    setPreview(null);
    setCommitResult(null);
  };

  const runPreview = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText, mode: "preview", enablePortalAccess }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      setPreview(await res.json());
    } catch {
      onNotify("error", "Failed to validate CSV preview");
    } finally {
      setBusy(false);
    }
  };

  const runCommit = async () => {
    if (!csvText.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText, mode: "commit", enablePortalAccess }),
      });
      if (!res.ok) {
        onNotify("error", await extractApiError(res));
        return;
      }
      const data = await res.json();
      setCommitResult(data);
      onSuccess();
      onNotify(
        "success",
        `Imported ${data.importedCount} student(s) (${data.skippedCount} skipped).`
      );
    } catch {
      onNotify("error", "Failed to import CSV batch");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="rounded-xl bg-indigo-50 p-2 text-indigo-600">
              <Upload className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">
                Bulk Student CSV Import
              </h3>
              <p className="text-xs text-slate-500">
                Max 500 rows / 2 MB. Always preview &amp; validate before committing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadBlob(TEMPLATE_CSV, "skolora-student-import-template.csv")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              Download CSV Template
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">
              <Upload className="h-3.5 w-3.5" />
              {fileName ? fileName : "Choose CSV File"}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={enablePortalAccess}
              onChange={(e) => setEnablePortalAccess(e.target.checked)}
            />
            Enable Parent Portal Access
          </label>
        </div>

        {commitResult ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">
                Import Complete: {commitResult.importedCount} imported, {commitResult.skippedCount} skipped.
              </p>
              {commitResult.newlyCreatedCredentials.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(
                      buildSafeCsv(
                        ["Student Name", "School ID", "Parent Email", "Temporary Password"],
                        commitResult.newlyCreatedCredentials.map((c) => [
                          c.studentName,
                          c.schoolId,
                          c.parentEmail,
                          c.tempPassword,
                        ])
                      ),
                      "skolora-one-time-credentials.csv"
                    )
                  }
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download One-Time Credentials CSV ({commitResult.newlyCreatedCredentials.length})
                </button>
              )}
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
          <div className="space-y-4">
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy || !csvText.trim()}
                onClick={() => void runPreview()}
                className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50"
              >
                {busy ? "Validating..." : "Dry-Run Preview"}
              </button>
              {preview && preview.validCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runCommit()}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Confirm Import ({preview.validCount} Valid)
                </button>
              )}
            </div>

            {preview && (
              <div className="space-y-3">
                <div className="flex gap-3 text-xs font-semibold">
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
                    Total: {preview.totalRows}
                  </span>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">
                    Valid: {preview.validCount}
                  </span>
                  <span className="rounded-full bg-rose-50 px-3 py-1 text-rose-700">
                    Errors: {preview.errorCount}
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Class</th>
                        <th className="px-3 py-2">Parent Email</th>
                        <th className="px-3 py-2">Status / Issues</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.rows.map((r) => (
                        <tr
                          key={r.rowNumber}
                          className={r.status === "error" ? "bg-rose-50/40" : ""}
                        >
                          <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {r.normalizedData.studentName}
                          </td>
                          <td className="px-3 py-2">
                            {r.normalizedData.resolvedClassDisplayName ??
                              r.normalizedData.classNameOrId}
                          </td>
                          <td className="px-3 py-2">{r.normalizedData.parentEmail}</td>
                          <td className="px-3 py-2">
                            {r.status === "valid" ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Ready
                                {r.normalizedData.linksExistingParent
                                  ? " (links sibling)"
                                  : ""}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700">
                                <AlertCircle className="h-3.5 w-3.5" />
                                {r.errors.join("; ")}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
