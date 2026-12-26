"use node";

import { del as delBlob } from "@vercel/blob";
import { internal } from "./_generated/api";
import { internalAction } from "./lib/server";

const BLOB_UPLOAD_PREFIX = "skolora-uploads/";
const LEGACY_BLOB_UPLOAD_PREFIX = "edusync-uploads/";
const STORAGE_KEY_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/i;

/**
 * Deletes orphaned admission upload objects from Vercel Blob (when configured)
 * before removing their metadata rows and any Convex storage objects.
 */
export const cleanupOrphanAdmissionUploadsInternal = internalAction({
  args: {},
  handler: async (
    ctx
  ): Promise<{ scanned: number; deleted: number; blobErrors: number }> => {
    const olderThanMs = Date.now() - 24 * 60 * 60 * 1000;
    const orphans = await ctx.runQuery(
      internal.dataCore.findOrphanAdmissionFiles,
      { olderThanMs, limit: 100 }
    );

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim() || "";
    let deleted = 0;
    let blobErrors = 0;

    for (const file of orphans) {
      let blobCleanupOk = true;
      if (blobToken && STORAGE_KEY_REGEX.test(file.storageKey)) {
        for (const prefix of [BLOB_UPLOAD_PREFIX, LEGACY_BLOB_UPLOAD_PREFIX]) {
          try {
            await delBlob(`${prefix}${file.storageKey}`, { token: blobToken });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            // Ignore missing-blob errors; keep metadata on transient/auth failures so cron retries.
            if (!/not\s*found|404/i.test(msg)) {
              blobCleanupOk = false;
              blobErrors += 1;
              console.error(
                `[orphanCleanup] Failed to delete blob ${prefix}${file.storageKey}: ${msg}`
              );
            }
          }
        }
      }

      if (!blobCleanupOk) continue;

      const res = await ctx.runMutation(
        internal.dataCore.deleteUploadedFileMetadata,
        { fileId: file.id }
      );
      if (res.deleted) {
        deleted += 1;
      }
    }

    return { scanned: orphans.length, deleted, blobErrors };
  },
});
