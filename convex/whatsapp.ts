import { v } from "convex/values";
import { internalAction, internalMutation } from "./lib/server";

export const logWhatsAppMessageInternal = internalMutation({
  args: {
    recipientPhone: v.string(),
    recipientName: v.string(),
    templateName: v.string(),
    renderedMessage: v.string(),
    qrImageDataUrl: v.optional(v.string()),
    upiDeepLink: v.optional(v.string()),
    providerMode: v.string(),
    status: v.string(),
    providerMessageId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    relatedEntityType: v.optional(v.string()),
    relatedEntityId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return ctx.db.insert("whatsAppLogs", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const dispatchWhatsAppInternal = internalAction({
  args: {
    recipientPhone: v.string(),
    recipientName: v.string(),
    templateName: v.string(),
    renderedMessage: v.string(),
    qrImageDataUrl: v.optional(v.string()),
    upiDeepLink: v.optional(v.string()),
    relatedEntityType: v.optional(v.string()),
    relatedEntityId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const token = process.env.WHATSAPP_TOKEN?.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

    if (!token || !phoneId) {
      // Sandbox Simulator mode: persisted into Convex whatsAppLogs for Admin live outbox
      await ctx.runMutation(
        "whatsapp:logWhatsAppMessageInternal" as never,
        {
          ...args,
          providerMode: "SANDBOX",
          status: "SIMULATED",
        } as never
      );
      return { ok: true, mode: "SANDBOX" };
    }

    try {
      const response = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: args.recipientPhone,
            type: "text",
            text: { body: args.renderedMessage },
          }),
          signal: AbortSignal.timeout(5000),
        }
      );

      if (!response.ok) {
        const errText = await response.text().catch(() => "Meta API error");
        await ctx.runMutation(
          "whatsapp:logWhatsAppMessageInternal" as never,
          {
            ...args,
            providerMode: "LIVE",
            status: "FAILED",
            errorMessage: errText.slice(0, 300),
          } as never
        );
        return { ok: false, mode: "LIVE" };
      }

      const data = (await response.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
      };

      await ctx.runMutation(
        "whatsapp:logWhatsAppMessageInternal" as never,
        {
          ...args,
          providerMode: "LIVE",
          status: "SENT",
          providerMessageId: data.messages?.[0]?.id,
        } as never
      );
      return { ok: true, mode: "LIVE" };
    } catch (err) {
      await ctx.runMutation(
        "whatsapp:logWhatsAppMessageInternal" as never,
        {
          ...args,
          providerMode: "LIVE",
          status: "FAILED",
          errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Request failed",
        } as never
      );
      return { ok: false, mode: "LIVE" };
    }
  },
});
