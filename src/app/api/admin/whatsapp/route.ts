import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  ROLES,
  WHATSAPP_PROVIDER_MODES,
  WHATSAPP_STATUSES,
  WHATSAPP_TEMPLATES,
} from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";

const VALID_WA_STATUSES = new Set<string>(Object.values(WHATSAPP_STATUSES));
const VALID_WA_TEMPLATES = new Set<string>(Object.values(WHATSAPP_TEMPLATES));

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.trim();
  const templateName = url.searchParams.get("templateName")?.trim();

  if (status && !VALID_WA_STATUSES.has(status)) {
    return NextResponse.json(
      { error: "Invalid WhatsApp status filter" },
      { status: 400 }
    );
  }
  if (templateName && !VALID_WA_TEMPLATES.has(templateName)) {
    return NextResponse.json(
      { error: "Invalid WhatsApp template filter" },
      { status: 400 }
    );
  }

  const logs = await prisma.whatsAppLog.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(templateName ? { templateName } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const env = getEnv();
  const providerMode =
    env.WHATSAPP_TOKEN.trim() && env.WHATSAPP_PHONE_NUMBER_ID.trim()
      ? WHATSAPP_PROVIDER_MODES.META_CLOUD
      : WHATSAPP_PROVIDER_MODES.SANDBOX;

  return NextResponse.json({ logs, providerMode });
}
