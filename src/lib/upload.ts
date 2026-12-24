import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { del as delBlob, get as getBlob, put as putBlob } from "@vercel/blob";
import {
  ALLOWED_UPLOAD_MIMES,
  AllowedUploadMime,
  MAX_UPLOAD_BYTES,
  UploadPurpose,
} from "@/lib/constants";
import { convexInternal, convexMutation } from "@/lib/convex-server";
import { getEnv, isProductionDeployment } from "@/lib/env";

const BLOB_UPLOAD_PREFIX = "skolora-uploads/";
// Backward compatibility: allow reading files uploaded before rebrand
const LEGACY_BLOB_UPLOAD_PREFIX = "edusync-uploads/";

function isPrivateBlobStorageEnabled(): boolean {
  if (
    (process.env.NODE_ENV === "test" || Boolean(process.env.VITEST)) &&
    process.env.VITEST_USE_BLOB !== "true"
  ) {
    return false;
  }
  const env = getEnv();
  return Boolean(
    env.BLOB_READ_WRITE_TOKEN.trim() || env.BLOB_STORE_ID.trim()
  );
}

function assertStorageAvailable(): void {
  if (
    process.env.VERCEL_ENV === "production" &&
    isProductionDeployment() &&
    !isPrivateBlobStorageEnabled()
  ) {
    throw new UploadError(
      503,
      "Private object storage (BLOB_READ_WRITE_TOKEN) is required in production"
    );
  }
}

export class UploadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

export function isUploadError(err: unknown): err is UploadError {
  return err instanceof UploadError;
}

const MIME_TO_EXT: Record<AllowedUploadMime, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const STORAGE_KEY_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/i;

export function assertContentLengthWithinLimit(
  req: Request,
  maxBytes = MAX_UPLOAD_BYTES
): void {
  const raw = req.headers.get("content-length");
  if (!raw) return;
  const contentLength = Number(raw);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new UploadError(413, "Payload exceeds 5MB upload limit");
  }
}

export function validateMagicBytes(
  bytes: Uint8Array,
  declaredMime: string
): { valid: boolean; ext: string; mimeType: AllowedUploadMime } {
  const normalizedMime = declaredMime.trim().toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.includes(normalizedMime as AllowedUploadMime)) {
    throw new UploadError(
      400,
      "Unsupported file type. Allowed: PDF, JPEG, PNG, WebP"
    );
  }
  const mimeType = normalizedMime as AllowedUploadMime;

  if (mimeType === "application/pdf") {
    const isPdf =
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d;
    if (!isPdf) {
      throw new UploadError(400, "Invalid PDF file signature");
    }
  } else if (mimeType === "image/jpeg") {
    const isJpeg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
    if (!isJpeg) {
      throw new UploadError(400, "Invalid JPEG file signature");
    }
  } else if (mimeType === "image/png") {
    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (!isPng) {
      throw new UploadError(400, "Invalid PNG file signature");
    }
  } else if (mimeType === "image/webp") {
    const isWebp =
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50; // P
    if (!isWebp) {
      throw new UploadError(400, "Invalid WebP file signature");
    }
  }

  return {
    valid: true,
    ext: MIME_TO_EXT[mimeType],
    mimeType,
  };
}

export function sanitizeOriginalFilename(name: string): string {
  const withoutNulls = name.replace(/\0/g, "");
  const normalizedSlashes = withoutNulls.replace(/\\/g, "/");
  const base = normalizedSlashes.split("/").pop() ?? "upload";
  const cleaned = base.replace(/\.\./g, "").replace(/[^\w.\- ()]/g, "_").trim();
  return (cleaned || "upload").slice(0, 120);
}

export function getUploadStorageDir(): string {
  if (process.env.VERCEL && !process.env.UPLOAD_STORAGE_DIR) {
    return path.join(os.tmpdir(), "skolora-uploads");
  }
  const dir = path.resolve(getEnv().UPLOAD_STORAGE_DIR);
  const publicDir = path.resolve(process.cwd(), "public");
  if (dir === publicDir || dir.startsWith(publicDir + path.sep)) {
    throw new Error("UPLOAD_STORAGE_DIR must be outside public/");
  }
  return dir;
}

export function resolveStoredFilePath(storageKey: string): string {
  if (!STORAGE_KEY_REGEX.test(storageKey)) {
    throw new UploadError(400, "Invalid file storage key");
  }
  const storageDir = getUploadStorageDir();
  const resolved = path.resolve(storageDir, storageKey);
  if (!resolved.startsWith(storageDir + path.sep)) {
    throw new UploadError(400, "Invalid file storage path");
  }
  return resolved;
}

export interface SaveValidatedUploadInput {
  file: File;
  purpose: UploadPurpose;
  uploadedByUserId?: string | null;
  ownerStudentId?: string | null;
  ownerClassId?: string | null;
}

export async function saveValidatedUpload(input: SaveValidatedUploadInput) {
  assertStorageAvailable();
  const { file, purpose, uploadedByUserId, ownerStudentId, ownerClassId } = input;

  if (!file || file.size <= 0) {
    throw new UploadError(400, "File cannot be empty");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UploadError(413, "File exceeds 5MB maximum size");
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.byteLength <= 0) {
    throw new UploadError(400, "File cannot be empty");
  }
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new UploadError(413, "File exceeds 5MB maximum size");
  }

  const { ext, mimeType } = validateMagicBytes(bytes, file.type);
  const storageKey = `${crypto.randomUUID()}.${ext}`;
  const originalName = sanitizeOriginalFilename(file.name || `upload.${ext}`);

  if (isPrivateBlobStorageEnabled()) {
    const exactBuffer = Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength
    );
    await putBlob(`${BLOB_UPLOAD_PREFIX}${storageKey}`, exactBuffer, {
      access: "private",
      addRandomSuffix: false,
      contentType: mimeType,
    });
  } else {
    const storageDir = getUploadStorageDir();
    await fs.mkdir(storageDir, { recursive: true });
    const targetPath = resolveStoredFilePath(storageKey);
    await fs.writeFile(targetPath, bytes);
  }

  const record = await convexMutation(
    convexInternal.dataCore.createUploadedFileRecord,
    {
      storageKey,
      originalName,
      mimeType,
      sizeBytes: bytes.byteLength,
      purpose,
      uploadedByUserId: uploadedByUserId ?? undefined,
      ownerStudentId: ownerStudentId ?? undefined,
      ownerClassId: ownerClassId ?? undefined,
    }
  );

  return record;
}

export async function readStoredFileBytes(
  storageKey: string
): Promise<Uint8Array | null> {
  assertStorageAvailable();
  if (!STORAGE_KEY_REGEX.test(storageKey)) {
    throw new UploadError(400, "Invalid file storage key");
  }

  if (isPrivateBlobStorageEnabled()) {
    for (const prefix of [BLOB_UPLOAD_PREFIX, LEGACY_BLOB_UPLOAD_PREFIX]) {
      try {
        const result = await getBlob(`${prefix}${storageKey}`, {
          access: "private",
        });
        if (result && result.statusCode === 200 && result.stream) {
          const arrayBuf = await new Response(result.stream).arrayBuffer();
          return new Uint8Array(arrayBuf);
        }
      } catch {
        // Try next prefix or return null
      }
    }
    return null;
  }

  const filePath = resolveStoredFilePath(storageKey);
  try {
    const buf = await fs.readFile(filePath);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function deleteStoredFile(storageKey: string): Promise<void> {
  if (!STORAGE_KEY_REGEX.test(storageKey)) return;

  if (isPrivateBlobStorageEnabled()) {
    for (const prefix of [BLOB_UPLOAD_PREFIX, LEGACY_BLOB_UPLOAD_PREFIX]) {
      try {
        await delBlob(`${prefix}${storageKey}`);
      } catch {
        // Ignore missing blob during cleanup
      }
    }
    return;
  }

  try {
    const filePath = resolveStoredFilePath(storageKey);
    await fs.unlink(filePath);
  } catch {
    // Ignore missing local file during cleanup
  }
}
