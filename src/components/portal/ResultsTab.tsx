"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, Download, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface SubjectMarkItem {
  id: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  marksObtained: number;
  maxMarks: number;
  grade: string;
  remarks: string | null;
}

interface TermResultGroup {
  term: {
    id: string;
    name: string;
    academicYear: string;
  };
  marks: SubjectMarkItem[];
  summary: {
    totalObtained: number;
    totalMax: number;
    percentage: number;
    overallGrade: string;
    passed: boolean;
  };
}

interface TrendPoint {
  termId: string;
  termName: string;
  percentage: number;
  totalObtained: number;
  totalMax: number;
}

interface ResultsResponse {
  terms: TermResultGroup[];
  trend: TrendPoint[];
}

export function ResultsTab({ studentId }: { studentId: string }) {
  const [data, setData] = useState<ResultsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);

  const loadResults = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/portal/results?studentId=${encodeURIComponent(studentId)}`
      );
      const json = (await res.json().catch(() => ({}))) as ResultsResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "Failed to load exam results");
      }
      setData(json);
      if (json.terms.length > 0) {
        setSelectedTermId(json.terms[json.terms.length - 1]!.term.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load results");
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading marksheets and performance trends...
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

  const terms = data?.terms ?? [];
  const trend = data?.trend ?? [];
  const activeTerm =
    terms.find((t) => t.term.id === selectedTermId) ??
    terms[terms.length - 1] ??
    null;

  if (terms.length === 0 || !activeTerm) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
        No published exam results are available yet.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Multi-Exam Performance Trend Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-indigo-600" />
              <span>Multi-Exam Performance Trend</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Percentage score progression across published exam terms
            </p>
          </div>
        </div>

        <div className="mt-4 h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={trend}
              margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="termName"
                tick={{ fontSize: 12, fill: "#475569" }}
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 12, fill: "#475569" }}
                unit="%"
              />
              <Tooltip
                formatter={(value) => [`${value}%`, "Score"]}
                contentStyle={{
                  borderRadius: "12px",
                  borderColor: "#e2e8f0",
                  fontSize: "12px",
                }}
              />
              <Bar
                dataKey="percentage"
                fill="#4f46e5"
                radius={[8, 8, 0, 0]}
                maxBarSize={56}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Term Selector & Marksheet */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Award className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-bold text-slate-900">
              Term Marksheet
            </h3>
            <div className="flex flex-wrap gap-1.5 ml-0 sm:ml-2">
              {terms.map((t) => (
                <button
                  key={t.term.id}
                  type="button"
                  onClick={() => setSelectedTermId(t.term.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTerm.term.id === t.term.id
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {t.term.name}
                </button>
              ))}
            </div>
          </div>

          <a
            href={`/api/portal/results/pdf?termId=${encodeURIComponent(
              activeTerm.term.id
            )}&studentId=${encodeURIComponent(studentId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Marksheet PDF</span>
          </a>
        </div>

        {/* Summary Banner */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Total Marks</p>
            <p className="mt-0.5 text-lg font-bold text-slate-900">
              {activeTerm.summary.totalObtained} / {activeTerm.summary.totalMax}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Percentage</p>
            <p className="mt-0.5 text-lg font-bold text-indigo-700">
              {activeTerm.summary.percentage}%
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              Overall Grade
            </p>
            <p className="mt-0.5 text-lg font-bold text-slate-900">
              {activeTerm.summary.overallGrade}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[11px] font-medium text-slate-500">Status</p>
            <p className="mt-1">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  activeTerm.summary.passed
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-rose-100 text-rose-800"
                }`}
              >
                {activeTerm.summary.passed ? "PASS" : "NEEDS IMPROVEMENT"}
              </span>
            </p>
          </div>
        </div>

        {/* Marks Table (responsive scroll on mobile) */}
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Subject</th>
                <th className="px-3 py-2.5">Marks</th>
                <th className="px-3 py-2.5">Grade</th>
                <th className="px-3 py-2.5">Teacher Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {activeTerm.marks.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-3 font-medium text-slate-900">
                    <div>{m.subjectName}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {m.subjectCode}
                    </div>
                  </td>
                  <td className="px-3 py-3 font-semibold text-slate-800">
                    {m.marksObtained}{" "}
                    <span className="text-xs font-normal text-slate-400">
                      / {m.maxMarks}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="inline-flex rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                      {m.grade}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">
                    {m.remarks ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
