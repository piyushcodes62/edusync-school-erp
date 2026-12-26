import { NextResponse } from "next/server";
import { z } from "zod";
import { generateTempPassword, hashPassword, requireAuth } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import {
  convexInternal,
  convexMutation,
  convexQuery,
  mapConvexError,
} from "@/lib/convex-server";
import { assertSameOrigin } from "@/lib/csrf";
import { normalizePhoneToE164, parseCsvText } from "@/lib/csv";
import { adminMutationLimiter, rateLimitResponse } from "@/lib/rate-limit";
import { emailSchema, isoDateSchema } from "@/lib/validators";

const MAX_IMPORT_ROWS = 500;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

const importRequestSchema = z
  .object({
    csvText: z.string().min(1, "CSV content is required").max(MAX_IMPORT_BYTES),
    mode: z.enum(["preview", "commit"]),
    enablePortalAccess: z.boolean().optional().default(false),
  })
  .strict();

function extractCol(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const val = row[k];
    if (val !== undefined && val.trim().length > 0) return val.trim();
  }
  return "";
}

export async function POST(req: Request) {
  const csrfError = assertSameOrigin(req);
  if (csrfError) return csrfError;

  const auth = await requireAuth(req, [ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const limit = await adminMutationLimiter.check(`admin-stu-import:${auth.user.id}`);
  if (!limit.allowed) return rateLimitResponse(limit);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = importRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid CSV import request" },
      { status: 400 }
    );
  }

  const rawRows = parseCsvText(parsed.data.csvText);
  if (rawRows.length === 0) {
    return NextResponse.json(
      { error: "CSV must include a header row and at least one student row" },
      { status: 400 }
    );
  }
  if (rawRows.length > MAX_IMPORT_ROWS) {
    return NextResponse.json(
      { error: `CSV exceeds maximum of ${MAX_IMPORT_ROWS} rows per batch` },
      { status: 400 }
    );
  }

  const preValidated: Array<{
    rowNumber: number;
    studentName: string;
    dob: string;
    gender: string;
    classNameOrId: string;
    rollNumber?: string;
    existingSchoolId?: string;
    bloodGroup?: string;
    address?: string;
    parentName: string;
    parentWhatsapp: string;
    parentEmail: string;
    localErrors: string[];
  }> = [];

  for (let idx = 0; idx < rawRows.length; idx++) {
    const r = rawRows[idx]!;
    const rowNumber = idx + 2; // 1-indexed header + row
    const localErrors: string[] = [];

    const studentName = extractCol(r, ["studentname", "student_name", "name", "fullname"]);
    const dob = extractCol(r, ["dob", "dateofbirth", "date_of_birth"]);
    const genderRaw = extractCol(r, ["gender", "sex"]).toUpperCase();
    const classNameOrId = extractCol(r, ["class", "classname", "class_name", "classid", "class_id"]);
    const rollNumber = extractCol(r, ["rollnumber", "roll_number", "roll"]) || undefined;
    const existingSchoolId = extractCol(r, ["schoolid", "school_id", "existingschoolid", "existing_school_id"]) || undefined;
    const bloodGroup = extractCol(r, ["bloodgroup", "blood_group"]) || undefined;
    const address = extractCol(r, ["address"]) || undefined;
    const parentName = extractCol(r, ["parentname", "parent_name", "guardianname", "guardian_name"]);
    const rawPhone = extractCol(r, ["parentphone", "parent_phone", "parentwhatsapp", "parent_whatsapp", "phone"]);
    const rawEmail = extractCol(r, ["parentemail", "parent_email", "email"]);

    if (!studentName) localErrors.push("Student name is required");
    if (!isoDateSchema.safeParse(dob).success) localErrors.push("DOB must be YYYY-MM-DD");
    const gender = ["MALE", "FEMALE", "OTHER"].includes(genderRaw) ? genderRaw : "";
    if (!gender) localErrors.push("Gender must be MALE, FEMALE, or OTHER");
    if (!classNameOrId) localErrors.push("Class name or ID is required");
    if (!parentName) localErrors.push("Parent name is required");
    const phone = normalizePhoneToE164(rawPhone);
    if (!phone) localErrors.push("Invalid parent phone number");
    const emailParsed = emailSchema.safeParse(rawEmail);
    if (!emailParsed.success) localErrors.push("Invalid parent email");
    if (existingSchoolId && !/^[A-Za-z0-9-]{3,32}$/.test(existingSchoolId)) {
      localErrors.push("Invalid existing School ID format");
    }

    preValidated.push({
      rowNumber,
      studentName,
      dob,
      gender: gender || genderRaw,
      classNameOrId,
      rollNumber,
      existingSchoolId,
      bloodGroup,
      address,
      parentName,
      parentWhatsapp: phone ?? rawPhone,
      parentEmail: emailParsed.success ? emailParsed.data : rawEmail,
      localErrors,
    });
  }

  try {
    const dbPreview = await convexQuery(
      convexInternal.dataStudentLifecycle.previewBulkStudentImport,
      {
        rows: preValidated.map((r) => ({
          rowNumber: r.rowNumber,
          studentName: r.studentName,
          dob: r.dob,
          gender: r.gender,
          classNameOrId: r.classNameOrId,
          rollNumber: r.rollNumber,
          existingSchoolId: r.existingSchoolId,
          bloodGroup: r.bloodGroup,
          address: r.address,
          parentName: r.parentName,
          parentWhatsapp: r.parentWhatsapp,
          parentEmail: r.parentEmail,
        })),
      }
    );

    const mergedRows = dbPreview.rows.map((dbRow, i) => {
      const local = preValidated[i]!;
      const combinedErrors = [...local.localErrors, ...dbRow.errors];
      return {
        rowNumber: dbRow.rowNumber,
        status: combinedErrors.length === 0 ? ("valid" as const) : ("error" as const),
        errors: combinedErrors,
        normalizedData: dbRow.normalizedData,
      };
    });

    const validRows = mergedRows.filter((r) => r.status === "valid");
    const errorCount = mergedRows.length - validRows.length;

    if (parsed.data.mode === "preview") {
      return NextResponse.json(
        {
          totalRows: mergedRows.length,
          validCount: validRows.length,
          errorCount,
          rows: mergedRows,
        },
        {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    // Commit valid rows while reusing generated credentials per parent email in this batch
    const parentTempPasswords = new Map<string, string>();
    const parentPasswordHashes = new Map<string, string>();

    const commitItems = [];
    for (const r of validRows) {
      const email = r.normalizedData.parentEmail;
      let passwordHash: string | undefined;
      if (!r.normalizedData.linksExistingParent) {
        let existingHash = parentPasswordHashes.get(email);
        if (!existingHash) {
          const tempPw = generateTempPassword(14);
          existingHash = await hashPassword(tempPw);
          parentTempPasswords.set(email, tempPw);
          parentPasswordHashes.set(email, existingHash);
        }
        passwordHash = existingHash;
      }

      commitItems.push({
        rowNumber: r.rowNumber,
        studentName: r.normalizedData.studentName,
        dob: r.normalizedData.dob,
        gender: r.normalizedData.gender,
        classId: r.normalizedData.resolvedClassId!,
        rollNumber: r.normalizedData.rollNumber,
        existingSchoolId: r.normalizedData.existingSchoolId,
        bloodGroup: r.normalizedData.bloodGroup,
        address: r.normalizedData.address,
        parentName: r.normalizedData.parentName,
        parentWhatsapp: r.normalizedData.parentWhatsapp,
        parentEmail: email,
        newParentPasswordHash: passwordHash,
      });
    }

    const commitResult = await convexMutation(
      convexInternal.dataStudentLifecycle.commitBulkStudentImportTx,
      {
        actorUserId: auth.user.id,
        enablePortalAccess: parsed.data.enablePortalAccess,
        items: commitItems,
      }
    );

    const emittedEmails = new Set<string>();
    const newlyCreatedCredentials = parsed.data.enablePortalAccess
      ? commitResult.imported
          .filter((item) => {
            if (!item.createdNewParent || emittedEmails.has(item.parentEmail)) {
              return false;
            }
            emittedEmails.add(item.parentEmail);
            return true;
          })
          .map((item) => ({
            studentName: item.studentName,
            schoolId: item.schoolId,
            parentEmail: item.parentEmail,
            tempPassword: parentTempPasswords.get(item.parentEmail) ?? "",
          }))
          .filter((c) => c.tempPassword.length > 0)
      : [];

    const skippedErrors = [
      ...mergedRows
        .filter((r) => r.status === "error")
        .map((r) => ({ rowNumber: r.rowNumber, error: r.errors.join("; ") })),
      ...commitResult.errors,
    ];

    return NextResponse.json(
      {
        importedCount: commitResult.imported.length,
        skippedCount: skippedErrors.length,
        errors: skippedErrors,
        newlyCreatedCredentials,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      }
    );
  } catch (err) {
    const mapped = mapConvexError(err);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
}
