/**
 * WHAT IS ATTACHED: A REGISTRY OF HANDLERS BY KIND, A READ THAT HAPPENS ONCE, AND ONLY THE PART THAT MATTERS GOES TO A MODEL.
 *
 *   image       the VISION tier, once: "describe what is there" (role front_look). The description is what a reply is made from
 *   text, code  read directly (no model), capped, decoded as text; for a question, only the relevant windows of it are sent on
 *   audio, video, pdf, document, data, archive, other
 *               the media feature (src/media, docs/media.md) registers a handler for each; without it a clear "coming soon", with no model
 *               called and nothing guessed
 *
 * An AttachmentRef is the file's metadata: id, kind, mime, bytes, sha256, name. The bytes themselves come with the request (`data`,
 * base64) the first time. What was read is KEPT BY SHA-256 (per person), so the same file in a later message is read once: a follow-up
 * question about it sends only its ref, and the cached text is searched again for the new question, for nothing. A checksum the
 * client gives is checked against the bytes when there are bytes; the one the cache is keyed on is always the computed one.
 *
 * Caps keep a file from being a way to spend money or memory: at most 4 files a message, images up to 4 MB, text and code up to
 * 1 MB (the first 200,000 characters are read), at most 3,500 characters of a file reach a model, and a text the secret scan flags
 * is not sent at all (code/work/model.ts forModel).
 *
 * The handlers are a registry, so the media feature adds a kind by registering one. A handler that keeps its own files (the media one: bytes in a
 * bucket, text and chunks in the database, read once by SHA-256 for good and not for half an hour) has an `open`, and the registry hands the whole
 * reading to it. The registry can also be given `retype`, which decides a file's kind from its bytes and not from what the client claimed.
 * Nothing here reads the environment or a store.
 */
import { createHash } from "node:crypto";
import type { Budget } from "../code/brain/gateway.js";
import { forModel } from "../code/work/model.js";
import { CAP_PAISE } from "../artifacts/types.js";
import { askText, type FrontModel } from "./model.js";
import { comingSoon, type Lang } from "./words.js";
import type { DataTable } from "../media/types.js";
import { ATTACHMENT_KINDS, type AttachmentKind, type AttachmentRef, type FileNote } from "./types.js";

export const ATTACHMENTS_MAX = 4;
export const IMAGE_BYTES_MAX = 4 * 1024 * 1024;
export const TEXT_BYTES_MAX = 1024 * 1024;
const TEXT_CHARS_READ = 200_000;
/** The most of one file that is sent to a model. */
export const RELEVANT_CHARS = 3_500;
const WINDOW_LINES = 10;
const HEAD_LINES = 8;
const IMAGE_MIME = /^image\/(?:png|jpe?g|webp|gif)$/i;

/** One attachment as it arrives: its ref, and its bytes the first time. */
export interface AttachmentInput {
  ref: AttachmentRef;
  data?: Buffer;
}

export interface ReadCtx {
  question: string;
  lang: Lang;
  model: FrontModel;
  /** The most the reading of one file may cost. */
  budget: Budget;
  /** How many characters of each file are wanted; RELEVANT_CHARS when it is not said. */
  chars?: number;
}

export interface Extracted {
  /** The text a reply is made from: a file's text, or an image's description. */
  text: string;
  /** "unreadable": the bytes are not text (or not a picture) and nothing was made of them. */
  status: "read" | "described" | "unreadable";
  note?: string;
  paise: number;
}

/** What a handler that keeps its own files gives back: the part that matters, already wrapped for a model, and anything it found worth a visual. */
export interface Opened {
  text: string;
  status: "read" | "described" | "cached";
  note?: string;
  paise: number;
  /** Tables read from a spreadsheet or a CSV: a chart or a table artifact can be made from them. */
  tables?: DataTable[];
}

export type OpenOutcome = { ok: true; opened: Opened } | { ok: false; status: "unreadable" | "too_big" | "missing"; note: string };

export interface AttachmentHandler {
  readonly kinds: readonly AttachmentKind[];
  extract(input: { ref: AttachmentRef; data: Buffer }, ctx: ReadCtx): Promise<Extracted>;
  /**
   * For a handler that keeps its own files: reads (or recalls, by checksum) the file and returns the part a question is about. The registry's own
   * cache, size caps and `extract`/`relevant` are then not used for its kinds. `data` is absent when the file was read in an earlier message.
   */
  open?(input: { userId: string; ref: AttachmentRef; data?: Buffer; question: string }, ctx: ReadCtx): Promise<OpenOutcome>;
  /**
   * For a handler with an `open` that took the place of another for these kinds: whether it takes a file that came with its bytes. False hands the file
   * back to the handler it replaced (media: a small text or code file is read the front door's own way, kept in memory, with its lines numbered).
   */
  takes?(ref: AttachmentRef, data: Buffer): boolean;
  /** The part of the extracted text that matters for the question; the text cut to size when a handler has no better idea. */
  relevant?(text: string, question: string, max: number, kind: AttachmentKind): string;
}

// ------------------------------------------------------------------ the kinds

const CODE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|dart|vue|svelte|php|rb|c|h|cc|cpp|hpp|cs|sh|bash|zsh|sql|css|scss|html|xml|json|ya?ml|toml|ini|gradle|lua|r|scala|ex|exs|clj|hs|tf)$/i;
const TEXT_EXT = /\.(?:txt|md|markdown|csv|tsv|log|rtf|tex|srt|vtt|env\.example)$/i;

/** What kind of file this is, from what the client says it is and what it is called. */
export function kindOf(mime: string, name: string): AttachmentKind {
  const m = mime.toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("audio/")) return "audio";
  if (m.startsWith("video/")) return "video";
  if (m === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (CODE_EXT.test(name) || /(?:javascript|typescript|json|xml|yaml|x-sh|x-python|sql)/.test(m)) return "code";
  if (m.startsWith("text/") || TEXT_EXT.test(name)) return "text";
  return "other";
}

/** One attachment from a request's body, or why not. */
export function refFromBody(v: unknown): { ok: true; input: AttachmentInput } | { ok: false; why: string } {
  if (!v || typeof v !== "object") return { ok: false, why: "an attachment is an object" };
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number): string | null => (typeof x === "string" && x.length > 0 && x.length <= max ? x : null);
  const id = str(o.id, 100);
  const name = str(o.name, 200);
  const mime = typeof o.mime === "string" && o.mime.length <= 100 ? o.mime : "";
  if (!id || !name) return { ok: false, why: "an attachment needs an id and a name" };
  if (!Number.isFinite(o.bytes) || (o.bytes as number) < 0 || (o.bytes as number) > 50 * 1024 * 1024) return { ok: false, why: "bytes is the file's size, up to 50 MB" };
  const sha = typeof o.sha256 === "string" && /^[0-9a-f]{64}$/i.test(o.sha256) ? o.sha256.toLowerCase() : null;
  if (!sha) return { ok: false, why: "sha256 is the file's SHA-256, in hex" };
  const kind = (ATTACHMENT_KINDS as readonly string[]).includes(String(o.kind)) ? (o.kind as AttachmentKind) : kindOf(mime, name);
  let data: Buffer | undefined;
  if (o.data !== undefined) {
    if (typeof o.data !== "string" || o.data.length > 8 * 1024 * 1024 || !/^[A-Za-z0-9+/=\s]*$/.test(o.data)) return { ok: false, why: "data is the file's bytes, in base64, up to 6 MB" };
    data = Buffer.from(o.data, "base64");
  }
  return { ok: true, input: { ref: { id, kind, mime, bytes: Math.round(o.bytes as number), sha256: sha, name }, ...(data ? { data } : {}) } };
}

// ------------------------------------------------------------------ the relevant part

const STOP = new Set(["the", "and", "for", "that", "this", "with", "what", "which", "where", "when", "how", "does", "are", "was", "from", "have", "has", "can", "about", "kya", "hai", "mein", "yeh", "woh", "kaun", "kaise"]);
const wordsOf = (q: string): string[] => [...new Set((q.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []).filter((w) => w.length >= 3 && !STOP.has(w)))].slice(0, 12);

/**
 * The windows of a text that share the most words with the question, in the order they come, with the head of the file first for
 * orientation, and what was left out marked. A text that fits is returned whole. `numbered` puts line numbers in front, so a reply can cite a line.
 * A window too big for the room that is left is cut down around the line that matches best, so a file of long lines still yields its answer.
 */
export function relevantPart(text: string, question: string, max: number, numbered: boolean): string {
  const lines = text.split("\n");
  const label = (i: number, l: string): string => `${numbered ? `${i + 1}: ` : ""}${l.length > 300 ? `${l.slice(0, 299)}…` : l}`;
  const rendered = lines.map((l, i) => label(i, l));
  const whole = rendered.join("\n");
  if (whole.length <= max) return whole;
  const q = wordsOf(question);
  const hits = (i: number): number => { const l = lines[i]!.toLowerCase(); return q.reduce((n, w) => n + (l.includes(w) ? 1 : 0), 0); };
  const MARK = 40;
  const span = (from: number, to: number): string => rendered.slice(from, to).join("\n");

  const head = { from: 0, to: Math.min(lines.length, HEAD_LINES) };
  const chosen: Array<{ from: number; to: number }> = [head];
  let size = span(head.from, head.to).length;

  const windows: Array<{ from: number; to: number; score: number; best: number }> = [];
  for (let from = head.to; from < lines.length; from += WINDOW_LINES) {
    const to = Math.min(lines.length, from + WINDOW_LINES);
    let score = 0;
    let best = from;
    let bestHits = -1;
    for (let i = from; i < to; i += 1) {
      const h = hits(i);
      if (h > 0) score += h;
      if (h > bestHits) { bestHits = h; best = i; }
    }
    if (score > 0) windows.push({ from, to, score, best });
  }
  for (const w of windows.sort((a, b) => b.score - a.score || a.from - b.from)) {
    let { from, to } = w;
    // Too big for the room: the lines nearest the best match, as many as fit.
    while (to - from > 1 && size + span(from, to).length + MARK > max) {
      if (w.best - from >= to - 1 - w.best) from += 1; else to -= 1;
    }
    const part = span(from, to);
    if (size + part.length + MARK > max) continue;
    chosen.push({ from, to });
    size += part.length + MARK;
  }

  // With nothing matching, the start of the file is what there is.
  if (chosen.length === 1) {
    const extra = rendered.slice(head.to).join("\n");
    return `${span(head.from, head.to)}\n${extra.slice(0, Math.max(0, max - size - MARK))}\n[… the rest is left out]`;
  }
  chosen.sort((a, b) => a.from - b.from);
  const out: string[] = [];
  let at = 0;
  for (const w of chosen) {
    if (w.from > at) out.push(`[… lines ${at + 1}-${w.from} left out …]`);
    out.push(span(w.from, w.to));
    at = w.to;
  }
  if (at < lines.length) out.push(`[… lines ${at + 1}-${lines.length} left out …]`);
  return out.join("\n");
}

// ------------------------------------------------------------------ the handlers

/** Text and code: decoded, capped, no model. */
const textHandler: AttachmentHandler = {
  kinds: ["text", "code"],
  async extract({ data }) {
    const head = data.subarray(0, 8_000);
    if (head.includes(0)) return { text: "", status: "unreadable", paise: 0 };
    let text = data.subarray(0, TEXT_BYTES_MAX).toString("utf8");
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const cut = text.length > TEXT_CHARS_READ;
    return { text: cut ? text.slice(0, TEXT_CHARS_READ) : text, status: "read", ...(cut ? { note: "only the first 200,000 characters were read" } : {}), paise: 0 };
  },
  // Code is cited by line, so it is numbered; prose is not.
  relevant: (text, question, max, kind) => relevantPart(text, question, max, kind === "code"),
};

/** An image: described once by the vision tier. */
export const imageHandler: AttachmentHandler = {
  kinds: ["image"],
  async extract({ ref, data }, ctx) {
    const mime = IMAGE_MIME.test(ref.mime) ? ref.mime : "image/png";
    const url = `data:${mime};base64,${data.toString("base64")}`;
    const r = await askText(ctx.model, {
      role: "front_look", tier: "vision", purpose: "front.look", maxTokens: 500, budget: ctx.budget,
      user: [{ type: "text", text: `Question: ${forModel(ctx.question).slice(0, 600)}` }, { type: "image_url", image_url: { url } }],
    });
    return { text: r.text, status: "described", paise: r.paise };
  },
  relevant: (text, _q, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text),
};

// ------------------------------------------------------------------ the cache

interface Kept { text: string; status: "read" | "described"; note?: string; kind: AttachmentKind }

/** What was read, by person and checksum: bounded in files and in characters, and forgotten after half an hour. */
export class AttachmentCache {
  private readonly entries = new Map<string, Kept & { at: number }>();
  private chars = 0;

  constructor(private readonly now: () => number = Date.now, private readonly ttlMs = 30 * 60_000, private readonly maxEntries = 200, private readonly maxChars = 4_000_000) {}

  get(userId: string, sha: string): Kept | undefined {
    const k = `${userId}:${sha}`;
    const e = this.entries.get(k);
    if (!e) return undefined;
    if (this.now() - e.at > this.ttlMs) { this.drop(k); return undefined; }
    this.entries.delete(k);
    this.entries.set(k, e);
    return e;
  }

  set(userId: string, sha: string, v: Kept): void {
    const k = `${userId}:${sha}`;
    this.drop(k);
    this.entries.set(k, { ...v, at: this.now() });
    this.chars += v.text.length;
    while (this.entries.size > this.maxEntries || this.chars > this.maxChars) this.drop(this.entries.keys().next().value!);
  }

  private drop(k: string): void {
    const e = this.entries.get(k);
    if (e) { this.chars -= e.text.length; this.entries.delete(k); }
  }

  get size(): number { return this.entries.size; }
  clear(): void { this.entries.clear(); this.chars = 0; }
}

// ------------------------------------------------------------------ the registry

export interface ReadFile {
  name: string;
  kind: AttachmentKind;
  /** The part to send a model. */
  text: string;
}

export interface ReadResult {
  files: ReadFile[];
  notes: FileNote[];
  paise: number;
  /** Tables read from the spreadsheets and CSVs among the files, the first file's first. */
  tables: DataTable[];
}

/** A picture as the bot that answers is shown it (bots/run.ts): the bytes themselves, not a description of them. */
export interface Picture {
  /** The file's id, as the message or the thread names it. */
  id: string;
  name: string;
  mime: string;
  data: Buffer;
}

/** The files named by an id alone (one sent, or made, a moment ago), as the refs a message would have sent. One that is gone is left out. */
export type KeptReader = (userId: string, ids: readonly string[]) => Promise<AttachmentRef[]>;

/** Hands over the pictures among `inputs`, and the ones named by a file id alone (a photo sent a moment ago). What it cannot show it leaves out. */
export type PictureReader = (userId: string, inputs: readonly AttachmentInput[], ids: readonly string[]) => Promise<Picture[]>;

export const sha256Of = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

export class AttachmentRegistry {
  private readonly handlers = new Map<AttachmentKind, AttachmentHandler>();
  /** The handler an `open` handler replaced for a kind: it still reads what the newcomer does not take, and what it read lately. */
  private readonly bases = new Map<AttachmentKind, AttachmentHandler>();
  readonly cache: AttachmentCache;
  private retype: ((ref: AttachmentRef, data: Buffer) => AttachmentKind) | undefined;
  private show: PictureReader | undefined;
  private keptBy: KeptReader | null = null;

  constructor(o: {
    cache?: AttachmentCache; handlers?: readonly AttachmentHandler[];
    /** The kind of a file from its bytes. What the client said it was (`ref.kind`) is a claim; with this, only the bytes count. */
    retype?: (ref: AttachmentRef, data: Buffer) => AttachmentKind;
  } = {}) {
    this.cache = o.cache ?? new AttachmentCache();
    this.retype = o.retype;
    for (const h of o.handlers ?? [textHandler, imageHandler]) this.register(h);
  }

  /** From now on a file's kind is decided from its bytes (media/attach.ts). */
  useRetype(fn: (ref: AttachmentRef, data: Buffer) => AttachmentKind): void { this.retype = fn; }

  /** From now on pictures are handed over by the media feature: from what it keeps, with no metadata, and shrunk (media/attach.ts). */
  usePictures(fn: PictureReader): void { this.show = fn; }

  /** From now on a file is found again by its id alone (media/attach.ts). */
  useKept(fn: KeptReader): void { this.keptBy = fn; }

  /** The files of theirs these ids name, to be read again: none without the media feature, which is what keeps them. */
  async keptFiles(userId: string, ids: readonly string[]): Promise<AttachmentRef[]> {
    return ids.length && this.keptBy ? this.keptBy(userId, ids.slice(0, ATTACHMENTS_MAX)) : [];
  }

  /**
   * The pictures of a message as a bot that sees them is sent them, ATTACHMENTS_MAX at most. Without the media feature: the ones that came
   * with their bytes and are small enough. A picture that is not here is read as any file is (`read`).
   */
  async pictures(userId: string, inputs: readonly AttachmentInput[], ids: readonly string[] = []): Promise<Picture[]> {
    const some = inputs.slice(0, ATTACHMENTS_MAX);
    if (this.show) return this.show(userId, some, inputs.length ? [] : ids.slice(0, ATTACHMENTS_MAX));
    return some.flatMap(({ ref, data }) => (data && ref.kind === "image" && IMAGE_MIME.test(ref.mime) && data.length <= IMAGE_BYTES_MAX && sha256Of(data) === ref.sha256
      ? [{ id: ref.id, name: ref.name, mime: ref.mime, data }] : []));
  }

  /** A handler for the kinds it names; the media feature registers its own for audio, video and PDFs. */
  register(h: AttachmentHandler): void {
    for (const k of h.kinds) {
      const prev = this.handlers.get(k);
      if (h.open && prev && !prev.open) this.bases.set(k, prev);
      this.handlers.set(k, h);
    }
  }

  handles(kind: AttachmentKind): boolean { return this.handlers.has(kind); }

  async read(userId: string, inputs: readonly AttachmentInput[], ctx: ReadCtx): Promise<ReadResult> {
    const out: ReadResult = { files: [], notes: [], paise: 0, tables: [] };
    for (const [i, input] of inputs.entries()) {
      const { data } = input;
      // What the client says a file is can be wrong or a lie; with a typer, the bytes decide.
      const typed = data && this.retype ? this.retype(input.ref, data) : input.ref.kind;
      const ref: AttachmentRef = typed === input.ref.kind ? input.ref : { ...input.ref, kind: typed };
      const note = (status: FileNote["status"], words?: string): void => { out.notes.push({ id: ref.id, name: ref.name, kind: ref.kind, status, ...(words ? { note: words } : {}) }); };
      if (i >= ATTACHMENTS_MAX) { note("too_big", `Only the first ${ATTACHMENTS_MAX} files of a message are read.`); continue; }
      let handler = this.handlers.get(ref.kind);
      if (!handler) { note("coming_soon", comingSoon(ref.kind, ctx.lang)); continue; }

      // The checksum the cache is keyed on is the computed one. A client's that does not match the bytes is a file that is not what it says.
      const sha = data ? sha256Of(data) : ref.sha256;
      if (data && sha !== ref.sha256) { note("unreadable", "The file does not match its checksum, so it was not read."); continue; }

      // A file the handler it replaced read lately (kept in memory), or one the newcomer leaves to it, is read the way it always was.
      const base = this.bases.get(ref.kind);
      if (handler.open && base && (this.cache.get(userId, sha) || (data && handler.takes && !handler.takes(ref, data)))) handler = base;

      // A handler that keeps its own files reads (or recalls) the file and finds the part that matters itself.
      if (handler.open) {
        const r = await handler.open({ userId, ref, ...(data ? { data } : {}), question: ctx.question }, ctx);
        if (!r.ok) { note(r.status, r.note); continue; }
        out.paise += r.opened.paise;
        out.files.push({ name: ref.name, kind: ref.kind, text: forModel(r.opened.text) });
        if (r.opened.tables?.length) out.tables.push(...r.opened.tables);
        note(r.opened.status, r.opened.note);
        continue;
      }

      let kept = this.cache.get(userId, sha);
      let cached = true;
      if (!kept) {
        cached = false;
        if (!data) { note("missing", "I no longer have that file. Attach it again."); continue; }
        const cap = ref.kind === "image" ? IMAGE_BYTES_MAX : TEXT_BYTES_MAX;
        if (data.length > cap) { note("too_big", `That file is over ${Math.round(cap / 1024 / 1024)} MB, which is the most I read.`); continue; }
        if (ref.kind === "image" && !IMAGE_MIME.test(ref.mime)) { note("unreadable", "I can read PNG, JPEG, WebP and GIF pictures."); continue; }
        const got = await handler.extract({ ref, data }, ctx);
        out.paise += got.paise;
        if (got.status === "unreadable" || !got.text.trim()) { note("unreadable", "I could not read that file as text."); continue; }
        kept = { text: got.text, status: got.status, kind: ref.kind, ...(got.note ? { note: got.note } : {}) };
        this.cache.set(userId, sha, kept);
      }
      const part = (handler.relevant ?? ((t: string, _q: string, m: number) => t.slice(0, m)))(kept.text, ctx.question, ctx.chars ?? RELEVANT_CHARS, ref.kind);
      out.files.push({ name: ref.name, kind: ref.kind, text: forModel(part) });
      note(cached ? "cached" : kept.status, kept.note);
    }
    return out;
  }
}

/** What a vision call may cost: the artifact core's own cap for one. */
export const LOOK_CAP_PAISE = CAP_PAISE.vision;
