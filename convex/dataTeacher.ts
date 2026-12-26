import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "./lib/server";
import {
  getSchoolSettingsDoc,
  isoOrNull,
  isoString,
  resolveDoc,
} from "./lib/resolve";
import {
  EXAM_MARK_STATUSES,
  LEAVE_STATUSES,
  QUIZ_ATTEMPT_STATUSES,
  UPLOAD_PURPOSES,
  computeGrade,
} from "./constants";

async function getTeacherAssignments(ctx: Parameters<typeof resolveDoc>[0], teacherId: string) {
  const teacher = await resolveDoc(ctx, "users", teacherId);
  if (!teacher) return { teacher: null, assignments: [] };
  const assignments = await ctx.db
    .query("teacherAssignments")
    .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
    .take(100);
  return { teacher, assignments };
}

export const verifyTeacherAccess = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      args.subjectId ? resolveDoc(ctx, "subjects", args.subjectId) : Promise.resolve(null),
    ]);
    if (!teacher || !cls) return { allowed: false, classId: null, subjectId: null };
    if (args.subjectId && !subj) return { allowed: false, classId: null, subjectId: null };

    if (subj) {
      const a = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_teacher_class_subject", (q) =>
          q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
        )
        .unique();
      return { allowed: Boolean(a), classId: cls._id, subjectId: subj._id };
    }

    const a = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id)
      )
      .first();
    return { allowed: Boolean(a), classId: cls._id, subjectId: null };
  },
});

export const getTeacherClassesAndTerms = internalQuery({
  args: { teacherId: v.string() },
  handler: async (ctx, args) => {
    const { teacher, assignments } = await getTeacherAssignments(ctx, args.teacherId);
    if (!teacher) return { classes: [], assignments: [], examTerms: [] };

    const [terms, allClasses, allSubjects] = await Promise.all([
      ctx.db
        .query("examTerms")
        .withIndex("by_active", (q) => q.eq("isActive", true))
        .take(50),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
    ]);

    const classMap = new Map(allClasses.map((c) => [c._id, c]));
    const subjectMap = new Map(allSubjects.map((s) => [s._id, s]));

    terms.sort((a, b) => {
      if (b.academicYear !== a.academicYear) return b.academicYear.localeCompare(a.academicYear);
      return a.createdAt - b.createdAt;
    });

    const uniqueClassIds = Array.from(new Set(assignments.map((a) => a.classId)));
    const studentsByClass = new Map<
      string,
      Array<{
        id: string;
        schoolId: string;
        name: string;
        dob: string;
        gender: string;
        status: string;
        parentName: string;
        parentWhatsapp: string;
      }>
    >();

    await Promise.all(
      uniqueClassIds.map(async (cid) => {
        const cls = classMap.get(cid);
        if (!cls) return;
        const rows = await ctx.db
          .query("students")
          .withIndex("by_class_status", (q) =>
            q.eq("classId", cls._id).eq("status", "ACTIVE")
          )
          .take(300);
        rows.sort((a, b) => a.schoolId.localeCompare(b.schoolId));
        studentsByClass.set(
          cid,
          rows.map((s) => ({
            id: s._id,
            schoolId: s.schoolId,
            name: s.name,
            dob: s.dob,
            gender: s.gender,
            status: s.status ?? "ACTIVE",
            parentName: s.parentName,
            parentWhatsapp: s.parentWhatsapp,
          }))
        );
      })
    );

    const groupedClasses = new Map<
      string,
      {
        id: string;
        name: string;
        section: string;
        displayName: string;
        academicYear: string;
        isClassTeacher: boolean;
        subjects: Array<{
          id: string;
          name: string;
          code: string;
          isClassTeacher: boolean;
        }>;
        students: Array<{
          id: string;
          schoolId: string;
          name: string;
          dob: string;
          gender: string;
          status: string;
          parentName: string;
          parentWhatsapp: string;
        }>;
      }
    >();

    const formattedAssignments = assignments.map((a) => {
      const cls = classMap.get(a.classId);
      const subj = subjectMap.get(a.subjectId);
      const classStudents = studentsByClass.get(a.classId) ?? [];

      if (cls) {
        let group = groupedClasses.get(cls._id);
        if (!group) {
          group = {
            id: cls._id,
            name: cls.name,
            section: cls.section,
            displayName: cls.displayName,
            academicYear: cls.academicYear,
            isClassTeacher: a.isClassTeacher,
            subjects: [],
            students: classStudents,
          };
          groupedClasses.set(cls._id, group);
        } else if (a.isClassTeacher) {
          group.isClassTeacher = true;
        }

        if (subj && !group.subjects.some((item) => item.id === subj._id)) {
          group.subjects.push({
            id: subj._id,
            name: subj.name,
            code: subj.code,
            isClassTeacher: a.isClassTeacher,
          });
        }
      }

      return {
        id: a._id,
        teacherId: a.teacherId,
        classId: a.classId,
        classDisplayName: cls?.displayName ?? "",
        subjectId: a.subjectId,
        subjectName: subj?.name ?? "",
        subjectCode: subj?.code ?? "",
        isClassTeacher: a.isClassTeacher,
        schoolClass: cls
          ? {
              id: cls._id,
              name: cls.name,
              section: cls.section,
              displayName: cls.displayName,
              academicYear: cls.academicYear,
              _count: { students: classStudents.length },
            }
          : null,
        subject: subj
          ? { id: subj._id, name: subj.name, code: subj.code }
          : null,
      };
    });

    const classes = Array.from(groupedClasses.values()).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );

    return {
      classes,
      assignments: formattedAssignments,
      examTerms: terms.map((t) => ({
        id: t._id,
        name: t.name,
        academicYear: t.academicYear,
        isActive: t.isActive,
        createdAt: isoString(t.createdAt),
      })),
    };
  },
});

export const getAttendanceGrid = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    date: v.string(),
  },
  handler: async (ctx, args) => {
    const [teacher, cls] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
    ]);
    if (!teacher || !cls) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: class access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id)
      )
      .first();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class",
      });
    }

    const [students, records, approvedLeaves] = await Promise.all([
      ctx.db
        .query("students")
        .withIndex("by_class_status", (q) => q.eq("classId", cls._id).eq("status", "ACTIVE"))
        .take(200),
      ctx.db
        .query("attendanceRecords")
        .withIndex("by_class_date", (q) => q.eq("classId", cls._id).eq("date", args.date))
        .take(200),
      ctx.db
        .query("leaveApplications")
        .withIndex("by_class_status", (q) =>
          q.eq("classId", cls._id).eq("status", LEAVE_STATUSES.APPROVED)
        )
        .take(200),
    ]);

    students.sort((a, b) => a.schoolId.localeCompare(b.schoolId));
    const recMap = new Map(records.map((r) => [r.studentId, r]));
    const leaveMap = new Map<string, (typeof approvedLeaves)[number]>();
    for (const l of approvedLeaves) {
      if (l.startDate <= args.date && l.endDate >= args.date) {
        leaveMap.set(l.studentId, l);
      }
    }

    return {
      classId: cls._id,
      date: args.date,
      students: students.map((s) => {
        const rec = recMap.get(s._id);
        const leave = leaveMap.get(s._id);
        const effectiveStatus =
          rec?.status ?? (leave ? "ON_LEAVE" : null);
        return {
          studentId: s._id,
          schoolId: s.schoolId,
          studentName: s.name,
          parentName: s.parentName,
          parentWhatsapp: s.parentWhatsapp,
          status: effectiveStatus,
          remarks:
            rec?.remarks ?? (leave ? `Approved leave: ${leave.reason}` : null),
          marked: Boolean(rec),
          notifiedAt: isoOrNull(rec?.notifiedAt),
          approvedLeave: Boolean(leave),
          leaveReason: leave?.reason ?? null,
        };
      }),
    };
  },
});

export const saveAttendanceBatchTx = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    date: v.string(),
    markNotified: v.boolean(),
    entries: v.array(
      v.object({
        studentId: v.string(),
        status: v.string(),
        remarks: v.optional(v.union(v.string(), v.null())),
      })
    ),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, settings] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      getSchoolSettingsDoc(ctx),
    ]);
    if (!teacher || !cls) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: class access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id)
      )
      .first();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class",
      });
    }

    const activeStudents = await ctx.db
      .query("students")
      .withIndex("by_class_status", (q) => q.eq("classId", cls._id).eq("status", "ACTIVE"))
      .take(200);
    const activeMap = new Map(activeStudents.map((s) => [s._id, s]));

    // Resolve each submitted studentId
    const resolvedEntries: Array<{
      student: (typeof activeStudents)[number];
      status: string;
      remarks?: string;
    }> = [];

    for (const e of args.entries) {
      const st = await resolveDoc(ctx, "students", e.studentId);
      if (!st || !activeMap.has(st._id)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "One or more students do not belong to the selected class or are inactive",
        });
      }
      resolvedEntries.push({
        student: st,
        status: e.status,
        remarks: e.remarks ?? undefined,
      });
    }

    const approvedLeaves = await ctx.db
      .query("leaveApplications")
      .withIndex("by_class_status", (q) =>
        q.eq("classId", cls._id).eq("status", LEAVE_STATUSES.APPROVED)
      )
      .take(200);
    const onLeaveSet = new Set(
      approvedLeaves
        .filter((l) => l.startDate <= args.date && l.endDate >= args.date)
        .map((l) => l.studentId)
    );

    const now = Date.now();
    const notifications = [];

    for (const item of resolvedEntries) {
      const finalStatus =
        onLeaveSet.has(item.student._id) && item.status === "ABSENT"
          ? "ON_LEAVE"
          : item.status;

      const existing = await ctx.db
        .query("attendanceRecords")
        .withIndex("by_student_date", (q) =>
          q.eq("studentId", item.student._id).eq("date", args.date)
        )
        .unique();

      let recId;
      if (existing) {
        await ctx.db.patch(existing._id, {
          status: finalStatus,
          markedByUserId: teacher._id,
          remarks: item.remarks,
          ...(args.markNotified ? { notifiedAt: now } : {}),
          updatedAt: now,
        });
        recId = existing._id;
      } else {
        recId = await ctx.db.insert("attendanceRecords", {
          studentId: item.student._id,
          classId: cls._id,
          date: args.date,
          status: finalStatus,
          markedByUserId: teacher._id,
          remarks: item.remarks,
          notifiedAt: args.markNotified ? now : undefined,
          createdAt: now,
          updatedAt: now,
        });
      }

      notifications.push({
        id: recId,
        studentId: item.student._id,
        studentName: item.student.name,
        schoolId: item.student.schoolId,
        parentName: item.student.parentName,
        parentWhatsapp: item.student.parentWhatsapp,
        status: finalStatus,
      });
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: "ATTENDANCE_MARKED",
      targetEntity: "AttendanceRecord",
      targetId: `${cls._id}:${args.date}`,
      detailsJson: JSON.stringify({
        classId: cls._id,
        date: args.date,
        count: resolvedEntries.length,
        notifyParents: args.markNotified,
      }),
      createdAt: now,
    });

    return {
      savedCount: resolvedEntries.length,
      schoolName: settings?.schoolName ?? "Skolora Academy",
      notifications,
    };
  },
});

export const getMarksGrid = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    examTermId: v.string(),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj, term] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
      resolveDoc(ctx, "examTerms", args.examTermId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: subject access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }
    if (!term) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Exam term not found" });
    }

    const [students, existingMarks] = await Promise.all([
      ctx.db
        .query("students")
        .withIndex("by_class_status", (q) => q.eq("classId", cls._id).eq("status", "ACTIVE"))
        .take(200),
      ctx.db
        .query("examMarks")
        .withIndex("by_class_subject_term", (q) =>
          q.eq("classId", cls._id).eq("subjectId", subj._id).eq("examTermId", term._id)
        )
        .take(200),
    ]);

    students.sort((a, b) => a.schoolId.localeCompare(b.schoolId));
    const markMap = new Map(existingMarks.map((m) => [m.studentId, m]));

    return {
      classId: cls._id,
      subjectId: subj._id,
      examTerm: {
        id: term._id,
        name: term.name,
        academicYear: term.academicYear,
        isActive: term.isActive,
      },
      students: students.map((s) => {
        const m = markMap.get(s._id);
        return {
          studentId: s._id,
          schoolId: s.schoolId,
          studentName: s.name,
          marksObtained: m?.marksObtained ?? null,
          maxMarks: m?.maxMarks ?? 100,
          grade: m?.grade ?? null,
          remarks: m?.remarks ?? null,
          status: m?.status ?? null,
          publishedAt: isoOrNull(m?.publishedAt),
        };
      }),
    };
  },
});

export const saveOrPublishMarksBatchTx = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    examTermId: v.string(),
    publish: v.boolean(),
    entries: v.array(
      v.object({
        studentId: v.string(),
        marksObtained: v.number(),
        maxMarks: v.number(),
        remarks: v.optional(v.union(v.string(), v.null())),
      })
    ),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj, term] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
      resolveDoc(ctx, "examTerms", args.examTermId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: subject access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }
    if (!term) {
      throw new ConvexError({ code: "NOT_FOUND", message: "Exam term not found" });
    }
    if (subj.classId !== cls._id) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "Subject does not belong to selected class" });
    }

    const activeStudents = await ctx.db
      .query("students")
      .withIndex("by_class_status", (q) => q.eq("classId", cls._id).eq("status", "ACTIVE"))
      .take(200);
    const activeMap = new Map(activeStudents.map((s) => [s._id, s]));

    const resolvedEntries = [];
    for (const e of args.entries) {
      if (e.marksObtained > e.maxMarks) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "marksObtained cannot exceed maxMarks",
        });
      }
      const st = await resolveDoc(ctx, "students", e.studentId);
      if (!st || !activeMap.has(st._id)) {
        throw new ConvexError({
          code: "BAD_REQUEST",
          message: "One or more students do not belong to the selected class",
        });
      }
      resolvedEntries.push({ student: st, ...e });
    }

    const now = Date.now();
    const status = args.publish ? EXAM_MARK_STATUSES.PUBLISHED : EXAM_MARK_STATUSES.DRAFT;
    const saved = [];

    for (const entry of resolvedEntries) {
      const grade = computeGrade(entry.marksObtained, entry.maxMarks);
      const existing = await ctx.db
        .query("examMarks")
        .withIndex("by_student_subject_term", (q) =>
          q.eq("studentId", entry.student._id).eq("subjectId", subj._id).eq("examTermId", term._id)
        )
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          remarks: entry.remarks ?? undefined,
          status,
          enteredByUserId: teacher._id,
          publishedAt: args.publish ? now : existing.publishedAt,
          updatedAt: now,
        });
        saved.push({
          id: existing._id,
          studentId: entry.student._id,
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          status,
        });
      } else {
        const id = await ctx.db.insert("examMarks", {
          studentId: entry.student._id,
          classId: cls._id,
          subjectId: subj._id,
          examTermId: term._id,
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          remarks: entry.remarks ?? undefined,
          status,
          enteredByUserId: teacher._id,
          publishedAt: args.publish ? now : undefined,
          createdAt: now,
          updatedAt: now,
        });
        saved.push({
          id,
          studentId: entry.student._id,
          marksObtained: entry.marksObtained,
          maxMarks: entry.maxMarks,
          grade,
          status,
        });
      }
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: args.publish ? "MARKS_PUBLISHED" : "MARKS_SAVED",
      targetEntity: "ExamMark",
      targetId: `${cls._id}:${subj._id}:${term._id}`,
      detailsJson: JSON.stringify({
        classId: cls._id,
        subjectId: subj._id,
        examTermId: term._id,
        count: saved.length,
        publish: args.publish,
      }),
      createdAt: now,
    });

    return { saved, status };
  },
});

export const listTeacherModules = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.optional(v.string()),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const clsFilter = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;
    const subjFilter = args.subjectId ? await resolveDoc(ctx, "subjects", args.subjectId) : null;

    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);

    if (clsFilter && subjFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id && a.subjectId === subjFilter._id)) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Forbidden: teacher is not assigned to this class and subject",
        });
      }
    } else if (clsFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id)) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Forbidden: teacher is not assigned to this class",
        });
      }
    }

    const filteredAssignments = assignments.filter(
      (a) =>
        (!clsFilter || a.classId === clsFilter._id) &&
        (!subjFilter || a.subjectId === subjFilter._id)
    );
    const allowedPairs = new Set(filteredAssignments.map((a) => `${a.classId}:${a.subjectId}`));

    const [allModules, classes, subjects, files] = await Promise.all([
      ctx.db.query("studyModules").take(500),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("uploadedFiles").take(500),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const fileMap = new Map(files.map((f) => [f._id, f]));

    const matching = allModules
      .filter((m) => allowedPairs.has(`${m.classId}:${m.subjectId}`))
      .sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt - a.createdAt);

    return matching.map((m) => {
      const c = classMap.get(m.classId);
      const s = subjectMap.get(m.subjectId);
      const pdf = m.pdfFileId ? fileMap.get(m.pdfFileId) : null;
      return {
        id: m._id,
        classId: m.classId,
        subjectId: m.subjectId,
        teacherId: m.teacherId,
        title: m.title,
        chapter: m.chapter,
        description: m.description,
        notesContent: m.notesContent,
        pdfFileId: m.pdfFileId ?? null,
        videoUrl: m.videoUrl ?? null,
        isPublished: m.isPublished,
        sortOrder: m.sortOrder,
        createdAt: isoString(m.createdAt),
        updatedAt: isoString(m.updatedAt),
        schoolClass: c ? { id: c._id, displayName: c.displayName } : null,
        subject: s ? { id: s._id, name: s.name, code: s.code } : null,
        pdfFile: pdf
          ? {
              id: pdf._id,
              originalName: pdf.originalName,
              mimeType: pdf.mimeType,
              sizeBytes: pdf.sizeBytes,
            }
          : null,
      };
    });
  },
});

export const createTeacherModule = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    title: v.string(),
    chapter: v.string(),
    description: v.string(),
    notesContent: v.string(),
    pdfFileId: v.optional(v.string()),
    videoUrl: v.optional(v.string()),
    isPublished: v.boolean(),
    sortOrder: v.number(),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: subject access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }

    let pdfDoc = null;
    if (args.pdfFileId) {
      pdfDoc = await resolveDoc(ctx, "uploadedFiles", args.pdfFileId);
      if (
        !pdfDoc ||
        pdfDoc.purpose !== UPLOAD_PURPOSES.MODULE_PDF ||
        (pdfDoc.uploadedByUserId && pdfDoc.uploadedByUserId !== teacher._id)
      ) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: invalid module PDF file" });
      }
      await ctx.db.patch(pdfDoc._id, {
        ownerClassId: cls._id,
        uploadedByUserId: teacher._id,
      });
    }

    const now = Date.now();
    const id = await ctx.db.insert("studyModules", {
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      chapter: args.chapter,
      description: args.description,
      notesContent: args.notesContent,
      pdfFileId: pdfDoc?._id,
      videoUrl: args.videoUrl,
      isPublished: args.isPublished,
      sortOrder: args.sortOrder,
      createdAt: now,
      updatedAt: now,
    });

    return {
      id,
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      chapter: args.chapter,
      description: args.description,
      notesContent: args.notesContent,
      pdfFileId: pdfDoc?._id ?? null,
      videoUrl: args.videoUrl ?? null,
      isPublished: args.isPublished,
      sortOrder: args.sortOrder,
      createdAt: isoString(now),
      updatedAt: isoString(now),
      schoolClass: { id: cls._id, displayName: cls.displayName },
      subject: { id: subj._id, name: subj.name, code: subj.code },
      pdfFile: pdfDoc
        ? { id: pdfDoc._id, originalName: pdfDoc.originalName, sizeBytes: pdfDoc.sizeBytes }
        : null,
    };
  },
});

export const updateTeacherModule = internalMutation({
  args: {
    teacherId: v.string(),
    moduleId: v.string(),
    title: v.optional(v.string()),
    chapter: v.optional(v.string()),
    description: v.optional(v.string()),
    notesContent: v.optional(v.string()),
    pdfFileId: v.optional(v.union(v.string(), v.null())),
    videoUrl: v.optional(v.union(v.string(), v.null())),
    isPublished: v.optional(v.boolean()),
    sortOrder: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const [teacher, mod] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "studyModules", args.moduleId),
    ]);
    if (!mod) throw new ConvexError({ code: "NOT_FOUND", message: "Study module not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", mod.classId).eq("subjectId", mod.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this module",
      });
    }

    let nextPdfId = mod.pdfFileId;
    if (args.pdfFileId === null) {
      nextPdfId = undefined;
    } else if (typeof args.pdfFileId === "string") {
      const pdfDoc = await resolveDoc(ctx, "uploadedFiles", args.pdfFileId);
      if (
        !pdfDoc ||
        pdfDoc.purpose !== UPLOAD_PURPOSES.MODULE_PDF ||
        (pdfDoc.uploadedByUserId && pdfDoc.uploadedByUserId !== teacher._id)
      ) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: invalid module PDF file" });
      }
      await ctx.db.patch(pdfDoc._id, {
        ownerClassId: mod.classId,
        uploadedByUserId: teacher._id,
      });
      nextPdfId = pdfDoc._id;
    }

    const now = Date.now();
    await ctx.db.patch(mod._id, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.chapter !== undefined ? { chapter: args.chapter } : {}),
      ...(args.description !== undefined ? { description: args.description } : {}),
      ...(args.notesContent !== undefined ? { notesContent: args.notesContent } : {}),
      ...(args.pdfFileId !== undefined ? { pdfFileId: nextPdfId } : {}),
      ...(args.videoUrl !== undefined ? { videoUrl: args.videoUrl ?? undefined } : {}),
      ...(args.isPublished !== undefined ? { isPublished: args.isPublished } : {}),
      ...(args.sortOrder !== undefined ? { sortOrder: args.sortOrder } : {}),
      updatedAt: now,
    });

    const fresh = (await ctx.db.get(mod._id))!;
    const [cls, subj, pdf] = await Promise.all([
      ctx.db.get(fresh.classId),
      ctx.db.get(fresh.subjectId),
      fresh.pdfFileId ? ctx.db.get(fresh.pdfFileId) : Promise.resolve(null),
    ]);

    return {
      id: fresh._id,
      classId: fresh.classId,
      subjectId: fresh.subjectId,
      teacherId: fresh.teacherId,
      title: fresh.title,
      chapter: fresh.chapter,
      description: fresh.description,
      notesContent: fresh.notesContent,
      pdfFileId: fresh.pdfFileId ?? null,
      videoUrl: fresh.videoUrl ?? null,
      isPublished: fresh.isPublished,
      sortOrder: fresh.sortOrder,
      createdAt: isoString(fresh.createdAt),
      updatedAt: isoString(fresh.updatedAt),
      schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
      subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
      pdfFile: pdf
        ? { id: pdf._id, originalName: pdf.originalName, sizeBytes: pdf.sizeBytes }
        : null,
    };
  },
});

export const deleteTeacherModule = internalMutation({
  args: {
    teacherId: v.string(),
    moduleId: v.string(),
  },
  handler: async (ctx, args) => {
    const [teacher, mod] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "studyModules", args.moduleId),
    ]);
    if (!mod) throw new ConvexError({ code: "NOT_FOUND", message: "Study module not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", mod.classId).eq("subjectId", mod.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this module",
      });
    }

    let deletedStorageKey: string | null = null;
    if (mod.pdfFileId) {
      const fileDoc = await ctx.db.get(mod.pdfFileId);
      if (fileDoc) {
        deletedStorageKey = fileDoc.storageKey;
        if (fileDoc.convexStorageId) {
          await ctx.storage.delete(fileDoc.convexStorageId).catch(() => undefined);
        }
        await ctx.db.delete(fileDoc._id);
      }
    }

    await ctx.db.delete(mod._id);
    return { deleted: true, deletedStorageKey };
  },
});

export const listTeacherTests = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.optional(v.string()),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const clsFilter = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;
    const subjFilter = args.subjectId ? await resolveDoc(ctx, "subjects", args.subjectId) : null;

    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);

    if (clsFilter && subjFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id && a.subjectId === subjFilter._id)) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Forbidden: teacher is not assigned to this class and subject",
        });
      }
    } else if (clsFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id)) {
        throw new ConvexError({
          code: "FORBIDDEN",
          message: "Forbidden: teacher is not assigned to this class",
        });
      }
    }

    const filteredAssignments = assignments.filter(
      (a) =>
        (!clsFilter || a.classId === clsFilter._id) &&
        (!subjFilter || a.subjectId === subjFilter._id)
    );
    const allowedPairs = new Set(filteredAssignments.map((a) => `${a.classId}:${a.subjectId}`));

    const [tests, classes, subjects, questions, attempts] = await Promise.all([
      ctx.db.query("quizTests").order("desc").take(200),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("quizQuestions").take(2000),
      ctx.db.query("quizAttempts").take(2000),
    ]);

    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));

    return tests
      .filter((t) => allowedPairs.has(`${t.classId}:${t.subjectId}`))
      .map((t) => {
        const c = classMap.get(t.classId);
        const s = subjectMap.get(t.subjectId);
        const tQuestions = questions
          .filter((q) => q.testId === t._id)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const tAttempts = attempts.filter((a) => a.testId === t._id);
        return {
          id: t._id,
          classId: t.classId,
          subjectId: t.subjectId,
          teacherId: t.teacherId,
          title: t.title,
          description: t.description ?? null,
          durationMinutes: t.durationMinutes,
          passingScorePct: t.passingScorePct,
          maxAttempts: t.maxAttempts,
          isPublished: t.isPublished,
          createdAt: isoString(t.createdAt),
          updatedAt: isoString(t.updatedAt),
          schoolClass: c ? { id: c._id, displayName: c.displayName } : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          _count: {
            questions: tQuestions.length,
            attempts: tAttempts.length,
          },
          questions: tQuestions.map((q) => ({
            id: q._id,
            prompt: q.prompt,
            options: q.options,
            optionsJson: JSON.stringify(q.options),
            correctOption: q.correctOption,
            explanation: q.explanation,
            marks: q.marks,
            sortOrder: q.sortOrder,
          })),
        };
      });
  },
});

export const createTeacherTest = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    durationMinutes: v.number(),
    passingScorePct: v.number(),
    maxAttempts: v.number(),
    isPublished: v.boolean(),
    questions: v.array(
      v.object({
        prompt: v.string(),
        options: v.array(v.string()),
        correctOption: v.number(),
        explanation: v.string(),
        marks: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: subject access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }

    const now = Date.now();
    const testId = await ctx.db.insert("quizTests", {
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      description: args.description,
      durationMinutes: args.durationMinutes,
      passingScorePct: args.passingScorePct,
      maxAttempts: args.maxAttempts,
      isPublished: args.isPublished,
      createdAt: now,
      updatedAt: now,
    });

    const createdQuestions = [];
    for (let idx = 0; idx < args.questions.length; idx++) {
      const q = args.questions[idx]!;
      const qid = await ctx.db.insert("quizQuestions", {
        testId,
        prompt: q.prompt,
        options: q.options,
        correctOption: q.correctOption,
        explanation: q.explanation,
        marks: q.marks,
        sortOrder: idx + 1,
      });
      createdQuestions.push({
        id: qid,
        testId,
        prompt: q.prompt,
        options: q.options,
        optionsJson: JSON.stringify(q.options),
        correctOption: q.correctOption,
        explanation: q.explanation,
        marks: q.marks,
        sortOrder: idx + 1,
      });
    }

    return {
      id: testId,
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      description: args.description ?? null,
      durationMinutes: args.durationMinutes,
      passingScorePct: args.passingScorePct,
      maxAttempts: args.maxAttempts,
      isPublished: args.isPublished,
      createdAt: isoString(now),
      updatedAt: isoString(now),
      schoolClass: { id: cls._id, displayName: cls.displayName },
      subject: { id: subj._id, name: subj.name, code: subj.code },
      questions: createdQuestions,
      _count: { questions: createdQuestions.length, attempts: 0 },
    };
  },
});

export const updateTeacherTest = internalMutation({
  args: {
    teacherId: v.string(),
    testId: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.union(v.string(), v.null())),
    durationMinutes: v.optional(v.number()),
    passingScorePct: v.optional(v.number()),
    maxAttempts: v.optional(v.number()),
    isPublished: v.optional(v.boolean()),
    questions: v.optional(
      v.array(
        v.object({
          prompt: v.string(),
          options: v.array(v.string()),
          correctOption: v.number(),
          explanation: v.string(),
          marks: v.number(),
          sortOrder: v.optional(v.number()),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    const [teacher, test] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "quizTests", args.testId),
    ]);
    if (!test) throw new ConvexError({ code: "NOT_FOUND", message: "Test not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", test.classId).eq("subjectId", test.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this test",
      });
    }

    const now = Date.now();
    await ctx.db.patch(test._id, {
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.description !== undefined ? { description: args.description ?? undefined } : {}),
      ...(args.durationMinutes !== undefined ? { durationMinutes: args.durationMinutes } : {}),
      ...(args.passingScorePct !== undefined ? { passingScorePct: args.passingScorePct } : {}),
      ...(args.maxAttempts !== undefined ? { maxAttempts: args.maxAttempts } : {}),
      ...(args.isPublished !== undefined ? { isPublished: args.isPublished } : {}),
      updatedAt: now,
    });

    if (args.questions !== undefined) {
      const existingAttempts = await ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) => q.eq("testId", test._id))
        .take(1);
      if (existingAttempts.length > 0) {
        throw new ConvexError({
          code: "CONFLICT",
          message: "Cannot modify questions after students have started or submitted attempts",
        });
      }
      const existingQuestions = await ctx.db
        .query("quizQuestions")
        .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
        .take(500);
      for (const eq of existingQuestions) {
        await ctx.db.delete(eq._id);
      }
      for (let i = 0; i < args.questions.length; i++) {
        const q = args.questions[i]!;
        await ctx.db.insert("quizQuestions", {
          testId: test._id,
          prompt: q.prompt,
          options: q.options,
          correctOption: q.correctOption,
          explanation: q.explanation,
          marks: q.marks,
          sortOrder: q.sortOrder ?? i + 1,
        });
      }
    }

    const [fresh, freshQuestions, cls, subj, attempts] = await Promise.all([
      ctx.db.get(test._id),
      ctx.db
        .query("quizQuestions")
        .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
        .take(200),
      ctx.db.get(test.classId),
      ctx.db.get(test.subjectId),
      ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) => q.eq("testId", test._id))
        .take(500),
    ]);
    freshQuestions.sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      id: fresh!._id,
      classId: fresh!.classId,
      subjectId: fresh!.subjectId,
      teacherId: fresh!.teacherId,
      title: fresh!.title,
      description: fresh!.description ?? null,
      durationMinutes: fresh!.durationMinutes,
      passingScorePct: fresh!.passingScorePct,
      maxAttempts: fresh!.maxAttempts,
      isPublished: fresh!.isPublished,
      createdAt: isoString(fresh!.createdAt),
      updatedAt: isoString(fresh!.updatedAt),
      schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
      subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
      attemptCount: attempts.length,
      questions: freshQuestions.map((q) => ({
        id: q._id,
        testId: q.testId,
        prompt: q.prompt,
        options: q.options,
        correctOption: q.correctOption,
        explanation: q.explanation,
        marks: q.marks,
        sortOrder: q.sortOrder,
      })),
    };
  },
});

export const getTeacherTestById = internalQuery({
  args: { teacherId: v.string(), testId: v.string() },
  handler: async (ctx, args) => {
    const [teacher, test] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "quizTests", args.testId),
    ]);
    if (!test) return null;
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", test.classId).eq("subjectId", test.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this test",
      });
    }

    const [cls, subj, questions, attempts] = await Promise.all([
      ctx.db.get(test.classId),
      ctx.db.get(test.subjectId),
      ctx.db
        .query("quizQuestions")
        .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
        .take(200),
      ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) => q.eq("testId", test._id))
        .take(500),
    ]);
    questions.sort((a, b) => a.sortOrder - b.sortOrder);

    return {
      id: test._id,
      classId: test.classId,
      subjectId: test.subjectId,
      teacherId: test.teacherId,
      title: test.title,
      description: test.description ?? null,
      durationMinutes: test.durationMinutes,
      passingScorePct: test.passingScorePct,
      maxAttempts: test.maxAttempts,
      isPublished: test.isPublished,
      createdAt: isoString(test.createdAt),
      updatedAt: isoString(test.updatedAt),
      schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
      subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
      attemptCount: attempts.length,
      questions: questions.map((q) => ({
        id: q._id,
        testId: q.testId,
        prompt: q.prompt,
        options: q.options,
        correctOption: q.correctOption,
        explanation: q.explanation,
        marks: q.marks,
        sortOrder: q.sortOrder,
      })),
    };
  },
});

export const deleteTeacherTest = internalMutation({
  args: { teacherId: v.string(), testId: v.string() },
  handler: async (ctx, args) => {
    const [teacher, test] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "quizTests", args.testId),
    ]);
    if (!test) throw new ConvexError({ code: "NOT_FOUND", message: "Test not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", test.classId).eq("subjectId", test.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }

    const [qs, atts] = await Promise.all([
      ctx.db
        .query("quizQuestions")
        .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
        .take(500),
      ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) => q.eq("testId", test._id))
        .take(500),
    ]);
    for (const q of qs) await ctx.db.delete(q._id);
    for (const a of atts) await ctx.db.delete(a._id);
    await ctx.db.delete(test._id);
    return { deleted: true };
  },
});

export const getTeacherTestAnalytics = internalQuery({
  args: { teacherId: v.string(), testId: v.string() },
  handler: async (ctx, args) => {
    const [teacher, test] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "quizTests", args.testId),
    ]);
    if (!test) throw new ConvexError({ code: "NOT_FOUND", message: "Test not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", test.classId).eq("subjectId", test.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this test",
      });
    }

    const [cls, subj, questions, attempts] = await Promise.all([
      ctx.db.get(test.classId),
      ctx.db.get(test.subjectId),
      ctx.db
        .query("quizQuestions")
        .withIndex("by_test_sort", (q) => q.eq("testId", test._id))
        .take(200),
      ctx.db
        .query("quizAttempts")
        .withIndex("by_test_student_status", (q) => q.eq("testId", test._id))
        .take(500),
    ]);

    const submitted = attempts.filter((a) => a.status === QUIZ_ATTEMPT_STATUSES.SUBMITTED);
    const inProgressCount = attempts.filter(
      (a) => a.status === QUIZ_ATTEMPT_STATUSES.IN_PROGRESS
    ).length;
    const totalSubmitted = submitted.length;
    const passCount = submitted.filter((a) => a.passed).length;
    const failCount = totalSubmitted - passCount;
    const averageScore =
      totalSubmitted > 0
        ? Math.round((submitted.reduce((s, a) => s + a.score, 0) / totalSubmitted) * 100) / 100
        : 0;
    const averagePercentage =
      totalSubmitted > 0
        ? Math.round((submitted.reduce((s, a) => s + a.percentage, 0) / totalSubmitted) * 100) / 100
        : 0;
    const highestPercentage =
      totalSubmitted > 0 ? Math.max(...submitted.map((a) => a.percentage)) : 0;
    const lowestPercentage =
      totalSubmitted > 0 ? Math.min(...submitted.map((a) => a.percentage)) : 0;

    const studentIds = Array.from(new Set(attempts.map((a) => a.studentId)));
    const studentDocs = await Promise.all(studentIds.map((id) => ctx.db.get(id)));
    const studentMap = new Map(
      studentDocs.filter((d): d is NonNullable<typeof d> => Boolean(d)).map((d) => [d._id, d])
    );

    const formattedAttempts = attempts
      .sort((a, b) => (b.submittedAt ?? b.startedAt) - (a.submittedAt ?? a.startedAt))
      .map((a) => {
        const st = studentMap.get(a.studentId);
        return {
          id: a._id,
          studentId: a.studentId,
          studentName: st?.name ?? "Student",
          schoolId: st?.schoolId ?? "",
          status: a.status,
          score: a.score,
          totalMarks: a.totalMarks,
          percentage: a.percentage,
          passed: a.passed,
          tabSwitchCount: a.tabSwitchCount,
          startedAt: isoString(a.startedAt),
          expiresAt: isoString(a.expiresAt),
          submittedAt: isoOrNull(a.submittedAt),
        };
      });

    return {
      test: {
        id: test._id,
        title: test.title,
        durationMinutes: test.durationMinutes,
        passingScorePct: test.passingScorePct,
        maxAttempts: test.maxAttempts,
        isPublished: test.isPublished,
        schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
        subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
        questionCount: questions.length,
        totalMarks: questions.reduce((s, q) => s + q.marks, 0),
      },
      analytics: {
        totalAttempts: attempts.length,
        submittedCount: totalSubmitted,
        inProgressCount,
        passCount,
        failCount,
        passRatePct:
          totalSubmitted > 0 ? Math.round((passCount / totalSubmitted) * 10000) / 100 : 0,
        averageScore,
        averagePercentage,
        highestPercentage,
        lowestPercentage,
      },
      attempts: formattedAttempts,
    };
  },
});

export const listTeacherHomework = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.optional(v.string()),
    subjectId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const clsFilter = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;
    const subjFilter = args.subjectId ? await resolveDoc(ctx, "subjects", args.subjectId) : null;

    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);

    if (clsFilter && subjFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id && a.subjectId === subjFilter._id)) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
      }
    } else if (clsFilter) {
      if (!assignments.some((a) => a.classId === clsFilter._id)) {
        throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
      }
    }

    const filteredAssignments = assignments.filter(
      (a) =>
        (!clsFilter || a.classId === clsFilter._id) &&
        (!subjFilter || a.subjectId === subjFilter._id)
    );
    const allowedPairs = new Set(filteredAssignments.map((a) => `${a.classId}:${a.subjectId}`));

    const [homeworks, classes, subjects] = await Promise.all([
      ctx.db.query("homeworks").take(500),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
    ]);
    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));

    return homeworks
      .filter((h) => allowedPairs.has(`${h.classId}:${h.subjectId}`))
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.createdAt - a.createdAt)
      .map((h) => {
        const c = classMap.get(h.classId);
        const s = subjectMap.get(h.subjectId);
        return {
          id: h._id,
          classId: h.classId,
          subjectId: h.subjectId,
          teacherId: h.teacherId,
          title: h.title,
          description: h.description,
          dueDate: h.dueDate,
          createdAt: isoString(h.createdAt),
          schoolClass: c ? { id: c._id, displayName: c.displayName } : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
        };
      });
  },
});

export const createTeacherHomework = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    title: v.string(),
    description: v.string(),
    dueDate: v.string(),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden: subject access denied" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id).eq("subjectId", subj._id)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }

    const now = Date.now();
    const id = await ctx.db.insert("homeworks", {
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      description: args.description,
      dueDate: args.dueDate,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      title: args.title,
      description: args.description,
      dueDate: args.dueDate,
      createdAt: isoString(now),
      schoolClass: { id: cls._id, displayName: cls.displayName },
      subject: { id: subj._id, name: subj.name, code: subj.code },
    };
  },
});

export const deleteTeacherHomework = internalMutation({
  args: { teacherId: v.string(), homeworkId: v.string() },
  handler: async (ctx, args) => {
    const [teacher, hw] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "homeworks", args.homeworkId),
    ]);
    if (!hw) throw new ConvexError({ code: "NOT_FOUND", message: "Homework not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class_subject", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", hw.classId).eq("subjectId", hw.subjectId)
      )
      .unique();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this class and subject",
      });
    }
    await ctx.db.delete(hw._id);
    return { ok: true };
  },
});

export const listTeacherTimetable = internalQuery({
  args: {
    teacherId: v.string(),
    classId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    const clsFilter = args.classId ? await resolveDoc(ctx, "schoolClasses", args.classId) : null;

    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);
    if (clsFilter && !assignments.some((a) => a.classId === clsFilter._id)) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    const allowedClassIds = new Set(
      assignments
        .filter((a) => !clsFilter || a.classId === clsFilter._id)
        .map((a) => a.classId)
    );

    const [entries, classes, subjects, users] = await Promise.all([
      ctx.db.query("timetableEntries").take(500),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("subjects").take(500),
      ctx.db.query("users").take(200),
    ]);
    const classMap = new Map(classes.map((c) => [c._id, c]));
    const subjectMap = new Map(subjects.map((s) => [s._id, s]));
    const userMap = new Map(users.map((u) => [u._id, u]));

    return entries
      .filter((e) => allowedClassIds.has(e.classId))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime))
      .map((e) => {
        const c = classMap.get(e.classId);
        const s = subjectMap.get(e.subjectId);
        const t = userMap.get(e.teacherId);
        return {
          id: e._id,
          classId: e.classId,
          subjectId: e.subjectId,
          teacherId: e.teacherId,
          dayOfWeek: e.dayOfWeek,
          startTime: e.startTime,
          endTime: e.endTime,
          room: e.room ?? null,
          schoolClass: c ? { id: c._id, displayName: c.displayName } : null,
          subject: s ? { id: s._id, name: s.name, code: s.code } : null,
          teacher: t ? { id: t._id, name: t.name } : null,
        };
      });
  },
});

export const createTeacherTimetableEntry = internalMutation({
  args: {
    teacherId: v.string(),
    classId: v.string(),
    subjectId: v.string(),
    dayOfWeek: v.number(),
    startTime: v.string(),
    endTime: v.string(),
    room: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [teacher, cls, subj] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "schoolClasses", args.classId),
      resolveDoc(ctx, "subjects", args.subjectId),
    ]);
    if (!teacher || !cls || !subj) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", cls._id)
      )
      .first();
    if (!assignment || subj.classId !== cls._id) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: invalid class or subject for teacher",
      });
    }

    const now = Date.now();
    const id = await ctx.db.insert("timetableEntries", {
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      dayOfWeek: args.dayOfWeek,
      startTime: args.startTime,
      endTime: args.endTime,
      room: args.room,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      classId: cls._id,
      subjectId: subj._id,
      teacherId: teacher._id,
      dayOfWeek: args.dayOfWeek,
      startTime: args.startTime,
      endTime: args.endTime,
      room: args.room ?? null,
      schoolClass: { id: cls._id, displayName: cls.displayName },
      subject: { id: subj._id, name: subj.name, code: subj.code },
      teacher: { id: teacher._id, name: teacher.name },
    };
  },
});

export const updateTeacherTimetableEntry = internalMutation({
  args: {
    teacherId: v.string(),
    entryId: v.string(),
    subjectId: v.optional(v.string()),
    dayOfWeek: v.optional(v.number()),
    startTime: v.optional(v.string()),
    endTime: v.optional(v.string()),
    room: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const [teacher, entry] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "timetableEntries", args.entryId),
    ]);
    if (!entry) throw new ConvexError({ code: "NOT_FOUND", message: "Timetable entry not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", entry.classId)
      )
      .first();
    if (!assignment) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }

    const nextStart = args.startTime ?? entry.startTime;
    const nextEnd = args.endTime ?? entry.endTime;
    if (nextEnd <= nextStart) {
      throw new ConvexError({ code: "BAD_REQUEST", message: "endTime must be after startTime" });
    }

    let nextSubjectId = entry.subjectId;
    let nextTeacherId = entry.teacherId;
    if (args.subjectId !== undefined) {
      const subj = await resolveDoc(ctx, "subjects", args.subjectId);
      if (!subj || subj.classId !== entry.classId) {
        throw new ConvexError({ code: "BAD_REQUEST", message: "Subject does not belong to this class" });
      }
      nextSubjectId = subj._id;
      const subjectAssign = await ctx.db
        .query("teacherAssignments")
        .withIndex("by_teacher_class", (q) =>
          q.eq("teacherId", teacher._id).eq("classId", entry.classId)
        )
        .filter((q) => q.eq(q.field("subjectId"), subj._id))
        .first();
      nextTeacherId = subjectAssign?.teacherId ?? teacher._id;
    }

    const now = Date.now();
    await ctx.db.patch(entry._id, {
      subjectId: nextSubjectId,
      teacherId: nextTeacherId,
      ...(args.dayOfWeek !== undefined ? { dayOfWeek: args.dayOfWeek } : {}),
      ...(args.startTime !== undefined ? { startTime: args.startTime } : {}),
      ...(args.endTime !== undefined ? { endTime: args.endTime } : {}),
      ...(args.room !== undefined ? { room: args.room ?? undefined } : {}),
      updatedAt: now,
    });

    const fresh = (await ctx.db.get(entry._id))!;
    const [cls, subj, tUser] = await Promise.all([
      ctx.db.get(fresh.classId),
      ctx.db.get(fresh.subjectId),
      ctx.db.get(fresh.teacherId),
    ]);
    return {
      id: fresh._id,
      classId: fresh.classId,
      subjectId: fresh.subjectId,
      teacherId: fresh.teacherId,
      dayOfWeek: fresh.dayOfWeek,
      startTime: fresh.startTime,
      endTime: fresh.endTime,
      room: fresh.room ?? null,
      schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
      subject: subj ? { id: subj._id, name: subj.name, code: subj.code } : null,
      teacher: tUser ? { id: tUser._id, name: tUser.name } : null,
    };
  },
});

export const deleteTeacherTimetableEntry = internalMutation({
  args: { teacherId: v.string(), entryId: v.string() },
  handler: async (ctx, args) => {
    const [teacher, entry] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "timetableEntries", args.entryId),
    ]);
    if (!entry) throw new ConvexError({ code: "NOT_FOUND", message: "Timetable entry not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", entry.classId)
      )
      .first();
    if (!assignment) {
      throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });
    }
    await ctx.db.delete(entry._id);
    return { deleted: true };
  },
});

export const listTeacherLeaves = internalQuery({
  args: { teacherId: v.string(), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const teacher = await resolveDoc(ctx, "users", args.teacherId);
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignments = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) => q.eq("teacherId", teacher._id))
      .take(100);
    const assignedClassIds = new Set(assignments.map((a) => a.classId));

    const [leaves, classes, students] = await Promise.all([
      ctx.db.query("leaveApplications").order("desc").take(300),
      ctx.db.query("schoolClasses").take(200),
      ctx.db.query("students").take(1000),
    ]);
    const classMap = new Map(classes.map((c) => [c._id, c]));
    const studentMap = new Map(students.map((s) => [s._id, s]));

    return leaves
      .filter((l) => assignedClassIds.has(l.classId) && (!args.status || l.status === args.status))
      .map((l) => {
        const st = studentMap.get(l.studentId);
        const cls = classMap.get(l.classId);
        return {
          id: l._id,
          studentId: l.studentId,
          classId: l.classId,
          startDate: l.startDate,
          endDate: l.endDate,
          reason: l.reason,
          status: l.status,
          reviewedByUserId: l.reviewedByUserId ?? null,
          reviewRemarks: l.reviewRemarks ?? null,
          reviewedAt: isoOrNull(l.reviewedAt),
          createdAt: isoString(l.createdAt),
          student: st
            ? { id: st._id, schoolId: st.schoolId, name: st.name }
            : null,
          schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
        };
      });
  },
});

export const reviewTeacherLeave = internalMutation({
  args: {
    teacherId: v.string(),
    leaveId: v.string(),
    decision: v.union(v.literal("APPROVED"), v.literal("REJECTED")),
    reviewRemarks: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const [teacher, leave] = await Promise.all([
      resolveDoc(ctx, "users", args.teacherId),
      resolveDoc(ctx, "leaveApplications", args.leaveId),
    ]);
    if (!leave) throw new ConvexError({ code: "NOT_FOUND", message: "Leave request not found" });
    if (!teacher) throw new ConvexError({ code: "FORBIDDEN", message: "Forbidden" });

    const assignment = await ctx.db
      .query("teacherAssignments")
      .withIndex("by_teacher_class", (q) =>
        q.eq("teacherId", teacher._id).eq("classId", leave.classId)
      )
      .first();
    if (!assignment) {
      throw new ConvexError({
        code: "FORBIDDEN",
        message: "Forbidden: teacher is not assigned to this student's class",
      });
    }
    if (leave.status !== LEAVE_STATUSES.PENDING) {
      throw new ConvexError({
        code: "CONFLICT",
        message: "Leave application has already been reviewed",
      });
    }

    const now = Date.now();
    await ctx.db.patch(leave._id, {
      status: args.decision,
      reviewedByUserId: teacher._id,
      reviewRemarks: args.reviewRemarks,
      reviewedAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: teacher._id,
      actorRole: teacher.role,
      action: "LEAVE_REVIEWED",
      targetEntity: "LeaveApplication",
      targetId: leave._id,
      detailsJson: JSON.stringify({
        studentId: leave.studentId,
        classId: leave.classId,
        decision: args.decision,
      }),
      createdAt: now,
    });

    const [fresh, st, cls] = await Promise.all([
      ctx.db.get(leave._id),
      ctx.db.get(leave.studentId),
      ctx.db.get(leave.classId),
    ]);
    return {
      id: fresh!._id,
      studentId: fresh!.studentId,
      classId: fresh!.classId,
      startDate: fresh!.startDate,
      endDate: fresh!.endDate,
      reason: fresh!.reason,
      status: fresh!.status,
      reviewedByUserId: fresh!.reviewedByUserId ?? null,
      reviewRemarks: fresh!.reviewRemarks ?? null,
      reviewedAt: isoOrNull(fresh!.reviewedAt),
      student: st ? { id: st._id, schoolId: st.schoolId, name: st.name } : null,
      schoolClass: cls ? { id: cls._id, displayName: cls.displayName } : null,
    };
  },
});
