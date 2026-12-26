/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as admissions from "../admissions.js";
import type * as auth from "../auth.js";
import type * as bootstrap from "../bootstrap.js";
import type * as constants from "../constants.js";
import type * as crons from "../crons.js";
import type * as dataAdmin from "../dataAdmin.js";
import type * as dataAdmissionsPayments from "../dataAdmissionsPayments.js";
import type * as dataCore from "../dataCore.js";
import type * as dataPortal from "../dataPortal.js";
import type * as dataStudentLifecycle from "../dataStudentLifecycle.js";
import type * as dataTeacher from "../dataTeacher.js";
import type * as lib_rbac from "../lib/rbac.js";
import type * as lib_resolve from "../lib/resolve.js";
import type * as lib_server from "../lib/server.js";
import type * as migration from "../migration.js";
import type * as orphanCleanup from "../orphanCleanup.js";
import type * as portal from "../portal.js";
import type * as realtime from "../realtime.js";
import type * as results from "../results.js";
import type * as seedDev from "../seedDev.js";
import type * as settings from "../settings.js";
import type * as teacher from "../teacher.js";
import type * as testHelpers from "../testHelpers.js";
import type * as tests from "../tests.js";
import type * as whatsapp from "../whatsapp.js";
import type * as whatsappQueue from "../whatsappQueue.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  admissions: typeof admissions;
  auth: typeof auth;
  bootstrap: typeof bootstrap;
  constants: typeof constants;
  crons: typeof crons;
  dataAdmin: typeof dataAdmin;
  dataAdmissionsPayments: typeof dataAdmissionsPayments;
  dataCore: typeof dataCore;
  dataPortal: typeof dataPortal;
  dataStudentLifecycle: typeof dataStudentLifecycle;
  dataTeacher: typeof dataTeacher;
  "lib/rbac": typeof lib_rbac;
  "lib/resolve": typeof lib_resolve;
  "lib/server": typeof lib_server;
  migration: typeof migration;
  orphanCleanup: typeof orphanCleanup;
  portal: typeof portal;
  realtime: typeof realtime;
  results: typeof results;
  seedDev: typeof seedDev;
  settings: typeof settings;
  teacher: typeof teacher;
  testHelpers: typeof testHelpers;
  tests: typeof tests;
  whatsapp: typeof whatsapp;
  whatsappQueue: typeof whatsappQueue;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
