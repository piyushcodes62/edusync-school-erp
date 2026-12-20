import { NextResponse } from "next/server";
import { ROLES, STUDENT_STATUSES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export class AuthorizationError extends Error {
  status: number;
  constructor(status = 403, message = "Forbidden") {
    super(message);
    this.name = "AuthorizationError";
    this.status = status;
  }
}

export function isAuthorizationError(err: unknown): err is AuthorizationError {
  return err instanceof AuthorizationError;
}

export function authorizationErrorResponse(err: AuthorizationError): NextResponse {
  return NextResponse.json({ error: err.message }, { status: err.status });
}

export async function getOwnedStudentOrThrow(
  user: { id: string; role: string },
  studentId?: string
) {
  if (user.role !== ROLES.PARENT_STUDENT) {
    throw new AuthorizationError(403, "Forbidden");
  }

  const ownedStudents = await prisma.student.findMany({
    where: { parentUserId: user.id },
    include: { schoolClass: true },
    orderBy: { createdAt: "asc" },
  });

  if (ownedStudents.length === 0) {
    throw new AuthorizationError(403, "No student linked to this account");
  }

  if (studentId) {
    const match = ownedStudents.find((s) => s.id === studentId);
    if (!match) {
      throw new AuthorizationError(403, "Forbidden: student access denied");
    }
    return match;
  }

  return (
    ownedStudents.find((s) => s.status === STUDENT_STATUSES.ACTIVE) ??
    ownedStudents[0]!
  );
}

export async function assertTeacherClassAccess(
  userId: string,
  classId: string
) {
  const assignment = await prisma.teacherAssignment.findFirst({
    where: {
      teacherId: userId,
      classId,
    },
  });

  if (!assignment) {
    throw new AuthorizationError(
      403,
      "Forbidden: teacher is not assigned to this class"
    );
  }

  return assignment;
}

export async function assertTeacherSubjectAccess(
  userId: string,
  classId: string,
  subjectId: string
) {
  const assignment = await prisma.teacherAssignment.findUnique({
    where: {
      teacherId_classId_subjectId: {
        teacherId: userId,
        classId,
        subjectId,
      },
    },
  });

  if (!assignment) {
    throw new AuthorizationError(
      403,
      "Forbidden: teacher is not assigned to this class and subject"
    );
  }

  return assignment;
}
