import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const action = url.searchParams.get("action")?.trim();
  const targetEntity = url.searchParams.get("targetEntity")?.trim();
  const limitRaw = url.searchParams.get("limit");

  let limit = 100;
  if (limitRaw !== null) {
    const parsedLimit = Number(limitRaw);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 500) {
      return NextResponse.json(
        { error: "limit must be an integer between 1 and 500" },
        { status: 400 }
      );
    }
    limit = parsedLimit;
  }

  const [logs, users] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        ...(action ? { action } : {}),
        ...(targetEntity ? { targetEntity } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.user.findMany({
      take: 250,
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        lockedUntil: true,
        failedLoginAttempts: true,
        lastLoginAt: true,
        createdAt: true,
      },
    }),
  ]);

  return NextResponse.json({ logs, users });
}
