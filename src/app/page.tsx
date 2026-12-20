import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  CreditCard,
  FileText,
  GraduationCap,
  Lock,
  MessageSquare,
  QrCode,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [ctx, classes, activeStudentCount] = await Promise.all([
    getPublicSchoolContext(),
    prisma.schoolClass.findMany({
      orderBy: [{ name: "asc" }, { section: "asc" }],
      select: {
        id: true,
        displayName: true,
        academicYear: true,
        admissionFeeInr: true,
        monthlyFeeInr: true,
      },
    }),
    prisma.student.count({ where: { status: "ACTIVE" } }),
  ]);

  const academicYear = classes[0]?.academicYear ?? String(new Date().getFullYear());

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200 bg-white text-slate-900">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1 text-xs font-semibold tracking-wide text-indigo-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Academic Session {academicYear} · Admissions Open
                </div>

                <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
                  {ctx.schoolName}
                  <span className="block mt-2 text-indigo-700">
                    Unified Digital Campus &amp; ERP
                  </span>
                </h1>

                <p className="max-w-2xl text-base text-slate-600 sm:text-lg leading-relaxed">
                  Apply online with instant NPCI UPI fee checkout and automated
                  School ID generation, look up verified exam marksheets in
                  seconds, and access dedicated portals for Administrators,
                  Teachers, and Parents.
                </p>

                <div className="flex flex-wrap gap-3.5 pt-2">
                  <Link
                    href="/admission"
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 transition-colors"
                  >
                    <UserPlus className="h-4 w-4 text-white" />
                    Apply for Admission
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/results"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                  >
                    <Award className="h-4 w-4 text-indigo-700" />
                    Check Exam Results
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-5 py-3 text-sm font-semibold text-indigo-800 hover:bg-indigo-100 transition-colors"
                  >
                    <Lock className="h-4 w-4 text-indigo-700" />
                    Role Portal Login
                  </Link>
                </div>

                {/* Live School Metrics Strip */}
                <div className="grid grid-cols-2 gap-4 pt-6 sm:grid-cols-3 border-t border-slate-200">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-slate-500">
                      Active Classes
                    </p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">{classes.length}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wider text-slate-500">
                      Enrolled Students
                    </p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">{activeStudentCount}</p>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <p className="text-xs uppercase tracking-wider text-slate-500">
                      School UPI Handle
                    </p>
                    <p className="mt-1 text-sm font-mono font-semibold text-emerald-700 truncate">
                      {ctx.upiId}
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick Access Card */}
              <div className="lg:col-span-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
                        Quick Services
                      </p>
                      <h2 className="text-lg font-bold text-slate-900">
                        Instant Public &amp; Portal Access
                      </h2>
                    </div>
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                      <GraduationCap className="h-6 w-6" />
                    </span>
                  </div>

                  <div className="space-y-3">
                    <Link
                      href="/admission"
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-indigo-300 hover:bg-indigo-50/30 transition-colors group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                          <QrCode className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            Online Admission &amp; UPI Checkout
                          </p>
                          <p className="text-xs text-slate-500">
                            Automated School ID &amp; Digital ID Card PDF
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-indigo-700 group-hover:translate-x-0.5 transition-transform" />
                    </Link>

                    <Link
                      href="/results"
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-300 hover:bg-emerald-50/30 transition-colors group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                          <FileText className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            Instant School ID Result Lookup
                          </p>
                          <p className="text-xs text-slate-500">
                            Published grades &amp; printable marksheet PDF
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-emerald-700 group-hover:translate-x-0.5 transition-transform" />
                    </Link>

                    <Link
                      href="/login"
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-amber-300 hover:bg-amber-50/30 transition-colors group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                          <Users className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            Admin, Teacher &amp; Parent Portals
                          </p>
                          <p className="text-xs text-slate-500">
                            Sign in with Email or School ID
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-amber-700 group-hover:translate-x-0.5 transition-transform" />
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <Badge variant="indigo">Platform Highlights</Badge>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Built for Modern School Operations &amp; Security
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Every workflow—from payment-gated admissions to timed online
              quizzes—runs with server-authoritative validation and strict role
              isolation.
            </p>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardBody className="space-y-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <CreditCard className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  Payment-Gated Admissions
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Server-derived class fees, dynamic NPCI UPI QR checkout,
                  manual UTR verification, and atomic{" "}
                  <span className="font-mono text-xs font-semibold text-slate-800">
                    {ctx.schoolCode}-{academicYear}-XXXX
                  </span>{" "}
                  School ID issuance.
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="space-y-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  WhatsApp Attendance &amp; Fee Alerts
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Real-time attendance updates, leave-aware absence protection,
                  and month-end fee reminders with embedded UPI QR codes.
                </p>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="space-y-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                  <BookOpen className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-slate-900">
                  Study Modules &amp; Timed Quizzes
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Chapter notes, verified PDF handouts, YouTube lessons, and
                  server-graded timed MCQ exams with anti-cheat tab tracking.
                </p>
              </CardBody>
            </Card>
          </div>
        </section>

        {/* Live Fee Schedule Table from SchoolClass */}
        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
          <Card>
            <CardHeader
              title={`Admissions & Tuition Fee Schedule (${academicYear})`}
              description="Live class fee structure configured by the school administration."
              action={
                <Link
                  href="/admission"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 transition-colors"
                >
                  Start Admission
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <CardBody className="p-0 overflow-x-auto">
              {classes.length === 0 ? (
                <div className="p-6 text-sm text-slate-500">
                  No classes configured yet. Please contact the school
                  administrator.
                </div>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-6 py-3.5">Class &amp; Section</th>
                      <th className="px-6 py-3.5">Academic Year</th>
                      <th className="px-6 py-3.5">Admission Fee</th>
                      <th className="px-6 py-3.5">Monthly Tuition</th>
                      <th className="px-6 py-3.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {classes.map((cls) => (
                      <tr key={cls.id} className="hover:bg-slate-50/70">
                        <td className="px-6 py-4 font-semibold text-slate-900">
                          {cls.displayName}
                        </td>
                        <td className="px-6 py-4 text-slate-600">
                          {cls.academicYear}
                        </td>
                        <td className="px-6 py-4 font-medium text-slate-900">
                          ₹{cls.admissionFeeInr.toLocaleString("en-IN")}
                        </td>
                        <td className="px-6 py-4 text-slate-700">
                          ₹{cls.monthlyFeeInr.toLocaleString("en-IN")} / mo
                        </td>
                        <td className="px-6 py-4 text-right">
                          <Badge variant="success">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Open
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardBody>
          </Card>
        </section>
      </main>

      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
