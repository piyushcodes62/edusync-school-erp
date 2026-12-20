import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { NOTICE_AUDIENCES, ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    await getOwnedStudentOrThrow(auth.user, studentId);

    const notices = await prisma.notice.findMany({
      where: {
        audience: { in: [NOTICE_AUDIENCES.ALL, NOTICE_AUDIENCES.PARENTS] },
      },
      include: {
        publishedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return NextResponse.json({ notices });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/notices error:", err);
    return NextResponse.json(
      { error: "Failed to load notices" },
      { status: 500 }
    );
  }
}
