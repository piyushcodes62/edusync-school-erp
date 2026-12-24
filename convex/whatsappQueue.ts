import { v } from "convex/values";
import { internalAction, internalMutation } from "./lib/server";

const BATCH_SIZE = 20;
const CONCURRENCY = 5;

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
    await ctx.scheduler.runAfter(0, "whatsappQueue:processWhatsAppBatch" as never, {
      items: args.items,
      offset: 0,
    } as never);
    return { queued: args.items.length, scheduled: true };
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
  args: {
    items: v.array(queueItemValidator),
    offset: v.number(),
  },
  handler: async (ctx, args) => {
    const slice = args.items.slice(args.offset, args.offset + BATCH_SIZE);
    let processed = 0;

    for (let i = 0; i < slice.length; i += CONCURRENCY) {
      const subBatch = slice.slice(i, i + CONCURRENCY);
      await Promise.all(
        subBatch.map(async (item) => {
          const outcome = await sendOneItem(item);
          await ctx.runMutation("dataCore:createWhatsAppLogRecord" as never, {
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
          } as never);

          if (item.feeInvoiceIdToMark && outcome.status !== "FAILED") {
            await ctx.runMutation("dataAdmin:markInvoiceReminded" as never, {
              feeInvoiceId: item.feeInvoiceIdToMark,
            } as never);
          }
          processed += 1;
        })
      );
    }

    const nextOffset = args.offset + BATCH_SIZE;
    if (nextOffset < args.items.length) {
      await ctx.scheduler.runAfter(0, "whatsappQueue:processWhatsAppBatch" as never, {
        items: args.items,
        offset: nextOffset,
      } as never);
    }

    return { processed, remaining: Math.max(0, args.items.length - nextOffset) };
  },
});

export const cleanupOrphanAdmissionUploadsInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    let deleted = 0;
    for (const purpose of ["ADMISSION_DOC", "ADMISSION_PHOTO"] as const) {
      const rows = await ctx.db
        .query("uploadedFiles")
        .withIndex("by_purpose_created", (q) =>
          q.eq("purpose", purpose).lt("createdAt", cutoffMs)
        )
        .take(100);
      for (const f of rows) {
        if (!f.ownerStudentId && !f.linkedAdmissionId) {
          if (f.convexStorageId) {
            await ctx.storage.delete(f.convexStorageId).catch(() => undefined);
          }
          await ctx.db.delete(f._id);
          deleted += 1;
        }
      }
    }
    return { deleted };
  },
});
