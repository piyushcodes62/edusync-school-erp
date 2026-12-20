import { redirect } from "next/navigation";
import { TeacherDashboardShell } from "@/components/teacher/TeacherDashboardShell";
import { getSessionFromCookies } from "@/lib/auth";
import { ROLES } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function TeacherDashboardPage() {
  const user = await getSessionFromCookies();

  if (!user) {
    redirect("/login");
  }
  if (user.mustChangePassword) {
    redirect("/change-password");
  }
  if (user.role !== ROLES.TEACHER) {
    redirect("/");
  }

  return (
    <TeacherDashboardShell
      teacher={{
        id: user.id,
        name: user.name,
        email: user.email,
      }}
    />
  );
}
