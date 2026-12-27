/**
 * WHERE /safety ASKS A MODEL, THE ONLY PLACE IT DOES (docs/code-safety.md). Five questions, one for each role of principles/safety.ts.
 *
 * Every prompt is data and nothing else: what the reader is and how it must answer is the role's, the same for every call; here stand the classes, the
 * leads, the files, each in a fence it cannot close.
 *
 * NO SECRET LEAVES. The files come in masked (pack.ts), and send() goes over the finished words once more: it blanks what is left, looks again with both
 * scans, and if anything still trips there is no call and the answer is "secret". The caller finds the file with trips() and asks without it. A file's name
 * that looks like a key, or a model's own sentence with one in it, is blanked like any other and stops nothing.
 *
 * A SECOND OPINION IS OF ANOTHER FAMILY. The refuter and the re-checker are never kin of who wrote what they judge, whichever way the gateway moved down
 * its list: an answer of a writer's own family is no answer.
 */
import { REASONING_ALLOWANCE } from "../../agent/reasoning.js";
import { getConfig } from "../../config.js";
import { worstCasePaise } from "../brain/money.js";
import { familyOf, tierTable, type ModelTier, type TierSettings } from "../brain/tiers.js";
import { scanForSecrets } from "../policy.js";
import { askJson, cut, fence, type AskJson, type ModelCtx } from "../work/model.js";
import type { z } from "zod";
import { CLASSES } from "./classes.js";
import { HELD_LINE, maskText } from "./mask.js";
import type { Pack, PackFile } from "./pack.js";
import { ChainReply, HuntReply, RecheckReply, RefuteReply, ThreatReply } from "./replies.js";
import { safetySecrets } from "./sweep/secrets.js";
import type { EntryPoint, NewFinding, ProjectFacts, SafetyFinding, ThreatModel } from "./types.js";

export type SafetyAsked<T> = { ok: true; value: T; model: string; paise: number } | { ok: false; reason: "budget" | "down" | "cut" | "aborted" | "secret" };

type What = "hunt" | "threat" | "chain" | "refute" | "recheck";

/** For each question: the tier it is asked at, the room its answer gets (thinking comes on top), and the most characters its prompt can be, the role's block included. */
const CALLS: Readonly<Record<What, { tier: ModelTier; answer: number; chars: number }>> = {
  threat: { tier: "strong", answer: 3_000, chars: 60_000 },
  hunt: { tier: "code", answer: 6_000, chars: 120_000 },
  chain: { tier: "strong", answer: 4_000, chars: 96_000 },
  refute: { tier: "review", answer: 1_200, chars: 54_000 },
  recheck: { tier: "review", answer: 1_200, chars: 80_000 },
};
/** What the role's block and the fences take of `chars`. */
const FRAME_CHARS = 6_000;

const tiersOf = (m?: ModelCtx): Record<ModelTier, TierSettings> => m?.gateway?.tiers ?? tierTable();
/** The answer's room and the tier's thinking, within what the tier may write. */
const roomFor = (what: What, tiers: Record<ModelTier, TierSettings>): number => {
  const t = tiers[CALLS[what].tier];
  return Math.min(t.maxTokens, CALLS[what].answer + (t.reasoning === "none" ? 0 : REASONING_ALLOWANCE[t.reasoning]));
};

/** The most one call of a kind can cost, in paise, at today's prices. */
export const RESERVE = (what: What): number => {
  const tiers = tierTable();
  return worstCasePaise({ chars: CALLS[what].chars, maxTokens: roomFor(what, tiers), usdPerMIn: tiers[CALLS[what].tier].usdPerMIn, usdPerMOut: tiers[CALLS[what].tier].usdPerMOut }, getConfig().CODE_USD_INR);
};

// ------------------------------------------------------------------- the door

/** Whether words still hold something one of the scans calls a secret, after the mask has been over them. */
export function stillSecret(words: string): boolean {
  return safetySecrets("prompt.txt", words).length > 0 || scanForSecrets([{ path: "prompt.txt", content: words }]).length > 0;
}

/** The files of a pack that trip the scan by themselves, for the caller of a "secret" answer. Empty: it was not a file, and asking for less will not help. */
export function trips(files: readonly PackFile[]): string[] {
  return [...new Set(files.filter((f) => !f.planted && stillSecret(maskText(fileWords(f)))).map((f) => f.path))];
}

/** The one way out. Masks the finished words, looks once more, and only then asks. */
async function send<T>(m: ModelCtx, o: Omit<AskJson<T>, "maxTokens" | "tier" | "schema"> & { what: What; schema: z.ZodTypeAny }): Promise<SafetyAsked<T>> {
  const { what, schema, ...rest } = o;
  const user = maskText(rest.user);
  // All of it withheld: the mask gave the words up, and a call about nothing would be answered with nothing.
  if (user === HELD_LINE || stillSecret(user)) return { ok: false, reason: "secret" };
  const r = await askJson<T>(m, {
    ...rest, user, tier: CALLS[what].tier, maxTokens: roomFor(what, tiersOf(m)),
    // The schemas read kindly (replies.ts): what goes in is anything, what comes out is T.
    schema: schema as unknown as z.ZodType<T>,
  });
  if (r.ok) return { ok: true, value: r.value, model: r.model, paise: r.paise };
  return { ok: false, reason: r.reason === "down" && r.cut ? "cut" : r.reason };
}

// ------------------------------------------------------------------ the words

/** A path as a reader is shown it: on one line, in quotes, and unable to end the tag it stands in. */
const quotePath = (path: string): string => JSON.stringify(path).replace(/[<>]/g, (c) => (c === "<" ? "\\u003c" : "\\u003e"));
const data = (what: string, words: string): string => (words.trim() ? `${what}:\n<data>\n${fence(words)}\n</data>` : "");

/** One file: its number, its path, its numbered lines, and its end mark alone on the last line. */
const fileWords = (f: PackFile): string =>
  `<file n="${f.n}" path=${quotePath(f.path)}${f.windows > 1 ? ` part="${f.window + 1} of ${f.windows}"` : ""}>\n${fence(f.text)}\n${f.mark}\n</file>`;
const filesWords = (files: readonly PackFile[]): string => files.map(fileWords).join("\n");

const classWords = (p: Pack): string => p.classes.map((c) => `${c}: ${CLASSES[c].name}. ${CLASSES[c].look}`).join("\n");
const leadWords = (p: Pack): string => p.leads.map((l) => `${l.key}: file ${l.n}, line ${l.line}, ${l.cls}`).join("\n");
const contextWords = (p: Pack): string => (p.context ?? []).map((c) => `${quotePath(c.path)}\n${c.text}`).join("\n\n");

const findingWords = (f: SafetyFinding | NewFinding): string => [
  `class: ${f.cls} (${CLASSES[f.cls].name})`,
  `place: ${quotePath(f.path)}, line ${f.line}${f.lineTo > f.line ? ` to ${f.lineTo}` : ""}`,
  `how someone gets in: ${f.how}`,
  f.impact && `what they get: ${f.impact}`,
  f.evidence && `why it was said: ${f.evidence}`,
  f.must && `what has to be true: ${f.must}`,
  f.trail.length && `the way there:\n${f.trail.map((t) => `- ${quotePath(t.path)}, line ${t.line}: ${t.note}`).join("\n")}`,
  f.also?.length && `the same at: ${f.also.slice(0, 20).join(", ")}`,
].filter(Boolean).join("\n");

const join = (parts: readonly string[], what: What): string => {
  const words = parts.filter(Boolean).join("\n");
  return cut(words, CALLS[what].chars - FRAME_CHARS);
};

// -------------------------------------------------------------- the questions

const MAP_CHARS = 28_000;
const MANIFEST_CHARS = 8_000;
const DOORS_CHARS = 15_000;

/** What the project is, who can reach it, what is worth stealing, which paths to follow. */
export function askThreat(m: ModelCtx, i: { project: string; map: string; entries: readonly EntryPoint[]; manifests: string; facts: ProjectFacts }): Promise<SafetyAsked<ThreatReply>> {
  const doors = i.entries.slice(0, 200).map((e) => `${quotePath(cut(e.path, 200))}:${e.line} ${e.kind} ${cut(e.name, 100)} (guarded: ${e.guarded})`).join("\n");
  return send<ThreatReply>(m, {
    what: "threat", purpose: "safety.threat", role: "safety_threat", schema: ThreatReply,
    user: join([
      data("the project", cut(i.project, 2_000)),
      data("what code found out about it", Object.entries(i.facts).map(([k, v]) => `${k}: ${v}`).join(", ")),
      data("its doors", cut(doors, DOORS_CHARS)),
      data("its packages", cut(i.manifests, MANIFEST_CHARS)),
      data("its files", cut(i.map, MAP_CHARS)),
    ], "threat"),
  });
}

/** One pack, read for ways in. `model`: the one to try first (a second try goes to the next of the tier). */
export function askHunt(m: ModelCtx, p: Pack, o: { model?: string } = {}): Promise<SafetyAsked<HuntReply>> {
  return send<HuntReply>(m, {
    what: "hunt", purpose: "safety.hunt", role: "safety_hunt", schema: HuntReply, ...(o.model ? { model: o.model } : {}),
    user: join([
      data("the classes to rule on", classWords(p)),
      data("what is known of the project", p.threat),
      data("the neighbour card, to judge by", p.near),
      data("neighbours in full, to judge by", contextWords(p)),
      data("the leads to rule on", leadWords(p)),
      filesWords(p.files),
    ], "hunt"),
  });
}

/** One path followed across its files. */
export function askChain(m: ModelCtx, i: { journey: ThreatModel["journeys"][number]; threat: string; pack: Pack; known: readonly SafetyFinding[] }): Promise<SafetyAsked<ChainReply>> {
  return send<ChainReply>(m, {
    what: "chain", purpose: "safety.chain", role: "safety_chain", schema: ChainReply,
    user: join([
      data("the path", `${i.journey.name}\n${i.journey.why}\n${i.journey.paths.map(quotePath).join("\n")}`),
      data("the classes", i.pack.classes.map((c) => `${c}: ${CLASSES[c].name}`).join("\n")),
      data("what is known of the project", i.threat),
      data("known already", cut(i.known.map((f) => `${quotePath(f.path)}:${f.line} ${f.cls}`).join("\n"), 4_000)),
      data("the neighbour card, to judge by", i.pack.near),
      filesWords(i.pack.files),
    ], "chain"),
  });
}

/** The question on the review tier, with nobody of a writer's family in the pool. */
async function second<T>(m: ModelCtx, writers: readonly string[], o: Parameters<typeof send<T>>[1]): Promise<SafetyAsked<T>> {
  const known = [...new Set(writers.map((w) => w.trim()).filter(Boolean))];
  const families = new Set(known.map(familyOf));
  const tiers = tiersOf(m);
  const pool = tiers.review.models.filter((x) => !families.has(familyOf(x)));
  if (!pool.length) return { ok: false, reason: "down" };
  const r = await send<T>(
    families.size ? { ...m, gateway: { ...m.gateway, tiers: { ...tiers, review: { ...tiers.review, models: pool } } } } : m,
    { ...o, ...(known[0] ? { writerModel: known[0] } : {}) },
  );
  return r.ok && families.has(familyOf(r.model)) ? { ok: false, reason: "down" } : r;
}

/** Another model tries to prove a finding wrong: of a family none of `writers` is of. */
export function askRefute(m: ModelCtx, i: { finding: SafetyFinding | NewFinding; files: readonly PackFile[]; writers: readonly string[] }): Promise<SafetyAsked<RefuteReply>> {
  return second<RefuteReply>(m, i.writers, {
    what: "refute", purpose: "safety.refute", role: "safety_refute", schema: RefuteReply,
    user: join([data("the finding", findingWords(i.finding)), filesWords(i.files)], "refute"),
  });
}

/** `doubt`: for the second reader, after one that said closed. It is asked to take the change for show and to find what still gets through; the answer has the same form and passes the same gates. */
export interface RecheckInput { finding: SafetyFinding; before: readonly PackFile[]; after: readonly PackFile[]; writer: string; doubt?: boolean }

/** Another model tries to get in again after a fix. */
export function askRecheck(m: ModelCtx, i: RecheckInput): Promise<SafetyAsked<RecheckReply>> {
  return second<RecheckReply>(m, [i.writer], {
    what: "recheck", purpose: "safety.recheck", role: "safety_recheck", schema: RecheckReply,
    // The files as they are now come first: they are what is judged, and what a cut would take from last.
    // What "second read" asks for is the role's to say (principles/safety.ts). It stands first, outside every fence: no file can say it, and none can take it back.
    user: join([i.doubt ? "second read" : "", data("the finding", findingWords(i.finding)), `after the fix:\n${filesWords(i.after)}`, `before the fix:\n${filesWords(i.before)}`], "recheck"),
  });
}
