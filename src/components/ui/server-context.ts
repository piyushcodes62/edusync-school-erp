import { getSessionFromCookies } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import type { NavbarUser } from "./Navbar";

export interface PublicSchoolContext {
  schoolName: string;
  schoolCode: string;
  upiId: string;
  payeeName: string;
  requireDobForResults: boolean;
  user: NavbarUser | null;
}

export async function getPublicSchoolContext(): Promise<PublicSchoolContext> {
  const env = getEnv();
  const [settings, authUser] = await Promise.all([
    prisma.schoolSettings.findUnique({ where: { id: "default" } }),
    getSessionFromCookies(),
  ]);

  return {
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    schoolCode: settings?.schoolCode ?? "SCH",
    upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
    payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
    requireDobForResults: settings?.requireDobForResults ?? false,
    user: authUser ? { name: authUser.name, role: authUser.role } : null,
  };
}
