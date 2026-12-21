import { getSessionFromCookies } from "@/lib/auth";
import { convexInternal, convexQuery } from "@/lib/convex-server";
import { getEnv } from "@/lib/env";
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
  const [ctxData, authUser] = await Promise.all([
    convexQuery(convexInternal.dataCore.getPublicContextData, {}),
    getSessionFromCookies(),
  ]);

  const settings = ctxData.settings;
  return {
    schoolName: settings?.schoolName ?? env.SCHOOL_NAME,
    schoolCode: settings?.schoolCode ?? "SCH",
    upiId: settings?.upiId ?? env.SCHOOL_UPI_ID,
    payeeName: settings?.payeeName ?? env.SCHOOL_PAYEE_NAME,
    requireDobForResults: settings?.requireDobForResults ?? true,
    user: authUser ? { name: authUser.name, role: authUser.role } : null,
  };
}
