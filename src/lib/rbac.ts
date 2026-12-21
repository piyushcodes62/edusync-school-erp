import { NextResponse } from "next/server";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";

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

  try {
    return await convexQuery(convexInternal.dataPortal.verifyOwnedStudent, {
      userId: user.id,
      studentId,
    });
  } catch (err) {
    const mapped = mapConvexError(err);
    throw new AuthorizationError(
      mapped.status === 404 ? 403 : mapped.status,
      mapped.message
    );
  }
}

export async function assertTeacherClassAccess(
  userId: string,
  classId: string
) {
  const res = await convexQuery(convexInternal.dataTeacher.verifyTeacherAccess, {
    teacherId: userId,
    classId,
  });

  if (!res.allowed) {
    throw new AuthorizationError(
      403,
      "Forbidden: teacher is not assigned to this class"
    );
  }

  return res;
}

export async function assertTeacherSubjectAccess(
  userId: string,
  classId: string,
  subjectId: string
) {
  const res = await convexQuery(convexInternal.dataTeacher.verifyTeacherAccess, {
    teacherId: userId,
    classId,
    subjectId,
  });

  if (!res.allowed) {
    throw new AuthorizationError(
      403,
      "Forbidden: teacher is not assigned to this class and subject"
    );
  }

  return res;
}
