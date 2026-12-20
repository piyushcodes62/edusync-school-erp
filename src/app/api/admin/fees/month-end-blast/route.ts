import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { rateLimitResponse, whatsappBlastLimiter } from "@/lib/rate-limit";
import { runMonthEndFeeDispatch } from "@/lib/scheduler";
import { billingMonthSchema } from "@/lib/validators";

const blastSchema = z
  .object({
    billingMonth: billingMonthSchema.optional(),
  })
  .strict();

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rl = await whatsappBlastLimiter.check(`admin-blast:${auth.user.id}`);
  if (!rl.allowed) {
    return rateLimitResponse(rl);
  }

  let body: unknown = {};
  const rawText = await req.text();
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  const parsed = blastSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
      { status: 400 }
    );
  }

  const result = await runMonthEndFeeDispatch({
    billingMonth: parsed.data.billingMonth,
    force: true,
    actorUserId: auth.user.id,
    req,
  });

  return NextResponse.json({
    ...result,
    result,
  });
}
