/**
 * AN API SPEC, RUN: the native connector every API app is.
 *
 * tools() is the spec's tools, each with an input schema made from its
 * params, and the risk we declared. call() checks the arguments against the
 * spec (a path argument is one URL segment, a string is cut to its size, an
 * enum is one of its values), builds the request, sends it as the person
 * through ApiSession, and cuts the answer down to the keys the spec keeps
 * before anyone reads it.
 */
import { RESULT_MAX, type CallOutcome } from "../client.js";
import type { Args, NativeConnector, NativeTool } from "../native.js";
import { ConnectorError } from "../oauth.js";
import type { ApiSession } from "./oauth.js";
import type { ApiParam, ApiSpec, ApiTool } from "./spec.js";

const STRING_MAX = 4000;
/** Most items of a list that are kept. */
const LIST_MAX = 15;
/** How deep an answer is read. */
const DEPTH_MAX = 8;

const reject = (message: string) => new ConnectorError("rejected", message);

function schemaOf(p: ApiParam): Record<string, unknown> {
  if (p.type === "array") return { type: "array", items: { type: p.items ?? "string" }, ...(p.description ? { description: p.description } : {}) };
  if (p.type === "object") return { type: "object", ...(p.description ? { description: p.description } : {}) };
  return { type: p.type, ...(p.enum ? { enum: p.enum } : {}), ...(p.description ? { description: p.description } : {}) };
}

export function toolsOf(spec: ApiSpec): NativeTool[] {
  return spec.tools.map((t) => {
    const params = t.params ?? [];
    const required = params.filter((p) => p.required).map((p) => p.name);
    return {
      name: t.name,
      description: t.description,
      risk: t.risk,
      ...(t.verb ? { verb: t.verb } : {}),
      inputSchema: {
        type: "object",
        properties: Object.fromEntries(params.map((p) => [p.name, schemaOf(p)])),
        ...(required.length ? { required } : {}),
      },
      ...(t.risk === "read" ? { annotations: { readOnlyHint: true } } : t.risk === "destructive" ? { annotations: { destructiveHint: true } } : {}),
    };
  });
}

/** One argument, checked and made the type the spec says. undefined when it was left out. */
function valueOf(p: ApiParam, v: unknown, app: string): unknown {
  if (v === undefined || v === null || v === "") {
    if (p.required) throw reject(`${app} needs ${p.name.replace(/_/g, " ")} for that.`);
    return undefined;
  }
  const bad = () => reject(`${app} didn't accept ${p.name.replace(/_/g, " ")}.`);
  switch (p.type) {
    case "string": {
      if (typeof v !== "string" && typeof v !== "number") throw bad();
      const s = String(v).slice(0, p.max ?? STRING_MAX);
      if (p.enum && !p.enum.includes(s)) throw bad();
      return s;
    }
    case "integer":
    case "number": {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) throw bad();
      return p.type === "integer" ? Math.trunc(n) : n;
    }
    case "boolean":
      if (typeof v === "boolean") return v;
      if (v === "true" || v === "false") return v === "true";
      throw bad();
    case "array": {
      const list = (Array.isArray(v) ? v : [v]).slice(0, 100).map((x) => (p.items && p.items !== "string" ? Number(x) : String(x).slice(0, p.max ?? STRING_MAX)));
      if (!p.each) return list;
      return list.map((x) => { const o: Record<string, unknown> = {}; setAt(o, p.each!, x); return o; });
    }
    case "object": {
      // A flat map of names to plain values (Salesforce's fields), small.
      if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v).slice(0, 50)) {
        if (!/^[A-Za-z][\w.]{0,80}$/.test(k)) throw bad();
        if (typeof x === "string") out[k] = x.slice(0, p.max ?? STRING_MAX);
        else if (typeof x === "number" || typeof x === "boolean" || x === null) out[k] = x;
        else throw bad();
      }
      return out;
    }
  }
}

/** Put `v` at a dotted path in `obj`. */
function setAt(obj: Record<string, unknown>, path: string, v: unknown): void {
  const keys = path.split(".");
  let cur: Record<string, unknown> = obj;
  for (const k of keys.slice(0, -1)) {
    if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  cur[keys.at(-1)!] = v;
}

/** A path segment: one, never a way up or across ("../", "/", "?"). */
function segment(v: unknown, p: ApiParam, app: string): string {
  const s = String(v);
  if (!s || s === "." || s === ".." || s.length > 512) throw reject(`${app} didn't accept ${p.name.replace(/_/g, " ")}.`);
  return encodeURIComponent(s);
}

export interface BuiltRequest { url: string; method: string; body?: string; contentType?: string }

/** The request a call makes. Throws a sentence for arguments that don't fit. */
/** {account.key} in a fixed body string, filled. */
function fillAccount(v: unknown, account: Record<string, string>, app: string): unknown {
  if (typeof v === "string") {
    return v.replace(/\{account\.(\w+)\}/g, (_, k: string) => {
      if (!account[k]) throw new ConnectorError("needs_reconnect", `${app} needs you to sign in again.`);
      return account[k]!;
    });
  }
  if (Array.isArray(v)) return v.map((x) => fillAccount(x, account, app));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillAccount(x, account, app)]));
  return v;
}

/** The API's address: the spec's, or the account's own where the vendor gives each account one. */
function baseOf(spec: ApiSpec, account: Record<string, string>): string {
  if (!spec.baseFromAccount) return spec.base;
  const raw = account[spec.baseFromAccount.key];
  let u: URL | null = null;
  try { u = raw ? new URL(raw) : null; } catch { u = null; }
  if (!u || u.protocol !== "https:" || !u.hostname.endsWith(spec.baseFromAccount.hostSuffix) || u.username || u.password) {
    throw new ConnectorError("needs_reconnect", `${spec.app} needs you to sign in again.`);
  }
  return u.origin + new URL(spec.base).pathname;
}

export function buildRequest(spec: ApiSpec, tool: ApiTool, args: Args, account: Record<string, string> = {}): BuiltRequest {
  const vals = new Map<ApiParam, unknown>();
  for (const p of tool.params ?? []) {
    const v = valueOf(p, args[p.name], spec.app);
    if (v !== undefined) vals.set(p, v);
  }
  let path = tool.path.replace(/\{account\.(\w+)\}/g, (_, k: string) => {
    const v = account[k];
    if (!v) throw new ConnectorError("needs_reconnect", `${spec.app} needs you to sign in again.`);
    return encodeURIComponent(v);
  });
  for (const [p, v] of vals) if (p.in === "path") path = path.split(`{${p.name}}`).join(segment(v, p, spec.app));
  if (/\{\w+\}/.test(path)) throw reject(`${spec.app} needs more to do that.`);
  const url = new URL(/^https:\/\//.test(path) ? path : baseOf(spec, account).replace(/\/$/, "") + (path.startsWith("/") ? path : `/${path}`));
  // Only ever the vendor's own HTTPS host: a spec cannot point a token anywhere else.
  if (url.protocol !== "https:") throw new ConnectorError("failed", `${spec.app} ran into a problem.`);
  for (const [k, v] of Object.entries(tool.query ?? {})) url.searchParams.set(k, fillAccount(v, account, spec.app) as string);
  const body = fillAccount(structuredClone(tool.body ?? {}), account, spec.app) as Record<string, unknown>;
  for (const [p, v] of vals) {
    const where = Array.isArray(p.as) ? p.as : [p.as ?? p.name];
    if (p.in === "query") url.searchParams.set(where[0]!, Array.isArray(v) ? v.join(",") : String(v));
    else if (p.in === "body") {
      for (const w of where) {
        if (w === "." && v && typeof v === "object" && !Array.isArray(v)) Object.assign(body, v);
        else setAt(body, w, v);
      }
    }
  }
  const hasBody = tool.method !== "GET" && tool.method !== "DELETE" ? true : Object.keys(body).length > 0;
  if (!hasBody) return { url: url.toString(), method: tool.method };
  if (tool.form) {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(body)) form.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    return { url: url.toString(), method: tool.method, body: form.toString(), contentType: "application/x-www-form-urlencoded" };
  }
  return { url: url.toString(), method: tool.method, body: JSON.stringify(body) };
}

/** The answer cut to the keys the spec keeps, at any depth, lists to their first few. */
export function prune(v: unknown, keep: ReadonlySet<string> | null, depth = 0): unknown {
  if (depth > DEPTH_MAX) return undefined;
  if (Array.isArray(v)) return v.slice(0, LIST_MAX).map((x) => prune(x, keep, depth + 1)).filter((x) => x !== undefined);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (keep && !keep.has(k)) continue;
      const y = prune(x, keep, depth + 1);
      if (y === undefined || y === null || (typeof y === "object" && !Array.isArray(y) && !Object.keys(y as object).length)) continue;
      out[k] = y;
    }
    return out;
  }
  if (typeof v === "string") return v.length > 500 ? v.slice(0, 499) + "…" : v;
  return v;
}

const cut = (s: string) => (s.length > RESULT_MAX ? s.slice(0, RESULT_MAX).trimEnd() + "…" : s);

export function apiConnector(spec: ApiSpec, session: ApiSession): NativeConnector {
  const tools = toolsOf(spec);
  const byName = new Map(spec.tools.map((t) => [t.name, t]));
  const keeps = new Map(spec.tools.map((t) => [t.name, t.keep ? new Set(t.keep) : null]));
  return {
    tools: () => tools,
    async call(userId, name, args): Promise<CallOutcome> {
      const tool = byName.get(name);
      if (!tool) throw reject(`${spec.app} doesn't have an action called ${name.slice(0, 40)}.`);
      const account = spec.account || spec.tokenFields ? (await session.load(userId, spec.id)).account ?? {} : {};
      const req = buildRequest(spec, tool, args ?? {}, account);
      const json = await session.request(spec, userId, req.url, { method: req.method, body: req.body, contentType: req.contentType, notFound: tool.notFound });
      const kept = prune(json, keeps.get(name) ?? null);
      const text = kept && typeof kept === "object" && Object.keys(kept).length ? JSON.stringify(kept) : tool.risk === "read" ? "Nothing found." : "Done.";
      return { ok: true, text: cut(text) };
    },
  };
}
