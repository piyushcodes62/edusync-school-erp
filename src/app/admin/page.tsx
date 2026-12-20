import { redirect } from "next/navigation";
import AdminDashboardClient from "@/components/admin/AdminDashboardClient";
import { getSessionFromCookies } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getSessionFromCookies();
  if (!user) {
    redirect("/login");
  }
  if (user.mustChangePassword) {
    redirect("/change-password");
  }
  if (user.role !== ROLES.ADMIN) {
    redirect("/");
  }

  const env = getEnv();
  const settings = await prisma.schoolSettings.findUnique({
    where: { id: "default" },
    select: { schoolName: true },
  });

  const schoolName = settings?.schoolName ?? env.SCHOOL_NAME;

  return (
    <AdminDashboardClient
      adminUser={{
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      }}
      schoolName={schoolName}
    />
  );
}
