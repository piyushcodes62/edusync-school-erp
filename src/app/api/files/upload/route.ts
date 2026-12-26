import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  ROLES,
  UPLOAD_PURPOSES,
  UPLOAD_PURPOSE_VALUES,
  UploadPurpose,
} from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import {
  authorizationErrorResponse,
  getOwnedStudentOrThrow,
  isAuthorizationError,
} from "@/lib/rbac";
import {
  getClientIp,
  rateLimitResponse,
  uploadLimiter,
} from "@/lib/rate-limit";
import { verifyTurnstileIfConfigured } from "@/lib/turnstile";
import {
  assertContentLengthWithinLimit,
  isUploadError,
  saveValidatedUpload,
} from "@/lib/upload";
import { idParamSchema } from "@/lib/validators";

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await uploadLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  try {
    assertContentLengthWithinLimit(req);
  } catch (err) {
    if (isUploadError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Payload exceeds upload limit" },
      { status: 413 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid multipart form data" },
      { status: 400 }
    );
  }

  const rawPurpose = formData.get("purpose");
  if (
    typeof rawPurpose !== "string" ||
    !UPLOAD_PURPOSE_VALUES.includes(rawPurpose as UploadPurpose)
  ) {
    return NextResponse.json(
      { error: "Invalid or missing upload purpose" },
      { status: 400 }
    );
  }
  const purpose = rawPurpose as UploadPurpose;

  const rawFile = formData.get("file");
  if (!rawFile || typeof rawFile === "string") {
    return NextResponse.json({ error: "File is required" }, { status: 400 });
  }
  const file = rawFile as File;

  const rawStudentId = formData.get("studentId");
  let requestedStudentId: string | undefined;
  if (typeof rawStudentId === "string" && rawStudentId.trim().length > 0) {
    const parsedId = idParamSchema.safeParse(rawStudentId);
    if (!parsedId.success) {
      return NextResponse.json({ error: "Invalid studentId" }, { status: 400 });
    }
    requestedStudentId = parsedId.data;
  }

  let uploadedByUserId: string | null = null;
  let ownerStudentId: string | null = null;

  if (purpose === UPLOAD_PURPOSES.PAYMENT_PROOF) {
    const auth = await requireAuth(req, [ROLES.PARENT_STUDENT, ROLES.ADMIN]);
    if (!auth.ok) return auth.response;

    uploadedByUserId = auth.user.id;
    if (auth.user.role === ROLES.PARENT_STUDENT) {
      try {
        const ownedStudent = await getOwnedStudentOrThrow(
          auth.user,
          requestedStudentId
        );
        ownerStudentId = ownedStudent.id;
      } catch (err) {
        if (isAuthorizationError(err)) {
          return authorizationErrorResponse(err);
        }
        throw err;
      }
    } else if (requestedStudentId) {
      ownerStudentId = requestedStudentId;
    }
  } else if (purpose === UPLOAD_PURPOSES.MODULE_PDF) {
    const auth = await requireAuth(req, [ROLES.TEACHER, ROLES.ADMIN]);
    if (!auth.ok) return auth.response;
    uploadedByUserId = auth.user.id;
    if (file.type.trim().toLowerCase() !== "application/pdf") {
      return NextResponse.json(
        { error: "Study module files must be PDF documents" },
        { status: 400 }
      );
    }
  } else if (purpose === UPLOAD_PURPOSES.ADMISSION_PHOTO) {
    const turnstileToken =
      (typeof formData.get("turnstileToken") === "string"
        ? String(formData.get("turnstileToken"))
        : null) ?? req.headers.get("cf-turnstile-response");
    const botCheck = await verifyTurnstileIfConfigured(
      turnstileToken,
      getClientIp(req)
    );
    if (!botCheck.ok) {
      return NextResponse.json({ error: botCheck.error }, { status: 403 });
    }
    const photoMime = file.type.trim().toLowerCase();
    if (
      photoMime !== "image/jpeg" &&
      photoMime !== "image/png" &&
      photoMime !== "image/webp"
    ) {
      return NextResponse.json(
        { error: "Student photograph must be a JPEG, PNG, or WebP image" },
        { status: 400 }
      );
    }
  } else if (purpose === UPLOAD_PURPOSES.ADMISSION_DOC) {
    const turnstileToken =
      (typeof formData.get("turnstileToken") === "string"
        ? String(formData.get("turnstileToken"))
        : null) ?? req.headers.get("cf-turnstile-response");
    const botCheck = await verifyTurnstileIfConfigured(
      turnstileToken,
      getClientIp(req)
    );
    if (!botCheck.ok) {
      return NextResponse.json({ error: botCheck.error }, { status: 403 });
    }
  }
  // ADMISSION_DOC allows PDF and verified images publicly during admission

  try {
    const record = await saveValidatedUpload({
      file,
      purpose,
      uploadedByUserId,
      ownerStudentId,
    });

    return NextResponse.json(
      {
        file: {
          id: record.id,
          originalName: record.originalName,
          mimeType: record.mimeType,
          sizeBytes: record.sizeBytes,
          purpose: record.purpose,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    if (isUploadError(err)) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST /api/files/upload error:", err);
    return NextResponse.json(
      { error: "Failed to process uploaded file" },
      { status: 500 }
    );
  }
}
