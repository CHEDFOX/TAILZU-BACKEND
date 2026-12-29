/**
 * THE EDIT DESK'S DOORS (src/cinema/edit, docs/edit.md). The signed-in person's own:
 *
 *   GET    /v1/cinema/edits               -> { studio, edits: [EditView] } last changed first
 *   POST   /v1/cinema/edits               { from: "picture" | "film" | "upload", id } opens it: the same project each time -> 200 EditView
 *   POST   /v1/cinema/edits/songs         { words, lyrics?, instrumental?, seconds? } a song made from words -> 202 EditView
 *   GET    /v1/cinema/edits/:id           -> EditView
 *                                         with what the editor shows of the version on show: `see`, null while it is being worked out, and
 *                                         `found`, the writing in a picture, null until it was asked for (/words)
 *   POST   /v1/cinema/edits/:id/change    { words } or { ops: [...] } (ops.ts), files?: [an upload's id, or its attachment], on?: a version,
 *                                         pick?: what they marked by hand { area?, shape?, from?, to?, as?, was? }, takes?: 2 to choose from
 *                                         -> 202 EditView (state working; the new version arrives on it)
 *   POST   /v1/cinema/edits/:id/layers    { on: [2, -3, 5] } its edits, in order, a minus for one switched off -> 200 or, when it has to be
 *                                         made, working -> EditView
 *   POST   /v1/cinema/edits/:id/words     the writing in a picture -> { words: [{ text, area }] }
 *   POST   /v1/cinema/edits/:id/use       { n } the version shown: undo, redo, going back -> EditView
 *   POST   /v1/cinema/edits/:id/rename    { name } -> EditView
 *   DELETE /v1/cinema/edits/:id           the project and its versions; what it was made from stays -> { ok: true }
 *
 * With BOTS off, the bot off (CINEMA) or the desk off (CINEMA_EDIT) every one is 404. Nothing a person typed is logged.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import { EditError, type EditRow, type OpenFrom, type EditService } from "../../cinema/edit/index.js";
import { clockOf, specOf } from "../../cinema/edit/ops.js";
import { ownerOfKey, signMedia } from "../../cinema/media.js";
import { editOn } from "../../cinema/switches.js";

export interface EditRouteDeps {
  rateLimit: unknown;
  bots: unknown;
  /** Null: the bot is not switched on. */
  edits: EditService | null;
}

const link = (key: string): string => (ownerOfKey(key) ? signMedia(key) : "");

/** What is being done now, in words: never how or by what. */
function doing(r: EditRow): string {
  const j = r.job;
  if (!j) return "";
  if (j.opening) return "Opening it";
  if (j.song) return "Making your song";
  if (j.motion) return "Bringing it to life";
  if (j.stack) return "Putting it together";
  if (!j.ops) return "Reading what you want";
  const op = j.ops[Math.min(j.at, j.ops.length - 1)];
  if (j.takes === 2) return j.first === undefined ? "Making the first of two" : "Making the second";
  const n = j.ops.length > 1 ? ` (${Math.min(j.at + 1, j.ops.length)} of ${j.ops.length})` : "";
  return op ? `${NOW[specOf(op.do).how]}${n}` : "Working on it";
}
const NOW = { tool: "Making the edit", model: "Making the change", studio: "In the music studio" } as const;

/** The edits the version on show is made of, oldest first, and which are on. */
function layersOf(r: EditRow): { n: number; on: boolean; what: string }[] {
  const v = r.versions.find((x) => x.n === r.head);
  return (v?.stack?.on ?? []).flatMap((n) => { const made = r.versions.find((x) => x.n === Math.abs(n)); return made ? [{ n: Math.abs(n), on: n > 0, what: made.what }] : []; });
}

/** A project as the apps read it: no owner id, no file keys, no costs; each version's file as a signed link. */
export const editView = (r: EditRow) => ({
  id: r.id, kind: r.kind, name: r.name, from: r.origin_kind, state: r.state, doing: doing(r), asked: r.job?.words ?? "", reply: r.reply, error: r.error, head: r.head,
  versions: r.versions.map((v) => ({
    n: v.n, parent: v.parent, what: v.what, words: v.words, seconds: v.seconds, length: v.seconds ? clockOf(v.seconds) : "", width: v.width, height: v.height, type: v.type, url: link(v.key), at: v.at, ...(v.take ? { take: v.take } : {}),
  })),
  layers: layersOf(r),
  createdMs: r.created_ms, updatedMs: r.updated_ms,
});

const str = (v: unknown): string => (typeof v === "string" ? v : "");
/** An upload named by its id, or by the attachment the app kept of it. */
export const fileIds = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((x) => (typeof x === "string" ? x : str((x as { id?: unknown } | null)?.id))).filter(Boolean);
const FROM = new Set<string>(["picture", "film", "upload"]);

export function registerCinemaEditRoutes(app: FastifyInstance, deps: EditRouteDeps): void {
  const rl = { config: { rateLimit: deps.rateLimit } } as Record<string, unknown>;
  const BASE = "/v1/cinema/edits";
  const door = (work: (user: AuthedUser, s: EditService, req: FastifyRequest, body: Record<string, unknown>) => Promise<unknown>, status = 200) =>
    async (req: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
      const user = await resolveUser(req.headers["authorization"]);
      if (!user) return reply.code(401).send({ code: "unauthorized", message: "Please sign in." });
      if (!deps.bots || !deps.edits) return reply.code(404).send({ code: "cinema_off", message: "The cinema bot isn't switched on." });
      if (!editOn()) return reply.code(404).send({ code: "edit_off", message: "Editing is switched off for now." });
      try {
        const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
        return reply.header("Cache-Control", "no-store").code(status).send(await work(user, deps.edits, req, body));
      } catch (err) {
        if (err instanceof EditError) return reply.code(err.status).send({ code: "edit", message: err.message });
        if ((err as { name?: unknown } | null)?.name === "CutError") return reply.code(422).send({ code: "edit", message: (err as Error).message });
        throw err;
      }
    };
  const idOf = (req: FastifyRequest): string => String((req.params as { id?: unknown }).id ?? "").slice(0, 80);

  app.get(BASE, rl, door(async (user, s) => ({ studio: s.studio, edits: (await s.list(user.id)).map(editView) })));
  app.post(BASE, rl, door(async (user, s, _req, b) => {
    if (!FROM.has(str(b.from))) throw new EditError("Pick something to edit.");
    return editView(await s.open(user.id, b.from as OpenFrom, str(b.id).slice(0, 80)));
  }));
  app.post(`${BASE}/songs`, rl, door(async (user, s, _req, b) =>
    editView(await s.song(user.id, { words: str(b.words), lyrics: str(b.lyrics), instrumental: b.instrumental === true, ...(Number(b.seconds) > 0 ? { seconds: Number(b.seconds) } : {}) })), 202));
  app.get(`${BASE}/:id`, rl, door(async (user, s, req) => {
    const r = await s.get(user.id, idOf(req));
    if (!r) throw new EditError("There is no such edit.", 404);
    const [see, found] = await Promise.all([s.study(r).catch(() => null), s.wordsRead(r)]);
    return { ...editView(r), found, see: see ? { ...see.study, strip: see.study.strip && see.strip ? { ...see.study.strip, url: link(see.strip) } : null } : null };
  }));
  app.post(`${BASE}/:id/layers`, rl, door(async (user, s, req, b) => editView(await s.layers(user.id, idOf(req), b.on))));
  app.post(`${BASE}/:id/words`, rl, door(async (user, s, req) => ({ words: await s.found(user.id, idOf(req)) })));
  app.post(`${BASE}/:id/change`, rl, door(async (user, s, req, b) => editView(await s.change(user.id, idOf(req), {
    words: str(b.words), ...(Array.isArray(b.ops) ? { ops: b.ops } : {}), files: fileIds(b.files), ...(Number.isInteger(b.on) ? { on: b.on as number } : {}),
    ...(b.pick && typeof b.pick === "object" ? { pick: b.pick } : {}), ...(b.takes === 2 ? { takes: 2 } : {}),
  })), 202));
  app.post(`${BASE}/:id/use`, rl, door(async (user, s, req, b) => editView(await s.use(user.id, idOf(req), Number(b.n)))));
  app.post(`${BASE}/:id/rename`, rl, door(async (user, s, req, b) => editView(await s.rename(user.id, idOf(req), str(b.name)))));
  app.delete(`${BASE}/:id`, rl, door(async (user, s, req) => { await s.remove(user.id, idOf(req)); return { ok: true }; }));
}
