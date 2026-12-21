import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { convexInternal, convexQuery } from "@/lib/convex-server";

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const actionFilter = url.searchParams.get("action")?.trim() || undefined;
  const rawLimit = Number(url.searchParams.get("limit") ?? "100");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(1, Math.floor(rawLimit)), 200)
    : 100;

  const result = await convexQuery(
    convexInternal.dataCore.listAuditLogsAndUsers,
    {
      action: actionFilter,
      limit,
    }
  );

  return NextResponse.json(result);
}
