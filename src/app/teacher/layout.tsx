import { redirect } from "next/navigation";
import { getSessionFromCookies } from "@/lib/auth";
import { ROLES } from "@/lib/constants";

export default async function TeacherLayout({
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
  if (user.role !== ROLES.TEACHER) {
    redirect("/");
  }

  return <>{children}</>;
}
