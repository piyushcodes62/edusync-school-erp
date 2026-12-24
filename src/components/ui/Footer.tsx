import React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export function Footer({
  schoolName = "Skolora Academy",
}: {
  schoolName?: string;
}) {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-slate-200 bg-white no-print">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {schoolName}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Powered by Skolora ERP · Security-Hardened Academic & Fee Platform
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600">
            <Link href="/admission" className="hover:text-indigo-700 transition-colors">
              Online Admission
            </Link>
            <Link href="/results" className="hover:text-indigo-700 transition-colors">
              Exam Results
            </Link>
            <Link href="/login" className="hover:text-indigo-700 transition-colors">
              Role Login
            </Link>
          </div>
        </div>
        <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-400">
          © {year} {schoolName}. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
