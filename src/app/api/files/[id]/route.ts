import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES, UPLOAD_PURPOSES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  isUploadError,
  readStoredFileBytes,
  sanitizeOriginalFilename,
} from "@/lib/upload";
import { idParamSchema } from "@/lib/validators";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const parsedId = idParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid file ID" }, { status: 400 });
  }

  const file = await prisma.uploadedFile.findUnique({
    where: { id: parsedId.data },
  });

  if (!file) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const { user } = auth;
  let allowed = false;

  if (user.role === ROLES.ADMIN) {
    allowed = true;
  } else if (user.role === ROLES.PARENT_STUDENT) {
    const ownedStudents = await prisma.student.findMany({
      where: { parentUserId: user.id },
      select: { id: true, classId: true },
    });
    const ownedStudentIds = new Set(ownedStudents.map((s) => s.id));
    const ownedClassIds = Array.from(new Set(ownedStudents.map((s) => s.classId)));

    if (
      (file.ownerStudentId && ownedStudentIds.has(file.ownerStudentId)) ||
      file.uploadedByUserId === user.id
    ) {
      allowed = true;
    } else if (
      file.purpose === UPLOAD_PURPOSES.MODULE_PDF &&
      ownedClassIds.length > 0
    ) {
      if (file.ownerClassId && ownedClassIds.includes(file.ownerClassId)) {
        const publishedModule = await prisma.studyModule.findFirst({
          where: {
            pdfFileId: file.id,
            classId: file.ownerClassId,
            isPublished: true,
          },
          select: { id: true },
        });
        if (publishedModule) {
          allowed = true;
        }
      } else {
        const publishedModule = await prisma.studyModule.findFirst({
          where: {
            pdfFileId: file.id,
            classId: { in: ownedClassIds },
            isPublished: true,
          },
          select: { id: true },
        });
        if (publishedModule) {
          allowed = true;
        }
      }
    }
  } else if (user.role === ROLES.TEACHER) {
    if (file.uploadedByUserId === user.id) {
      allowed = true;
    } else if (
      file.purpose === UPLOAD_PURPOSES.MODULE_PDF &&
      file.ownerClassId
    ) {
      const assignment = await prisma.teacherAssignment.findFirst({
        where: {
          teacherId: user.id,
          classId: file.ownerClassId,
        },
        select: { id: true },
      });
      if (assignment) {
        allowed = true;
      }
    }
  }

  if (!allowed) {
    return NextResponse.json(
      { error: "Forbidden: file access denied" },
      { status: 403 }
    );
  }

  let bytes: Uint8Array | null;
  try {
    bytes = await readStoredFileBytes(file.storageKey);
  } catch (err) {
    if (isUploadError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
  }

  if (!bytes) {
    return NextResponse.json(
      { error: "Stored file could not be found" },
      { status: 404 }
    );
  }

  const safeFilename = sanitizeOriginalFilename(file.originalName).replace(
    /"/g,
    ""
  );

  const bodyBytes = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;

  return new NextResponse(bodyBytes, {
    status: 200,
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `inline; filename="${safeFilename}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
