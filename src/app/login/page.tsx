import React from "react";
import { Navbar } from "@/components/ui/Navbar";
import { Footer } from "@/components/ui/Footer";
import { getPublicSchoolContext } from "@/components/ui/server-context";
import { isDemoPaymentsEnabled } from "@/lib/env";
import { DemoAccount, LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

function getServerDemoAccounts(): DemoAccount[] {
  if (!isDemoPaymentsEnabled()) {
    return [];
  }
  return [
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
}

export default async function LoginPage() {
  const ctx = await getPublicSchoolContext();
  const demoAccounts = getServerDemoAccounts();

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar schoolName={ctx.schoolName} user={ctx.user} />
      <main className="flex-1">
        <LoginForm
          demoAccounts={demoAccounts}
          currentUser={ctx.user}
          schoolName={ctx.schoolName}
        />
      </main>
      <Footer schoolName={ctx.schoolName} />
    </div>
  );
}
