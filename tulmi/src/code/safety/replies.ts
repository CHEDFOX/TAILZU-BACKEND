/**
 * WHAT THE FIVE READERS OF /safety MAY ANSWER (principles/safety.ts says it to them, ask.ts asks, gates.ts decides what an answer proves).
 *
 * An answer is read kindly in its form and never in what it proves. A field nobody asked for is dropped, a long sentence is cut and a number in
 * quotes is a number: none of that is a reason to pay for the answer again. One entry of a list that cannot be read is dropped alone and the rest
 * is kept, and what was dropped is then missing, which the gates see: a class with no readable ruling was not ruled on, and "found" with no
 * readable claim proves nothing. So a sloppy answer closes less, and never fails quietly.
 *
 * A claim is the one entry whose loss could take a hole off the list, so claims that are cut or cannot be read are counted (`lost`), each with its class where
 * that can be read: the gates then take the reader's "found" for a doubt, and the count ends in a gap with a name.
 *
 * Only what the whole answer hangs on is refused outright (and asked for once more by the gateway): the end marks and the class rulings of a
 * reading, and the verdict of a refuter or a re-checker.
 */
import { z } from "zod";
import { oneLine } from "../work/model.js";
import { CLASS_IDS, type ClassId, type Gain, type Reach } from "./types.js";

/** The most entries read from one list of an answer. */
const LIST_MAX = 120;
/** Claims read from one answer. Past it a reader is shouting, not reading; the rest is not kept, and is counted. */
export const CLAIMS_MAX = 40;

const REACHES = ["anyone", "signed_in", "insider", "none"] as const satisfies readonly Reach[];
const GAINS = ["everything", "others_data", "limited", "hardening"] as const satisfies readonly Gain[];

/** Words of a model as one line, cut to what a row may hold. */
const words = (max: number) => z.preprocess((v) => (typeof v === "string" ? oneLine(v, max) : ""), z.string());
/** A quoted line keeps its inner spaces: it is compared with the file. */
const quoted = z.preprocess((v) => (typeof v === "string" ? v.slice(0, 600) : v), z.string().min(1));
const whole = z.preprocess((v) => (typeof v === "string" && /^\s*\d{1,9}\s*$/.test(v) ? Number(v) : v), z.number().int().min(0).max(100_000_000));
/** What a line is written with, numbers and the words round them. */
const LINE_WORDS = /^(?:\s|\d|lines?|l(?=\d)|to|through|and|[-\u2013\u2014.,:+|#&()[\]])+$/i;
/** The line and, where it was written as a stretch, its end: 6, "6", "L6", "6-7", "lines 6 to 7", [6, 7]. "6:12" is a line and a column. Null: no line. */
function spanOf(v: unknown): [number, number?] | null {
  if (typeof v === "number") return [v];
  const s = Array.isArray(v) && v.length && v.length <= 200 && v.every((x) => typeof x === "number" || typeof x === "string") ? v.join(", ") : v;
  if (typeof s !== "string" || s.length > 2_000 || /^\s*-/.test(s) || !LINE_WORDS.test(s)) return null;
  const all = [...s.matchAll(/\d+/g)].map((m) => Number(m[0]));
  if (!all.length) return null;
  const last = all[all.length - 1]!;
  return all.length > 1 && !/^\D*\d+\s*:/.test(s) && last > all[0]! ? [all[0]!, last] : [all[0]!];
}
const line = z.preprocess((v) => spanOf(v)?.[0] ?? v, z.number().int().min(0).max(100_000_000));
/** A file's number, however it was written: 3, "3", "file 3", "#3", [3]. */
const fileNo = z.preprocess((v) => {
  const one = Array.isArray(v) && v.length === 1 ? v[0] : v;
  return typeof one === "string" ? Number(/^\s*(?:file\s*)?#?(\d{1,9})\s*$/i.exec(one)?.[1] ?? NaN) : one;
}, whole);
const pathWord = z.preprocess((v) => (typeof v === "string" ? v.trim().replace(/^\.\//, "").slice(0, 400) : v), z.string().min(1));
/** One of ours, however it was spelt: "Signed in" is signed_in. */
const plain = (v: unknown): unknown => (typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : v);

/** A list whose unreadable entries are dropped one by one. `must`: with no list at all the answer is refused. */
const listOf = <S extends z.ZodTypeAny>(item: S, o: { max?: number; must?: boolean } = {}) =>
  z.preprocess((v) => {
    if (!Array.isArray(v)) return o.must ? v : [];
    return v.filter((x) => item.safeParse(x).success).slice(0, o.max ?? LIST_MAX);
  }, z.array(item));

/** A line somebody points at to say it stops something. Absent when it is not whole: half a pointer is none. */
const Pointer = z.object({ path: pathWord, line, quote: quoted });
const guard = z.preprocess((v) => (Pointer.safeParse(v).success ? v : undefined), Pointer.optional());

const clsWord = (v: unknown): unknown => (typeof v === "string" ? v.trim().toLowerCase() : v);
/** A line given as a stretch says where the claim ends as well, unless it says that itself. */
const withEnd = (v: unknown): unknown => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v;
  const o = v as { line?: unknown; lineTo?: unknown };
  const end = spanOf(o.line)?.[1];
  return end === undefined || line.safeParse(o.lineTo).success ? v : { ...o, lineTo: end };
};

export const Claim = z.preprocess(withEnd, z.object({
  cls: z.preprocess(clsWord, z.enum(CLASS_IDS)),
  n: fileNo,
  line,
  lineTo: z.preprocess((v) => (line.safeParse(v).success ? v : undefined), line.optional()),
  quote: quoted,
  how: words(700),
  impact: words(400),
  evidence: words(400),
  fix: words(700),
  must: words(200),
  /** A word we do not have is read as the worst reach with the least gain: still "Fix soon", so it is looked at again and not lost. */
  reach: z.preprocess(plain, z.enum(REACHES).catch("anyone")),
  gain: z.preprocess(plain, z.enum(GAINS).catch("limited")),
  trail: listOf(z.object({ n: z.preprocess((v) => (fileNo.safeParse(v).success ? v : undefined), fileNo.optional()), path: z.preprocess((v) => (typeof v === "string" ? v : ""), z.string().max(400)), line, note: words(160) }), { max: 12 }),
  touches: listOf(pathWord, { max: 12 }),
}));
export type Claim = z.infer<typeof Claim>;

/** The claims of an answer that are not among those kept, each as its class, or null where even that cannot be read. */
function lostOf(found: unknown): Array<ClassId | null> {
  if (found === undefined || found === null || found === "") return [];
  if (!Array.isArray(found)) return [null];
  let kept = 0;
  const out: Array<ClassId | null> = [];
  for (const x of found) {
    if (Claim.safeParse(x).success && (kept += 1) <= CLAIMS_MAX) continue;
    const cls = clsWord((x as { cls?: unknown } | null | undefined)?.cls);
    out.push((CLASS_IDS as readonly unknown[]).includes(cls) ? (cls as ClassId) : null);
  }
  return out;
}

/** An answer with what was lost of its claims beside it. Not a field of the answer: a model that writes one is not heard. */
const counted = <S extends z.ZodRawShape>(o: z.ZodObject<S>) => {
  const read = z.preprocess(
    (v) => (v && typeof v === "object" && !Array.isArray(v) ? { ...v, lost: lostOf((v as { found?: unknown }).found) } : v), o.passthrough(),
  ).transform((v) => {
    const { lost } = v as { lost?: Array<ClassId | null> };
    const own = Object.fromEntries(Object.keys(o.shape).map((k) => [k, (v as Record<string, unknown>)[k]])) as z.output<typeof o>;
    return { ...own, ...(lost?.length ? { lost } : {}) } as z.output<typeof o> & { lost?: Array<ClassId | null> };
  });
  // What it is asked for, by name: `lost` is not in it.
  return Object.assign(read, { shape: o.shape });
};

export const ThreatReply = z.object({
  does: words(600),
  actors: listOf(z.object({ name: words(60), may: words(200) }), { max: 8 }),
  assets: listOf(words(160), { max: 10 }),
  journeys: listOf(z.object({ name: words(120), why: words(300), paths: listOf(pathWord, { max: 12 }) }), { max: 12, must: true }),
});
export type ThreatReply = z.infer<typeof ThreatReply>;

const endMark = z.object({ n: fileNo, mark: z.preprocess((v) => (typeof v === "string" ? v.trim().slice(0, 40) : v), z.string().min(1)) });

export const HuntReply = counted(z.object({
  files: listOf(endMark, { must: true }),
  classes: listOf(z.object({
    id: z.enum(CLASS_IDS),
    said: z.preprocess(plain, z.enum(["found", "none", "unsure"])),
    /** The files it is unsure of; none given, or not a list of numbers: all of them. */
    files: z.preprocess((v) => (Array.isArray(v) && v.length && v.every((x) => fileNo.safeParse(x).success) ? v : undefined), z.array(fileNo).optional()),
  }), { must: true }),
  leads: listOf(z.object({
    id: z.preprocess((v) => (typeof v === "string" ? v.trim().slice(0, 80) : v), z.string().min(1)),
    ruling: z.preprocess(plain, z.enum(["flaw", "safe"])),
    line,
    why: words(300),
    guard,
    constant: z.preprocess((v) => (v === true ? true : undefined), z.boolean().optional()),
  })),
  found: listOf(Claim, { max: CLAIMS_MAX }),
}));
export type HuntReply = z.infer<typeof HuntReply>;

/** With no end marks what it found is kept all the same, and the path was not read (gates.ts readChain). */
export const ChainReply = counted(z.object({ files: listOf(endMark), found: listOf(Claim, { max: CLAIMS_MAX, must: true }) }));
export type ChainReply = z.infer<typeof ChainReply>;

export const RefuteReply = z.object({
  verdict: z.preprocess(plain, z.enum(["stands", "refuted", "depends"])),
  guard,
  why: words(300),
});
export type RefuteReply = z.infer<typeof RefuteReply>;

const otherWayOf = (v: unknown): unknown => {
  if (typeof v === "string") return v.trim() && !/^(?:none|no|null|n\/a)\.?$/i.test(v.trim()) ? { path: "", line: 0, note: v } : undefined;
  if (!v || typeof v !== "object") return undefined;
  const o = v as { path?: unknown; note?: unknown };
  return [o.path, o.note].some((x) => typeof x === "string" && x.trim()) ? v : undefined;
};

export const RecheckReply = z.object({
  verdict: z.preprocess(plain, z.enum(["closed", "open", "unsure"])),
  guard,
  /** Another way in keeps a hole open, so one said badly still counts: only an empty one is none. */
  otherWay: z.preprocess(otherWayOf, z.object({ path: words(400), line: line.catch(0), note: words(200) }).optional()),
  why: words(300),
});
export type RecheckReply = z.infer<typeof RecheckReply>;
