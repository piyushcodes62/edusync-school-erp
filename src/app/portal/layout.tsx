import React from "react";
import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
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

  const [ctxData, portalData] = await Promise.all([
    convexQuery(convexInternal.dataCore.getPublicContextData, {}),
    convexQuery(convexInternal.dataCore.getPortalLayoutData, {
      userId: user.id,
    }),
  ]);

  const ownedStudents = portalData?.students ?? [];
  const primaryStudent =
    ownedStudents.find((s) => s.status === STUDENT_STATUSES.ACTIVE) ??
    ownedStudents[0] ??
    null;

  const schoolName = ctxData.settings?.schoolName ?? getEnv().SCHOOL_NAME;

  return (
    <PortalShell
      schoolName={schoolName}
      userName={user.name}
      studentName={primaryStudent?.name ?? null}
      studentSchoolId={primaryStudent?.schoolId ?? null}
      studentClass={primaryStudent?.className ?? null}
    >
      {children}
    </PortalShell>
  );
}
