import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ADMISSION_STATUSES, ROLES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

const VALID_ADMISSION_STATUSES = new Set<string>(
  Object.values(ADMISSION_STATUSES)
);

export async function GET(req: Request) {
  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status")?.trim();

  if (statusParam && !VALID_ADMISSION_STATUSES.has(statusParam)) {
    return NextResponse.json(
      { error: "Invalid admission status filter" },
      { status: 400 }
    );
  }

  const applications = await prisma.admissionApplication.findMany({
    take: 200,
    where: statusParam ? { status: statusParam } : undefined,
    orderBy: { createdAt: "desc" },
    include: {
      schoolClass: {
        select: {
          id: true,
          name: true,
          section: true,
          displayName: true,
          academicYear: true,
          admissionFeeInr: true,
        },
      },
      transactions: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          targetType: true,
          amountInr: true,
          method: true,
          status: true,
          utrNumber: true,
          proofFileId: true,
          gatewayPaymentId: true,
          verifiedByUserId: true,
          verifiedAt: true,
          rejectionReason: true,
          createdAt: true,
        },
      },
    },
  });

  return NextResponse.json({ applications });
}
