import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.TEACHER]);
  if (!auth.ok) return auth.response;

  try {
    const [assignments, examTerms] = await Promise.all([
      prisma.teacherAssignment.findMany({
        where: { teacherId: auth.user.id },
        include: {
          schoolClass: {
            include: {
              students: {
                where: { status: STUDENT_STATUSES.ACTIVE },
                orderBy: { schoolId: "asc" },
                select: {
                  id: true,
                  schoolId: true,
                  name: true,
                  dob: true,
                  gender: true,
                  status: true,
                  parentName: true,
                  parentWhatsapp: true,
                },
              },
            },
          },
          subject: true,
        },
        orderBy: [{ classId: "asc" }, { subject: { name: "asc" } }],
      }),
      prisma.examTerm.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const classMap = new Map<
      string,
      {
        id: string;
        name: string;
        section: string;
        displayName: string;
        academicYear: string;
        isClassTeacher: boolean;
        subjects: Array<{
          id: string;
          name: string;
          code: string;
          isClassTeacher: boolean;
        }>;
        students: Array<{
          id: string;
          schoolId: string;
          name: string;
          dob: string;
          gender: string;
          status: string;
          parentName: string;
          parentWhatsapp: string;
        }>;
      }
    >();

    for (const assignment of assignments) {
      const cls = assignment.schoolClass;
      let entry = classMap.get(cls.id);
      if (!entry) {
        entry = {
          id: cls.id,
          name: cls.name,
          section: cls.section,
          displayName: cls.displayName,
          academicYear: cls.academicYear,
          isClassTeacher: assignment.isClassTeacher,
          subjects: [],
          students: cls.students,
        };
        classMap.set(cls.id, entry);
      } else if (assignment.isClassTeacher) {
        entry.isClassTeacher = true;
      }

      if (!entry.subjects.some((s) => s.id === assignment.subject.id)) {
        entry.subjects.push({
          id: assignment.subject.id,
          name: assignment.subject.name,
          code: assignment.subject.code,
          isClassTeacher: assignment.isClassTeacher,
        });
      }
    }

    return NextResponse.json({
      classes: Array.from(classMap.values()),
      assignments: assignments.map((a) => ({
        id: a.id,
        classId: a.classId,
        classDisplayName: a.schoolClass.displayName,
        subjectId: a.subjectId,
        subjectName: a.subject.name,
        subjectCode: a.subject.code,
        isClassTeacher: a.isClassTeacher,
      })),
      examTerms,
    });
  } catch (err) {
    console.error("GET /api/teacher/classes error:", err);
    return NextResponse.json(
      { error: "Failed to load assigned classes" },
      { status: 500 }
    );
  }
}
