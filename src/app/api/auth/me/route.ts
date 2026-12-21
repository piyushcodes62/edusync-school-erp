import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, undefined, {
    allowPasswordChangeRequired: true,
  });
  if (!auth.ok) return auth.response;

  const { user } = auth;
  let student = null;

  if (user.role === ROLES.PARENT_STUDENT) {
    student = await convexQuery(
      convexInternal.dataCore.loadPrimaryStudentForUser,
      { userId: user.id }
    );
  }

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
    student,
  });
}
