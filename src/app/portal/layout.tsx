import React from "react";
import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { PortalShell } from "@/components/portal/PortalShell";

export const dynamic = "force-dynamic";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionFromCookies();

  if (!user) {
    redirect("/login");
  }
  if (user.mustChangePassword) {
    redirect("/change-password");
  }
  if (user.role !== ROLES.PARENT_STUDENT) {
    redirect("/");
  }

  const [settings, ownedStudents] = await Promise.all([
    prisma.schoolSettings.findUnique({ where: { id: "default" } }),
    prisma.student.findMany({
      where: { parentUserId: user.id },
      include: { schoolClass: { select: { displayName: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const primaryStudent =
    ownedStudents.find((s) => s.status === STUDENT_STATUSES.ACTIVE) ??
    ownedStudents[0] ??
    null;

  const schoolName = settings?.schoolName ?? getEnv().SCHOOL_NAME;

  return (
    <PortalShell
      schoolName={schoolName}
      userName={user.name}
      studentName={primaryStudent?.name ?? null}
      studentSchoolId={primaryStudent?.schoolId ?? null}
      studentClass={primaryStudent?.schoolClass.displayName ?? null}
    >
      {children}
    </PortalShell>
  );
}
