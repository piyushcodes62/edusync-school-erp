import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  getOwnedStudentsForParent,
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";
import {
  NOTICE_AUDIENCES,
  ROLES,
  UPLOAD_PURPOSES,
  clampPageLimit,
} from "./constants";

export const getPublicContextData = internalQuery({
  args: { userId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const [settings, userDoc] = await Promise.all([
      getSchoolSettingsDoc(ctx),
      args.userId ? resolveDoc(ctx, "users", args.userId) : Promise.resolve(null),
    ]);

    return {
      settings: settings
        ? {
            schoolName: settings.schoolName,
            schoolCode: settings.schoolCode,
            upiId: settings.upiId,
            payeeName: settings.payeeName,
            requireDobForResults: settings.requireDobForResults,
            lateFeePerDay: settings.lateFeePerDay,
            monthlyDueDay: settings.monthlyDueDay,
          }
        : null,
      user:
        userDoc && userDoc.isActive
          ? {
              id: userDoc._id,
              name: userDoc.name,
              email: userDoc.email,
              role: userDoc.role,
              mustChangePassword: userDoc.mustChangePassword,
              isActive: userDoc.isActive,
            }
          : null,
    };
  },
});

export const getPublicClassesList = internalQuery({
  args: {},
  handler: async (ctx) => {
    const classes = await ctx.db.query("schoolClasses").take(200);
    classes.sort((a, b) =>
      `${a.name}-${a.section}`.localeCompare(`${b.name}-${b.section}`)
    );
    return classes.map((c) => ({
      id: c.legacyId ?? c._id,
      name: c.name,
      section: c.section,
      displayName: c.displayName,
      academicYear: c.academicYear,
      admissionFeeInr: c.admissionFeeInr,
      monthlyFeeInr: c.monthlyFeeInr,
    }));
  },
});

export const getHomePageData = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [classes, activeStudents, notices, settings] = await Promise.all([
      ctx.db.query("schoolClasses").take(100),
      ctx.db.query("students").take(2000),
      ctx.db
        .query("notices")
        .withIndex("by_audience_created", (q) => q.eq("audience", NOTICE_AUDIENCES.ALL))
        .order("desc")
        .take(4),
      getSchoolSettingsDoc(ctx),
    ]);

    classes.sort((a, b) =>
      `${a.name}-${a.section}`.localeCompare(`${b.name}-${b.section}`)
    );

    const activeCount = activeStudents.filter((s) => s.status === "ACTIVE").length;

    return {
      schoolName: settings?.schoolName ?? "Skolora Academy",
      classes: classes.map((c) => ({
        id: c._id,
        displayName: c.displayName,
        admissionFeeInr: c.admissionFeeInr,
        monthlyFeeInr: c.monthlyFeeInr,
        academicYear: c.academicYear,
      })),
      activeStudentCount: activeCount,
      notices: notices.map((n) => ({
        id: n._id,
        title: n.title,
        content: n.content,
        priority: n.priority,
        createdAt: isoString(n.createdAt),
      })),
    };
  },
});

export const getAdminPageData = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await getSchoolSettingsDoc(ctx);
    return {
      settings: settings
        ? {
            id: "default",
            schoolName: settings.schoolName,
            schoolCode: settings.schoolCode,
            upiId: settings.upiId,
            payeeName: settings.payeeName,
            requireDobForResults: settings.requireDobForResults,
            lateFeePerDay: settings.lateFeePerDay,
            monthlyDueDay: settings.monthlyDueDay,
          }
        : null,
    };
  },
});

export const getPortalLayoutData = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const userDoc = await resolveDoc(ctx, "users", args.userId);
    if (!userDoc || !userDoc.isActive) return null;

    const students = await getOwnedStudentsForParent(ctx, userDoc._id);
    const enriched = await Promise.all(
      students.map(async (s) => {
        const cls = await ctx.db.get(s.classId);
        return {
          id: s._id,
          schoolId: s.schoolId,
          name: s.name,
          status: s.status,
          className: cls?.displayName ?? "",
        };
      })
    );
    return {
      user: {
        id: userDoc._id,
        name: userDoc.name,
        email: userDoc.email,
        mustChangePassword: userDoc.mustChangePassword,
      },
      students: enriched,
    };
  },
});

export const loadPrimaryStudentForUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) return null;
    const owned = await getOwnedStudentsForParent(ctx, user._id);
    if (owned.length === 0) return null;
    const primary = owned.find((s) => s.status === "ACTIVE") ?? owned[0]!;
    const cls = await ctx.db.get(primary.classId);
    return {
      id: primary._id,
      schoolId: primary.schoolId,
      name: primary.name,
      dob: primary.dob,
      gender: primary.gender,
      classId: primary.classId,
      status: primary.status,
      schoolClass: cls
        ? {
            id: cls._id,
            name: cls.name,
            section: cls.section,
            displayName: cls.displayName,
            academicYear: cls.academicYear,
          }
        : null,
    };
  },
});

export const recordRevokedToken = internalMutation({
  args: {
    jti: v.string(),
    userId: v.string(),
    expiresAtMs: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("revokedTokens")
      .withIndex("by_jti", (q) => q.eq("jti", args.jti))
      .unique();
    if (existing) return { ok: true, alreadyExists: true };

    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) return { ok: false, alreadyExists: false };

    await ctx.db.insert("revokedTokens", {
      jti: args.jti,
      userId: user._id,
      expiresAtMs: args.expiresAtMs,
      createdAt: Date.now(),
    });
    return { ok: true, alreadyExists: false };
  },
});

export const bumpUserSessionValidAfter = internalMutation({
  args: {
    userId: v.string(),
    validAfterMs: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) return { ok: false };
    const nextMs = Math.max(user.sessionValidAfterMs ?? 0, args.validAfterMs);
    await ctx.db.patch(user._id, {
      sessionValidAfterMs: nextMs,
      updatedAt: Date.now(),
    });
    return { ok: true, sessionValidAfterMs: nextMs };
  },
});

export const pruneExpiredRevokedTokens = internalMutation({
  args: { batchSize: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const limit = Math.min(Math.max(args.batchSize ?? 200, 1), 500);
    const expired = await ctx.db
      .query("revokedTokens")
      .withIndex("by_expires_at", (q) => q.lt("expiresAtMs", now))
      .take(limit);
    for (const row of expired) {
      await ctx.db.delete(row._id);
    }
    return { deleted: expired.length };
  },
});

export const findOrphanAdmissionFiles = internalQuery({
  args: { olderThanMs: v.number(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 100, 1), 200);
    const results: Array<{ id: string; storageKey: string; purpose: string }> = [];
    for (const purpose of ["ADMISSION_DOC", "ADMISSION_PHOTO"] as const) {
      const candidates = await ctx.db
        .query("uploadedFiles")
        .withIndex("by_purpose_created", (q) =>
          q.eq("purpose", purpose).lt("createdAt", args.olderThanMs)
        )
        .take(limit);
      for (const f of candidates) {
        if (!f.ownerStudentId && !f.linkedAdmissionId) {
          results.push({ id: f._id, storageKey: f.storageKey, purpose: f.purpose });
        }
      }
    }
    return results.slice(0, limit);
  },
});

export const deleteUploadedFileMetadata = internalMutation({
  args: { fileId: v.string() },
  handler: async (ctx, args) => {
    const doc = await resolveDoc(ctx, "uploadedFiles", args.fileId);
    if (!doc) return { deleted: false };
    if (doc.convexStorageId) {
      await ctx.storage.delete(doc.convexStorageId).catch(() => undefined);
    }
    await ctx.db.delete(doc._id);
    return { deleted: true, storageKey: doc.storageKey };
  },
});

export const validateSessionAndLoadUser = internalQuery({
  args: {
    userId: v.string(),
    jti: v.optional(v.string()),
    iatMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) {
      return { valid: false as const, reason: "NOT_FOUND" as const, user: null };
    }
    if (!user.isActive) {
      return { valid: false as const, reason: "DEACTIVATED" as const, user: null };
    }
    if (user.lockedUntil !== undefined && user.lockedUntil > Date.now()) {
      return { valid: false as const, reason: "LOCKED" as const, user: null };
    }
    if (
      args.iatMs !== undefined &&
      user.sessionValidAfterMs !== undefined &&
      args.iatMs < user.sessionValidAfterMs
    ) {
      return { valid: false as const, reason: "REVOKED" as const, user: null };
    }
    if (args.jti) {
      const revoked = await ctx.db
        .query("revokedTokens")
        .withIndex("by_jti", (q) => q.eq("jti", args.jti!))
        .unique();
      if (revoked) {
        return { valid: false as const, reason: "REVOKED" as const, user: null };
      }
    }
    return {
      valid: true as const,
      reason: null,
      user: {
        id: user._id,
        legacyId: user.legacyId ?? null,
        email: user.email,
        name: user.name,
        phone: user.phone ?? null,
        role: user.role,
        isActive: user.isActive,
        mustChangePassword: user.mustChangePassword,
        lockedUntil: isoOrNull(user.lockedUntil),
      },
    };
  },
});

export const checkSessionRevocation = internalQuery({
  args: {
    userId: v.string(),
    jti: v.optional(v.string()),
    iatMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (args.jti) {
      const revoked = await ctx.db
        .query("revokedTokens")
        .withIndex("by_jti", (q) => q.eq("jti", args.jti!))
        .unique();
      if (revoked) return true;
    }

    if (args.iatMs !== undefined) {
      const user = await resolveDoc(ctx, "users", args.userId);
      if (
        user &&
        user.sessionValidAfterMs !== undefined &&
        args.iatMs < user.sessionValidAfterMs
      ) {
        return true;
      }
    }

    return false;
  },
});

export const loadActiveUser = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) return null;
    return {
      id: user._id,
      legacyId: user.legacyId ?? null,
      email: user.email,
      name: user.name,
      phone: user.phone ?? null,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      lockedUntil: isoOrNull(user.lockedUntil),
    };
  },
});

export const findLoginUser = internalQuery({
  args: { identifier: v.string() },
  handler: async (ctx, args) => {
    const trimmed = args.identifier.trim();
    if (!trimmed) return null;

    let user = null;
    if (trimmed.includes("@")) {
      user = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", trimmed.toLowerCase()))
        .unique();
    } else {
      const student = await ctx.db
        .query("students")
        .withIndex("by_school_id", (q) => q.eq("schoolId", trimmed.toUpperCase()))
        .unique();
      if (student) {
        user = await ctx.db.get(student.parentUserId);
      }
    }

    if (!user) return null;
    return {
      id: user._id,
      email: user.email,
      name: user.name,
      phone: user.phone ?? null,
      passwordHash: user.passwordHash,
      role: user.role,
      isActive: user.isActive,
      mustChangePassword: user.mustChangePassword,
      failedLoginAttempts: user.failedLoginAttempts,
      lockedUntil: isoOrNull(user.lockedUntil),
    };
  },
});

export const recordLoginAttemptRecord = internalMutation({
  args: {
    userId: v.optional(v.string()),
    identifier: v.string(),
    success: v.boolean(),
    reason: v.optional(v.string()),
    maxAttempts: v.number(),
    lockoutDurationMs: v.number(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const user = args.userId ? await resolveDoc(ctx, "users", args.userId) : null;

    if (!user) {
      await ctx.db.insert("auditLogs", {
        action: "AUTH_FAILURE",
        targetEntity: "User",
        detailsJson: JSON.stringify({
          identifier: args.identifier,
          reason: args.reason ?? "USER_NOT_FOUND",
        }),
        ipAddress: args.ipAddress,
        userAgent: args.userAgent,
        createdAt: now,
      });
      return { locked: false, attemptsRemaining: 0 };
    }

    if (args.success) {
      await ctx.db.patch(user._id, {
        failedLoginAttempts: 0,
        lockedUntil: undefined,
        lastLoginAt: now,
        updatedAt: now,
      });
      await ctx.db.insert("auditLogs", {
        actorUserId: user._id,
        actorRole: user.role,
        action: "AUTH_SUCCESS",
        targetEntity: "User",
        targetId: user._id,
        detailsJson: JSON.stringify({
          mustChangePassword: user.mustChangePassword,
        }),
        ipAddress: args.ipAddress,
        userAgent: args.userAgent,
        createdAt: now,
      });
      return { locked: false, attemptsRemaining: args.maxAttempts };
    }

    const nextAttempts = user.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= args.maxAttempts;
    const lockedUntil = shouldLock ? now + args.lockoutDurationMs : undefined;

    await ctx.db.patch(user._id, {
      failedLoginAttempts: nextAttempts,
      lockedUntil,
      updatedAt: now,
    });

    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      actorRole: user.role,
      action: shouldLock ? "AUTH_LOCKOUT" : "AUTH_FAILURE",
      targetEntity: "User",
      targetId: user._id,
      detailsJson: JSON.stringify({
        reason: args.reason ?? "INVALID_PASSWORD",
        failedAttempts: nextAttempts,
      }),
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
      createdAt: now,
    });

    return {
      locked: shouldLock,
      attemptsRemaining: Math.max(0, args.maxAttempts - nextAttempts),
    };
  },
});

export const changePasswordRecord = internalMutation({
  args: {
    userId: v.string(),
    newPasswordHash: v.string(),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await resolveDoc(ctx, "users", args.userId);
    if (!user) {
      throw new ConvexError({ code: "NOT_FOUND", message: "User not found" });
    }
    const now = Date.now();
    await ctx.db.patch(user._id, {
      passwordHash: args.newPasswordHash,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: undefined,
      sessionValidAfterMs: now,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      actorRole: user.role,
      action: "PASSWORD_CHANGED",
      targetEntity: "User",
      targetId: user._id,
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
      createdAt: now,
    });
    return { ok: true, changedAtMs: now };
  },
});

export const createAuditLog = internalMutation({
  args: {
    actorUserId: v.optional(v.string()),
    actorRole: v.optional(v.string()),
    action: v.string(),
    targetEntity: v.string(),
    targetId: v.optional(v.string()),
    detailsJson: v.optional(v.string()),
    ipAddress: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = args.actorUserId
      ? await resolveDoc(ctx, "users", args.actorUserId)
      : null;

    await ctx.db.insert("auditLogs", {
      actorUserId: actor?._id,
      actorRole: args.actorRole,
      action: args.action,
      targetEntity: args.targetEntity,
      targetId: args.targetId,
      detailsJson: args.detailsJson,
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
      createdAt: Date.now(),
    });
  },
});

export const listAuditLogsAndUsers = internalQuery({
  args: {
    action: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = clampPageLimit(args.limit, 100);
    const logs = args.action
      ? await ctx.db
          .query("auditLogs")
          .withIndex("by_action_created", (q) => q.eq("action", args.action!))
          .order("desc")
          .take(limit)
      : await ctx.db.query("auditLogs").order("desc").take(limit);

    const actorIds = Array.from(
      new Set(logs.map((l) => l.actorUserId).filter((id): id is NonNullable<typeof id> => Boolean(id)))
    );
    const actorDocs = await Promise.all(actorIds.map((id) => ctx.db.get(id)));
    const actorMap = new Map(
      actorDocs
        .filter((d): d is NonNullable<typeof d> => Boolean(d))
        .map((u) => [u._id, { name: u.name, email: u.email, role: u.role }])
    );

    const users = await ctx.db.query("users").order("desc").take(200);
    const now = Date.now();

    return {
      logs: logs.map((l) => ({
        id: l._id,
        actorUserId: l.actorUserId ?? null,
        actorRole: l.actorRole ?? null,
        action: l.action,
        targetEntity: l.targetEntity,
        targetId: l.targetId ?? null,
        detailsJson: l.detailsJson ?? null,
        ipAddress: l.ipAddress ?? null,
        userAgent: l.userAgent ?? null,
        createdAt: isoString(l.createdAt),
        actorUser: l.actorUserId ? actorMap.get(l.actorUserId) ?? null : null,
      })),
      users: users.map((u) => ({
        id: u._id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        failedLoginAttempts: u.failedLoginAttempts,
        lockedUntil: isoOrNull(u.lockedUntil),
        isLocked: Boolean(u.lockedUntil && u.lockedUntil > now),
        mustChangePassword: u.mustChangePassword,
        lastLoginAt: isoOrNull(u.lastLoginAt),
      })),
    };
  },
});

export const createUploadedFileRecord = internalMutation({
  args: {
    storageKey: v.string(),
    originalName: v.string(),
    mimeType: v.string(),
    sizeBytes: v.number(),
    purpose: v.string(),
    uploadedByUserId: v.optional(v.string()),
    ownerStudentId: v.optional(v.string()),
    ownerClassId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [uploader, student, cls] = await Promise.all([
      args.uploadedByUserId
        ? resolveDoc(ctx, "users", args.uploadedByUserId)
        : Promise.resolve(null),
      args.ownerStudentId
        ? resolveDoc(ctx, "students", args.ownerStudentId)
        : Promise.resolve(null),
      args.ownerClassId
        ? resolveDoc(ctx, "schoolClasses", args.ownerClassId)
        : Promise.resolve(null),
    ]);

    const now = Date.now();
    const id = await ctx.db.insert("uploadedFiles", {
      storageKey: args.storageKey,
      originalName: args.originalName,
      mimeType: args.mimeType,
      sizeBytes: args.sizeBytes,
      purpose: args.purpose,
      uploadedByUserId: uploader?._id,
      ownerStudentId: student?._id,
      ownerClassId: cls?._id,
      createdAt: now,
    });

    return {
      id,
      storageKey: args.storageKey,
      originalName: args.originalName,
      mimeType: args.mimeType,
      sizeBytes: args.sizeBytes,
      purpose: args.purpose,
      createdAt: isoString(now),
    };
  },
});

export const getAuthorizedFileRecord = internalQuery({
  args: {
    fileId: v.string(),
    requesterId: v.string(),
    requesterRole: v.string(),
  },
  handler: async (ctx, args) => {
    const file = await resolveDoc(ctx, "uploadedFiles", args.fileId);
    if (!file) return { found: false as const, allowed: false as const, file: null };

    const requester = await resolveDoc(ctx, "users", args.requesterId);
    if (!requester) return { found: true as const, allowed: false as const, file: null };

    let allowed = false;
    if (args.requesterRole === ROLES.ADMIN) {
      allowed = true;
    } else if (args.requesterRole === ROLES.PARENT_STUDENT) {
      const owned = await getOwnedStudentsForParent(ctx, requester._id);
      const ownedStudentIds = new Set(owned.map((s) => s._id));
      const ownedClassIds = new Set(owned.map((s) => s.classId));

      if (
        (file.ownerStudentId && ownedStudentIds.has(file.ownerStudentId)) ||
        file.uploadedByUserId === requester._id
      ) {
        allowed = true;
      } else if (file.purpose === UPLOAD_PURPOSES.MODULE_PDF && ownedClassIds.size > 0) {
        if (file.ownerClassId && ownedClassIds.has(file.ownerClassId)) {
          const mods = await ctx.db
            .query("studyModules")
            .withIndex("by_class_subject_pub", (q) => q.eq("classId", file.ownerClassId!))
            .take(100);
          if (mods.some((m) => m.pdfFileId === file._id && m.isPublished)) {
            allowed = true;
          }
        } else {
          for (const cid of ownedClassIds) {
            const mods = await ctx.db
              .query("studyModules")
              .withIndex("by_class_subject_pub", (q) => q.eq("classId", cid))
              .take(100);
            if (mods.some((m) => m.pdfFileId === file._id && m.isPublished)) {
              allowed = true;
              break;
            }
          }
        }
      }
    } else if (args.requesterRole === ROLES.TEACHER) {
      if (file.uploadedByUserId === requester._id) {
        allowed = true;
      } else if (file.purpose === UPLOAD_PURPOSES.MODULE_PDF && file.ownerClassId) {
        const assignment = await ctx.db
          .query("teacherAssignments")
          .withIndex("by_teacher_class", (q) =>
            q.eq("teacherId", requester._id).eq("classId", file.ownerClassId!)
          )
          .first();
        if (assignment) allowed = true;
      }
    }

    if (!allowed) {
      return { found: true as const, allowed: false as const, file: null };
    }

    return {
      found: true as const,
      allowed: true as const,
      file: {
        id: file._id,
        storageKey: file.storageKey,
        originalName: file.originalName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        purpose: file.purpose,
      },
    };
  },
});

export const createWhatsAppLogRecord = internalMutation({
  args: {
    recipientPhone: v.string(),
    recipientName: v.string(),
    templateName: v.string(),
    templateParams: v.optional(v.array(v.string())),
    isRetryable: v.optional(v.boolean()),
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
    const now = Date.now();
    const id = await ctx.db.insert("whatsAppLogs", {
      ...args,
      createdAt: now,
    });
    return {
      id,
      ...args,
      createdAt: isoString(now),
    };
  },
});

export const listWhatsAppLogs = internalQuery({
  args: {
    status: v.optional(v.string()),
    templateName: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = clampPageLimit(args.limit, 50);
    const logs = args.status
      ? await ctx.db
          .query("whatsAppLogs")
          .withIndex("by_status_created", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(limit * 2)
      : args.templateName
      ? await ctx.db
          .query("whatsAppLogs")
          .withIndex("by_template", (q) => q.eq("templateName", args.templateName!))
          .order("desc")
          .take(limit * 2)
      : await ctx.db.query("whatsAppLogs").order("desc").take(limit);

    const filtered = logs
      .filter((l) => (!args.status || l.status === args.status) && (!args.templateName || l.templateName === args.templateName))
      .slice(0, limit);

    return filtered.map((l) => ({
      id: l._id,
      recipientPhone: l.recipientPhone,
      recipientName: l.recipientName,
      templateName: l.templateName,
      templateParams: l.templateParams ?? null,
      isRetryable: l.isRetryable ?? true,
      renderedMessage: l.renderedMessage,
      qrImageDataUrl: l.qrImageDataUrl ?? null,
      upiDeepLink: l.upiDeepLink ?? null,
      providerMode: l.providerMode,
      status: l.status,
      providerMessageId: l.providerMessageId ?? null,
      errorMessage: l.errorMessage ?? null,
      relatedEntityType: l.relatedEntityType ?? null,
      relatedEntityId: l.relatedEntityId ?? null,
      createdAt: isoString(l.createdAt),
    }));
  },
});

export const getWhatsAppLogById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const log = await resolveDoc(ctx, "whatsAppLogs", args.id);
    if (!log) return null;
    return {
      id: log._id,
      recipientPhone: log.recipientPhone,
      recipientName: log.recipientName,
      templateName: log.templateName,
      templateParams: log.templateParams ?? null,
      isRetryable: log.isRetryable ?? true,
      renderedMessage: log.renderedMessage,
      qrImageDataUrl: log.qrImageDataUrl ?? null,
      upiDeepLink: log.upiDeepLink ?? null,
      providerMode: log.providerMode,
      status: log.status,
      providerMessageId: log.providerMessageId ?? null,
      errorMessage: log.errorMessage ?? null,
      relatedEntityType: log.relatedEntityType ?? null,
      relatedEntityId: log.relatedEntityId ?? null,
      createdAt: isoString(log.createdAt),
    };
  },
});

export const updateWhatsAppLogStatus = internalMutation({
  args: {
    id: v.string(),
    status: v.string(),
    providerMode: v.string(),
    providerMessageId: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const log = await resolveDoc(ctx, "whatsAppLogs", args.id);
    if (!log) {
      throw new ConvexError({ code: "NOT_FOUND", message: "WhatsApp log not found" });
    }
    await ctx.db.patch(log._id, {
      status: args.status,
      providerMode: args.providerMode,
      providerMessageId: args.providerMessageId,
      errorMessage: args.errorMessage,
    });
    const updated = await ctx.db.get(log._id);
    if (!updated) return null;
    return {
      id: updated._id,
      recipientPhone: updated.recipientPhone,
      recipientName: updated.recipientName,
      templateName: updated.templateName,
      renderedMessage: updated.renderedMessage,
      qrImageDataUrl: updated.qrImageDataUrl ?? null,
      upiDeepLink: updated.upiDeepLink ?? null,
      providerMode: updated.providerMode,
      status: updated.status,
      providerMessageId: updated.providerMessageId ?? null,
      errorMessage: updated.errorMessage ?? null,
      relatedEntityType: updated.relatedEntityType ?? null,
      relatedEntityId: updated.relatedEntityId ?? null,
      createdAt: isoString(updated.createdAt),
    };
  },
});
