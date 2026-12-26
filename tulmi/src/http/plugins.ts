/**
 * The Fastify plugins every route relies on: multipart uploads, WebSockets and the rate limiter.
 */

import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import { localUserId } from "../auth/jwt.js";
import type { AppConfig } from "../config.js";
import { slowedDown } from "../trust/actions.js";
import { netKeyInput } from "../trust/netKey.js";

export interface PluginDeps {
  cfg: AppConfig;
}

declare module "fastify" {
  interface FastifyContextConfig {
    /** The most a route keeps of an upload, where that is far less than FILE_MAX: it is counted for no more (boundUploads). */
    uploadMax?: number;
  }
}

/**
 * A per-bucket ceiling of `n`, a quarter of it for an account abuse prevention has slowed down (src/trust,
 * docs/trust.md §actions).
 *
 * It is a function, and every route that sets its own `max` has to use this one, because @fastify/rate-limit merges a
 * route's options over the plugin's: a plain number on the route wins outright, and the slow would quietly never apply.
 * With TRUST off, or no action taken, every bucket gets exactly the number it always did.
 */
export const slowAwareMax = (n: number) => (_req: unknown, key: string): number => {
  if (!key.startsWith("u:")) return n;
  return slowedDown(key.slice(2)) ? Math.max(1, Math.floor(n / 4)) : n;
};

/** The largest file any route takes. */
const FILE_MAX = 50 * 1024 * 1024;

/**
 * The most of uploads at one time, for one caller and for the whole server: `coming`, bodies still on their way in; `bytes`, what is held
 * of them, as a file is kept whole from its first byte until its answer is done.
 */
interface Held { coming: number; bytes: number }
const EACH: Held = { coming: 8, bytes: 4 * FILE_MAX };
const ALL: Held = { coming: 400, bytes: 24 * FILE_MAX };
/**
 * The server takes a body while this many times its size is free: big ones, stalled ones too, are turned away while there is still room
 * for many dictations.
 */
const ROOM = 4;

/** A body nothing has come of for this long is over. A slow one may take all the time it needs, as long as it keeps coming. */
const STILL_MS = 60_000;

/** Holds uploads to EACH and ALL: past them one is asked to come again, before any of it is read. */
function boundUploads(app: FastifyInstance): void {
  const all: Held = { coming: 0, bytes: 0 };
  const callers = new Map<string, Held>();
  app.addHook("onRequest", async (req, reply) => {
    const { raw } = req;
    const { socket } = raw;
    // An upgrade has no body, whatever type it says it is.
    if ((req.method !== "POST" && req.method !== "PUT") || (raw as { upgrade?: boolean }).upgrade) return;
    if (!/^multipart\//i.test(String(req.headers["content-type"] ?? ""))) return;
    const user = await localUserId(req.headers["authorization"]);
    const who = user ?? netKeyInput(req.ip) ?? req.ip;
    // Hung up while we looked: nothing is coming, and nothing would say when to stop counting it.
    if (socket.destroyed) return;
    // What it says it is, as it can send no more than that. One that does not say is taken for a whole file; Ask takes two at once.
    const said = Number(req.headers["content-length"]) || 0;
    let bytes = Math.min(said || FILE_MAX, req.routeOptions.config.uploadMax ?? 2 * FILE_MAX);
    const mine = callers.get(who) ?? { coming: 0, bytes: 0 };
    const theirs = mine.coming >= EACH.coming || mine.bytes + bytes > EACH.bytes;
    // Anybody can send to the site's demo, from any number of addresses: those not signed in have half the places between them.
    if (theirs || all.coming >= (user ? ALL.coming : ALL.coming / 2) || all.bytes + ROOM * bytes > ALL.bytes) {
      return reply.code(503).header("retry-after", "5").send({ code: "busy", message: theirs ? "Your last files are still on their way. Try this one again in a moment." : "Too many files are coming in at once. Try again in a moment." });
    }
    callers.set(who, mine);
    const add = (n: Held): void => { for (const h of [mine, all]) { h.coming += n.coming; h.bytes += n.bytes; } };
    add({ coming: 1, bytes });

    const from = socket.bytesRead;
    let seen = from;
    const still = setInterval(() => {
      // Only while we are reading: a body we have not got to yet is not late.
      if (raw.readableFlowing && socket.bytesRead === seen) raw.destroy();
      seen = socket.bytesRead;
    }, STILL_MS);
    still.unref();

    let coming = true;
    const arrived = (): void => {
      if (!coming) return;
      coming = false;
      clearInterval(still);
      const spare = said ? 0 : Math.max(0, bytes - (socket.bytesRead - from));
      bytes -= spare;
      add({ coming: -1, bytes: -spare });
    };
    let open = true;
    const over = (): void => {
      if (!open) return;
      open = false;
      arrived();
      socket.off("close", over);
      add({ coming: 0, bytes: -bytes });
      if (!mine.coming && !mine.bytes) callers.delete(who);
    };
    raw.once("close", arrived);
    reply.raw.once("close", over);
    // An answer still waiting its turn on a connection that is cut never closes itself.
    socket.once("close", over);
  });
}

export async function registerPlugins(app: FastifyInstance, deps: PluginDeps): Promise<void> {
  const { cfg } = deps;
  // One file, and a handful of text fields: the most any route reads is six
  // (/v1/transcribe-clean). Unbounded, a single request could stream field after
  // field for as long as the connection stayed open.
  await app.register(multipart, {
    limits: { fileSize: FILE_MAX, files: 1, fields: 20 },
  });
  boundUploads(app);
  // One frame is a few KB of PCM (the largest a client sends is its pre-roll,
  // ~96 KB). The library default is 100 MB per frame, buffered whole before any
  // route code can refuse it.
  await app.register(websocket, { options: { maxPayload: 4 * 1024 * 1024 } });

  // --- Rate limiter (must register BEFORE any route that needs throttling) ---
  // Fastify applies plugin hooks in registration order, so /v1/media/* + admin
  // routes below need this plugin already in place to be throttleable.
  await app.register(rateLimit, {
    global: false,
    // The ceiling, per bucket, slow-aware (slowAwareMax above). A function `max` is supported from
    // @fastify/rate-limit 9.x; the slow list is in memory, so this never waits on anything.
    max: slowAwareMax(cfg.RATE_LIMIT_MAX),
    timeWindow: cfg.RATE_LIMIT_WINDOW_MS,
    keyGenerator: async (req) => {
      // Key by the VERIFIED user id when we can prove it, else by client IP.
      //
      // The user id is read from a LOCALLY signature-verified JWT (localUserId —
      // no network), so this reacts to the authenticated user without the two
      // hazards that keying on the raw Authorization header had: (1) a forged /
      // rotated token can't mint a fresh bucket — it fails verification and falls
      // through to the IP bucket; (2) there's no per-request Supabase round-trip
      // to amplify. Real users behind one NAT/CGNAT egress IP now get their own
      // buckets instead of sharing (and 429-storming) a single per-IP one.
      //
      // req.ip is trustworthy (trustProxy is the exact proxy hop count, so
      // X-Forwarded-For can't be spoofed). When no JWT secret / JWKS is configured
      // localUserId returns null and this degrades to the prior per-IP behavior.
      const uid = await localUserId(req.headers["authorization"]);
      return uid ? "u:" + uid : "ip:" + req.ip;
    },
  });
}
