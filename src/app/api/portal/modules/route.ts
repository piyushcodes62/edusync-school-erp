import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.PARENT_STUDENT]);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const studentId = url.searchParams.get("studentId") || undefined;
    const subjectId = url.searchParams.get("subjectId") || undefined;

    const data = await convexQuery(
      convexInternal.dataPortal.getPortalModulesData,
      {
        userId: auth.user.id,
        studentId,
        subjectId,
      }
    );

    const subjectStats = new Map<
      string,
      {
        subjectId: string;
        subjectName: string;
        subjectCode: string;
        totalModules: number;
        completedModules: number;
      }
    >();

    const enrichedModules = data.modules.map((m) => {
      const sid = m.subject?.id ?? "unknown";
      let stat = subjectStats.get(sid);
      if (!stat && m.subject) {
        stat = {
          subjectId: m.subject.id,
          subjectName: m.subject.name,
          subjectCode: m.subject.code,
          totalModules: 0,
          completedModules: 0,
        };
        subjectStats.set(sid, stat);
      }
      if (stat) {
        stat.totalModules += 1;
        if (m.completed) stat.completedModules += 1;
      }
      return {
        ...m,
        subjectId: m.subject?.id ?? null,
      };
    });

    const subjectProgress = Array.from(subjectStats.values()).map((s) => ({
      ...s,
      progressPct:
        s.totalModules > 0
          ? Math.round((s.completedModules / s.totalModules) * 100)
          : 0,
    }));

    return NextResponse.json({
      student: data.student,
      subjects: data.subjects,
      modules: enrichedModules,
      subjectProgress,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
