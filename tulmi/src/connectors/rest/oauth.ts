/**
 * SIGNING IN TO AN API APP, AND CALLING IT AS THE PERSON.
 *
 * google/oauth.ts, made general: the plain OAuth 2.0 authorization-code flow
 * with OUR client for that vendor (registered in its developer console, kept
 * in CONNECTOR_API_CLIENTS under the catalog id), PKCE S256 unless the spec
 * says the vendor cannot take it, and the signed state and callback route
 * every other sign-in uses:
 *
 *   POST /v1/connectors/:id/connect  beginApiOAuth()    -> the vendor's sign-in URL
 *   GET  /v1/connectors/callback     completeApiOAuth() <- the vendor sends them back
 *
 * Tokens are stored encrypted as JSON { access_token, refresh_token?,
 * expires_at?, scope, account? }. A token that expires is refreshed a minute
 * before it does, or once on a 401; one that never expires (Notion, Slack,
 * Todoist) is used until the vendor says 401, which means sign in again.
 * Every request goes through the egress guard (public addresses only, a size
 * cap, a timeout), and no token ever reaches a log or an error.
 */
import { createHash, randomBytes } from "node:crypto";
import type { ConnectorDef } from "../catalog.js";
import { decrypt, encrypt } from "../crypto.js";
import { egressFetchWith, type FetchLike } from "../egress.js";
import { ConnectorError, signState, verifyState } from "../oauth.js";
import type { ConnectorStore } from "../store.js";
import type { ApiSpec } from "./spec.js";

/** Each request to an app gets this long. */
const REQUEST_MS = 15_000;
/** Most of an answer that is read. */
const BODY_MAX = 2 * 1024 * 1024;
/** A token this close to running out is refreshed before it is used. */
const SKEW_MS = 60_000;

/** Our client at one vendor, from its developer console. */
export interface ApiClient { client_id: string; client_secret?: string }
export type ApiClients = Record<string, ApiClient>;

export interface ApiDeps {
  store: ConnectorStore;
  redirectUrl: string;
  clients: ApiClients;
  /** The spec of each API app, by catalog id. */
  specs: Readonly<Record<string, ApiSpec>>;
  fetchFn?: FetchLike;
}

export interface ApiTokens {
  access_token: string;
  refresh_token?: string;
  /** Epoch ms; absent for a token that does not expire. */
  expires_at?: number;
  scope: string;
  /** What was read about the account at sign-in (ApiSpec.account). */
  account?: Record<string, string>;
}

const guarded: FetchLike = egressFetchWith({ timeoutMs: REQUEST_MS, maxBytes: BODY_MAX });

export const isApiApp = (def: ConnectorDef | undefined): def is ConnectorDef =>
  !!def && def.kind === "native" && def.provider === "api";

const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

function specFor(d: Pick<ApiDeps, "specs">, def: ConnectorDef | undefined): ApiSpec {
  const spec = isApiApp(def) ? d.specs[def.id] : undefined;
  if (!spec) throw new ConnectorError("unsupported", `${def?.name ?? "That app"} can't be connected this way.`);
  return spec;
}

function clientFor(d: Pick<ApiDeps, "clients">, def: ConnectorDef): ApiClient {
  const c = d.clients[def.id];
  if (!c) throw new ConnectorError("not_configured", `${def.name} isn't set up on this server yet.`);
  return c;
}

/** Step one: the vendor's sign-in URL for this app's scopes. */
export async function beginApiOAuth(d: ApiDeps, userId: string, def: ConnectorDef, now = Date.now()): Promise<string> {
  const spec = specFor(d, def);
  const client = clientFor(d, def);
  const o = spec.oauth;
  const pkce = o.pkce !== false;
  const verifier = randomBytes(32).toString("base64url");
  // A fresh sign-in: whatever token there was is let go. The verifier is kept even without PKCE: it marks the sign-in as started.
  await d.store.upsertConnection(userId, def.id, { tokensEnc: null, verifierEnc: encrypt(verifier) });
  const url = new URL(o.authorizeUrl);
  const params = new URLSearchParams(url.search);
  for (const [k, v] of Object.entries({
    ...(o.extraAuthParams ?? {}),
    [o.clientIdParam ?? "client_id"]: client.client_id,
    redirect_uri: d.redirectUrl,
    response_type: "code",
    state: await signState(userId, def.id, now),
    ...(o.scopes.length ? { [o.scopeParam ?? "scope"]: o.scopes.join(o.scopeSeparator ?? " ") } : {}),
    ...(pkce ? { code_challenge: challengeOf(verifier), code_challenge_method: "S256" } : {}),
  })) params.set(k, v);
  url.search = params.toString();
  return url.toString();
}

/** A dotted path into JSON ("authed_user.access_token", "0.id"). */
export function at(json: unknown, path: string): unknown {
  let cur: any = json;
  for (const k of path.split(".")) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** POST to the vendor's token endpoint. */
async function tokenRequest(d: Pick<ApiDeps, "fetchFn">, spec: ApiSpec, client: ApiClient, form: Record<string, string>) {
  const o = spec.oauth;
  const basic = o.tokenAuth === "basic";
  const refreshing = form.grant_type === "refresh_token";
  const fields: Record<string, string> = { ...form, [o.clientIdParam ?? "client_id"]: client.client_id, ...(!basic && client.client_secret ? { client_secret: client.client_secret } : {}) };
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": o.tokenBody === "json" ? "application/json" : "application/x-www-form-urlencoded",
    ...(basic ? { authorization: `Basic ${Buffer.from(`${client.client_id}:${client.client_secret ?? ""}`).toString("base64")}` } : {}),
  };
  const res = await (d.fetchFn ?? guarded)(refreshing && o.refreshUrl ? o.refreshUrl : o.tokenUrl, {
    method: "POST", headers,
    body: o.tokenBody === "json" ? JSON.stringify(fields) : new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  const text = await res.text().catch(() => "");
  let json: Record<string, unknown> = {};
  try { json = text ? JSON.parse(text) : {}; } catch {
    // A few vendors still answer a form (GitHub without Accept, Facebook's old endpoints).
    json = Object.fromEntries(new URLSearchParams(text));
  }
  // Slack answers 200 with ok:false.
  const ok = res.ok && json.ok !== false;
  const inner = (o.tokenAt ? at(json, o.tokenAt) : json) as Record<string, unknown> | undefined;
  return { ok, status: res.status, json, token: inner ?? {} };
}

function tokensFrom(tok: Record<string, unknown>, json: Record<string, unknown>, now: number, prev?: ApiTokens): ApiTokens | null {
  const access = tok.access_token;
  if (typeof access !== "string" || !access) return null;
  const expiresIn = Number(tok.expires_in ?? json.expires_in);
  const refresh = typeof tok.refresh_token === "string" && tok.refresh_token ? tok.refresh_token : prev?.refresh_token;
  const scope = typeof tok.scope === "string" ? tok.scope : typeof json.scope === "string" ? json.scope : prev?.scope ?? "";
  return {
    access_token: access,
    ...(refresh ? { refresh_token: refresh } : {}),
    ...(Number.isFinite(expiresIn) && expiresIn > 0 ? { expires_at: now + expiresIn * 1000 } : {}),
    scope,
    ...(prev?.account ? { account: prev.account } : {}),
  };
}

/** Sign-in scopes no vendor lists among what was granted: they are about the sign-in, not about the person's things. */
const UNREPORTED = new Set(["offline_access", "openid", "profile", "email"]);

/** Was `scope` granted? Any case, and as Microsoft may report it, under its resource ("https://graph.microsoft.com/Mail.Send"). */
export function granted(grantedList: string, scope: string): boolean {
  if (UNREPORTED.has(scope)) return true;
  const want = scope.toLowerCase();
  return grantedList.split(/[\s,]+/).some((g) => {
    const s = g.toLowerCase();
    return s === want || s.endsWith(`/${want}`);
  });
}

/** Step two: the vendor sent the person back with a code. Returns who and which. */
export async function completeApiOAuth(
  d: ApiDeps,
  find: (id: string) => ConnectorDef | undefined,
  code: string,
  stateToken: string,
  now = Date.now(),
): Promise<{ userId: string; def: ConnectorDef }> {
  const { userId, connectorId } = await verifyState(stateToken, now);
  const def = find(connectorId);
  if (!isApiApp(def)) throw new ConnectorError("bad_state", "That app isn't available.");
  const spec = specFor(d, def);
  const client = clientFor(d, def);
  const conn = await d.store.getConnection(userId, def.id);
  // Single use, whatever happens next.
  await d.store.upsertConnection(userId, def.id, { verifierEnc: null });
  if (!conn?.verifierEnc) throw new ConnectorError("bad_state", "That sign-in was already used or never started. Start again from X0 Bot.");
  const verifier = decrypt(conn.verifierEnc);
  const r = await tokenRequest(d, spec, client, {
    grant_type: "authorization_code", code, redirect_uri: d.redirectUrl,
    ...(spec.oauth.pkce !== false ? { code_verifier: verifier } : {}),
  });
  const tokens = r.ok ? tokensFrom(r.token, r.json, now) : null;
  if (!tokens) throw new ConnectorError("failed", `${def.name} didn't accept the sign-in. Try connecting again.`);
  // A vendor that says what was granted, and left a box unticked: the tools would fail one by one, so say so now.
  if (tokens.scope) {
    if (spec.oauth.scopes.some((s) => !granted(tokens.scope, s))) {
      throw new ConnectorError("failed", `${def.name} needs every permission it asked for. Try connecting again and leave them all on.`);
    }
  }
  const fromToken: Record<string, string> = {};
  for (const [k, path] of Object.entries(spec.tokenFields ?? {})) {
    const v = at(r.token, path) ?? at(r.json, path);
    if (typeof v === "string" || typeof v === "number") fromToken[k] = String(v);
  }
  const read = spec.account ? await readAccount(d, spec, tokens.access_token, client) : {};
  if (Object.keys(fromToken).length || spec.account) tokens.account = { ...fromToken, ...read };
  await d.store.upsertConnection(userId, def.id, { tokensEnc: encrypt(JSON.stringify(tokens)) });
  return { userId, def };
}

/** What the calls need about the account, read once with the new token. */
async function readAccount(d: Pick<ApiDeps, "fetchFn">, spec: ApiSpec, token: string, client: ApiClient): Promise<Record<string, string>> {
  const res = await (d.fetchFn ?? guarded)(spec.account!.url, {
    headers: {
      authorization: `Bearer ${token}`, accept: "application/json", ...(spec.headers ?? {}),
      ...(spec.clientIdHeader ? { [spec.clientIdHeader]: client.client_id } : {}),
    },
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  const json = res.ok ? await res.json().catch(() => null) : null;
  const out: Record<string, string> = {};
  for (const [k, path] of Object.entries(spec.account!.fields)) {
    const v = at(json, path);
    if (typeof v !== "string" && typeof v !== "number") {
      throw new ConnectorError("failed", `${spec.app} didn't tell me which account this is. Try connecting again.`);
    }
    out[k] = String(v);
  }
  return out;
}

/** Disconnect, at the vendor's end, where it has a revoke endpoint. Best effort and silent. */
export async function revokeApiAccess(d: ApiDeps, userId: string, def: ConnectorDef): Promise<boolean> {
  try {
    const spec = isApiApp(def) ? d.specs[def.id] : undefined;
    const client = d.clients[def.id];
    if (!spec?.oauth.revokeUrl || !client) return false;
    const c = await d.store.getConnection(userId, def.id);
    if (!c?.tokensEnc) return false;
    const t = JSON.parse(decrypt(c.tokensEnc)) as ApiTokens;
    const basic = spec.oauth.tokenAuth === "basic";
    const res = await (d.fetchFn ?? guarded)(spec.oauth.revokeUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...(basic ? { authorization: `Basic ${Buffer.from(`${client.client_id}:${client.client_secret ?? ""}`).toString("base64")}` } : {}),
      },
      body: new URLSearchParams({
        token: t.refresh_token ?? t.access_token, client_id: client.client_id,
        ...(!basic && client.client_secret ? { client_secret: client.client_secret } : {}),
      }).toString(),
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Calls to one API app as one person: the stored token on every request,
 * refreshed before it expires and once more on a 401, and every failure
 * turned into a ConnectorError that can be said aloud.
 */
export class ApiSession {
  private readonly inflight = new Map<string, Promise<ApiTokens>>();

  constructor(private readonly o: { store: ConnectorStore; clients: ApiClients; fetchFn?: FetchLike; now?: () => number }) {}

  private now(): number { return (this.o.now ?? Date.now)(); }
  private get fetchFn(): FetchLike { return this.o.fetchFn ?? guarded; }

  async load(userId: string, connectorId: string): Promise<ApiTokens> {
    const c = await this.o.store.getConnection(userId, connectorId);
    if (!c?.tokensEnc) throw new ConnectorError("not_connected", "That app isn't connected.");
    try { return JSON.parse(decrypt(c.tokensEnc)) as ApiTokens; } catch { throw new ConnectorError("needs_reconnect", "Sign in again."); }
  }

  private refresh(spec: ApiSpec, userId: string, stale: string): Promise<ApiTokens> {
    const key = `${userId}|${spec.id}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = (async () => {
      const cur = await this.load(userId, spec.id);
      if (cur.access_token !== stale && (cur.expires_at ?? Infinity) - SKEW_MS > this.now()) return cur;
      // Nothing to refresh with: only a new sign-in helps.
      if (!cur.refresh_token) throw new ConnectorError("needs_reconnect", `${spec.app} needs you to sign in again.`);
      const client = this.o.clients[spec.id];
      if (!client) throw new ConnectorError("not_configured", `${spec.app} isn't set up on this server yet.`);
      const r = await tokenRequest({ fetchFn: this.fetchFn }, spec, client, { grant_type: "refresh_token", refresh_token: cur.refresh_token });
      const next = r.ok ? tokensFrom(r.token, r.json, this.now(), cur) : null;
      if (!next) {
        if (r.status === 400 || r.status === 401) throw new ConnectorError("needs_reconnect", `${spec.app} needs you to sign in again.`);
        throw new ConnectorError("failed", `${spec.app} ran into a problem.`);
      }
      await this.o.store.upsertConnection(userId, spec.id, { tokensEnc: encrypt(JSON.stringify(next)) });
      return next;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /** One request. Returns the parsed JSON body ({} for an empty one, { text } for a body that is not JSON). */
  async request(
    spec: ApiSpec, userId: string, url: string,
    init: { method?: string; body?: string; contentType?: string; notFound?: string } = {},
  ): Promise<unknown> {
    let tokens = await this.load(userId, spec.id);
    if (tokens.expires_at !== undefined && tokens.expires_at - SKEW_MS <= this.now()) tokens = await this.refresh(spec, userId, tokens.access_token);
    const send = (token: string) => this.fetchFn(url, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`, accept: "application/json", ...(spec.headers ?? {}),
        ...(spec.clientIdHeader && this.o.clients[spec.id] ? { [spec.clientIdHeader]: this.o.clients[spec.id]!.client_id } : {}),
        ...(init.body !== undefined ? { "content-type": init.contentType ?? "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: init.body } : {}),
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    let res = await send(tokens.access_token);
    if (res.status === 401) {
      tokens = await this.refresh(spec, userId, tokens.access_token);
      res = await send(tokens.access_token);
    }
    const text = await res.text().catch(() => "");
    let body: any = {};
    if (text) { try { body = JSON.parse(text); } catch { body = { text: text.slice(0, 4000) }; } }
    // Slack answers 200 with ok:false and the reason in `error`.
    if (res.ok && body?.ok !== false) return body;
    throw apiError(res.ok ? 400 : res.status, body, spec.app, init.notFound);
  }
}

/** A failed answer as a ConnectorError in plain words. The vendor's own text is not repeated. */
export function apiError(status: number, body: any, app: string, notFound?: string): ConnectorError {
  const reason = JSON.stringify(body ?? {}).slice(0, 2000);
  if (status === 401 || /invalid_auth|token_revoked|token_expired|not_authed/.test(reason)) {
    return new ConnectorError("needs_reconnect", `${app} needs you to sign in again.`);
  }
  if (status === 404 || status === 410) return new ConnectorError("rejected", notFound ?? `I couldn't find that in ${app}.`);
  if (status === 429 || /rate.?limit|ratelimited/i.test(reason)) return new ConnectorError("failed", `${app} is busy right now. Try again in a minute.`);
  if (status === 403) {
    return /scope|insufficient|missing_scope|permission/i.test(reason)
      ? new ConnectorError("needs_reconnect", `${app} needs you to sign in again.`)
      : new ConnectorError("rejected", `${app} wouldn't let me do that.`);
  }
  if (status === 400 || status === 409 || status === 412 || status === 422) return new ConnectorError("rejected", `${app} didn't accept that.`);
  return new ConnectorError("failed", `${app} ran into a problem.`);
}
