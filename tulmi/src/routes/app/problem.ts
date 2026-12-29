/**
 * WHEN AN APP BREAKS ON SOMEBODY'S COMPUTER, WE HEAR OF IT (docs/app-problems.md): POST /v1/app/problem, from the desktop app
 * (TAILZU-DESKTOP src/main/problems.js). It needs no sign-in, because an app can break before there is one, so what it takes is held to a
 * few short, plain fields, and each is trimmed here again whatever the app did.
 *
 * It goes to the log and to Sentry, as the server's own errors do. A kind of break not seen before in that version is also pushed to the owner
 * (OPS_ALERT_USER_ID), a few a day at most: that is how a bad release is seen in its first hour.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { captureException } from "../../observability.js";

const PROBLEM_ROUTE = "/v1/app/problem";
const ALERTS_A_DAY = 3;
const SEEN_MAX = 500;

/** One word or name of the app's own: nothing that could be a sentence, an address or markup. */
const plain = (max: number) => z.string().max(400).transform((s) => s.replace(/[^\w .:/@<>#()$[\]-]/g, "").trim().slice(0, max));
const Problem = z.object({
  what: z.enum(["error", "promise", "page", "helper"]),
  name: plain(60),
  said: z.string().max(400).default("").transform((s) => s.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/https?:\/\/\S+/gi, "<address>").replace(/[^\s@<>]+@[^\s@<>]+/g, "<email>").slice(0, 200)),
  stack: z.array(plain(160)).max(12).default([]),
  where: plain(40).optional(),
  at: z.number().finite().optional(),
  version: z.string().regex(/^\d{1,5}(?:\.\d{1,5}){0,3}(?:-[\w.]{1,20})?$/),
  platform: z.enum(["darwin", "win32", "linux"]),
  arch: z.string().regex(/^\w{1,12}$/).optional(),
  os: plain(40).optional(),
  electron: plain(20).optional(),
  edition: plain(20).optional(),
});
export type AppProblem = z.infer<typeof Problem>;

const COMPUTER = { darwin: "Mac", win32: "Windows", linux: "Linux" } as const;

export interface ProblemDeps {
  rateLimit: unknown;
  /** Tell the owner; unset when nobody is to be told. */
  alert?: (m: { title: string; body: string; key: string }) => Promise<void>;
  now?: () => number;
}

export function registerProblemRoutes(app: FastifyInstance, deps: ProblemDeps): void {
  const now = deps.now ?? Date.now;
  const seen = new Set<string>();
  let day = "", told = 0;

  app.post(PROBLEM_ROUTE, { bodyLimit: 8 * 1024, config: deps.rateLimit as never }, async (req, reply) => {
    const got = Problem.safeParse(req.body);
    if (!got.success) return reply.code(400).send({ code: "bad_request", message: "Not a problem report" });
    const p = got.data;
    req.log.warn({ problem: p }, "app problem");
    const err = new Error(p.said); err.name = p.name || "Error"; err.stack = `${err.name}: ${p.said}\n${p.stack.map((l) => `    at ${l}`).join("\n")}`;
    captureException(err, { from: "desktop", ...p, stack: undefined });
    const key = [p.version, p.platform, p.what, p.name, p.where ?? "", p.stack[0] ?? ""].join("|"), today = new Date(now()).toISOString().slice(0, 10);
    if (day !== today) { day = today; told = 0; }
    if (!seen.has(key)) {
      if (seen.size >= SEEN_MAX) seen.clear();
      seen.add(key);
      if (deps.alert && told < ALERTS_A_DAY) {
        told += 1;
        // Only fields this route holds to a fixed shape: it is open, so nothing somebody wrote is put on the owner's phone.
        const place = /^((?:src|cli)\/[\w./-]+:\d+)/.exec(p.stack[0] ?? "")?.[1];
        const broke = p.what === "page" ? "A page of the app went away" : p.what === "helper" ? "A part of the app stopped" : "The app hit an error";
        await deps.alert({ title: `${COMPUTER[p.platform]} app ${p.version} broke`, body: `${broke}${place ? ` at ${place}` : ""}. Not seen before in this version. The server's log has it.`, key: `ops:app:${today}:${told}` }).catch(() => {});
      }
    }
    return reply.code(204).send();
  });
}
