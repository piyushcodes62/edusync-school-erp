import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { convexInternal, convexQuery } from "@/lib/convex-server";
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

  const lookup = await convexQuery(
    convexInternal.dataCore.getAuthorizedFileRecord,
    {
      fileId: parsedId.data,
      requesterId: auth.user.id,
      requesterRole: auth.user.role,
    }
  );

  if (!lookup.found) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  if (!lookup.allowed || !lookup.file) {
    return NextResponse.json(
      { error: "Forbidden: file access denied" },
      { status: 403 }
    );
  }
  const file = lookup.file;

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
