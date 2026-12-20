import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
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
    const subjectId = url.searchParams.get("subjectId") || undefined;

    const student = await getOwnedStudentOrThrow(auth.user, studentId);

    const [modules, progressRows] = await Promise.all([
      prisma.studyModule.findMany({
        where: {
          classId: student.classId,
          isPublished: true,
          ...(subjectId ? { subjectId } : {}),
        },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          teacher: { select: { id: true, name: true } },
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      prisma.moduleProgress.findMany({
        where: { studentId: student.id },
      }),
    ]);

    const progressMap = new Map(progressRows.map((p) => [p.moduleId, p]));

    const enrichedModules = modules.map((m) => {
      const prog = progressMap.get(m.id);
      return {
        id: m.id,
        classId: m.classId,
        subjectId: m.subjectId,
        subject: m.subject,
        teacher: m.teacher,
        title: m.title,
        chapter: m.chapter,
        description: m.description,
        notesContent: m.notesContent,
        pdfFileId: m.pdfFileId,
        videoUrl: m.videoUrl,
        sortOrder: m.sortOrder,
        createdAt: m.createdAt,
        completed: prog?.completed ?? false,
        completedAt: prog?.completedAt ?? null,
      };
    });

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

    for (const mod of enrichedModules) {
      let stat = subjectStats.get(mod.subjectId);
      if (!stat) {
        stat = {
          subjectId: mod.subjectId,
          subjectName: mod.subject.name,
          subjectCode: mod.subject.code,
          totalModules: 0,
          completedModules: 0,
        };
        subjectStats.set(mod.subjectId, stat);
      }
      stat.totalModules += 1;
      if (mod.completed) {
        stat.completedModules += 1;
      }
    }

    const subjectProgress = Array.from(subjectStats.values()).map((s) => ({
      ...s,
      progressPct:
        s.totalModules > 0
          ? Math.round((s.completedModules / s.totalModules) * 100)
          : 0,
    }));

    return NextResponse.json({
      student: {
        id: student.id,
        schoolId: student.schoolId,
        name: student.name,
        classDisplayName: student.schoolClass.displayName,
      },
      modules: enrichedModules,
      subjectProgress,
    });
  } catch (err) {
    if (isAuthorizationError(err)) {
      return authorizationErrorResponse(err);
    }
    console.error("GET /api/portal/modules error:", err);
    return NextResponse.json(
      { error: "Failed to load study modules" },
      { status: 500 }
    );
  }
}
