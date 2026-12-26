import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  ENROLLMENT_SOURCES,
  ROLES,
  STUDENT_STATUSES,
  isStudentActive,
} from "./constants";
import {
  allocateSchoolIdSequence,
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";

function formatLifecycleStudent(
  s: {
    _id: string;
    schoolId: string;
    name: string;
    dob: string;
    gender: string;
    classId: string;
    parentUserId: string;
    parentName: string;
    parentWhatsapp: string;
    parentEmail: string;
    address: string;
    rollNumber?: string;
    bloodGroup?: string;
    photoFileId?: string;
    status?: string;
    enrollmentSource?: string;
    portalAccessEnabled?: boolean;
    withdrawnAt?: number;
    withdrawalReason?: string;
    admittedAt: number;
    createdAt: number;
    updatedAt: number;
  },
  cls: {
    _id: string;
    name: string;
    section: string;
    displayName: string;
    academicYear: string;
  } | null
) {
  return {
    id: s._id,
    schoolId: s.schoolId,
    name: s.name,
    dob: s.dob,
    gender: s.gender,
    classId: s.classId,
    parentUserId: s.parentUserId,
    parentName: s.parentName,
    parentWhatsapp: s.parentWhatsapp,
    parentEmail: s.parentEmail,
    address: s.address,
    rollNumber: s.rollNumber ?? null,
    bloodGroup: s.bloodGroup ?? null,
    photoFileId: s.photoFileId ?? null,
    status: s.status ?? STUDENT_STATUSES.ACTIVE,
    enrollmentSource: s.enrollmentSource ?? ENROLLMENT_SOURCES.ADMISSION,
    portalAccessEnabled: s.portalAccessEnabled ?? true,
    withdrawnAt: isoOrNull(s.withdrawnAt),
    withdrawalReason: s.withdrawalReason ?? null,
    admittedAt: isoString(s.admittedAt),
    createdAt: isoString(s.createdAt),
    updatedAt: isoString(s.updatedAt),
    idCardUrl: `/api/admin/students/${s._id}/id-card`,
    schoolClass: cls
      ? {
          id: cls._id,
          name: cls.name,
          section: cls.section,
          displayName: cls.displayName,
          academicYear: cls.academicYear,
        }
      : {
          id: s.classId,
          name: "",
          section: "",
          displayName: "",
          academicYear: "",
        },
  };
}

export const enrollLegacyStudentTx = internalMutation({
  args: {
    actorUserId: v.string(),
    studentName: v.string(),
    dob: v.string(),
    gender: v.string(),
    classId: v.string(),
    rollNumber: v.optional(v.string()),
    existingSchoolId: v.optional(v.string()),
    bloodGroup: v.optional(v.string()),
    address: v.optional(v.string()),
    photoFileId: v.optional(v.string()),
    parentName: v.string(),
    parentWhatsapp: v.string(),
    parentEmail: v.string(),
    enablePortalAccess: v.boolean(),
    newParentPasswordHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [actor, schoolClass, settings] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      getSchoolSettingsDoc(ctx),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    if (!schoolClass) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Selected class not found" });
    }

    const normalizedEmail = args.parentEmail.trim().toLowerCase();
    const schoolCode = settings?.schoolCode ?? "SCH";
    const now = Date.now();
    const year = Number(new Date(now).toISOString().slice(0, 4));

    let schoolId: string;
    if (args.existingSchoolId?.trim()) {
      schoolId = args.existingSchoolId.trim().toUpperCase();
      const dup = await ctx.db
        .query("students")
        .withIndex("by_school_id", (q) => q.eq("schoolId", schoolId))
        .unique();
      if (dup) {
        throw new ConvexError({
          code: "CONFLICT",
          message: `School ID ${schoolId} is already assigned to another student`,
        });
      }
    } else {
      schoolId = await allocateSchoolIdSequence(ctx, schoolCode, year);
    }

    let photoDoc = null;
    if (args.photoFileId) {
      photoDoc = await resolveDoc(ctx, "uploadedFiles", args.photoFileId);
      if (!photoDoc || !photoDoc.mimeType.startsWith("image/")) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Invalid photoFileId: must be an uploaded image",
        });
      }
    }

    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizedEmail))
      .unique();

    let parentUserId;
    let createdNewParent = false;
    let linkedExistingSibling = false;

    if (existingUser) {
      if (existingUser.role !== ROLES.PARENT_STUDENT) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Parent email cannot collide with an existing staff (Admin/Teacher) account",
        });
      }
      parentUserId = existingUser._id;
      linkedExistingSibling = true;
      if (args.enablePortalAccess && !existingUser.isActive) {
        await ctx.db.patch(existingUser._id, {
          isActive: true,
          updatedAt: now,
        });
      }
    } else {
      if (!args.newParentPasswordHash || !args.newParentPasswordHash.startsWith("$2")) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "Password hash is required to provision a new parent account",
        });
      }
      parentUserId = await ctx.db.insert("users", {
        email: normalizedEmail,
        name: args.parentName.trim(),
        phone: args.parentWhatsapp.trim(),
        passwordHash: args.newParentPasswordHash,
        role: ROLES.PARENT_STUDENT,
        isActive: args.enablePortalAccess,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        createdAt: now,
        updatedAt: now,
      });
      createdNewParent = true;
    }

    const studentId = await ctx.db.insert("students", {
      schoolId,
      name: args.studentName.trim(),
      dob: args.dob.trim(),
      gender: args.gender.trim(),
      classId: schoolClass._id,
      parentUserId,
      parentName: args.parentName.trim(),
      parentWhatsapp: args.parentWhatsapp.trim(),
      parentEmail: normalizedEmail,
      address: args.address?.trim() ?? "",
      rollNumber: args.rollNumber?.trim() || undefined,
      bloodGroup: args.bloodGroup?.trim() || undefined,
      photoFileId: photoDoc?._id,
      status: STUDENT_STATUSES.ACTIVE,
      enrollmentSource: ENROLLMENT_SOURCES.LEGACY_DIRECT,
      portalAccessEnabled: args.enablePortalAccess,
      admittedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    if (photoDoc) {
      await ctx.db.patch(photoDoc._id, { ownerStudentId: studentId });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: actor._id,
      actorRole: actor.role,
      action: "STUDENT_LEGACY_ENROLLED",
      targetEntity: "Student",
      targetId: studentId,
      detailsJson: JSON.stringify({
        schoolId,
        classDisplayName: schoolClass.displayName,
        portalAccessEnabled: args.enablePortalAccess,
        linkedExistingSibling,
        createdNewParent,
      }),
      createdAt: now,
    });

    const createdDoc = await ctx.db.get(studentId);
    return {
      student: formatLifecycleStudent(createdDoc!, schoolClass),
      createdNewParent,
      linkedExistingSibling,
    };
  },
});

export const previewBulkStudentImport = internalQuery({
  args: {
    rows: v.array(
      v.object({
        rowNumber: v.number(),
        studentName: v.string(),
        dob: v.string(),
        gender: v.string(),
        classNameOrId: v.string(),
        rollNumber: v.optional(v.string()),
        existingSchoolId: v.optional(v.string()),
        bloodGroup: v.optional(v.string()),
        address: v.optional(v.string()),
        parentName: v.string(),
        parentWhatsapp: v.string(),
        parentEmail: v.string(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const [allClasses, allStudents, allUsers] = await Promise.all([
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("students").take(5000),
      ctx.db.query("users").take(5000),
    ]);

    const classById = new Map<string, (typeof allClasses)[number]>();
    const classByLabel = new Map<string, (typeof allClasses)[number]>();
    for (const c of allClasses) {
      classById.set(c._id, c);
      if (c.legacyId) classById.set(c.legacyId, c);
      classByLabel.set(c.displayName.trim().toLowerCase(), c);
      classByLabel.set(`${c.name}-${c.section}`.trim().toLowerCase(), c);
      classByLabel.set(`${c.name} ${c.section}`.trim().toLowerCase(), c);
    }

    const existingSchoolIds = new Set(allStudents.map((s) => s.schoolId.toUpperCase()));
    const userByEmail = new Map(allUsers.map((u) => [u.email.toLowerCase(), u]));
    const batchSchoolIds = new Set<string>();

    const results = args.rows.map((row) => {
      const errors: string[] = [];
      const classKey = row.classNameOrId.trim();
      const matchedClass =
        classById.get(classKey) ?? classByLabel.get(classKey.toLowerCase()) ?? null;
      if (!matchedClass) {
        errors.push(`Class "${classKey}" not found`);
      }

      const emailLower = row.parentEmail.trim().toLowerCase();
      const existingUser = userByEmail.get(emailLower);
      if (existingUser && existingUser.role !== ROLES.PARENT_STUDENT) {
        errors.push("Parent email collides with an existing staff account");
      }

      const sid = row.existingSchoolId?.trim().toUpperCase() || undefined;
      if (sid) {
        if (existingSchoolIds.has(sid)) {
          errors.push(`School ID ${sid} already exists in database`);
        } else if (batchSchoolIds.has(sid)) {
          errors.push(`Duplicate School ID ${sid} inside this CSV batch`);
        }
        batchSchoolIds.add(sid);
      }

      return {
        rowNumber: row.rowNumber,
        status: errors.length === 0 ? ("valid" as const) : ("error" as const),
        errors,
        normalizedData: {
          ...row,
          parentEmail: emailLower,
          existingSchoolId: sid,
          resolvedClassId: matchedClass?._id ?? null,
          resolvedClassDisplayName: matchedClass?.displayName ?? null,
          linksExistingParent: Boolean(existingUser && existingUser.role === ROLES.PARENT_STUDENT),
        },
      };
    });

    const validCount = results.filter((r) => r.status === "valid").length;
    return {
      totalRows: results.length,
      validCount,
      errorCount: results.length - validCount,
      rows: results,
    };
  },
});

export const commitBulkStudentImportTx = internalMutation({
  args: {
    actorUserId: v.string(),
    enablePortalAccess: v.boolean(),
    items: v.array(
      v.object({
        rowNumber: v.number(),
        studentName: v.string(),
        dob: v.string(),
        gender: v.string(),
        classId: v.string(),
        rollNumber: v.optional(v.string()),
        existingSchoolId: v.optional(v.string()),
        bloodGroup: v.optional(v.string()),
        address: v.optional(v.string()),
        parentName: v.string(),
        parentWhatsapp: v.string(),
        parentEmail: v.string(),
        newParentPasswordHash: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const [actor, settings] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      getSchoolSettingsDoc(ctx),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }

    const schoolCode = settings?.schoolCode ?? "SCH";
    const now = Date.now();
    const year = Number(new Date(now).toISOString().slice(0, 4));
    const batchParentMap = new Map<string, string>();
    const imported: Array<{
      rowNumber: number;
      studentId: string;
      studentName: string;
      schoolId: string;
      parentEmail: string;
      createdNewParent: boolean;
    }> = [];
    const errors: Array<{ rowNumber: number; error: string }> = [];

    for (const item of args.items) {
      const cls = await resolveDoc(ctx, "schoolClasses", item.classId);
      if (!cls) {
        errors.push({ rowNumber: item.rowNumber, error: "Class not found" });
        continue;
      }

      let schoolId: string;
      if (item.existingSchoolId?.trim()) {
        schoolId = item.existingSchoolId.trim().toUpperCase();
        const dup = await ctx.db
          .query("students")
          .withIndex("by_school_id", (q) => q.eq("schoolId", schoolId))
          .unique();
        if (dup) {
          errors.push({
            rowNumber: item.rowNumber,
            error: `School ID ${schoolId} already exists`,
          });
          continue;
        }
      } else {
        schoolId = await allocateSchoolIdSequence(ctx, schoolCode, year);
      }

      const emailLower = item.parentEmail.trim().toLowerCase();
      let parentUserIdStr = batchParentMap.get(emailLower);
      let createdNewParent = false;

      if (!parentUserIdStr) {
        const existingUser = await ctx.db
          .query("users")
          .withIndex("by_email", (q) => q.eq("email", emailLower))
          .unique();

        if (existingUser) {
          if (existingUser.role !== ROLES.PARENT_STUDENT) {
            errors.push({
              rowNumber: item.rowNumber,
              error: "Parent email collides with a staff account",
            });
            continue;
          }
          parentUserIdStr = existingUser._id;
          if (args.enablePortalAccess && !existingUser.isActive) {
            await ctx.db.patch(existingUser._id, {
              isActive: true,
              updatedAt: now,
            });
          }
        } else {
          if (!item.newParentPasswordHash?.startsWith("$2")) {
            errors.push({
              rowNumber: item.rowNumber,
              error: "Missing parent account password hash",
            });
            continue;
          }
          const createdParentId = await ctx.db.insert("users", {
            email: emailLower,
            name: item.parentName.trim(),
            phone: item.parentWhatsapp.trim(),
            passwordHash: item.newParentPasswordHash,
            role: ROLES.PARENT_STUDENT,
            isActive: args.enablePortalAccess,
            mustChangePassword: true,
            failedLoginAttempts: 0,
            createdAt: now,
            updatedAt: now,
          });
          parentUserIdStr = createdParentId;
          createdNewParent = true;
        }
        batchParentMap.set(emailLower, parentUserIdStr);
      }

      const resolvedParent = await resolveDoc(ctx, "users", parentUserIdStr);
      if (!resolvedParent) {
        errors.push({ rowNumber: item.rowNumber, error: "Failed to link parent user" });
        continue;
      }

      const studentId = await ctx.db.insert("students", {
        schoolId,
        name: item.studentName.trim(),
        dob: item.dob.trim(),
        gender: item.gender.trim(),
        classId: cls._id,
        parentUserId: resolvedParent._id,
        parentName: item.parentName.trim(),
        parentWhatsapp: item.parentWhatsapp.trim(),
        parentEmail: emailLower,
        address: item.address?.trim() ?? "",
        rollNumber: item.rollNumber?.trim() || undefined,
        bloodGroup: item.bloodGroup?.trim() || undefined,
        status: STUDENT_STATUSES.ACTIVE,
        enrollmentSource: ENROLLMENT_SOURCES.CSV_IMPORT,
        portalAccessEnabled: args.enablePortalAccess,
        admittedAt: now,
        createdAt: now,
        updatedAt: now,
      });

      imported.push({
        rowNumber: item.rowNumber,
        studentId,
        studentName: item.studentName.trim(),
        schoolId,
        parentEmail: emailLower,
        createdNewParent,
      });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: actor._id,
      actorRole: actor.role,
      action: "STUDENT_BULK_IMPORTED",
      targetEntity: "Student",
      detailsJson: JSON.stringify({
        importedCount: imported.length,
        skippedCount: errors.length,
        portalAccessEnabled: args.enablePortalAccess,
      }),
      createdAt: now,
    });

    return { imported, errors };
  },
});

export const getAdminStudentProfile = internalQuery({
  args: { studentId: v.string() },
  handler: async (ctx, args) => {
    const student = await resolveDoc(ctx, "students", args.studentId);
    if (!student) return null;

    const [cls, parent, siblings] = await Promise.all([
      ctx.db.get(student.classId),
      ctx.db.get(student.parentUserId),
      ctx.db
        .query("students")
        .withIndex("by_parent", (q) => q.eq("parentUserId", student.parentUserId))
        .take(25),
    ]);

    const otherActiveSiblings = siblings.filter(
      (s) => s._id !== student._id && isStudentActive(s)
    );

    return {
      student: formatLifecycleStudent(student, cls),
      parent: parent
        ? {
            id: parent._id,
            name: parent.name,
            email: parent.email,
            phone: parent.phone ?? null,
            isActive: parent.isActive,
            mustChangePassword: parent.mustChangePassword,
            lockedUntil: isoOrNull(parent.lockedUntil),
          }
        : null,
      siblingCount: Math.max(0, siblings.length - 1),
      otherActiveSiblingCount: otherActiveSiblings.length,
    };
  },
});

export const updateAdminStudentTx = internalMutation({
  args: {
    actorUserId: v.string(),
    studentId: v.string(),
    name: v.optional(v.string()),
    dob: v.optional(v.string()),
    gender: v.optional(v.string()),
    classId: v.optional(v.string()),
    rollNumber: v.optional(v.union(v.string(), v.null())),
    bloodGroup: v.optional(v.union(v.string(), v.null())),
    address: v.optional(v.string()),
    photoFileId: v.optional(v.union(v.string(), v.null())),
    parentName: v.optional(v.string()),
    parentWhatsapp: v.optional(v.string()),
    parentEmail: v.optional(v.string()),
    portalAccessEnabled: v.optional(v.boolean()),
    issueTempPasswordHash: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [actor, student] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "students", args.studentId),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    if (!student) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Student not found" });
    }

    const parent = await ctx.db.get(student.parentUserId);
    const now = Date.now();
    const changedFields: string[] = [];
    const studentPatch: Record<string, unknown> = { updatedAt: now };
    let targetClass = await ctx.db.get(student.classId);

    if (args.name !== undefined && args.name.trim() !== student.name) {
      studentPatch.name = args.name.trim();
      changedFields.push("name");
    }
    if (args.dob !== undefined && args.dob.trim() !== student.dob) {
      studentPatch.dob = args.dob.trim();
      changedFields.push("dob");
    }
    if (args.gender !== undefined && args.gender.trim() !== student.gender) {
      studentPatch.gender = args.gender.trim();
      changedFields.push("gender");
    }
    if (args.rollNumber !== undefined) {
      studentPatch.rollNumber = args.rollNumber?.trim() || undefined;
      changedFields.push("rollNumber");
    }
    if (args.bloodGroup !== undefined) {
      studentPatch.bloodGroup = args.bloodGroup?.trim() || undefined;
      changedFields.push("bloodGroup");
    }
    if (args.address !== undefined && args.address.trim() !== student.address) {
      studentPatch.address = args.address.trim();
      changedFields.push("address");
    }

    // Class transfer: updates classId only — preserves all historical attendance, marks, invoices
    if (args.classId !== undefined) {
      const nextClass = await resolveDoc(ctx, "schoolClasses", args.classId);
      if (!nextClass) {
        throw new ConvexError({ code: "NOT_FOUND", message: "Target class not found" });
      }
      if (nextClass._id !== student.classId) {
        studentPatch.classId = nextClass._id;
        targetClass = nextClass;
        changedFields.push("classId");
      }
    }

    let deletedOldPhotoKey: string | null = null;
    if (args.photoFileId !== undefined) {
      if (args.photoFileId === null) {
        if (student.photoFileId) {
          const oldFile = await ctx.db.get(student.photoFileId);
          if (oldFile) {
            deletedOldPhotoKey = oldFile.storageKey;
            await ctx.db.delete(oldFile._id);
          }
          studentPatch.photoFileId = undefined;
          changedFields.push("photoFileId");
        }
      } else {
        const newPhoto = await resolveDoc(ctx, "uploadedFiles", args.photoFileId);
        if (!newPhoto || !newPhoto.mimeType.startsWith("image/")) {
          throw new ConvexError({
            code: "BAD_REQUEST",
            message: "Invalid photoFileId: must be an uploaded image",
          });
        }
        if (student.photoFileId && student.photoFileId !== newPhoto._id) {
          const oldFile = await ctx.db.get(student.photoFileId);
          if (oldFile) {
            deletedOldPhotoKey = oldFile.storageKey;
            await ctx.db.delete(oldFile._id);
          }
        }
        await ctx.db.patch(newPhoto._id, { ownerStudentId: student._id });
        studentPatch.photoFileId = newPhoto._id;
        changedFields.push("photoFileId");
      }
    }

    let parentSessionsRevoked = false;
    let parentUserIdToRevoke: string | null = null;
    const parentPatch: Record<string, unknown> = { updatedAt: now };
    let shouldPatchParent = false;

    if (args.parentName !== undefined && args.parentName.trim() !== student.parentName) {
      studentPatch.parentName = args.parentName.trim();
      parentPatch.name = args.parentName.trim();
      shouldPatchParent = true;
      changedFields.push("parentName");
    }
    if (
      args.parentWhatsapp !== undefined &&
      args.parentWhatsapp.trim() !== student.parentWhatsapp
    ) {
      studentPatch.parentWhatsapp = args.parentWhatsapp.trim();
      parentPatch.phone = args.parentWhatsapp.trim();
      shouldPatchParent = true;
      changedFields.push("parentWhatsapp");
    }
    if (args.parentEmail !== undefined) {
      const nextEmail = args.parentEmail.trim().toLowerCase();
      if (nextEmail !== student.parentEmail.toLowerCase()) {
        const collision = await ctx.db
          .query("users")
          .withIndex("by_email", (q) => q.eq("email", nextEmail))
          .unique();
        if (collision && (!parent || collision._id !== parent._id)) {
          throw new ConvexError({
            code: "CONFLICT",
            message: "Email address is already in use by another account",
          });
        }
        studentPatch.parentEmail = nextEmail;
        if (parent) {
          parentPatch.email = nextEmail;
          parentPatch.sessionValidAfterMs = now;
          shouldPatchParent = true;
          parentSessionsRevoked = true;
          parentUserIdToRevoke = parent._id;
        }
        changedFields.push("parentEmail");
      }
    }

    if (args.portalAccessEnabled !== undefined) {
      studentPatch.portalAccessEnabled = args.portalAccessEnabled;
      changedFields.push("portalAccessEnabled");
      if (parent) {
        if (args.portalAccessEnabled) {
          parentPatch.isActive = true;
          shouldPatchParent = true;
          if (args.issueTempPasswordHash?.startsWith("$2")) {
            parentPatch.passwordHash = args.issueTempPasswordHash;
            parentPatch.mustChangePassword = true;
            parentPatch.failedLoginAttempts = 0;
            parentPatch.lockedUntil = undefined;
            parentPatch.sessionValidAfterMs = now;
            parentSessionsRevoked = true;
            parentUserIdToRevoke = parent._id;
          }
        } else {
          // Only deactivate parent login if no other ACTIVE siblings exist
          const siblings = await ctx.db
            .query("students")
            .withIndex("by_parent", (q) => q.eq("parentUserId", parent._id))
            .take(25);
          const otherActive = siblings.filter(
            (s) => s._id !== student._id && isStudentActive(s) && s.portalAccessEnabled !== false
          );
          if (otherActive.length === 0) {
            parentPatch.isActive = false;
            parentPatch.sessionValidAfterMs = now;
            shouldPatchParent = true;
            parentSessionsRevoked = true;
            parentUserIdToRevoke = parent._id;
          }
        }
      }
    }

    await ctx.db.patch(student._id, studentPatch);
    if (parent && shouldPatchParent) {
      await ctx.db.patch(parent._id, parentPatch);
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: actor._id,
      actorRole: actor.role,
      action: "STUDENT_UPDATED",
      targetEntity: "Student",
      targetId: student._id,
      detailsJson: JSON.stringify({
        schoolId: student.schoolId,
        changedFields,
        parentSessionsRevoked,
      }),
      createdAt: now,
    });

    const updated = await ctx.db.get(student._id);
    return {
      student: formatLifecycleStudent(updated!, targetClass),
      deletedOldPhotoKey,
      parentSessionsRevoked,
      parentUserIdToRevoke,
    };
  },
});

export const changeStudentStatusTx = internalMutation({
  args: {
    actorUserId: v.string(),
    studentId: v.string(),
    status: v.union(v.literal("ACTIVE"), v.literal("WITHDRAWN"), v.literal("ALUMNI")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [actor, student] = await Promise.all([
      resolveDoc(ctx, "users", args.actorUserId),
      resolveDoc(ctx, "students", args.studentId),
    ]);
    if (!actor || actor.role !== ROLES.ADMIN) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    if (!student) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Student not found" });
    }

    const oldStatus = student.status ?? STUDENT_STATUSES.ACTIVE;
    const now = Date.now();
    const [parent, cls, siblings] = await Promise.all([
      ctx.db.get(student.parentUserId),
      ctx.db.get(student.classId),
      ctx.db
        .query("students")
        .withIndex("by_parent", (q) => q.eq("parentUserId", student.parentUserId))
        .take(25),
    ]);

    const otherActiveSiblings = siblings.filter(
      (s) => s._id !== student._id && isStudentActive(s)
    );

    let parentAccountAction:
      | "DEACTIVATED_AND_REVOKED"
      | "KEPT_ACTIVE_FOR_SIBLINGS"
      | "REACTIVATED"
      | "NO_CHANGE" = "NO_CHANGE";
    let parentUserIdToRevoke: string | null = null;

    if (args.status === STUDENT_STATUSES.WITHDRAWN || args.status === STUDENT_STATUSES.ALUMNI) {
      await ctx.db.patch(student._id, {
        status: args.status,
        withdrawnAt: now,
        withdrawalReason: args.reason?.trim() || undefined,
        withdrawnByUserId: actor._id,
        portalAccessEnabled: false,
        updatedAt: now,
      });

      if (otherActiveSiblings.length === 0) {
        if (parent) {
          await ctx.db.patch(parent._id, {
            isActive: false,
            sessionValidAfterMs: now,
            updatedAt: now,
          });
          parentUserIdToRevoke = parent._id;
        }
        parentAccountAction = "DEACTIVATED_AND_REVOKED";
      } else {
        parentAccountAction = "KEPT_ACTIVE_FOR_SIBLINGS";
      }
    } else {
      await ctx.db.patch(student._id, {
        status: STUDENT_STATUSES.ACTIVE,
        withdrawnAt: undefined,
        withdrawalReason: undefined,
        withdrawnByUserId: undefined,
        portalAccessEnabled: true,
        updatedAt: now,
      });

      const isSecurityLocked = Boolean(
        parent?.lockedUntil && parent.lockedUntil > now
      );
      if (parent && !parent.isActive && !isSecurityLocked) {
        await ctx.db.patch(parent._id, {
          isActive: true,
          updatedAt: now,
        });
        parentAccountAction = "REACTIVATED";
      }
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: actor._id,
      actorRole: actor.role,
      action: "STUDENT_STATUS_CHANGED",
      targetEntity: "Student",
      targetId: student._id,
      detailsJson: JSON.stringify({
        schoolId: student.schoolId,
        oldStatus,
        newStatus: args.status,
        reason: args.reason?.trim() || null,
        parentAccountAction,
        activeSiblingCount: otherActiveSiblings.length,
      }),
      createdAt: now,
    });

    const updated = await ctx.db.get(student._id);
    return {
      student: formatLifecycleStudent(updated!, cls),
      parentAccountAction,
      activeSiblingCount: otherActiveSiblings.length,
      parentUserIdToRevoke,
    };
  },
});
