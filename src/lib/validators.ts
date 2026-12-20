import { z } from "zod";

export const e164PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, "Phone number must be in E.164 format (e.g. +919876543210)");

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
  .refine((val) => {
    const [yStr, mStr, dStr] = val.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const day = Number(dStr);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() + 1 === month &&
      date.getUTCDate() === day
    );
  }, "Invalid calendar date");

export const billingMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Billing month must be in YYYY-MM format");

export const timeSlotSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in HH:MM 24-hour format");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must not exceed 128 characters")
  .refine((pw) => /[A-Z]/.test(pw), "Password must contain at least one uppercase letter")
  .refine((pw) => /[a-z]/.test(pw), "Password must contain at least one lowercase letter")
  .refine((pw) => /\d/.test(pw), "Password must contain at least one digit")
  .refine(
    (pw) => /[^A-Za-z0-9]/.test(pw),
    "Password must contain at least one special character"
  );

export const utrSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[A-Z0-9]{8,32}$/, "UTR number must be 8 to 32 alphanumeric characters")
  );

export const schoolIdSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[A-Z]{2,8}-\d{4}-\d{4,6}$/, "Invalid School ID format (e.g. SCH-2026-0001)")
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Invalid email address")
  .max(254);

export const nonEmptyStringSchema = z
  .string()
  .trim()
  .min(1, "Field cannot be empty")
  .max(500, "Field exceeds maximum length");

export const idParamSchema = z
  .string()
  .trim()
  .min(1, "ID is required")
  .max(128);
