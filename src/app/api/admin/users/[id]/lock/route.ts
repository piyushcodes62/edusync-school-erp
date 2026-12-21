import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, ROLES } from "@/lib/constants";
import { assertSameOrigin } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { idParamSchema } from "@/lib/validators";

const lockUserSchema = z
  .object({
    locked: z.boolean(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-lock:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  const rawParams = await context.params;
  const parsedId = idParamSchema.safeParse(rawParams.id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
  }
  const targetUserId = parsedId.data;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = lockUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid lock payload" },
      { status: 400 }
    );
  }

  if (targetUserId === auth.user.id && parsed.data.locked) {
    return NextResponse.json(
      { error: "You cannot lock your own administrator account" },
      { status: 400 }
    );
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, email: true, role: true },
  });

  if (!targetUser) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const lockedUntil = parsed.data.locked
    ? new Date(Date.now() + 24 * 60 * 60 * 1000)
    : null;

  const updatedUser = await prisma.user.update({
    where: { id: targetUserId },
    data: {
      lockedUntil,
      failedLoginAttempts: 0,
    },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      isActive: true,
      lockedUntil: true,
      failedLoginAttempts: true,
    },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorRole: auth.user.role,
    action: AUDIT_ACTIONS.USER_LOCK_UPDATED,
    targetEntity: "User",
    targetId: targetUserId,
    details: {
      targetEmail: targetUser.email,
      locked: parsed.data.locked,
      lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
    },
    req,
  });

  return NextResponse.json({ user: updatedUser });
}
