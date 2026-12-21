# EduSync — Security-Hardened School Management System

**Live Preview:** https://edusync-academy-portal.vercel.app

EduSync is a full-stack, mobile-responsive School ERP built with Next.js (App Router), TypeScript (strict mode), Prisma ORM, and Tailwind CSS. It combines payment-gated online admissions with atomic School ID issuance, dynamic NPCI-compliant UPI QR fee collection, dual-mode WhatsApp parent automation, instant public result lookup, role-based portals, study modules, and server-graded timed MCQ exams.

---

## Core Features

### 1. Payment-Gated Online Admissions (`/admission`)
- Public admission form with private document upload (birth certificate & student photo, validated by MIME + magic bytes, max 5 MB).
- Creates a `PENDING_PAYMENT` application and renders an NPCI UPI QR checkout screen (`upi://pay?...`).
- Supports Razorpay/Cashfree HMAC-SHA256 webhooks, Manual UTR submission with Admin verification, and an environment-gated Demo Payment simulator.
- **Atomic Settlement (`prisma.$transaction`)**: Generates a sequential School ID (`SCH-<YEAR>-<4-DIGIT-SEQ>`), provisions Parent/Student credentials with forced first-login password change, confirms the application, generates downloadable PDF Admission Receipt & Digital Student ID Card, and dispatches a WhatsApp welcome message.

### 2. Instant Public Result Lookup (`/results`)
- Clean lookup by Student School ID (e.g., `SCH-2026-0001`) showing subject-wise marks, grades, percentage, pass/fail status, remarks, and downloadable Printable Marksheet PDF.
- Includes an Admin privacy toggle (`requireDobForResults`) to optionally enforce School ID + Date of Birth verification.
- Protected by IP-based rate limiting and omits sensitive PII (address, phone, fee dues).

### 3. WhatsApp Automation & Month-End Fee Dispatch
- **Dual-Mode Service (`src/lib/whatsapp.ts`)**: Uses Meta WhatsApp Cloud API utility templates when `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set, and defaults to a persisted **WhatsApp Outbox Simulator** (`WhatsAppLog`) viewable in `/admin` when unset.
- **Daily Attendance Alerts**: Sends personalized attendance updates (`PRESENT` / `ABSENT` / `LATE`) while respecting approved `ON_LEAVE` statuses.
- **Month-End Fee Blast (`/api/cron/month-end-fees`)**: Protected via `CRON_SECRET` Bearer verification (`crypto.timingSafeEqual`) and scheduled in [vercel.json](./vercel.json) to scan unpaid fees and send itemized UPI QR fee notices.

### 4. Three Role-Based Dashboards
- **Admin (`/admin`)**: Executive analytics (Recharts), admission/UTR approval & document viewer, class/subject/term/teacher management, fee & UPI configuration, notice board & WhatsApp broadcasts, live WhatsApp Outbox Simulator, user account lock/unlock, and immutable `AuditLog` viewer.
- **Teacher (`/teacher`)**: Scoped class attendance with one-click WhatsApp notification, bulk inline marks entry & publishing, study module publisher (notes, PDFs, YouTube embeds), timed MCQ test builder & analytics, homework, timetable, and leave approvals.
- **Parent / Student (`/portal`)**: Digital Student ID Card PDF, attendance calendar & leave applications, monthly fee ledger with dynamic UPI QR & PDF receipts, term marksheets & trends, study modules with completion progress (`/portal/modules`), and timed MCQ test runner (`/portal/tests`).

---

## Security Architecture

- **Authentication & Sessions**: `bcryptjs` (cost factor 12), HS256 JWT stored in `httpOnly`, `SameSite=Lax`, `Secure` (production) cookies (`src/lib/auth.ts`), forced temporary password change, 5-attempt failed login/password-change lockout (`423 Locked`), and purpose-scoped tokens (`admission_access`, `admission_receipt`).
- **RBAC & IDOR Defense**: Server-side role checks and object-level ownership guards (`getOwnedStudentOrThrow`, `assertTeacherClassAccess`, `assertTeacherSubjectAccess` in `src/lib/rbac.ts`).
- **Payment & Webhook Integrity**: `crypto.timingSafeEqual` signature verification, idempotent transaction locks, strict server-derived fee amounts, and `NODE_ENV !== "production" || ENABLE_DEMO_PAYMENTS === "true"` gating on demo payments.
- **Exam Anti-Cheat**: Strips `correctOption` and `explanation` from start payloads, grades exclusively server-side, enforces duration + 30s grace period, and tracks tab switches.
- **Input, Upload, CSRF & Headers**: Strict `.strict()` Zod schemas, Prisma parameterized queries, YouTube hostname allowlist (`src/lib/sanitize.ts`), `Origin`/`Referer`/`Sec-Fetch-Site` CSRF validation (`src/lib/csrf.ts`), magic-byte upload checks stored outside `public/`, `x-vercel-forwarded-for`-aware sliding-window rate limiting (`src/lib/rate-limit.ts`), security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `CSP`) in [next.config.ts](./next.config.ts), and append-only `AuditLog`.

---

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript (strict mode)
- **Styling & UI**: Tailwind CSS (`Roboto Condensed` white theme), Lucide Icons, Recharts
- **Database & ORM**: Prisma ORM (SQLite `prisma/schema.prisma` locally, PostgreSQL `prisma/schema.postgresql.prisma` on Vercel/Neon)
- **Validation & Docs**: Zod, `pdf-lib`, `qrcode`, `jose`, `bcryptjs`
- **Testing**: Vitest (API & security regression suite) & Playwright (end-to-end suite)

---

## Local Development Setup

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env
```
Update `SESSION_SECRET` and `CRON_SECRET` in `.env` with 32+ character random strings. Local development defaults to SQLite (`DATABASE_URL="file:./dev.db"`).

### 2. Push Schema & Seed Local Development Demo Data
```bash
npx prisma db push
npm run db:seed:dev
npm run dev
```
Open http://localhost:3000.

> **Production Safety**: `prisma/seed.ts` refuses to run unless `EDUSYNC_DEV_SEED=true` is explicitly set in a non-production environment (`NODE_ENV !== "production"` and `VERCEL_ENV` unset). Never run destructive demo seeds against staging or production databases. In local development (`ENABLE_DEMO_PAYMENTS="true"`), sample quick-fill demo accounts are displayed directly on `/login` and disabled automatically in production.

---

## Verification & Testing

```bash
# TypeScript check
npx tsc --noEmit

# ESLint
npm run lint

# Vitest security & API integration suite
npm test

# Production build
npm run build

# Playwright end-to-end suite (8 workflows)
npm run test:e2e
```

---

## Environment Variables (`.env.example`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLite (`file:./dev.db`) locally or PostgreSQL URI in production |
| `SESSION_SECRET` | 32+ char HS256 signing secret for session & admission tokens |
| `CRON_SECRET` | 32+ char Bearer secret protecting `/api/cron/month-end-fees` |
| `SCHOOL_NAME`, `SCHOOL_UPI_ID`, `SCHOOL_PAYEE_NAME` | School branding and NPCI UPI QR payee metadata |
| `APP_URL` | Base canonical URL used for CSRF origin validation and portal links |
| `ENABLE_DEMO_PAYMENTS` | Set `"true"` only for local dev/demo testing; strictly disabled in live production |
| `EDUSYNC_DEV_SEED` | Explicit local opt-in (`"true"`) required before `prisma/seed.ts` will reset local demo data |
| `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` | One-time credentials read by `npm run db:bootstrap:prod` if zero admin users exist |
| `UPLOAD_STORAGE_DIR` | Local private upload path outside `public/` |
| `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID` | Private Vercel Blob store credentials (required in production for file uploads) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST credentials for distributed fail-closed rate limiting & revocation (required in production) |
| `RAZORPAY_WEBHOOK_SECRET`, `CASHFREE_WEBHOOK_SECRET` | Optional HMAC-SHA256 gateway webhook verification secrets |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_LANG` | Optional Meta WhatsApp Cloud API credentials (uses Outbox Simulator when blank) |

---

## Vercel Deployment (Safe Non-Destructive Setup)

The repository includes [vercel.json](./vercel.json) configured to generate the PostgreSQL Prisma Client (`prisma/schema.postgresql.prisma`) before `npm run build` and trigger `/api/cron/month-end-fees` via Vercel Cron.

1. Configure production environment variables in the Vercel Dashboard (`DATABASE_URL`, `SESSION_SECRET`, `CRON_SECRET`, `APP_URL`, `ENABLE_DEMO_PAYMENTS=false`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `BLOB_READ_WRITE_TOKEN`).
2. Push the PostgreSQL schema and initialize **only** school settings + an initial uniquely credentialed administrator (non-destructive; never wipes records or seeds demo accounts):

```bash
npm run db:push:postgres
INITIAL_ADMIN_EMAIL="principal@yourschool.org" INITIAL_ADMIN_PASSWORD="<strong-unique-password>" npm run db:bootstrap:prod
```


---

## Convex Backend Migration & Free-Plan Setup

EduSync includes a complete Convex backend (`convex/`) designed to start within **Convex Free Plan** limits (1M function calls/month, 0.5 GB database storage, 1 GB bandwidth/egress, S16 concurrency caps) alongside non-destructive backup and migration tooling:

```bash
# 1. Authenticate & initialize a development Convex deployment
npx convex dev --once --configure=new

# 2. Back up existing Prisma data before migrating
npm run db:backup

# 3. Migrate records idempotently from backup JSON or Prisma DB into Convex
NEXT_PUBLIC_CONVEX_URL="<your-convex-url>" CONVEX_DEPLOY_KEY="<your-deploy-key>" npm run db:migrate:convex ./storage/backups/<backup-file>.json

# 4. Provision initial production admin (non-destructive; never deletes rows)
NEXT_PUBLIC_CONVEX_URL="<your-convex-url>" CONVEX_DEPLOY_KEY="<your-deploy-key>" INITIAL_ADMIN_EMAIL="principal@yourschool.org" INITIAL_ADMIN_PASSWORD="<strong-unique-password>" npm run convex:bootstrap:admin
```
