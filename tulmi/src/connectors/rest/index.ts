/**
 * THE API APPS: every app we reach through its official REST API, by catalog
 * id. Each is one spec in apps/; the engine (engine.ts) runs them all.
 */
import type { ConnectorDef } from "../catalog.js";
import type { NativeConnector } from "../native.js";
import type { ConnectorStore } from "../store.js";
import type { FetchLike } from "../egress.js";
import { API_SPECS } from "./apps/index.js";
import { apiConnector } from "./engine.js";
import { ApiSession, isApiApp, type ApiClients } from "./oauth.js";

export interface ApiOptions {
  store: ConnectorStore;
  clients: ApiClients;
  fetchFn?: FetchLike;
  now?: () => number;
}

/** The API apps among `catalog`, built. */
export function buildApiApps(catalog: readonly ConnectorDef[], o: ApiOptions): Record<string, NativeConnector> {
  const session = new ApiSession(o);
  const out: Record<string, NativeConnector> = {};
  for (const def of catalog) {
    const spec = isApiApp(def) ? API_SPECS[def.id] : undefined;
    if (spec) out[def.id] = apiConnector(spec, session);
  }
  return out;
}

export { API_SPECS };
export { beginApiOAuth, completeApiOAuth, revokeApiAccess, isApiApp, type ApiClients, type ApiClient } from "./oauth.js";
export type { ApiSpec, ApiTool, ApiParam } from "./spec.js";
