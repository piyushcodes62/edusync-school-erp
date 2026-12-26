import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation } from "./lib/server";

const BATCH_SIZE = 20;
const CONCURRENCY = 5;
const MAX_ENQUEUE_CHUNK = 100;

const queueItemValidator = v.object({
  recipientPhone: v.string(),
  recipientName: v.string(),
  templateName: v.string(),
  templateParams: v.array(v.string()),
  renderedMessage: v.string(),
  qrImageDataUrl: v.optional(v.string()),
  upiDeepLink: v.optional(v.string()),
  relatedEntityType: v.optional(v.string()),
  relatedEntityId: v.optional(v.string()),
  feeInvoiceIdToMark: v.optional(v.string()),
});

export const enqueueWhatsAppBatch = internalMutation({
  args: {
    items: v.array(queueItemValidator),
  },
  handler: async (ctx, args) => {
    if (args.items.length === 0) {
      return { queued: 0, scheduled: false };
    }
    const items = args.items.slice(0, MAX_ENQUEUE_CHUNK);
    const now = Date.now();

    const existingPending = await ctx.db
      .query("whatsappQueueItems")
      .withIndex("by_status_created", (q) => q.eq("status", "PENDING"))
      .first();
    const existingProcessing = await ctx.db
      .query("whatsappQueueItems")
      .withIndex("by_status_created", (q) => q.eq("status", "PROCESSING"))
      .first();

    for (const item of items) {
      await ctx.db.insert("whatsappQueueItems", {
        ...item,
        status: "PENDING",
        attempts: 0,
        createdAt: now,
      });
    }

    const shouldSchedule = !existingPending && !existingProcessing;
    if (shouldSchedule) {
      // Zero-payload schedule so large blasts never hit the 1MB argument limit.
      await ctx.scheduler.runAfter(0, internal.whatsappQueue.processWhatsAppBatch, {});
    }

    return { queued: items.length, scheduled: shouldSchedule };
  },
});

export const claimPendingWhatsAppBatch = internalMutation({
  args: {
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? BATCH_SIZE, 1), BATCH_SIZE);
    const pending = await ctx.db
      .query("whatsappQueueItems")
      .withIndex("by_status_created", (q) => q.eq("status", "PENDING"))
      .order("asc")
      .take(limit + 1);

    const slice = pending.slice(0, limit);
    const hasMore = pending.length > limit;

    for (const row of slice) {
      await ctx.db.patch(row._id, {
        status: "PROCESSING",
        attempts: row.attempts + 1,
      });
    }

    return {
      items: slice.map((row) => ({
        queueId: row._id,
        recipientPhone: row.recipientPhone,
        recipientName: row.recipientName,
        templateName: row.templateName,
        templateParams: row.templateParams,
        renderedMessage: row.renderedMessage,
        qrImageDataUrl: row.qrImageDataUrl,
        upiDeepLink: row.upiDeepLink,
        relatedEntityType: row.relatedEntityType,
        relatedEntityId: row.relatedEntityId,
        feeInvoiceIdToMark: row.feeInvoiceIdToMark,
      })),
      hasMore,
    };
  },
});

export const finalizeWhatsAppQueueItem = internalMutation({
  args: {
    queueId: v.id("whatsappQueueItems"),
    succeeded: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.queueId);
    if (!existing) return;
    if (args.succeeded) {
      // Delivery outcome is already persisted in whatsAppLogs; remove completed queue row
      // to keep Free-plan storage usage bounded.
      await ctx.db.delete(args.queueId);
      return;
    }
    await ctx.db.patch(args.queueId, {
      status: "FAILED",
      processedAt: Date.now(),
    });
  },
});

async function sendOneItem(params: {
  recipientPhone: string;
  templateName: string;
  templateParams: string[];
  renderedMessage: string;
}): Promise<{
  providerMode: string;
  status: string;
  providerMessageId?: string;
  errorMessage?: string;
}> {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en";

  if (!token || !phoneId) {
    return {
      providerMode: "SANDBOX",
      status: "SIMULATED",
    };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: params.recipientPhone.trim().replace(/^\+/, ""),
          type: "template",
          template: {
            name: params.templateName,
            language: { code: templateLang },
            components:
              params.templateParams.length > 0
                ? [
                    {
                      type: "body",
                      parameters: params.templateParams.map((text) => ({
                        type: "text",
                        text,
                      })),
                    },
                  ]
                : [],
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    const json = (await res.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    } | null;

    if (!res.ok) {
      return {
        providerMode: "META_CLOUD",
        status: "FAILED",
        errorMessage: (json?.error?.message ?? `Meta API HTTP ${res.status}`).slice(0, 300),
      };
    }

    return {
      providerMode: "META_CLOUD",
      status: "SENT",
      providerMessageId: json?.messages?.[0]?.id,
    };
  } catch (err) {
    return {
      providerMode: "META_CLOUD",
      status: "FAILED",
      errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Request failed",
    };
  }
}

export const processWhatsAppBatch = internalAction({
  args: {},
  handler: async (ctx): Promise<{ processed: number; hasMore: boolean }> => {
    const claimed: {
      items: Array<{
        queueId: Id<"whatsappQueueItems">;
        recipientPhone: string;
        recipientName: string;
        templateName: string;
        templateParams: string[];
        renderedMessage: string;
        qrImageDataUrl?: string;
        upiDeepLink?: string;
        relatedEntityType?: string;
        relatedEntityId?: string;
        feeInvoiceIdToMark?: string;
      }>;
      hasMore: boolean;
    } = await ctx.runMutation(internal.whatsappQueue.claimPendingWhatsAppBatch, {
      limit: BATCH_SIZE,
    });

    let processed = 0;

    for (let i = 0; i < claimed.items.length; i += CONCURRENCY) {
      const subBatch = claimed.items.slice(i, i + CONCURRENCY);
      await Promise.all(
        subBatch.map(async (item) => {
          const outcome = await sendOneItem(item);
          await ctx.runMutation(internal.dataCore.createWhatsAppLogRecord, {
            recipientPhone: item.recipientPhone,
            recipientName: item.recipientName,
            templateName: item.templateName,
            templateParams: item.templateParams,
            isRetryable: true,
            renderedMessage: item.renderedMessage,
            qrImageDataUrl: item.qrImageDataUrl,
            upiDeepLink: item.upiDeepLink,
            providerMode: outcome.providerMode,
            status: outcome.status,
            providerMessageId: outcome.providerMessageId,
            errorMessage: outcome.errorMessage,
            relatedEntityType: item.relatedEntityType,
            relatedEntityId: item.relatedEntityId,
          });

          if (item.feeInvoiceIdToMark && outcome.status !== "FAILED") {
            await ctx.runMutation(internal.dataAdmin.markInvoiceReminded, {
              feeInvoiceId: item.feeInvoiceIdToMark,
            });
          }

          await ctx.runMutation(internal.whatsappQueue.finalizeWhatsAppQueueItem, {
            queueId: item.queueId,
            succeeded: outcome.status !== "FAILED",
          });
          processed += 1;
        })
      );
    }

    if (claimed.hasMore) {
      await ctx.scheduler.runAfter(0, internal.whatsappQueue.processWhatsAppBatch, {});
    }

    return { processed, hasMore: claimed.hasMore };
  },
});
