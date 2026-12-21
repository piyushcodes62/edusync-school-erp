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
import type * as lib_rbac from "../lib/rbac.js";
import type * as lib_server from "../lib/server.js";
import type * as migration from "../migration.js";
import type * as portal from "../portal.js";
import type * as realtime from "../realtime.js";
import type * as results from "../results.js";
import type * as seedDev from "../seedDev.js";
import type * as settings from "../settings.js";
import type * as teacher from "../teacher.js";
import type * as tests from "../tests.js";
import type * as whatsapp from "../whatsapp.js";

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
  "lib/rbac": typeof lib_rbac;
  "lib/server": typeof lib_server;
  migration: typeof migration;
  portal: typeof portal;
  realtime: typeof realtime;
  results: typeof results;
  seedDev: typeof seedDev;
  settings: typeof settings;
  teacher: typeof teacher;
  tests: typeof tests;
  whatsapp: typeof whatsapp;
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
