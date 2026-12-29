/**
 * THE BOT'S OWN PICTURES: a poster, a product shot, a portrait, a logo, an edit of a photo the person sends. The same logic as a film,
 * made small:
 *
 *   1. READ    a cheap model reads the ask (`readAsk`): what kind of picture it is, the words that must be spelled right in it, the frame,
 *              and a full description written for an image model (who, what, where, light, lens, style), in plain words, with none of the
 *              empty words that make a picture generic. Someone from the person's cast named in the ask brings their reference sheet.
 *   2. ROUTE   imageModels.ts routeImage picks the model by what the picture needs: words → the models that spell; a face that must stay
 *              someone's → the ones that keep a reference; a logo → a vector model.
 *   3. MAKE    two candidates at once when the picture has faces or words (where pictures most often go wrong), else one. THE SCREEN TEST:
 *              where two are made and the first model has a live understudy (imageModels.ts), one candidate is made on each instead of two
 *              on the lead: the same money buys a real comparison, judged by the same eye.
 *   4. LOOK    a vision model checks each against the ask (the role `cinema_picture_check`): does it match, is it well made, are the words spelled exactly, is
 *              the person the person in the reference. The better passing one is kept. When none passes, one more try on the next model
 *              with the fix line; then the best is given, with a note saying what is off.
 *
 * Before the brief (docs/cinema.md §7, "Understood before it is drawn"): a request that deserves it is first understood (`understandPicture`:
 * what the picture is for, which approach serves it, what it must show). The brief is written to that, the eye judges the picture against
 * it, and a picture that misses a check has not passed. No treatment, and every call below is exactly what it was without one.
 *
 * Money: every picture made and every look is the person's (the service charges it); the cap per ask is PICTURE_CAP_USD.
 */
import { getConfig } from "../config.js";
import { plain } from "./compile.js";
import { depthFor, missedOf, tellEye, tellMaker, tellRetry, thinkerFor, treatmentFrom, understand, type Depth, type Treatment } from "./treatment/index.js";
import { holdPaise } from "./treatment/hold.js";
import { IMAGE_KINDS, routeImage, type CatalogImageModel, type ImageAsk, type ImageKind } from "./imageModels.js";
import type { Think } from "./plan.js";
import type { Character, Tier } from "./types.js";

/** The most one ask may cost, all tries and looks together. */
/**
 * What reading and checking a picture's words may cost, in paise: each at least its call's worst case on its tier (what the gateway holds a call
 * to before it is made). At 60 and 10 every one of these calls was refused before it was asked.
 */
export const PICTURE_READ_CAP_PAISE = 120;
export const PICTURE_CHECK_CAP_PAISE = 70;

export const PICTURE_CAP_USD = 0.6;
const ASPECTS = ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2", "4:3", "21:9"] as const;

export interface ReadAsk {
  kind: ImageKind;
  text: string | null;
  aspect: string;
  /** The description an image model is given. */
  prompt: string;
  /** Cast members named in the ask, by key. */
  cast: string[];
}

export async function readAsk(think: Think, words: string, o: { photos: number; cast: readonly Character[]; treatment?: Treatment | null }): Promise<ReadAsk> {
  const user = [
    `Request: <<<${words.slice(0, 3000)}>>>`,
    o.photos ? `They sent ${o.photos} photo(s) with it.` : "No photos came with it.",
    o.cast.length ? `People they have: ${o.cast.map((c) => `${c.key} (${c.name})`).join(", ")}` : "",
    // How the request was read, when it was: the brief carries that out. Without one this line is not there.
    tellMaker(o.treatment),
  ].filter(Boolean).join("\n");
  const r = await think({ purpose: "cinema.picture.read", tier: "cheap", role: "cinema_picture_read", user, maxTokens: 1400, capPaise: PICTURE_READ_CAP_PAISE });
  return normalizeAsk(r.json ?? r.text, words, o);
}

export function normalizeAsk(raw: unknown, words: string, o: { photos: number; cast: readonly Character[] }): ReadAsk {
  let r: Record<string, unknown> = {};
  if (raw && typeof raw === "object") r = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    try {
      const m = /\{[\s\S]*\}/.exec(raw);
      if (m) r = JSON.parse(m[0]) as Record<string, unknown>;
    } catch {
      r = {};
    }
  }
  const kindIn = typeof r.kind === "string" ? r.kind.toLowerCase() : "";
  let kind: ImageKind = (IMAGE_KINDS as readonly string[]).includes(kindIn) ? (kindIn as ImageKind) : o.photos ? "edit" : "photo";
  if (kind === "edit" && !o.photos) kind = "photo";
  const text = typeof r.text === "string" && r.text.trim() && r.text.trim().toLowerCase() !== "null" ? r.text.trim().slice(0, 60) : null;
  const aspect = typeof r.aspect === "string" && (ASPECTS as readonly string[]).includes(r.aspect) ? r.aspect : kind === "logo" ? "1:1" : kind === "poster" ? "2:3" : "1:1";
  const prompt = plain(typeof r.prompt === "string" && r.prompt.trim() ? r.prompt.trim().slice(0, 2400) : words.slice(0, 2400));
  const cast = (Array.isArray(r.cast) ? r.cast : []).filter((k): k is string => typeof k === "string" && o.cast.some((c) => c.key === k)).slice(0, 4);
  return { kind, text, aspect, prompt, cast };
}

/** What makes each kind of picture hold up, said to the model every time. */
const QUALITY: Partial<Record<ImageKind, string>> = {
  photo: "Photographic realism: natural skin texture, realistic eyes with catchlights, anatomically correct hands with five fingers, true-to-life materials, coherent perspective.",
  portrait: "Portrait quality: tack-sharp focus on the eyes, natural skin texture with pores, flattering but honest light, anatomically correct hands, the background softly out of focus.",
  product: "Product photography quality: the product exact in shape, colour, label and proportions, crisp edges, accurate reflections and shadows, clean, uncluttered background.",
  poster: "Poster quality: a clear visual hierarchy, a strong focal point, the text area kept clean and legible, balanced margins.",
  illustration: "Illustration quality: consistent style and line work, readable shapes, a coherent palette, no stray marks.",
  logo: "Logo quality: simple, bold, balanced shapes that read at small sizes, flat colours, no gradients unless asked, no mock-up, on a plain background.",
  edit: "Edit quality: change only what was asked; keep everything else in the photo exactly as it is, the same face, product, light and perspective.",
};

/** The words the image model reads: the brief, the quality lock for its kind, each reference's one role, the rule on text. */
export function picturePrompt(a: ReadAsk, refs: { role: string }[]): string {
  const parts = [a.prompt];
  const lock = QUALITY[a.kind];
  if (lock) parts.push(lock);
  refs.forEach((r, i) => parts.push(`Reference image ${i + 1}: ${r.role}.`));
  if (a.text) parts.push(`The words "${a.text}" appear exactly as written, spelled correctly, clearly readable; no other text.`);
  else if (a.kind === "edit") parts.push("Any words already in the picture stay exactly as they are; add no new text.");
  else if (a.kind !== "logo") parts.push("No text, captions, logos or watermarks.");
  return plain(parts.join(" "));
}

export interface ImageVerdict {
  scores: { match: number; quality: number; text: number; identity: number };
  issues: string[];
  fix: string | null;
  pass: boolean;
  /** The treatment's checks this picture does not meet, in their own words. Only set when there was a treatment to judge against. */
  missed?: string[];
}

const n10 = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(10, v)) : d);

export function parseImageVerdict(raw: unknown, t?: Treatment | null): ImageVerdict | null {
  let o: Record<string, unknown> | null = null;
  if (raw && typeof raw === "object") o = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    try {
      const m = /\{[\s\S]*\}/.exec(raw);
      o = m ? (JSON.parse(m[0]) as Record<string, unknown>) : null;
    } catch {
      o = null;
    }
  }
  if (!o) return null;
  const s = (o.scores && typeof o.scores === "object" ? o.scores : {}) as Record<string, unknown>;
  if (typeof s.match !== "number" || typeof s.quality !== "number") return null;
  const scores = { match: n10(s.match, 0), quality: n10(s.quality, 0), text: n10(s.text, 10), identity: n10(s.identity, 10) };
  const issues = (Array.isArray(o.issues) ? o.issues : []).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).slice(0, 6);
  const fix = typeof o.fix === "string" && o.fix.trim() && o.fix.trim() !== "null" ? o.fix.trim().slice(0, 200) : null;
  const vals = Object.values(scores);
  // A check of the treatment's that the picture misses is a failure however well the picture is made: it was not made to do its job.
  const missed = t ? missedOf(o.missed, t) : null;
  const pass = o.major !== true && Math.min(...vals) >= 6 && vals.reduce((a, b) => a + b, 0) / vals.length >= 7 && !missed?.length;
  return { scores, issues, fix, pass, ...(missed ? { missed } : {}) };
}

/** Between two pictures the one that shows more of what it is for wins; only then the scores (the same order as before for a picture with no treatment). */
const beats = (a: ImageVerdict, b: ImageVerdict): boolean => {
  const [x, y] = [a.missed?.length ?? 0, b.missed?.length ?? 0];
  return x !== y ? x < y : meanOf(a) > meanOf(b);
};

export const meanOf = (v: ImageVerdict): number => Object.values(v.scores).reduce((a, b) => a + b, 0) / 4;

/** How many candidates to make at once. */
export const candidates = (a: Pick<ReadAsk, "kind" | "text">): number => (a.text || a.kind === "portrait" || a.kind === "photo" || a.kind === "edit" ? 2 : 1);

export interface PictureDeps {
  think: Think;
  make: (o: { model: string; prompt: string; aspect: string; refs: string[]; resolution?: string; format?: "png" | "jpeg" | "svg" }) => Promise<{ bytes: Buffer; type: string; usd: number }>;
  models: readonly CatalogImageModel[];
  /** What the record says (record.ts): the understudies that have earned the part, and each model's form. Absent: the craft scores alone. */
  proven?: readonly string[];
  form?: Readonly<Record<string, number>>;
  /** Turns the reference picture's bytes into a data URL for the check. */
  dataUrl: (bytes: Buffer, type: string) => string;
}

export interface PictureAsk {
  words: string;
  tier: Tier;
  /** Reference images, as data URLs, each with its one role (the person's photos, cast sheets). `look`: only for its look, so the eye is not
   * shown it: it checks who and what is in a picture against the references. */
  refs: { url: string; role: string; look?: true }[];
  ask: ReadAsk;
  pin?: string | null;
  /** How the request was understood (`understandPicture`); null or absent: made from the request alone. */
  treatment?: Treatment | null;
}

export interface PictureOut {
  bytes: Buffer;
  type: string;
  model: string;
  usd: number;
  verdict: ImageVerdict | null;
  note: string | null;
  tries: number;
  /** Every candidate that came back, in the order made, with what the eye said (null: not looked at, as an SVG is not): the record. */
  seen: { model: string; verdict: ImageVerdict | null }[];
  /** The treatment's checks the chosen picture still misses; kept with it and said to the person. Empty without a treatment. */
  missed: string[];
}

/** Makes the picture: routed, made (two at once where it pays), looked at, tried once more on another model if none passes. */
export async function makePicture(d: PictureDeps, p: PictureAsk): Promise<PictureOut> {
  const route: ImageAsk = { kind: p.ask.kind, text: p.ask.text, refs: p.refs.length, aspect: p.ask.aspect, tier: p.tier, pin: p.pin ?? null };
  const choices = routeImage(route, d.models, { ...(d.proven ? { proven: d.proven } : {}), ...(d.form ? { form: d.form } : {}) });
  if (!choices.length) throw Object.assign(new Error("That picture can't be made just now. Try again in a few minutes."), { status: 503, code: "no_model" });
  let usd = 0;
  let best: { bytes: Buffer; type: string; model: string; verdict: ImageVerdict | null } | null = null;
  let fix: string | null = null;
  let tries = 0;
  const record: PictureOut["seen"] = [];
  // The models already tried: the second round goes to the best choice not among them (after a screen test that is neither the lead nor its
  // understudy), so the same model is never asked twice.
  const tried = new Set<string>();
  for (let at = 0; at < 2; at++) {
    const choice = at === 0 ? choices[0]! : choices.find((c) => !tried.has(c.model.id));
    if (!choice) break;
    const prompt = (m: CatalogImageModel) => picturePrompt({ ...p.ask, prompt: fix ? `${p.ask.prompt} ${fix}` : p.ask.prompt }, p.refs.slice(0, m.maxRefs));
    const n = candidates(p.ask);
    // THE SCREEN TEST: the first time round, where two are made anyway and the lead has a live understudy, one on each.
    const under = at === 0 && n === 2 ? choices.find((c) => c.model.under === choice.model.id) : undefined;
    const makers = under ? [choice, under] : Array.from({ length: n }, () => choice);
    const made = await Promise.allSettled(makers.map((c) => {
      const m = c.model;
      const refs = p.refs.slice(0, m.maxRefs);
      const format = m.formats.includes("svg") && p.ask.kind === "logo" ? "svg" : undefined;
      return d.make({ model: m.id, prompt: prompt(m), aspect: c.aspect, refs: refs.map((r) => r.url), ...(c.resolution ? { resolution: c.resolution } : {}), ...(format ? { format } : {}) })
        .then((v) => ({ ...v, model: m.id, svg: format === "svg" }));
    }));
    const got = made.flatMap((x) => (x.status === "fulfilled" ? [x.value] : []));
    tries += makers.length;
    for (const c of makers) tried.add(c.model.id);
    usd += got.reduce((a, g) => a + g.usd, 0);
    if (!got.length) continue;
    for (const g of got) {
      const seen = g.svg ? null : await look(d, g, p).catch(() => null);
      usd += seen?.usd ?? 0;
      const verdict = seen?.verdict ?? null;
      record.push({ model: g.model, verdict });
      if (!best || (verdict && (!best.verdict || beats(verdict, best.verdict)))) best = { bytes: g.bytes, type: g.type, model: g.model, verdict };
    }
    if (!best || !best.verdict || best.verdict.pass || usd >= PICTURE_CAP_USD) break;
    // The retry is told the fix as always, and which of the treatment's checks the best so far did not meet.
    fix = [best.verdict.fix, tellRetry(best.verdict.missed ?? [])].filter(Boolean).join(" ") || null;
  }
  if (!best) throw Object.assign(new Error("The picture could not be made just now. Try again in a moment."), { status: 502, code: "picture_failed" });
  const note = best.verdict && !best.verdict.pass ? `Not quite right yet${best.verdict.issues[0] ? `: ${best.verdict.issues[0]}` : ""}. Say what to change and I'll make it again.` : null;
  return { bytes: best.bytes, type: best.type, model: best.model, usd, verdict: best.verdict, note, tries, seen: record, missed: best.verdict?.missed ?? [] };
}

async function look(d: PictureDeps, g: { bytes: Buffer; type: string }, p: PictureAsk): Promise<{ verdict: ImageVerdict | null; usd: number }> {
  const asked = [`Asked for: ${p.words.slice(0, 800)}`, p.ask.text ? `Required words: "${p.ask.text}"` : "No words were required.", tellEye(p.treatment)].filter(Boolean).join("\n");
  const r = await d.think({
    purpose: "cinema.picture.check",
    tier: "vision",
    role: "cinema_picture_check",
    user: [{ type: "text", text: asked }, { type: "image_url", image_url: { url: d.dataUrl(g.bytes, g.type) } }, ...p.refs.filter((r) => !r.look).slice(0, 3).map((r) => ({ type: "image_url" as const, image_url: { url: r.url } }))],
    maxTokens: 500,
    capPaise: PICTURE_CHECK_CAP_PAISE,
  });
  return { verdict: parseImageVerdict(r.json ?? r.text, p.treatment), usd: r.usd ?? 0 };
}

/** Which of their cast the words name: the engine cannot know it from the brief (it is not written yet), so it reads the names. */
const castNamed = (words: string, cast: readonly Character[]): Character[] => {
  const w = words.toLowerCase();
  return cast.filter((c) => c.name && w.includes(c.name.toLowerCase()));
};

export interface UnderstandPicture {
  words: string;
  tier: Tier;
  photos: number;
  cast: readonly Character[];
  /** The shape the person chose on the card, if they did. */
  aspect?: string | null;
  /** The picture is the first step of a 3D idea: it will be built in 3D from this. */
  for3d?: boolean;
  /** CINEMA_TREATMENT. */
  mode: "off" | "auto" | "deep";
  /** What the day has left, in paise: a call the room cannot hold is not made. */
  roomPaise?: number;
}

/**
 * Understand the picture before its brief is written (treatment/understand.ts). One call on the picture's own `think`, so its money is
 * counted with the rest of the picture. It can only improve a picture: no depth, no room, a refused call or an unusable answer is null,
 * and the picture is made exactly as it was without one.
 */
export async function understandPicture(think: Think, u: UnderstandPicture): Promise<Treatment | null> {
  const named = castNamed(u.words, u.cast);
  const depth: Depth = depthFor({ kind: "picture", tier: u.tier, chars: u.words.length, refs: u.photos + named.length, mode: u.mode });
  if (depth === "none") return null;
  const thinker = thinkerFor({ kind: "picture", tier: u.tier });
  const refs = [
    ...(u.photos ? [`${u.photos === 1 ? "a photo" : `${u.photos} photos`} they sent, to be changed or used as the reference, as their words say`] : []),
    ...(u.for3d ? ["this picture is the first step of a 3D idea: it will be built in 3D afterwards, so it shows the whole thing plainly"] : []),
  ];
  try {
    return await understand(
      async (a) => {
        // The cap is the call's own worst case (treatment/hold.ts); a day that cannot hold it is not asked.
        const cap = holdPaise(a);
        if (u.roomPaise !== undefined && u.roomPaise < cap) return null;
        const r = await think({ purpose: a.purpose, tier: a.tier, reasoning: a.reasoning, role: a.role, user: a.user, maxTokens: a.maxTokens, capPaise: cap });
        return r.json ?? r.text;
      },
      {
        kind: "picture", depth, thinker, request: u.words,
        given: [...(u.aspect ? [`Frame ${u.aspect}`] : []), `Quality: ${u.tier}`],
        ...(refs.length ? { refs } : {}),
        ...(u.cast.length ? { own: u.cast.map((c) => c.name) } : {}),
      },
    );
  } catch {
    return null;
  }
}

/** A picture's kept treatment and the checks it still misses, read back from its row's JSON ({t, missed}) the way a model's answer is read (treatmentFrom). */
export function readKept(stored: unknown): { treatment: Treatment; missed: string[] } | null {
  const o = stored && typeof stored === "object" ? (stored as { t?: unknown; missed?: unknown }) : null;
  const treatment = treatmentFrom(o?.t);
  if (!o || !treatment) return null;
  return { treatment, missed: (Array.isArray(o.missed) ? o.missed : []).filter((x): x is string => typeof x === "string").slice(0, 6) };
}

/** CINEMA_TREATMENT as the engine reads it: where the configuration cannot be read, the default (auto). */
export function treatmentMode(): "off" | "auto" | "deep" {
  try { return getConfig().CINEMA_TREATMENT; } catch { return "auto"; }
}
