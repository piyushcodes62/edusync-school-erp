"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Award,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";

interface TermOption {
  termRef: string;
  name: string;
  academicYear: string;
}

interface ResultMark {
  examTermName: string;
  subjectName: string;
  subjectCode: string;
  marksObtained: number;
  maxMarks: number;
  grade: string;
  remarks: string | null;
  publishedAt: string | null;
}

interface ResultsResponse {
  schoolName: string;
  student: {
    schoolId: string;
    name: string;
    classDisplayName: string;
    academicYear: string;
  };
  terms: TermOption[];
  selectedTermRef: string | null;
  marks: ResultMark[];
  summary: {
    totalObtained: number;
    totalMax: number;
    percentage: number;
    grade: string;
    passed: boolean;
    subjectCount: number;
  };
}

export function ResultsLookup({
  schoolName,
  initialTerms,
  showSampleHint,
}: {
  schoolName: string;
  initialTerms: TermOption[];
  showSampleHint: boolean;
}) {
  const [schoolId, setSchoolId] = useState("");
  const [dob, setDob] = useState("");
  const [parentPhoneLast4, setParentPhoneLast4] = useState("");
  const [termRef, setTermRef] = useState("");
  const [availableTerms, setAvailableTerms] = useState<TermOption[]>(initialTerms);

  const [loading, setLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultsResponse | null>(null);

  async function fetchResults(
    targetSchoolId: string,
    targetDob: string,
    targetPhoneLast4: string,
    targetTermRef: string
  ) {
    const cleanId = targetSchoolId.trim().toUpperCase();
    const cleanLast4 = targetPhoneLast4.replace(/\D/g, "").slice(-4);
    if (!cleanId) {
      setError("Please enter a Student School ID (e.g. SCH-2026-0001).");
      return;
    }
    if (!targetDob.trim()) {
      setError("Please enter the student's Date of Birth for verification.");
      return;
    }
    if (!/^\d{4}$/.test(cleanLast4)) {
      setError(
        "Please enter the last 4 digits of the registered Parent WhatsApp number."
      );
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const payload: Record<string, string> = {
        schoolId: cleanId,
        dob: targetDob.trim(),
        parentPhoneLast4: cleanLast4,
      };
      if (targetTermRef.trim()) {
        payload.termRef = targetTermRef.trim();
      }

      const res = await fetch("/api/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ResultsResponse> & {
        error?: string;
      };

      if (!res.ok) {
        setResult(null);
        setError(data.error ?? "Unable to fetch published results.");
        return;
      }

      if (data.student && data.summary) {
        const typed = data as ResultsResponse;
        setResult(typed);
        if (typed.terms.length > 0) {
          setAvailableTerms(typed.terms);
        }
        if (typed.selectedTermRef) {
          setTermRef(typed.selectedTermRef);
        }
      }
    } catch {
      setError("Network error while looking up results.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void fetchResults(schoolId, dob, parentPhoneLast4, termRef);
  }

  function handleTermChange(nextTermRef: string) {
    setTermRef(nextTermRef);
    if (result?.student.schoolId) {
      void fetchResults(
        result.student.schoolId,
        dob,
        parentPhoneLast4,
        nextTermRef
      );
    }
  }

  async function handleDownloadPdf() {
    if (!result) return;
    const cleanLast4 = parentPhoneLast4.replace(/\D/g, "").slice(-4);
    if (!dob.trim() || !/^\d{4}$/.test(cleanLast4)) {
      setError("Please verify Date of Birth and Parent Mobile last 4 digits first.");
      return;
    }

    setDownloadingPdf(true);
    setError(null);
    try {
      const payload: Record<string, string> = {
        schoolId: result.student.schoolId,
        dob: dob.trim(),
        parentPhoneLast4: cleanLast4,
      };
      if (result.selectedTermRef) {
        payload.termRef = result.selectedTermRef;
      }

      const res = await fetch("/api/results/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errJson.error ?? "Unable to download marksheet PDF.");
        return;
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `marksheet-${result.student.schoolId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      setError("Network error while generating marksheet PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Badge variant="indigo">Official Examination Portal</Badge>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Verified Result Lookup
          </h1>
          <p className="text-sm text-slate-600">
            Verify student School ID, Date of Birth, and Parent Mobile last 4 digits
            to view published marksheets from {schoolName}.
          </p>
        </div>

        <Link
          href="/portal"
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors"
        >
          <Lock className="h-3.5 w-3.5" />
          Signed-in Parent Portal
        </Link>
      </div>

      {/* Lookup Form */}
      <Card>
        <CardHeader
          title="Search Student Marksheet"
          description="Multi-factor verification protects student academic privacy. No sensitive parameters are exposed in URLs."
          action={
            <Badge variant="warning">
              <ShieldCheck className="h-3.5 w-3.5" />
              Multi-Factor Verification Active
            </Badge>
          }
        />
        <CardBody>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="schoolId"
                  className="block text-sm font-medium text-slate-700"
                >
                  Student School ID <span className="text-rose-600">*</span>
                </label>
                <input
                  id="schoolId"
                  name="schoolId"
                  type="text"
                  required
                  autoComplete="off"
                  value={schoolId}
                  onChange={(e) => setSchoolId(e.target.value.toUpperCase())}
                  placeholder="SCH-2026-0001"
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm uppercase shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="dob"
                  className="block text-sm font-medium text-slate-700"
                >
                  Date of Birth <span className="text-rose-600">*</span>
                </label>
                <input
                  id="dob"
                  name="dob"
                  type="date"
                  required
                  autoComplete="off"
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="parentPhoneLast4"
                  className="block text-sm font-medium text-slate-700"
                >
                  Parent Mobile (Last 4 Digits) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="parentPhoneLast4"
                  name="parentPhoneLast4"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  autoComplete="off"
                  value={parentPhoneLast4}
                  onChange={(e) =>
                    setParentPhoneLast4(e.target.value.replace(/\D/g, "").slice(0, 4))
                  }
                  placeholder="••••"
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="termRef"
                  className="block text-sm font-medium text-slate-700"
                >
                  Exam Term (Optional)
                </label>
                <select
                  id="termRef"
                  name="termRef"
                  value={termRef}
                  onChange={(e) => handleTermChange(e.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                >
                  <option value="">Latest Published Term</option>
                  {availableTerms.map((t) => (
                    <option key={t.termRef} value={t.termRef}>
                      {t.name} ({t.academicYear})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {showSampleHint ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>Dev sample IDs:</span>
                  {["SCH-2026-0001", "SCH-2026-0002", "SCH-2026-0003"].map(
                    (sampleId) => (
                      <button
                        key={sampleId}
                        type="button"
                        onClick={() => setSchoolId(sampleId)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        {sampleId}
                      </button>
                    )
                  )}
                </div>
              ) : (
                <span className="text-xs text-slate-500">
                  Only published marksheets verified by all 3 student details are displayed.
                </span>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60 transition-colors"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    View Result
                  </>
                )}
              </button>
            </div>
          </form>
        </CardBody>
      </Card>

      {error && <Alert variant="error">{error}</Alert>}

      {/* Result Display */}
      {result && (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-white px-6 py-5 text-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-xs font-semibold uppercase tracking-wider text-indigo-700">
                    {result.student.schoolId} · {result.student.classDisplayName}{" "}
                    ({result.student.academicYear})
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-slate-900">
                    {result.student.name}
                  </h2>
                </div>
                <div className="flex items-center gap-3">
                  {result.summary.subjectCount > 0 && (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wide ${
                        result.summary.passed
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                      }`}
                    >
                      {result.summary.passed ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          PASS
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4" />
                          FAIL
                        </>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <CardBody className="space-y-6">
              {result.terms.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 mr-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Term:
                    </span>
                    {result.terms.map((t) => {
                      const active = t.termRef === result.selectedTermRef;
                      return (
                        <button
                          key={t.termRef}
                          type="button"
                          onClick={() => handleTermChange(t.termRef)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? "bg-indigo-700 text-white"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          {t.name}
                        </button>
                      );
                    })}
                  </div>

                  {result.marks.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={downloadingPdf}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60 transition-colors"
                    >
                      {downloadingPdf ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Preparing PDF...
                        </>
                      ) : (
                        <>
                          <Download className="h-4 w-4" />
                          Download Printable Marksheet PDF
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}

              {result.marks.length === 0 ? (
                <Alert variant="info" title="No Published Results Yet">
                  No published exam marks were found for this student in the
                  selected term.
                </Alert>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-xs text-slate-500">Total Marks</p>
                      <p className="mt-1 text-xl font-bold text-slate-900">
                        {result.summary.totalObtained} / {result.summary.totalMax}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-xs text-slate-500">Percentage</p>
                      <p className="mt-1 text-xl font-bold text-indigo-700">
                        {result.summary.percentage}%
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-xs text-slate-500">Overall Grade</p>
                      <p className="mt-1 text-xl font-bold text-slate-900 flex items-center gap-1.5">
                        <Award className="h-5 w-5 text-amber-500" />
                        {result.summary.grade}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-xs text-slate-500">Subjects</p>
                      <p className="mt-1 text-xl font-bold text-slate-900 flex items-center gap-1.5">
                        <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
                        {result.summary.subjectCount}
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-sm">
                      <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Subject</th>
                          <th className="px-4 py-3">Marks Obtained</th>
                          <th className="px-4 py-3">Max Marks</th>
                          <th className="px-4 py-3">Grade</th>
                          <th className="px-4 py-3">Teacher Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {result.marks.map((m) => (
                          <tr
                            key={`${m.subjectCode}-${m.examTermName}`}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3.5">
                              <span className="font-semibold text-slate-900">
                                {m.subjectName}
                              </span>
                              <span className="ml-2 font-mono text-xs text-slate-400">
                                {m.subjectCode}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 font-semibold text-slate-900">
                              {m.marksObtained}
                            </td>
                            <td className="px-4 py-3.5 text-slate-600">
                              {m.maxMarks}
                            </td>
                            <td className="px-4 py-3.5">
                              <Badge
                                variant={
                                  m.grade === "F"
                                    ? "danger"
                                    : m.grade.startsWith("A")
                                      ? "success"
                                      : "indigo"
                                }
                              >
                                {m.grade}
                              </Badge>
                            </td>
                            <td className="px-4 py-3.5 text-slate-600">
                              {m.remarks ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
