# EduSync — Security-Hardened School Management System

**Live Preview:** https://edusync-academy-portal.vercel.app

EduSync is a full-stack, mobile-responsive School ERP built with Next.js 15 (App Router), React 19, TypeScript (strict mode), **Convex** (`convex/`), and Tailwind CSS. It combines payment-gated online admissions with atomic School ID issuance, dynamic NPCI-compliant UPI QR fee collection, dual-mode WhatsApp parent automation, instant public result lookup, role-based portals, study modules, and server-graded timed MCQ exams.

---

## Core Features

### 1. Payment-Gated Online Admissions (`/admission`)
- Public admission form with private document upload (birth certificate & student photo, validated by MIME + magic bytes, max 5 MB).
- Creates a `PENDING_PAYMENT` application and renders an NPCI UPI QR checkout screen (`upi://pay?...`).
- Supports Razorpay/Cashfree HMAC-SHA256 webhooks, Manual UTR submission with Admin verification, and an environment-gated Demo Payment simulator.
- **Atomic Settlement (`convex/dataAdmissionsPayments.ts`)**: Generates a sequential School ID (`SCH-<YEAR>-<4-DIGIT-SEQ>`), provisions Parent/Student credentials with forced first-login password change, confirms the application, generates downloadable PDF Admission Receipt & Digital Student ID Card, and dispatches a WhatsApp welcome message.

### 2. Instant Public Result Lookup (`/results`)
- Clean lookup by Student School ID (e.g., `SCH-2026-0001`) showing subject-wise marks, grades, percentage, pass/fail status, remarks, and downloadable Printable Marksheet PDF.
- Includes an Admin privacy toggle (`requireDobForResults`) to optionally enforce School ID + Date of Birth verification (submitted via `POST`, never in URL query strings).
- Protected by Upstash distributed rate limiting and omits sensitive PII (address, phone, fee dues).

### 3. WhatsApp Automation & Month-End Fee Dispatch
- **Dual-Mode Service (`src/lib/whatsapp.ts`)**: Uses Meta WhatsApp Cloud API utility templates when `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set, and defaults to a persisted **WhatsApp Outbox Simulator** (`whatsAppLogs`) viewable in `/admin` when unset.
- **Daily Attendance Alerts**: Sends personalized attendance updates (`PRESENT` / `ABSENT` / `LATE`) while respecting approved `ON_LEAVE` statuses.
- **Month-End Fee Blast (`/api/cron/month-end-fees`)**: Protected via `CRON_SECRET` Bearer verification (`crypto.timingSafeEqual`) and scheduled in [vercel.json](./vercel.json) to scan unpaid fees and send itemized UPI QR fee notices.

### 4. Three Role-Based Dashboards
- **Admin (`/admin`)**: Executive analytics (Recharts), admission/UTR approval & document viewer, class/subject/term/teacher management, fee & UPI configuration, notice board & WhatsApp broadcasts, live WhatsApp Outbox Simulator, user account lock/unlock, and immutable `AuditLog` viewer.
- **Teacher (`/teacher`)**: Scoped class attendance with one-click WhatsApp notification, bulk inline marks entry & publishing, study module publisher (notes, PDFs, YouTube embeds), timed MCQ test builder & analytics, homework, timetable, and leave approvals.
- **Parent / Student (`/portal`)**: Digital Student ID Card PDF, attendance calendar & leave applications, monthly fee ledger with dynamic UPI QR & PDF receipts, term marksheets & trends, study modules with completion progress (`/portal/modules`), and timed MCQ test runner (`/portal/tests`).

---

## Security Architecture

- **Authentication & Sessions**: `bcryptjs` (cost factor 12), HS256 JWT stored in `httpOnly`, `SameSite=Lax`, `Secure` (production) cookies (`src/lib/auth.ts`), forced temporary password change, 5-attempt failed login/password-change lockout (`423 Locked`), and purpose-scoped tokens (`admission_access`, `admission_receipt`).
- **RBAC & IDOR Defense**: Server-side role checks and object-level ownership guards (`getOwnedStudentOrThrow`, `assertTeacherClassAccess`, `assertTeacherSubjectAccess` in `src/lib/rbac.ts`), reinforced inside internal Convex queries and mutations.
- **Payment & Webhook Integrity**: `crypto.timingSafeEqual` signature verification, idempotent transaction locks, strict server-derived fee amounts, and `NODE_ENV !== "production" || ENABLE_DEMO_PAYMENTS === "true"` gating on demo payments.
- **Exam Anti-Cheat**: Strips `correctOption` and `explanation` from start payloads, grades exclusively server-side, enforces duration + 30s grace period, and tracks tab switches.
- **Input, Upload, CSRF & Headers**: Strict `.strict()` Zod schemas, typed Convex queries/indexes (`convex/schema.ts`), YouTube hostname allowlist (`src/lib/sanitize.ts`), `Origin`/`Referer`/`Sec-Fetch-Site` CSRF validation (`src/lib/csrf.ts`), magic-byte upload checks stored in private Vercel Blob in production (or private local directory outside `public/` in dev), trusted proxy IP + Upstash Redis fail-closed rate limiting (`src/lib/rate-limit.ts`), nonce-based CSP and security headers in [src/middleware.ts](./src/middleware.ts) and [next.config.ts](./next.config.ts), and append-only `auditLogs`.

---

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript (strict mode)
- **Styling & UI**: Tailwind CSS (`Roboto Condensed` white theme), Lucide Icons, Recharts
- **Backend & Database**: Convex (`convex/schema.ts`, internal queries & mutations, real-time subscriptions) on Convex Free Plan
- **Validation & Docs**: Zod, `pdf-lib`, `qrcode`, `jose`, `bcryptjs`
- **Testing**: Vitest (API, schema & security regression suite) & Playwright (8 end-to-end workflows)

---

## Local Development Setup

### 1. Install Dependencies & Configure Environment
```bash
npm install
cp .env.example .env.local
```
Set `SESSION_SECRET` and `CRON_SECRET` in `.env.local` with 32+ character random strings.

### 2. Initialize Convex Dev Deployment & Seed Demo Data
```bash
npx convex dev --once
npm run db:seed:dev
npm run dev
```
Open http://localhost:3000.

> **Production Safety**: `seedDev:wipeAndSeedFullDevDataset` and `scripts/seed-convex-dev.ts` refuse to execute when `VERCEL_ENV` is set, `NODE_ENV === "production"`, `CONVEX_CLOUD_ENV === "production"`, or `EDUSYNC_DEV_SEED !== "true"`. Never run destructive demo seeds against staging or production deployments. Demo quick-fill credentials on `/login` are restricted to local development (`ENABLE_DEMO_PAYMENTS="true"`).

---

## Verification & Testing

```bash
# TypeScript check
npx tsc --noEmit

# ESLint
npm run lint

# Vitest security, Convex schema & API integration suite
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
| `CONVEX_DEPLOYMENT` | Local Convex dev deployment identifier (managed by `npx convex dev`) |
| `NEXT_PUBLIC_CONVEX_URL` | Convex deployment HTTPS URL (Dev locally, Prod on Vercel) |
| `CONVEX_DEPLOY_KEY` | Server-only Convex deploy key used to execute internal functions and deploy schemas |
| `CONVEX_JWT_ISSUER` | Canonical origin URL used for JWKS/JWT issuer verification |
| `CONVEX_JWT_KEY_ID` | Optional RSA key ID (`kid`) published on `/.well-known/jwks.json` |
| `CONVEX_JWT_PRIVATE_KEY` | Server-only PKCS8 RS256 private key used by `GET /api/auth/convex-token` (never exposed to clients) |
| `CONVEX_JWT_PUBLIC_JWK` | Public RSA JWK JSON served on `/.well-known/jwks.json` (private parameters strictly rejected) |
| `SESSION_SECRET` | 32+ char HS256 signing secret for session & admission tokens |
| `CRON_SECRET` | 32+ char Bearer secret protecting `/api/cron/month-end-fees` |
| `SCHOOL_NAME`, `SCHOOL_UPI_ID`, `SCHOOL_PAYEE_NAME` | School branding and NPCI UPI QR payee metadata |
| `APP_URL` | Base canonical URL used for CSRF origin validation and portal links |
| `ENABLE_DEMO_PAYMENTS` | Set `"true"` only for local dev/demo testing; strictly disabled in live production |
| `EDUSYNC_DEV_SEED` | Explicit local opt-in (`"true"`) required before resetting local dev data |
| `INITIAL_ADMIN_EMAIL` | Optional email default for `npm run db:bootstrap:prod` (password is entered via hidden interactive prompt) |
| `UPLOAD_STORAGE_DIR` | Local private upload path outside `public/` |
| `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID` | Private Vercel Blob store credentials (required in production for file uploads) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST (or Vercel Marketplace `KV_REST_API_*`) credentials for distributed fail-closed rate limiting & revocation |
| `RAZORPAY_WEBHOOK_SECRET`, `CASHFREE_WEBHOOK_SECRET` | Optional HMAC-SHA256 gateway webhook verification secrets |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_LANG` | Optional Meta WhatsApp Cloud API credentials (uses Outbox Simulator when blank) |

---

## Backup Verification & Migration Integrity

No active runtime `DATABASE_URL` is required. Historical Prisma JSON backups can be validated safely without modifying Convex:

```bash
# Side-effect-free integrity & financial reconciliation dry-run
npx tsx scripts/migrate-prisma-to-convex.ts ./storage/backups/<backup>.json --dry-run

# Resumable idempotent migration with retry backoff and checkpoint file
npx tsx scripts/migrate-prisma-to-convex.ts ./storage/backups/<backup>.json --checkpoint ./storage/backups/migration-checkpoint.json
```

---

## Production Deployment (Vercel + Convex Free Plan)

EduSync uses **Vercel** for the Next.js frontend/API routes and **Convex** (`prod`) for its managed database and server functions (designed for Convex Free Plan limits: 1M function calls/month, 0.5 GB storage, 1 GB bandwidth, S16 concurrency; monitor usage and upgrade before heavy school-wide real-time traffic or large PDF archives).

1. Configure required production environment variables in Vercel (`NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOY_KEY` for production, `CONVEX_JWT_ISSUER`, optional `CONVEX_JWT_KEY_ID` / `CONVEX_JWT_PRIVATE_KEY` / `CONVEX_JWT_PUBLIC_JWK`, `SESSION_SECRET`, `CRON_SECRET`, `APP_URL`, `ENABLE_DEMO_PAYMENTS=false`, `UPSTASH_REDIS_REST_URL` / `KV_REST_API_URL`, `UPSTASH_REDIS_REST_TOKEN` / `KV_REST_API_TOKEN`, `BLOB_READ_WRITE_TOKEN`). Do **not** set obsolete `DATABASE_URL` in production.
2. Deploy Convex functions to Production:
   ```bash
   npx convex deploy --yes
   ```
3. Provision the initial Production administrator account once using the **hidden interactive password prompt** (never pass passwords on the command line; refuses duplicates across both active and inactive ADMIN accounts):
   ```bash
   npm run db:bootstrap:prod
   ```
4. Deploy the Next.js frontend & API routes to Vercel (`git push origin main`).
