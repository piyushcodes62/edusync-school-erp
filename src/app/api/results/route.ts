import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/csrf";
import {
  PRIVATE_NO_STORE_HEADERS,
  UNIFORM_RESULTS_NOT_FOUND,
  methodNotAllowedResultsResponse,
  publicResultLookupSchema,
  verifyAndLoadPublicResults,
} from "@/lib/public-results";
import {
  getClientIp,
  rateLimitResponse,
  resultsLimiter,
} from "@/lib/rate-limit";

export async function GET() {
  return methodNotAllowedResultsResponse();
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const limit = await resultsLimiter.check(getClientIp(req));
  if (!limit.allowed) {
    return rateLimitResponse(limit);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const parsed = publicResultLookupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid result verification input",
      },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  const data = await verifyAndLoadPublicResults(parsed.data);
  if (!data) {
    return NextResponse.json(
      { error: UNIFORM_RESULTS_NOT_FOUND },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      schoolName: data.schoolName,
      requireDobForResults: true,
      student: data.student,
      terms: data.terms,
      selectedTermRef: data.selectedTermRef,
      marks: data.marks,
      summary: data.summary,
    },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
  );
}
