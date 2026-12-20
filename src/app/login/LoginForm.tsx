"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";

interface DemoAccount {
  label: string;
  roleLabel: string;
  identifier: string;
  password: string;
  hint?: string;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: "Admin",
    roleLabel: "ADMIN",
    identifier: "admin@edusync.school",
    password: "Admin@123456",
  },
  {
    label: "Teacher 1 (Anita)",
    roleLabel: "TEACHER",
    identifier: "anita.sharma@edusync.school",
    password: "Teacher@1234",
    hint: "Grade 5 - A (Math, Sci)",
  },
  {
    label: "Teacher 2 (Rahul)",
    roleLabel: "TEACHER",
    identifier: "rahul.verma@edusync.school",
    password: "Teacher@1234",
    hint: "Grade 6 - A (Eng, CS)",
  },
  {
    label: "Parent (Aarav)",
    roleLabel: "PARENT_STUDENT",
    identifier: "parent.aarav@edusync.school",
    password: "Parent@1234",
    hint: "Or use School ID: SCH-2026-0001",
  },
];

function getRoleRedirect(role: string): string {
  if (role === "ADMIN") return "/admin";
  if (role === "TEACHER") return "/teacher";
  return "/portal";
}

export function LoginForm({
  showDemoCredentials,
  currentUser,
  schoolName,
}: {
  showDemoCredentials: boolean;
  currentUser: { name: string; role: string } | null;
  schoolName: string;
}) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLockedUntil(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        lockedUntil?: string;
        mustChangePassword?: boolean;
        user?: { role?: string; mustChangePassword?: boolean };
      };

      if (!res.ok) {
        setError(data.error ?? "Unable to sign in. Please check your credentials.");
        if (data.lockedUntil) {
          setLockedUntil(data.lockedUntil);
        }
        return;
      }

      const mustChange =
        Boolean(data.mustChangePassword) || Boolean(data.user?.mustChangePassword);
      if (mustChange) {
        router.push("/change-password");
        router.refresh();
        return;
      }

      const target = getRoleRedirect(data.user?.role ?? "PARENT_STUDENT");
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function applyDemoAccount(account: DemoAccount, useSchoolId = false) {
    setError(null);
    setLockedUntil(null);
    setIdentifier(useSchoolId ? "SCH-2026-0001" : account.identifier);
    setPassword(account.password);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      {currentUser && (
        <div className="mb-6">
          <Alert variant="info" title={`Signed in as ${currentUser.name}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                You already have an active{" "}
                <strong className="font-semibold">{currentUser.role}</strong>{" "}
                session. Continue to your dashboard or sign in with a different
                account below.
              </span>
              <Link
                href={getRoleRedirect(currentUser.role)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                Open Dashboard
              </Link>
            </div>
          </Alert>
        </div>
      )}

      <div
        className={`grid gap-8 ${
          showDemoCredentials ? "lg:grid-cols-12" : "max-w-md mx-auto"
        }`}
      >
        {/* Login Card */}
        <div className={showDemoCredentials ? "lg:col-span-6" : "w-full"}>
          <Card>
            <CardHeader
              title="Portal Sign In"
              description={`Access Admin, Teacher, or Parent/Student dashboards at ${schoolName}`}
            />
            <CardBody>
              <form onSubmit={handleSubmit} className="space-y-5">
                {error && (
                  <Alert
                    variant={lockedUntil ? "warning" : "error"}
                    title={lockedUntil ? "Account Temporarily Locked" : "Sign-in Failed"}
                  >
                    <p>{error}</p>
                    {lockedUntil && (
                      <p className="mt-1 text-xs opacity-90">
                        Unlock time:{" "}
                        {new Date(lockedUntil).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    )}
                  </Alert>
                )}

                <div>
                  <label
                    htmlFor="identifier"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Email or Student School ID
                  </label>
                  <input
                    id="identifier"
                    name="identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="admin@edusync.school or SCH-2026-0001"
                    className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    Parents may sign in using their registered email or child&apos;s
                    School ID (e.g., <span className="font-mono">SCH-2026-0001</span>).
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-indigo-600 focus:outline-none focus:ring-2 focus:ring-indigo-600/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60 disabled:cursor-not-allowed transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                >
                  <LogIn className="h-4 w-4" />
                  {loading ? "Signing in..." : "Sign In to Portal"}
                </button>

                <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3.5 w-3.5 text-slate-400" />
                    5-attempt lockout protection
                  </span>
                  <Link
                    href="/admission"
                    className="font-medium text-indigo-700 hover:underline"
                  >
                    New Admission?
                  </Link>
                </div>
              </form>
            </CardBody>
          </Card>
        </div>

        {/* Sandbox Demo Credentials Card (strictly gated) */}
        {showDemoCredentials && (
          <div className="lg:col-span-6">
            <Card className="border-indigo-200/80 bg-gradient-to-b from-indigo-50/40 to-white">
              <CardHeader
                title="Sandbox Demo Credentials"
                description="One-click quick fill for local evaluation and testing. Hidden automatically in production."
                action={
                  <Badge variant="indigo">
                    <Sparkles className="h-3 w-3" />
                    Demo Mode
                  </Badge>
                }
              />
              <CardBody className="space-y-3">
                {DEMO_ACCOUNTS.map((acct) => (
                  <div
                    key={acct.identifier}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {acct.label}
                          </span>
                          <Badge
                            variant={
                              acct.roleLabel === "ADMIN"
                                ? "indigo"
                                : acct.roleLabel === "TEACHER"
                                  ? "info"
                                  : "success"
                            }
                          >
                            {acct.roleLabel}
                          </Badge>
                        </div>
                        <p className="mt-1 font-mono text-xs text-slate-600">
                          {acct.identifier} · {acct.password}
                        </p>
                        {acct.hint && (
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {acct.hint}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyDemoAccount(acct, false)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Quick Fill
                        </button>
                        {acct.roleLabel === "PARENT_STUDENT" && (
                          <button
                            type="button"
                            onClick={() => applyDemoAccount(acct, true)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                            title="Fill using Student School ID SCH-2026-0001"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Use ID
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                <div className="flex items-start gap-2 rounded-xl bg-slate-100/80 px-3.5 py-2.5 text-xs text-slate-600">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-slate-500 mt-0.5" />
                  <span>
                    Auto-provisioned parent accounts created after new admissions
                    receive a temporary password and are redirected to{" "}
                    <span className="font-mono">/change-password</span> on first
                    login.
                  </span>
                </div>
              </CardBody>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
