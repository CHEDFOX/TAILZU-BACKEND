/**
 * The API-app engine (connectors/rest): one made-up vendor spec, a scripted
 * fake vendor, no network. Sign-in (PKCE, scopes, a token under another key),
 * the account read, refresh before expiry and on a 401, a token that never
 * expires, the request a call builds, the answer cut to what is kept, and the
 * plain-words errors.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.STT_PROVIDER = "groq";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.CONNECTOR_TOKEN_KEY = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
});

const { decrypt, encrypt } = await import("../src/connectors/crypto.js");
const { MemoryConnectorStore } = await import("../src/connectors/store.js");
const { ConnectorError } = await import("../src/connectors/oauth.js");
const rest = await import("../src/connectors/rest/oauth.js");
const { apiConnector, buildRequest, prune, toolsOf } = await import("../src/connectors/rest/engine.js");
const { API_SPECS } = await import("../src/connectors/rest/apps/index.js");
const { CATALOG } = await import("../src/connectors/catalog.js");
const { connectorApiClients } = await import("../src/config.js");
type ApiSpec = import("../src/connectors/rest/spec.js").ApiSpec;
type ConnectorDef = import("../src/connectors/catalog.js").ConnectorDef;

const NOW = Date.parse("2026-12-13T08:00:00Z");
const REDIRECT = "https://api.example.com/v1/connectors/callback";

const SPEC: ApiSpec = {
  id: "acme", app: "Acme", base: "https://api.acme.test/v1",
  oauth: {
    authorizeUrl: "https://acme.test/oauth/authorize?prompt=consent",
    tokenUrl: "https://acme.test/oauth/token",
    tokenAuth: "basic",
    scopes: ["read", "write"],
    extraAuthParams: { duration: "permanent" },
    revokeUrl: "https://acme.test/oauth/revoke",
  },
  headers: { "acme-version": "2026-01" },
  account: { url: "https://api.acme.test/v1/me", fields: { team: "team.id" } },
  tools: [
    {
      name: "search_items", description: "Find items.", risk: "read", verb: "read", method: "GET", path: "/teams/{account.team}/items",
      params: [
        { name: "q", in: "query", type: "string", required: true },
        { name: "limit", in: "query", type: "integer" },
      ],
      query: { kind: "all" },
      keep: ["items", "id", "name"],
    },
    {
      name: "add_item", description: "Add one.", risk: "write", verb: "create", method: "POST", path: "/lists/{list_id}/items",
      params: [
        { name: "list_id", in: "path", type: "string", required: true },
        { name: "title", in: "body", type: "string", required: true, as: "item.title", max: 10 },
        { name: "color", in: "body", type: "string", enum: ["red", "blue"] },
      ],
      body: { item: { source: "x0" } },
    },
    { name: "drop_item", description: "Delete one.", risk: "destructive", method: "DELETE", path: "/items/{id}", params: [{ name: "id", in: "path", type: "string", required: true }], notFound: "No such item." },
  ],
};
const DEF = { id: "acme", name: "Acme", category: "Test", oneLine: "", aliases: [], url: SPEC.base, auth: "oauth", kind: "native", provider: "api", verified: false } as ConnectorDef;
const CLIENTS = { acme: { client_id: "cid", client_secret: "sec" } };

interface Call { url: URL; method: string; headers: Record<string, string>; body: string | null }
function fakeVendor(answer: (c: Call) => { status?: number; json?: unknown; text?: string }) {
  const calls: Call[] = [];
  const fetchFn = async (input: string | URL, init?: RequestInit) => {
    const c: Call = { url: new URL(String(input)), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: typeof init?.body === "string" ? init.body : null };
    calls.push(c);
    const a = answer(c);
    return new Response(a.text ?? (a.json === undefined ? "" : JSON.stringify(a.json)), { status: a.status ?? 200 });
  };
  return { calls, fetchFn };
}

const tokensOf = async (store: InstanceType<typeof MemoryConnectorStore>) => JSON.parse(decrypt((await store.getConnection("u1", "acme"))!.tokensEnc!));

describe("signing in to an API app", () => {
  let store: InstanceType<typeof MemoryConnectorStore>;
  beforeEach(() => { store = new MemoryConnectorStore(); });

  it("sends the person to the vendor with our client, the scopes, PKCE and the spec's own parameters", async () => {
    const url = new URL(await rest.beginApiOAuth({ store, redirectUrl: REDIRECT, clients: CLIENTS, specs: { acme: SPEC } }, "u1", DEF, NOW));
    expect(url.origin + url.pathname).toBe("https://acme.test/oauth/authorize");
    const q = url.searchParams;
    expect(q.get("prompt")).toBe("consent");
    expect(q.get("duration")).toBe("permanent");
    expect(q.get("client_id")).toBe("cid");
    expect(q.get("redirect_uri")).toBe(REDIRECT);
    expect(q.get("scope")).toBe("read write");
    expect(q.get("code_challenge_method")).toBe("S256");
    const verifier = decrypt((await store.getConnection("u1", "acme"))!.verifierEnc!);
    expect(q.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });

  it("says the app isn't set up when the server has no client for it", async () => {
    await expect(rest.beginApiOAuth({ store, redirectUrl: REDIRECT, clients: {}, specs: { acme: SPEC } }, "u1", DEF, NOW))
      .rejects.toMatchObject({ code: "not_configured" });
  });

  it("trades the code for a token (Basic auth, the verifier), reads the account and keeps it all encrypted", async () => {
    const v = fakeVendor((c) => c.url.pathname === "/oauth/token"
      ? { json: { access_token: "at1", refresh_token: "rt1", expires_in: 3600, scope: "read write" } }
      : { json: { team: { id: "T9" } } });
    const d = { store, redirectUrl: REDIRECT, clients: CLIENTS, specs: { acme: SPEC }, fetchFn: v.fetchFn };
    const url = new URL(await rest.beginApiOAuth(d, "u1", DEF, NOW));
    const out = await rest.completeApiOAuth(d, () => DEF, "code1", url.searchParams.get("state")!, NOW);
    expect(out.userId).toBe("u1");
    const tok = v.calls[0]!;
    expect(tok.headers.authorization).toBe(`Basic ${Buffer.from("cid:sec").toString("base64")}`);
    const form = new URLSearchParams(tok.body!);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code_verifier")).toBeTruthy();
    expect(form.get("client_secret")).toBeNull();
    expect(v.calls[1]!.headers.authorization).toBe("Bearer at1");
    expect(await tokensOf(store)).toMatchObject({ access_token: "at1", refresh_token: "rt1", expires_at: NOW + 3_600_000, account: { team: "T9" } });
    // Single use.
    await expect(rest.completeApiOAuth(d, () => DEF, "code1", url.searchParams.get("state")!, NOW)).rejects.toMatchObject({ code: "bad_state" });
  });

  it("refuses a sign-in where a permission was unticked", async () => {
    const v = fakeVendor(() => ({ json: { access_token: "at1", scope: "read" } }));
    const d = { store, redirectUrl: REDIRECT, clients: CLIENTS, specs: { acme: { ...SPEC, account: undefined } }, fetchFn: v.fetchFn };
    const url = new URL(await rest.beginApiOAuth(d, "u1", DEF, NOW));
    await expect(rest.completeApiOAuth(d, () => DEF, "c", url.searchParams.get("state")!, NOW)).rejects.toThrow(/every permission/);
  });

  it("finds the token where the vendor puts it (Slack's authed_user), and a 200 with ok:false is a failure", async () => {
    const spec = { ...SPEC, account: undefined, oauth: { ...SPEC.oauth, tokenAt: "authed_user", tokenAuth: "body" as const } };
    const good = fakeVendor(() => ({ json: { ok: true, authed_user: { access_token: "xoxp", scope: "read,write" } } }));
    const d = { store, redirectUrl: REDIRECT, clients: CLIENTS, specs: { acme: spec }, fetchFn: good.fetchFn };
    let url = new URL(await rest.beginApiOAuth(d, "u1", DEF, NOW));
    await rest.completeApiOAuth(d, () => DEF, "c", url.searchParams.get("state")!, NOW);
    expect(new URLSearchParams(good.calls[0]!.body!).get("client_secret")).toBe("sec");
    expect((await tokensOf(store)).access_token).toBe("xoxp");
    expect((await tokensOf(store)).expires_at).toBeUndefined();
    const bad = fakeVendor(() => ({ json: { ok: false, error: "invalid_code" } }));
    url = new URL(await rest.beginApiOAuth({ ...d, fetchFn: bad.fetchFn }, "u1", DEF, NOW));
    await expect(rest.completeApiOAuth({ ...d, fetchFn: bad.fetchFn }, () => DEF, "c", url.searchParams.get("state")!, NOW)).rejects.toMatchObject({ code: "failed" });
  });
});

describe("calling an API app", () => {
  let store: InstanceType<typeof MemoryConnectorStore>;
  beforeEach(async () => {
    store = new MemoryConnectorStore();
    await store.upsertConnection("u1", "acme", { tokensEnc: encrypt(JSON.stringify({ access_token: "at1", refresh_token: "rt1", expires_at: NOW + 3_600_000, scope: "read write", account: { team: "T9" } })) });
  });

  it("lists its tools with a schema from the params and our declared risk", () => {
    const tools = toolsOf(SPEC);
    expect(tools.map((t) => [t.name, t.risk])).toEqual([["search_items", "read"], ["add_item", "write"], ["drop_item", "destructive"]]);
    expect(tools[0]!.inputSchema).toEqual({ type: "object", properties: { q: { type: "string" }, limit: { type: "integer" } }, required: ["q"] });
    expect(tools[0]!.annotations).toEqual({ readOnlyHint: true });
    expect(tools[1]!.inputSchema.properties!.color).toEqual({ type: "string", enum: ["red", "blue"] });
  });

  it("builds the request: the account in the path, query and fixed query, a nested body, a cut string", () => {
    const r = buildRequest(SPEC, SPEC.tools[0]!, { q: "milk", limit: "5" }, { team: "T9" });
    expect(r).toEqual({ url: "https://api.acme.test/v1/teams/T9/items?kind=all&q=milk&limit=5", method: "GET" });
    const w = buildRequest(SPEC, SPEC.tools[1]!, { list_id: "L1", title: "a very long title", color: "red" });
    expect(w.url).toBe("https://api.acme.test/v1/lists/L1/items");
    expect(JSON.parse(w.body!)).toEqual({ item: { source: "x0", title: "a very lon" }, color: "red" });
  });

  it("keeps a path argument to one segment and refuses what doesn't fit", () => {
    expect(buildRequest(SPEC, SPEC.tools[2]!, { id: "../../admin" }).url).toBe("https://api.acme.test/v1/items/..%2F..%2Fadmin");
    expect(() => buildRequest(SPEC, SPEC.tools[2]!, { id: ".." })).toThrow(ConnectorError);
    expect(() => buildRequest(SPEC, SPEC.tools[1]!, { list_id: "L1" })).toThrow(/needs title/);
    expect(() => buildRequest(SPEC, SPEC.tools[1]!, { list_id: "L1", title: "x", color: "green" })).toThrow(/didn't accept color/);
    expect(() => buildRequest(SPEC, SPEC.tools[0]!, { q: "x" }, {})).toThrow(/sign in again/);
  });

  it("calls as the person with the spec's headers and cuts the answer to the kept keys", async () => {
    const v = fakeVendor(() => ({ json: { items: [{ id: "1", name: "Milk", secret: "s", owner: { email: "e" } }], next: "cursor" } }));
    const app = apiConnector(SPEC, new rest.ApiSession({ store, clients: CLIENTS, fetchFn: v.fetchFn, now: () => NOW }));
    const out = await app.call("u1", "search_items", { q: "milk" });
    expect(out).toEqual({ ok: true, text: '{"items":[{"id":"1","name":"Milk"}]}' });
    expect(v.calls[0]!.headers).toMatchObject({ authorization: "Bearer at1", "acme-version": "2026-01" });
  });

  it("refreshes a token about to run out first, and once more on a 401", async () => {
    const v = fakeVendor((c) => c.url.pathname === "/oauth/token" ? { json: { access_token: "at2", expires_in: 3600 } } : c.headers.authorization === "Bearer at2" ? { json: {} } : { status: 401 });
    const app = apiConnector(SPEC, new rest.ApiSession({ store, clients: CLIENTS, fetchFn: v.fetchFn, now: () => NOW }));
    expect((await app.call("u1", "drop_item", { id: "9" })).text).toBe("Done.");
    expect(v.calls.map((c) => c.url.pathname)).toEqual(["/v1/items/9", "/oauth/token", "/v1/items/9"]);
    // The refresh token is kept when the vendor sends no new one.
    expect(await tokensOf(store)).toMatchObject({ access_token: "at2", refresh_token: "rt1" });
    const later = fakeVendor((c) => c.url.pathname === "/oauth/token" ? { json: { access_token: "at3", expires_in: 3600 } } : { json: {} });
    const app2 = apiConnector(SPEC, new rest.ApiSession({ store, clients: CLIENTS, fetchFn: later.fetchFn, now: () => NOW + 3_590_000 }));
    await app2.call("u1", "drop_item", { id: "9" });
    expect(later.calls.map((c) => c.url.pathname)).toEqual(["/oauth/token", "/v1/items/9"]);
  });

  it("says sign in again for a token that cannot be refreshed, and the vendor's failures in plain words", async () => {
    await store.upsertConnection("u1", "acme", { tokensEnc: encrypt(JSON.stringify({ access_token: "at1", scope: "", account: { team: "T9" } })) });
    const statuses = [401, 404, 429, 403, 422, 500];
    const v = fakeVendor(() => ({ status: statuses.shift() ?? 500, json: { error: "x" } }));
    const app = apiConnector(SPEC, new rest.ApiSession({ store, clients: CLIENTS, fetchFn: v.fetchFn, now: () => NOW }));
    const err = (p: Promise<unknown>) => p.then(() => null, (e: InstanceType<typeof ConnectorError>) => [e.code, e.message]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["needs_reconnect", "Acme needs you to sign in again."]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["rejected", "No such item."]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["failed", "Acme is busy right now. Try again in a minute."]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["rejected", "Acme wouldn't let me do that."]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["rejected", "Acme didn't accept that."]);
    expect(await err(app.call("u1", "drop_item", { id: "1" }))).toEqual(["failed", "Acme ran into a problem."]);
    expect(await err(app.call("u1", "nope", {}))).toEqual(["rejected", "Acme doesn't have an action called nope."]);
  });

  it("revokes at the vendor on disconnect, and never fails the disconnect", async () => {
    const v = fakeVendor(() => ({ status: 200 }));
    const d = { store, redirectUrl: REDIRECT, clients: CLIENTS, specs: { acme: SPEC }, fetchFn: v.fetchFn };
    expect(await rest.revokeApiAccess(d, "u1", DEF)).toBe(true);
    expect(new URLSearchParams(v.calls[0]!.body!).get("token")).toBe("rt1");
    const down = { ...d, fetchFn: async () => { throw new Error("down"); } };
    expect(await rest.revokeApiAccess(down, "u1", DEF)).toBe(false);
  });

  it("prunes lists and long strings", () => {
    const long = "x".repeat(600);
    const pruned = prune({ a: Array.from({ length: 30 }, (_, i) => ({ id: i, junk: 1 })), b: long }, new Set(["a", "id", "b"])) as { a: unknown[]; b: string };
    expect(pruned.a).toHaveLength(15);
    expect(pruned.a[0]).toEqual({ id: 0 });
    expect(pruned.b.length).toBe(500);
  });
});

describe("CONNECTOR_API_CLIENTS", () => {
  it("reads good entries and names bad ones without their values", () => {
    const warn = vi.fn();
    expect(connectorApiClients('{"Spotify":{"client_id":"a","client_secret":"b"},"x":{"client_secret":"zzz"}}', warn)).toEqual({ spotify: { client_id: "a", client_secret: "b" } });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('"x"');
    expect(warn.mock.calls[0]![0]).not.toContain("zzz");
    expect(connectorApiClients("not json", warn)).toEqual({});
  });
});

describe("every API app", () => {
  const apiDefs = CATALOG.filter((d) => d.provider === "api");

  it("has a spec, and every spec a catalog entry", () => {
    expect(apiDefs.map((d) => d.id).sort()).toEqual(Object.keys(API_SPECS).sort());
    for (const d of apiDefs) expect(d.kind, d.id).toBe("native");
  });

  it("asks for its scopes, signs in and calls over HTTPS only, and builds every tool's request", () => {
    for (const spec of Object.values(API_SPECS)) {
      for (const u of [spec.base, spec.oauth.authorizeUrl, spec.oauth.tokenUrl, spec.oauth.revokeUrl, spec.account?.url].filter(Boolean)) {
        expect(new URL(u!).protocol, `${spec.id} ${u}`).toBe("https:");
      }
      const names = spec.tools.map((t) => t.name);
      expect(new Set(names).size, spec.id).toBe(names.length);
      for (const t of spec.tools) {
        expect(t.name, spec.id).toMatch(/^[a-z][a-z0-9_]{1,40}$/);
        expect(t.description.length, `${spec.id}.${t.name}`).toBeGreaterThan(10);
        const args = Object.fromEntries((t.params ?? []).map((p) => [p.name, p.enum?.[0] ?? (p.type === "string" ? "abc" : p.type === "array" ? ["abc"] : p.type === "boolean" ? true : p.type === "object" ? { Name: "abc" } : 1)]));
        const account: Record<string, string> = Object.fromEntries([...Object.keys(spec.account?.fields ?? {}), ...Object.keys(spec.tokenFields ?? {})].map((k) => [k, "acct"]));
        if (spec.baseFromAccount) account[spec.baseFromAccount.key] = `https://org${spec.baseFromAccount.hostSuffix}`;
        const r = buildRequest(spec, t, args, account);
        expect(new URL(r.url).protocol, `${spec.id}.${t.name}`).toBe("https:");
        // Every {placeholder} in the path is one of its params or the account's.
        for (const m of t.path.matchAll(/\{([\w.]+)\}/g)) {
          const k = m[1]!;
          expect(k.startsWith("account.") ? k.slice(8) in account : (t.params ?? []).some((p) => p.name === k && p.in === "path"), `${spec.id}.${t.name} {${k}}`).toBe(true);
        }
      }
    }
  });

  it("asks before anything that sends, deletes or pays, and declares a read as a GET (or a search POST)", () => {
    for (const spec of Object.values(API_SPECS)) {
      for (const t of spec.tools) {
        if (t.method === "DELETE") expect(t.risk, `${spec.id}.${t.name}`).toBe("destructive");
        if (t.risk === "read" && t.method !== "GET") expect(t.name, `${spec.id}.${t.name}`).toMatch(/search|query|find|list|get/);
      }
    }
  });
});
