/**
 * A PERSON'S SERVERS, OVER HTTP (src/servers, docs/servers.md).
 *
 * The person, signed in:
 *   GET    /v1/servers            -> { servers, command }   theirs, and the one line that connects another
 *   POST   /v1/servers/ssh        { host, username, port?, name?, key?, passphrase? } -> { ok, server }   its publicKey goes in authorized_keys
 *   POST   /v1/servers/:id/check  -> { ok, server }         connects over SSH now; the first time, keeps the server's own key
 *   POST   /v1/servers/:id        { name? , lookOnly? } -> { ok, server }
 *                                 these three answer 200 { ok: false, message } for what the person can put right: a screen can only show
 *                                 the words of an answer that came through
 *   DELETE /v1/servers/:id        out: its key stops working at once, and what runs on it stops
 *
 * The server itself, with its key (Bearer xsv_…), which opens these and nothing else in the API:
 *   GET    /v1/servers/self       -> { id, name, online, lookOnly }
 *   DELETE /v1/servers/self       takes itself out (`x0-server remove`)
 *   WS     /v1/servers/connect    the connection it holds open (servers/links.ts)
 * A key that was good and is not any more gets 410, which its agent takes as "stop"; one never made gets 401.
 *
 *   GET    /server.sh             the one line's script (installScript.ts)
 *   GET    /x0-server.js          what it puts on the server (serverTool.ts)
 *
 * With SERVERS off every one answers 404 servers_off. Nothing here logs a key.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser } from "../../auth/supabase.js";
import { NoTokenKey } from "../../connectors/crypto.js";
import { ConnectorError } from "../../connectors/state.js";
import { ConnectorsNeedAccount } from "../../connectors/store.js";
import { MESSAGE_MAX, type Socket } from "../../servers/links.js";
import { servers as theServers, type Servers } from "../../servers/service.js";
import type { ServerRow } from "../../servers/store.js";
import { installScript } from "./installScript.js";
import { serverTool } from "./serverTool.js";

export const SERVERS_ORIGIN = (process.env.PUBLIC_ORIGIN || "https://api.x0bot.com").replace(/\/+$/, "");
export const connectCommand = (origin = SERVERS_ORIGIN): string => `curl -fsSL ${origin}/server.sh | sh`;

export interface ServerRoutesDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  servers?: () => Servers | null;
  resolve?: (authorization: string | undefined) => Promise<{ id: string } | null>;
}

const STATUS: Record<string, number> = { not_found: 404, too_many: 409, rejected: 422 };

export function registerServerRoutes(app: FastifyInstance, deps: ServerRoutesDeps): void {
  const get = deps.servers ?? theServers;
  const resolve = deps.resolve ?? resolveUser;
  const RL = { config: deps.rateLimit };
  // Each of these makes this server dial out: a person setting one up tries a few times, nobody scans with it.
  const DIAL = { config: { rateLimit: { max: 20, timeWindow: 10 * 60_000 } } };
  // An agent comes back at most every few seconds; several servers may share one address.
  const AGENT = { config: { rateLimit: { max: 120, timeWindow: 60_000 } } };
  const off = (reply: FastifyReply) => reply.code(404).send({ code: "servers_off", message: "Connecting a server isn't available yet." });

  /** Signs the person in, runs the work, and says a refusal in its own words. */
  async function forPerson(req: FastifyRequest, reply: FastifyReply, work: (s: Servers, userId: string) => Promise<unknown>, said = false) {
    const user = await resolve(req.headers.authorization);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Sign in first" });
    const s = get();
    if (!s) return off(reply);
    try { return reply.header("cache-control", "no-store").send(await work(s, user.id)); } catch (err) {
      if (said && err instanceof ConnectorError && err.code !== "not_found") return reply.send({ ok: false, code: err.code, message: err.message });
      if (err instanceof ConnectorError) return reply.code(STATUS[err.code] ?? 422).send({ code: err.code, message: err.message });
      if (err instanceof ConnectorsNeedAccount) return reply.code(403).send({ code: "needs_account", message: "Sign in to connect a server." });
      if (err instanceof NoTokenKey) return reply.code(503).send({ code: "not_configured", message: "Connecting a server isn't set up yet." });
      req.log.error({ err: (err as Error).message }, "servers");
      return reply.code(500).send({ code: "failed", message: "That didn't work. Try again." });
    }
  }

  app.get("/v1/servers", RL, (req, reply) => forPerson(req, reply, async (s, u) => ({ servers: await s.list(u), command: connectCommand() })));
  app.post<{ Body: Record<string, unknown> }>("/v1/servers/ssh", DIAL, (req, reply) => forPerson(req, reply, async (s, u) => ({ ok: true, server: await s.addSsh(u, req.body ?? {}) }), true));
  app.post<{ Params: { id: string } }>("/v1/servers/:id/check", DIAL, (req, reply) => forPerson(req, reply, async (s, u) => ({ ok: true, server: await s.check(u, req.params.id) }), true));
  app.post<{ Params: { id: string }; Body: { name?: unknown; lookOnly?: unknown } }>("/v1/servers/:id", RL, (req, reply) => forPerson(req, reply, async (s, u) => {
    const b = req.body ?? {};
    if (typeof b.lookOnly === "boolean") { const v = await s.setLookOnly(u, req.params.id, b.lookOnly); if (b.name === undefined) return { ok: true, server: v }; }
    return { ok: true, server: await s.rename(u, req.params.id, b.name) };
  }, true));
  app.delete<{ Params: { id: string } }>("/v1/servers/:id", RL, (req, reply) => forPerson(req, reply, async (s, u) => { await s.remove(u, req.params.id); return { ok: true }; }));

  // --- the server itself --------------------------------------------------------------------------------------------------

  /** The server a key is for, or the refusal, sent. */
  async function itself(req: FastifyRequest, reply: FastifyReply): Promise<{ s: Servers; row: ServerRow } | null> {
    const s = get();
    if (!s) { await off(reply); return null; }
    const row = await s.byKey(req.headers.authorization);
    if (row === "removed") { await reply.code(410).send({ code: "server_removed", message: "This server was taken out of X0 Bot." }); return null; }
    if (!row) { await reply.code(401).send({ code: "unauthorized", message: "That isn't a server's key." }); return null; }
    return { s, row };
  }
  app.get("/v1/servers/self", AGENT, async (req, reply) => {
    const me = await itself(req, reply);
    if (!me) return reply;
    const v = me.s.viewOf(me.row);
    return reply.header("cache-control", "no-store").send({ id: v.id, name: v.name, online: v.online, lookOnly: v.lookOnly });
  });
  app.delete("/v1/servers/self", AGENT, async (req, reply) => {
    const me = await itself(req, reply);
    if (!me) return reply;
    await me.s.remove(me.row.userId, me.row.id);
    return reply.send({ ok: true });
  });

  /** Checked before the upgrade, so a refusal is an HTTP answer the agent can read. */
  const waiting = new WeakMap<FastifyRequest, { s: Servers; row: ServerRow }>();
  app.get("/v1/servers/connect", {
    websocket: true, ...AGENT,
    preValidation: async (req, reply) => { const me = await itself(req, reply); if (!me) return reply; waiting.set(req, me); },
  }, (socket: Socket & { on(e: string, f: (d: { toString(): string; length: number }) => void): void }, req: FastifyRequest) => {
    const me = waiting.get(req);
    if (!me) { socket.close(4401, "unauthorized"); return; }
    const link = me.s.attach(me.row, socket);
    socket.on("message", (d) => { if (d.length > MESSAGE_MAX) { socket.close(1009, "too big"); return; } link.message(d.toString()); });
    socket.on("close", () => link.closed());
    socket.on("error", () => link.closed());
    // Taken out between its key being read and the socket opening: the removal found no socket to close, so it is closed here.
    void me.s.byKey(req.headers.authorization).then((now) => { if (now === "removed") me.s.dropLink(me.row.id); }).catch(() => {});
  });

  app.get("/server.sh", RL, async (_req, reply) => {
    if (!get()) return off(reply);
    return reply.header("cache-control", "public, max-age=300").type("text/x-shellscript; charset=utf-8").send(installScript(SERVERS_ORIGIN));
  });

  app.get("/x0-server.js", RL, async (_req, reply) => {
    if (!get()) return off(reply);
    return reply.header("cache-control", "public, max-age=300").type("text/javascript; charset=utf-8").send(serverTool().js);
  });

  app.addHook("onClose", async () => { get()?.close(); });
}
