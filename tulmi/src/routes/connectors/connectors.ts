/**
 * CONNECTED APPS AND THE ASSISTANT'S TASKS, over HTTP.
 *
 *   GET    /v1/connectors              the apps that are switched on, with this person's state
 *   POST   /v1/connectors/:id/connect  oauth: -> { authorizeUrl } (MCP sign-in, or Google's for the native Google apps).  url: body { url } -> { connected }
 *                                      an app that needs a client registered in advance, with none set up: 503 not_configured
 *                                      an app added by link: -> { authorizeUrl, signInHost }, or { connected } when its server needs no sign-in;
 *                                      409 sign_in_moved when its sign-in now sends people somewhere other than the
 *                                      host the screens showed them (the new one is kept, so the next look says it)
 *   GET    /v1/connectors/callback     the vendor sends the browser back here; no session, the signed state says who
 *   POST   /v1/connectors/:id/level    { level: look | draft | send }
 *   POST   /v1/connectors/:id/auto     { tool, on }  let it do this tool without asking (or stop)
 *   DELETE /v1/connectors/:id          disconnect and forget the token (a Google app's grant is revoked at Google too, when it is the last one connected)
 *   GET    /v1/tasks                   the assistant's recent tasks, newest first
 *   POST   /v1/tasks/:id/approve       yes: run the waiting call once -> { ok, result | error, task }
 *   POST   /v1/tasks/:id/deny          no: nothing is called
 *
 * The apps a person added by link have their own routes (connectorsCustom.ts);
 * every route here takes them too, found by id for that person (hub.resolve).
 *
 * Every route but the callback authenticates exactly like the rest of /v1.
 * With CONNECTORS off the list says so ({ enabled: false }) and everything
 * else answers 404, so a client can ask once and stop.
 *
 * The tasks these routes show are kept honest here too: while connected apps
 * are on, the stuck-task sweeper (connectors/sweeper.ts) runs once the server
 * is ready and every minute after, and stops when it closes.
 */
import { needMet } from "../../botsBots/needs.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { AssistantTask } from "../../../../shared/types/api.js";
import { resolveUser } from "../../auth/supabase.js";
import { NoTokenKey, encrypt } from "../../connectors/crypto.js";
import { authlessMark, probeMcp } from "../../connectors/client.js";
import { checkSecretUrl, type Connectors } from "../../connectors/index.js";
import { connectorList, mayConnect } from "../../connectors/list.js";
import { plainSignInError } from "./connectorsCustom.js";
import { beginGoogleOAuth, completeGoogleOAuth, otherGoogleApps, revokeGoogleAccess } from "../../connectors/google/index.js";
import { beginOAuth, completeOAuth, ConnectorError, verifyState } from "../../connectors/oauth.js";
import { SERVERS_DEF } from "../../connectors/catalog.js";
import type { Level } from "../../connectors/risk.js";
import { ConnectorsNeedAccount } from "../../connectors/store.js";
import { startTaskSweeper } from "../../connectors/sweeper.js";
import type { TaskView } from "../../connectors/tasks.js";
import { whoseFirst } from "./whose.js";

export interface ConnectorRoutesDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  /** Null when CONNECTORS is off. */
  connectors: Connectors | null;
  /** How often the stuck-task sweeper looks; null: it does not run. Default once a minute (sweeper.ts SWEEP_EVERY_MS). */
  sweepEveryMs?: number | null;
}

/** "My servers" is connected and disconnected on its own page. */
const ownPage = { code: "own_page", message: "Add and remove servers in Connected apps, My servers." };
const LEVELS: readonly Level[] = ["look", "draft", "send"];
const AUTO_MAX = 100;

export const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** Where the phone's app is opened from this page: its Connected apps screen (it refreshes itself on the way in). */
const OPEN_APP = "tulmi://screen/assistant_apps?entry=link";
/** The done page of a browser sign-in. Xode's GitHub callback (routes/code/code.ts) uses it too, with its own `openUrl`. */
/** What goes into the page as text: an app's name is the person's own words (an app added by link), never markup. */
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const page = (title: string, line: string, openApp = true, openUrl = OPEN_APP) =>
  shell(title, line, openApp ? `<a href="${esc(openUrl)}">Open X0 Bot</a>` +
    // An older desktop app, or a browser that won't hand the link on, does nothing on a tap.
    `<p style="margin-top:14px;font-size:14px">Nothing opened? Close this tab and go back to X0 Bot.</p>` : "");
/** The same page with one button that goes on (whose.ts). */
export const ask = (title: string, line: string, href: string, button: string) => shell(title, line, `<a href="${esc(href)}">${esc(button)}</a>`);
const shell = (title: string, line: string, under: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>` +
  `<style>body{font:18px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center;color:#1b1b1f;background:#faf8f5}` +
  `@media(prefers-color-scheme:dark){body{color:#f2f0ed;background:#16161a}}h1{font-size:22px;margin:0 0 8px}p{margin:0;opacity:.7}` +
  `a{display:inline-block;margin-top:22px;padding:12px 26px;border-radius:999px;background:#1b1b1f;color:#faf8f5;font-weight:600;text-decoration:none}` +
  `@media(prefers-color-scheme:dark){a{background:#f2f0ed;color:#16161a}}</style>` +
  `<main><h1>${esc(title)}</h1><p>${esc(line)}</p>${under}</main>`;

/** A task as the API sends it: its approval is the plain-words card, never the call's arguments. */
const taskOut = (t: TaskView): AssistantTask => t as AssistantTask;

export function registerConnectorRoutes(app: FastifyInstance, deps: ConnectorRoutesDeps): void {
  const RL = { config: deps.rateLimit };
  const c = deps.connectors;

  const off = (reply: FastifyReply) => reply.code(404).send({ code: "connectors_off", message: "Connected apps are not switched on." });
  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof ConnectorsNeedAccount) return reply.code(403).send({ code: "needs_account", message: err.message });
    if (err instanceof NoTokenKey) return reply.code(503).send({ code: "not_configured", message: err.message });
    if (err instanceof ConnectorError) return reply.code(err.code === "bad_state" ? 400 : err.code === "not_configured" ? 503 : 502).send({ code: err.code, message: err.message });
    throw err;
  };
  const noSession = (reply: FastifyReply) =>
    reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });

  // Tasks left running by a run that never settled them: failed with a reason, on start and every minute.
  const sweepEvery = deps.sweepEveryMs;
  if (c && sweepEvery !== null) {
    let stop: (() => void) | undefined;
    app.addHook("onReady", async () => {
      stop = startTaskSweeper({ store: c.store, everyMs: sweepEvery, log: app.log });
    });
    app.addHook("onClose", async () => { stop?.(); });
  }

  app.get("/v1/connectors", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return reply.send({ enabled: false, connectors: [] });
    try {
      const connectors = await connectorList(c, user.id, user.email);
      return reply.send({ enabled: true, connectors });
    } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { url?: unknown } }>("/v1/connectors/:id/connect", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    try {
      const def = await c.hub.resolve(user.id, req.params.id);
      // A hidden app (the email hand-off) has nothing to connect; one held back for testers, nothing yet for anyone else.
      if (!def || def.hidden || !mayConnect(def.id, user.email)) return reply.code(404).send({ code: "not_found", message: "No such app" });
      if (def.id === SERVERS_DEF.id) return reply.code(409).send(ownPage);
      if (def.custom?.authless) {
        // Nothing to sign in to: ask it again, and it is connected if it still answers without one.
        if (await probeMcp(new URL(def.url), def.name) !== "none") {
          return reply.code(409).send({ code: "needs_sign_in", message: `${def.name} asks for a sign-in now. Remove it and add it again.` });
        }
        await c.hub.forget(user.id, def.id);
        await c.store.upsertConnection(user.id, def.id, { tokensEnc: authlessMark() });
        return reply.send({ connected: true });
      }
      if (def.custom) {
        const authorizeUrl = await beginOAuth({ store: c.store, redirectUrl: c.redirectUrl, ...c.signIn }, user.id, def)
          .catch((err) => { throw plainSignInError(err, `${def.name}'s sign-in didn't work. If it moved, remove it and add it again.`); });
        const signInHost = new URL(authorizeUrl).host;
        if (signInHost !== def.custom.signInHost) {
          await c.store.setCustomSignInHost(user.id, def.id, signInHost);
          c.hub.forgetCustom(user.id);
          // The screens said "You'll sign in at" the old host. Nobody is sent
          // anywhere else without being told first: say it, and let them choose again.
          if (def.custom.signInHost) {
            return reply.code(409).send({
              code: "sign_in_moved", signInHost,
              message: `${def.name} now signs you in at ${signInHost}. If that looks right, connect again.`,
            });
          }
        }
        return reply.send({ authorizeUrl, signInHost });
      }
      // A first connection starts at Can send: the person has just said yes on
      // the app's own sign-in page, and each kind of change is still asked once
      // (a delete or a payment every time). A reconnect keeps their choice.
      const before = await c.store.getConnection(user.id, def.id);
      if (!before?.tokensEnc) await c.store.upsertConnection(user.id, def.id, { level: "send" });
      if (def.auth === "oauth") {
        // Google's own apps sign in with our OAuth client; every other app through MCP.
        const authorizeUrl = def.kind === "native"
          ? await beginGoogleOAuth({ store: c.store, redirectUrl: c.redirectUrl, google: c.google }, user.id, def)
          : await beginOAuth({ store: c.store, redirectUrl: c.redirectUrl, ...c.signIn }, user.id, def);
        return reply.send({ authorizeUrl });
      }
      const url = checkSecretUrl(def, (req.body ?? {}).url);
      if (!url) {
        return reply.code(400).send({ code: "bad_request", message: `Paste the link ${def.name} gave you (it starts with https://${new URL(def.url).hostname}).` });
      }
      await c.hub.forget(user.id, def.id);
      await c.store.upsertConnection(user.id, def.id, { tokensEnc: encrypt(JSON.stringify({ url: url.toString() })) });
      // Prove the link works before saying so; a link that doesn't is not kept.
      try {
        await c.hub.tools(user.id, def.id);
      } catch (err) {
        await c.store.upsertConnection(user.id, def.id, { tokensEnc: null });
        const f = err instanceof ConnectorError ? err : new ConnectorError("failed", `${def.name} didn't accept that link.`);
        return reply.code(400).send({ code: f.code, message: f.message });
      }
      // An ask in Talk waiting for this app is picked up now (botsBots/needs.ts).
      needMet(user.id, { kind: "app", ref: def.id });
      return reply.send({ connected: true });
    } catch (err) { return fail(reply, err); }
  });

  // The vendor's redirect. A browser, no session: who this is for is in the signed state.
  app.get<{ Querystring: { code?: string; state?: string; error?: string; iss?: string; ok?: unknown } }>("/v1/connectors/callback", RL, async (req, reply) => {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer")
      .header("content-security-policy", PAGE_CSP).header("content-type", "text/html; charset=utf-8");
    if (!c) return reply.code(404).send(page("Not available", "Connected apps are not switched on.", false));
    const { code, state, error, iss } = req.query ?? {};
    if (error) return reply.code(400).send(page("Nothing was connected", "You can go back to X0 Bot and try again any time."));
    if (typeof code !== "string" || typeof state !== "string" || !code || code.length > 4096 || state.length > 4096 || (iss !== undefined && (typeof iss !== "string" || iss.length > 2048))) {
      return reply.code(400).send(page("That link didn't work", "Go back to X0 Bot and start connecting again."));
    }
    try {
      // The signed state says whose sign-in and which app this is, and so which sign-in finishes it.
      const st = await verifyState(state);
      const app = await c.hub.resolve(st.userId, st.connectorId);
      const first = app && await whoseFirst({ url: req.url, code, state, ok: req.query.ok, userId: st.userId, what: app.name });
      if (first) return reply.send(first);
      const native = app?.kind === "native";
      const deps = { store: c.store, redirectUrl: c.redirectUrl };
      // An MCP app's sign-in is held to the auth server it started at (RFC 9207): `iss` goes along.
      const { userId, def } = native
        ? await completeGoogleOAuth({ ...deps, google: c.google }, (id) => c.hub.def(id), code, state)
        : await completeOAuth({ ...deps, ...c.signIn }, (id, uid) => c.hub.resolve(uid, id), code, state, iss);
      await c.hub.forget(userId, def.id);
      // An ask in Talk waiting for this app is picked up now (botsBots/needs.ts).
      needMet(userId, { kind: "app", ref: def.id });
      return reply.send(page("You're connected", `${def.name} is ready. You can go back to X0 Bot.`));
    } catch (err) {
      req.log.warn({ code: (err as { code?: string })?.code }, "connector callback failed");
      return reply.code(400).send(page("That didn't work", "Go back to X0 Bot and try connecting again."));
    }
  });

  app.post<{ Params: { id: string }; Body: { level?: unknown } }>("/v1/connectors/:id/level", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    const level = (req.body ?? {}).level;
    if (!LEVELS.includes(level as Level)) return reply.code(400).send({ code: "bad_request", message: "level is look, draft or send" });
    try {
      const cur = await c.store.getConnection(user.id, req.params.id);
      if (!cur?.tokensEnc) return reply.code(404).send({ code: "not_connected", message: "That app isn't connected." });
      await c.store.upsertConnection(user.id, req.params.id, { level: level as Level });
      return reply.send({ ok: true, level });
    } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { tool?: unknown; on?: unknown } }>("/v1/connectors/:id/auto", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    const { tool, on } = req.body ?? {};
    if (typeof tool !== "string" || !tool || tool.length > 128 || typeof on !== "boolean") {
      return reply.code(400).send({ code: "bad_request", message: "tool is text and on is true or false" });
    }
    try {
      const cur = await c.store.getConnection(user.id, req.params.id);
      if (!cur?.tokensEnc) return reply.code(404).send({ code: "not_connected", message: "That app isn't connected." });
      const rest = cur.autoOk.filter((t) => t !== tool);
      if (on && rest.length >= AUTO_MAX) return reply.code(400).send({ code: "too_many", message: "That's more automatic tools than I can keep." });
      const autoOk = on ? [...rest, tool] : rest;
      await c.store.upsertConnection(user.id, req.params.id, { autoOk });
      return reply.send({ ok: true, auto: autoOk });
    } catch (err) { return fail(reply, err); }
  });

  app.delete<{ Params: { id: string } }>("/v1/connectors/:id", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    // Its servers would stay connected behind an app that says it is not: they are removed one by one (routes/servers/servers.ts).
    if (req.params.id === SERVERS_DEF.id) return reply.code(409).send(ownPage);
    try {
      // A Google app's access is ended at Google too, once it is the last of theirs connected.
      const def = await c.hub.resolve(user.id, req.params.id);
      if (def?.provider === "google") {
        await revokeGoogleAccess({ store: c.store, redirectUrl: c.redirectUrl, google: c.google }, user.id, def, otherGoogleApps(def, c.hub.catalog));
      }
      await c.store.deleteConnection(user.id, req.params.id);
      await c.hub.forget(user.id, req.params.id);
      return reply.send({ ok: true });
    } catch (err) { return fail(reply, err); }
  });

  app.get("/v1/tasks", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    try {
      return reply.send({ tasks: (await c.tasks.list(user.id)).map(taskOut) });
    } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { approvalId?: unknown } }>("/v1/tasks/:id/approve", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    try {
      const approvalId = typeof (req.body ?? {}).approvalId === "string" ? (req.body as { approvalId: string }).approvalId : undefined;
      const r = await c.tasks.approve(user.id, req.params.id, approvalId);
      if (r.status === "not_found") return reply.code(404).send({ code: "not_found", message: "No such task" });
      if (r.status === "not_waiting") return reply.code(409).send({ code: "not_waiting", message: "That isn't waiting for an answer any more." });
      if (r.status === "expired") return reply.code(410).send({ code: "expired", message: "That request expired. Ask me again.", task: taskOut(r.task!) });
      // The app's own answer (ids, links, its raw words) stays here: the card says Done, nothing more.
      return reply.send({ ok: r.status === "ok", ...(r.error ? { error: r.error } : {}), task: taskOut(r.task!) });
    } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { approvalId?: unknown } }>("/v1/tasks/:id/deny", RL, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return noSession(reply);
    if (!c) return off(reply);
    try {
      const approvalId = typeof (req.body ?? {}).approvalId === "string" ? (req.body as { approvalId: string }).approvalId : undefined;
      const r = await c.tasks.deny(user.id, req.params.id, approvalId);
      if (r.status === "not_found") return reply.code(404).send({ code: "not_found", message: "No such task" });
      if (r.status === "not_waiting") return reply.code(409).send({ code: "not_waiting", message: "That isn't waiting for an answer any more." });
      return reply.send({ ok: true, task: taskOut(r.task!) });
    } catch (err) { return fail(reply, err); }
  });
}
