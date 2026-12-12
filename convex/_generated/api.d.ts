/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as analytics from "../analytics.js";
import type * as analyticsShared from "../analyticsShared.js";
import type * as auth from "../auth.js";
import type * as aws from "../aws.js";
import type * as businesses from "../businesses.js";
import type * as cashClosures from "../cashClosures.js";
import type * as cleanup from "../cleanup.js";
import type * as crons from "../crons.js";
import type * as gmail from "../gmail.js";
import type * as gmailActions from "../gmailActions.js";
import type * as gmailData from "../gmailData.js";
import type * as historicalAnalytics from "../historicalAnalytics.js";
import type * as http from "../http.js";
import type * as imports from "../imports.js";
import type * as inventory from "../inventory.js";
import type * as inventoryCatalog from "../inventoryCatalog.js";
import type * as inventoryForecast from "../inventoryForecast.js";
import type * as inventoryPurchases from "../inventoryPurchases.js";
import type * as processor from "../processor.js";
import type * as settings from "../settings.js";
import type * as storage from "../storage.js";
import type * as users from "../users.js";
import type * as vendty from "../vendty.js";
import type * as vendtyActions from "../vendtyActions.js";
import type * as vendtyCloud from "../vendtyCloud.js";
import type * as vendtyCloudData from "../vendtyCloudData.js";
import type * as vendtyHttp from "../vendtyHttp.js";
import type * as workflows from "../workflows.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  analytics: typeof analytics;
  analyticsShared: typeof analyticsShared;
  auth: typeof auth;
  aws: typeof aws;
  businesses: typeof businesses;
  cashClosures: typeof cashClosures;
  cleanup: typeof cleanup;
  crons: typeof crons;
  gmail: typeof gmail;
  gmailActions: typeof gmailActions;
  gmailData: typeof gmailData;
  historicalAnalytics: typeof historicalAnalytics;
  http: typeof http;
  imports: typeof imports;
  inventory: typeof inventory;
  inventoryCatalog: typeof inventoryCatalog;
  inventoryForecast: typeof inventoryForecast;
  inventoryPurchases: typeof inventoryPurchases;
  processor: typeof processor;
  settings: typeof settings;
  storage: typeof storage;
  users: typeof users;
  vendty: typeof vendty;
  vendtyActions: typeof vendtyActions;
  vendtyCloud: typeof vendtyCloud;
  vendtyCloudData: typeof vendtyCloudData;
  vendtyHttp: typeof vendtyHttp;
  workflows: typeof workflows;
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

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  workflow: import("@convex-dev/workflow/_generated/component.js").ComponentApi<"workflow">;
};
