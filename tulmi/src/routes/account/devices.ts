/**
 * XODE IN THE TERMINAL: THE TERMINAL'S OWN SIGN-INS, AND THE PERSON'S LIST OF THEM (auth/deviceTokens.ts; docs/xode-cli.md).
 *
 * The terminal, signed in with its device token (Bearer xdt_…):
 *   GET    /v1/auth/device           → { id, name, platform, createdAt, lastUsedAt, user: { id, email?, name? } }  who it is signed in as
 *                                       (user.id: so the terminal's chat is the same thread as the app's, botsCodeWork/parts.ts)
 *                                      (`xode status`). 403 not_device with any other sign-in
 *   POST   /v1/auth/device/revoke    → { ok: true }  removes the token it was sent with (`xode logout`)
 *
 * The person, with any ordinary session (a device token is turned away from these by http/deviceScope.ts):
 *   GET    /v1/auth/devices          → { devices: [{ id, name, platform, kind: "cli", createdAt, lastUsedAt }] }  not removed, newest first
 *   DELETE /v1/auth/devices/:id      → { ok: true }  removes one of theirs; 404 not_found for anyone else's, or one already removed
 *
 * The desktop app's key (auth/deviceTokens.ts kind "desktop"; so Supabase ending a sign-in no longer signs the person out):
 *   POST   /v1/auth/desktop/key     with the app's ordinary session, { name?, platform?, replaces? } → { key, id }  a key for
 *                                      this computer; `replaces` (the key it held before) is removed, so one computer holds one
 *   POST   /v1/auth/desktop/resume  no sign-in, { key } → { tokenHash, type }  a one-time sign-in to the key's account, which
 *                                      the app redeems at Supabase's /auth/v1/verify; 401 { code: "gone" } for a key removed
 *                                      or unknown, or an account suspended; 503 { code: "failed" } when none could be made now
 *   POST   /v1/auth/desktop/forget  no sign-in, { key } → { ok: true }  the person signed out on that computer: the key goes
 *
 * Times are epoch ms; lastUsedAt is null until the token is first used, and moves at most every ten minutes. A removed token
 * stops working at once on this server instance, and within a minute on the others (auth/deviceTokens.ts CACHE_MS).
 * Rate-limited per address or person, like the link routes.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { deviceTokens, type DevicePlatform, type DeviceTokens } from "../../auth/deviceTokens.js";
import { resumeSignIn, type Minted } from "../../auth/deviceLink.js";
import { computerLeft } from "../../computer/index.js";
import { getProfile } from "../../profile/store.js";

type Limit = { max: number; timeWindow: number };
export interface DeviceRouteOpts {
  /** The service; absent, the server's own. */
  tokens?: DeviceTokens;
  /** Who is asking (tests); absent, the app's own resolveUser. */
  resolve?: (authorization: string | undefined) => Promise<AuthedUser | null>;
  /** The person's own name, as they gave it (tests); absent, their profile's. */
  nameOf?: (user: AuthedUser) => Promise<string | undefined>;
  /** Off in tests that do not register the limiter. */
  limits?: boolean;
  /** A one-time sign-in for a desktop key's account (tests); absent, auth/deviceLink.ts resumeSignIn. */
  resume?: (userId: string) => Promise<Minted | { error: "gone" }>;
}

const LIMITS: Record<"read" | "revoke" | "key" | "resume", Limit> = {
  // `xode status` and the Settings page: a person's few terminals, read now and then.
  read: { max: 60, timeWindow: 60_000 },
  revoke: { max: 20, timeWindow: 10 * 60_000 },
  // A key is made once per sign-in on a computer, and traded only when Supabase has ended one.
  key: { max: 10, timeWindow: 10 * 60_000 },
  resume: { max: 10, timeWindow: 10 * 60_000 },
};

const bodyOf = (b: unknown): Record<string, unknown> => (b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {});
const PLATFORMS: DevicePlatform[] = ["mac", "windows", "linux"];

const profileName = async (user: AuthedUser): Promise<string | undefined> =>
  (await getProfile(user).catch(() => null))?.fullName?.trim() || undefined;

export function registerDeviceRoutes(app: FastifyInstance, opts: DeviceRouteOpts = {}): void {
  const tokens = () => opts.tokens ?? deviceTokens();
  const resolve = opts.resolve ?? resolveUser;
  const nameOf = opts.nameOf ?? profileName;
  const resume = opts.resume ?? ((userId: string) => resumeSignIn(userId));
  const limit = (l: Limit) => (opts.limits === false ? {} : { config: { rateLimit: l } });
  const noStore = (reply: FastifyReply) => reply.header("Cache-Control", "no-store");
  const person = async (req: FastifyRequest, reply: FastifyReply): Promise<AuthedUser | null> => {
    const user = await resolve(req.headers["authorization"]);
    if (!user) { await reply.code(401).send({ code: "unauthorized", message: "Sign in first" }); return null; }
    return user;
  };
  const terminal = async (req: FastifyRequest, reply: FastifyReply): Promise<(AuthedUser & { deviceId: string }) | null> => {
    const user = await person(req, reply);
    if (!user) return null;
    if (!user.deviceId) { await reply.code(403).send({ code: "not_device", message: "This is for Xode in the terminal." }); return null; }
    return user as AuthedUser & { deviceId: string };
  };

  app.get("/v1/auth/device", limit(LIMITS.read), async (req, reply) => {
    const user = await terminal(req, reply);
    if (!user) return reply;
    const d = await tokens().device(user.id, user.deviceId);
    noStore(reply);
    // Removed a moment ago on another instance: the same as signed out.
    if (!d) return reply.code(401).send({ code: "unauthorized", message: "Sign in first" });
    const name = (await nameOf(user)) ?? user.providerName;
    return {
      id: d.id, name: d.name, platform: d.platform, createdAt: d.createdAt, lastUsedAt: d.lastUsedAt,
      user: { id: user.id, ...(user.email ? { email: user.email } : {}), ...(name ? { name } : {}) },
    };
  });

  app.post("/v1/auth/device/revoke", limit(LIMITS.revoke), async (req, reply) => {
    const user = await terminal(req, reply);
    if (!user) return reply;
    await tokens().revoke(user.id, user.deviceId);
    noStore(reply);
    // Already removed (on another instance, a moment ago) reads the same: the terminal is signed out either way.
    return { ok: true };
  });

  app.get("/v1/auth/devices", limit(LIMITS.read), async (req, reply) => {
    const user = await person(req, reply);
    if (!user) return reply;
    noStore(reply);
    return { devices: await tokens().list(user.id) };
  });

  app.delete<{ Params: { id: string } }>("/v1/auth/devices/:id", limit(LIMITS.revoke), async (req, reply) => {
    const user = await person(req, reply);
    if (!user) return reply;
    noStore(reply);
    if (!(await tokens().revoke(user.id, String(req.params.id ?? "")))) return reply.code(404).send({ code: "not_found" });
    return { ok: true };
  });

  // ------------------------------------------------------------------ the desktop app's key

  app.post("/v1/auth/desktop/key", limit(LIMITS.key), async (req, reply) => {
    const user = await person(req, reply);
    if (!user) return reply;
    noStore(reply);
    // A terminal's token never gets here (http/deviceScope.ts); a key is for a session's own computer.
    if (user.deviceId) return reply.code(403).send({ code: "not_session" });
    const b = bodyOf(req.body);
    const name = typeof b.name === "string" ? b.name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 64) : "";
    const platform = PLATFORMS.find((p) => p === b.platform) ?? "";
    // The key this computer held before (another account's, or one it is replacing): removed when it is this person's.
    if (typeof b.replaces === "string") {
      const old = await tokens().desktopKey(b.replaces).catch(() => null);
      if (old && old.userId === user.id) await tokens().revoke(user.id, old.id).catch(() => false);
    }
    const made = await tokens().issue({ userId: user.id, name: name || "Desktop app", platform, kind: "desktop" });
    return { key: made.token, id: made.id };
  });

  app.post("/v1/auth/desktop/resume", limit(LIMITS.resume), async (req, reply) => {
    noStore(reply);
    const b = bodyOf(req.body);
    const held = typeof b.key === "string" ? await tokens().desktopKey(b.key).catch(() => undefined) : null;
    if (held === undefined) return reply.code(503).send({ code: "failed" });
    if (!held) return reply.code(401).send({ code: "gone" });
    const minted = await resume(held.userId).catch((): Minted => ({ error: "failed" }));
    if ("error" in minted) {
      if (minted.error === "gone") { await tokens().revoke(held.userId, held.id).catch(() => false); return reply.code(401).send({ code: "gone" }); }
      return reply.code(503).send({ code: "failed" });
    }
    req.log.info({ device: held.id }, "desktop: signed in again with its key");
    return { tokenHash: minted.tokenHash, type: minted.type };
  });

  app.post("/v1/auth/desktop/forget", limit(LIMITS.revoke), async (req, reply) => {
    noStore(reply);
    const b = bodyOf(req.body);
    const held = typeof b.key === "string" ? await tokens().desktopKey(b.key).catch(() => null) : null;
    if (held) {
      await tokens().revoke(held.userId, held.id).catch(() => false);
      // Signed out there: not one a job from the phone can be for any more.
      await computerLeft(held.userId, held.platform).catch(() => undefined);
    }
    return { ok: true };
  });
}
