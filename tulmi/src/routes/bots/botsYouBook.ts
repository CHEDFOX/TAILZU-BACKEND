/**
 * YOUR BOOK (src/book, docs/book.md): what you told X0 to keep, by kind, read back exactly. Signed in; only ever your own.
 *
 *   GET    /v1/bots/you/book                    -> BookOverview            counts, money per currency, dates coming up
 *   GET    /v1/bots/you/book/kind/:kind         -> { kind, entries, balances? }   balances for money only
 *   GET    /v1/bots/you/book/person/:who        -> { person, who, entries, balances }   :who is a person's key (book/words.ts personKey)
 *   POST   /v1/bots/you/book                    { kind, person?, what?, amount?, currency?, way?, place?, day?, yearly? } -> BookSaid   kept as "you"
 *   PATCH  /v1/bots/you/book/entry/:id          { done?, what?, place?, day? } -> BookSaid   (PUT does the same: the screens have no PATCH)
 *   DELETE /v1/bots/you/book/entry/:id          -> BookSaid                 forgotten
 *   DELETE /v1/bots/you/book                    -> { ok, forgotten }        the whole book
 *
 * Every route takes the person's offset as `tz` (a query on a read, the body on a write), 330 when not given. While BOOK is off every
 * route answers 404 book_off. The checks (no secrets, the limits, the amounts) are the service's, the same ones a bot's tool meets.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { BOOK_KINDS, type Book, type BookKind, type KeepArgs } from "../../book/index.js";
import type { BotsAreaDeps } from "./botsArea.js";

export const BOOK_PATH = "/v1/bots/you/book";

type Body = Record<string, unknown>;
const bodyOf = (b: unknown): Body => (b && typeof b === "object" && !Array.isArray(b) ? (b as Body) : {});
const param = (req: FastifyRequest, k: string): string => String((req.params as Record<string, unknown>)[k] ?? "");
const ID = /^[a-z0-9]{8}$/;
/** A person's key: lower case words, short. Whatever else is asked for matches nothing. */
const WHO = /^[a-z0-9 ._'-]{1,60}$/;

class Refuse extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

/** The person's offset from UTC in minutes, from `tz` (a number or a numeric string), clamped to the world's; India's when not given. */
const tzOf = (v: unknown): number => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.max(-720, Math.min(840, Math.round(n))) : 330;
};

/** A string field, trimmed and held to a cap; undefined when absent. A value of the wrong kind is a 400, not dropped. */
function text(b: Body, k: string, max: number): string | undefined {
  const v = b[k];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new Refuse(400, "bad_request", `${k} must be text.`);
  const t = v.trim();
  if (t.length > max) throw new Refuse(400, "bad_request", `${k} may be ${max} characters at most.`);
  return t || undefined;
}

export function registerYouBookRoutes(app: FastifyInstance, deps: BotsAreaDeps, o: { book: () => Book | null }): void {
  const RL = { config: deps.rateLimit };

  const run = (fn: (user: AuthedUser, book: Book, req: FastifyRequest) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
    // Off is off for everyone, signed in or not: there is nothing here to ask about.
    const book = o.book();
    if (!book) return reply.code(404).send({ code: "book_off", message: "The book isn't switched on." });
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      return reply.send(await fn(user, book, req));
    } catch (err) {
      if (err instanceof Refuse) return reply.code(err.status).send({ code: err.code, message: err.message });
      req.log.error({ err: (err as Error)?.name }, "your book: request failed");
      return reply.code(500).send({ code: "failed", message: "Couldn't do that just now." });
    }
  };
  const kindOf = (req: FastifyRequest): BookKind => {
    const k = param(req, "kind");
    if (!(BOOK_KINDS as readonly string[]).includes(k)) throw new Refuse(404, "not_found", "There's no such kind.");
    return k as BookKind;
  };
  const idOf = (req: FastifyRequest): string => {
    const id = param(req, "id");
    if (!ID.test(id)) throw new Refuse(404, "not_found", "That isn't in your book any more.");
    return id;
  };
  const clock = (v: unknown) => ({ now: Date.now(), tz: tzOf(v) });
  const queryTz = (req: FastifyRequest) => clock((req.query as Record<string, unknown> | undefined)?.tz);

  app.get(BOOK_PATH, RL, run((user, book, req) => book.overview(user.id, queryTz(req))));

  app.get(`${BOOK_PATH}/kind/:kind`, RL, run(async (user, book, req) => {
    const kind = kindOf(req);
    const entries = await book.entries(user.id, { kind });
    return { kind, entries, ...(kind === "money" ? { balances: await book.balances(user.id) } : {}) };
  }));

  app.get(`${BOOK_PATH}/person/:who`, RL, run(async (user, book, req) => {
    const who = param(req, "who").trim().toLowerCase();
    if (!WHO.test(who)) throw new Refuse(404, "not_found", "There's no such person in your book.");
    const entries = await book.entries(user.id, { who });
    const balances = (await book.balances(user.id)).filter((b) => b.who === who);
    // The person as they said the name; the key when nothing is kept about them (the screen says so).
    const person = entries.find((e) => e.person)?.person ?? balances[0]?.person ?? who;
    return { person, who, entries, balances };
  }));

  app.post(BOOK_PATH, RL, run(async (user, book, req) => {
    const b = bodyOf(req.body);
    if (typeof b.kind !== "string" || !(BOOK_KINDS as readonly string[]).includes(b.kind)) throw new Refuse(400, "bad_request", "kind is what is kept: money, thing, date, promise, where, person or note.");
    if (b.amount !== undefined && b.amount !== null && (typeof b.amount !== "number" || !Number.isFinite(b.amount))) throw new Refuse(400, "bad_request", "amount must be a number.");
    if (b.yearly !== undefined && typeof b.yearly !== "boolean") throw new Refuse(400, "bad_request", "yearly is yes or no.");
    const person = text(b, "person", 60), what = text(b, "what", 200), currency = text(b, "currency", 3), way = text(b, "way", 20);
    const place = text(b, "place", 160), day = text(b, "day", 10);
    const a: KeepArgs = {
      kind: b.kind as BookKind,
      ...(person ? { person } : {}), ...(what ? { what } : {}),
      ...(typeof b.amount === "number" ? { amount: b.amount } : {}),
      ...(currency ? { currency } : {}), ...(way ? { way } : {}), ...(place ? { place } : {}), ...(day ? { day } : {}),
      ...(typeof b.yearly === "boolean" ? { yearly: b.yearly } : {}),
    };
    return book.keep(user.id, a, { ...clock(b.tz), by: "you" });
  }));

  // PATCH, and PUT for the screens (a kit action has no PATCH): the same change.
  const change = run(async (user, book, req) => {
    const id = idOf(req);
    const b = bodyOf(req.body);
    if (b.done !== undefined && typeof b.done !== "boolean") throw new Refuse(400, "bad_request", "done is yes or no.");
    const what = text(b, "what", 200), place = text(b, "place", 160), day = text(b, "day", 10);
    if (b.done === undefined && !what && !place && !day) throw new Refuse(400, "bad_request", "Nothing to change.");
    return book.change(user.id, {
      id, ...(typeof b.done === "boolean" ? { done: b.done } : {}), ...(what ? { what } : {}), ...(place ? { place } : {}), ...(day ? { day } : {}),
    }, clock(b.tz));
  });
  app.patch(`${BOOK_PATH}/entry/:id`, RL, change);
  app.put(`${BOOK_PATH}/entry/:id`, RL, change);

  app.delete(`${BOOK_PATH}/entry/:id`, RL, run((user, book, req) => book.change(user.id, { id: idOf(req), forget: true }, queryTz(req))));

  app.delete(BOOK_PATH, RL, run(async (user, book) => ({ ok: true, forgotten: await book.forgetAll(user.id) })));
}
