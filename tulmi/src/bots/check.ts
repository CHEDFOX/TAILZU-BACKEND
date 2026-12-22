/**
 * THE CHECK: A FINISHED PIECE OF WORK IS HELD AGAINST ITS PLAN BEFORE IT IS HANDED BACK (docs/talk-door.md section 6r).
 *
 *   needsCheck(work)        whether there is anything to check, for nothing: a plan with points, and an answer that could miss them
 *   checkWork(deps, work)   -> { ok, missing, paise }: one read on the tiny tier of the answer against the points
 *   mayRedo(did)            whether answering again is safe: only when the first answer did nothing but write
 *   openLine(missing)       what is said under an answer that still falls short: nothing is left loose without a word
 *
 * The third step of "who thinks" (code/brain/thinking.ts): the model that thinks wrote what the answer must hold (`done`), small
 * models did the work, and here the smallest one reads the result against those points. It is the cheap end on purpose: the points
 * were written by the strong model, so checking them is reading, not thinking.
 *
 * EFFICIENT, IN THIS ORDER:
 *   1. NOTHING TO CHECK costs nothing: no points, only talk, a job started (its own flow reviews it), a question asked back, a
 *      thing the bot needs first (its button is the answer).
 *   2. ONE READ, the tiny tier, a few hundred tokens: ok, or up to three points missed.
 *   3. ONE REDO, and only when it is safe. A bot that only wrote (no tool ran, nothing waits for a yes) answers again, once, told
 *      what it missed. A bot that DID something is never run twice: a second run would add the event, send the message or queue
 *      the change again. Its answer stands, and what is still open is said under it in a line.
 *   4. A check that cannot be made (the model down, no money) passes: the check is a help, never a gate.
 *
 * Nothing of the answer or the message is kept. Pure but for the one model call.
 */
import { z } from "zod";
import { askJson, forModel, oneLine, type CallFn, type ModelCtx } from "../code/work/model.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { neutral } from "./prompt.js";

/** What the check answers with (the contract of work_check names these fields). */
export const WorkCheckReply = z.object({
  ok: z.boolean(),
  /** The points the answer does not meet, a few words each. */
  missing: z.array(z.string().max(400)).max(8).optional(),
}).strict();
export type WorkCheckReply = z.infer<typeof WorkCheckReply>;

/** What one check may cost at most, as the gateway reckons it before the call: the ask, four points and the answer, cut. */
export const CHECK_CAP_PAISE = 40;
export const CHECK_MAX_TOKENS = 260;
/** How much of the answer the check reads: enough to see whether the points are met, never a whole long page. */
const ANSWER_CHARS = 4_000;
const ASK_CHARS = 800;
/** The points said back, at most. */
export const MISSING_MOST = 3;

/** What a piece of work did besides write: the check reads the answer in its light, and a redo is decided by it. */
export interface WorkDid {
  /** Tool names used, in order. */
  tools?: readonly string[];
  /** Changes waiting for the person's yes. */
  approvals?: number;
  /** Links left for them to finish in another app, a thing it needs first among them. */
  opens?: number;
  /** A job was started (Xode's own flow reviews it), or a question was asked back. */
  job?: boolean;
  asked?: boolean;
  /** Pictures made. */
  images?: number;
}

export interface WorkToCheck {
  userId: string;
  /** That piece, as it was handed on. */
  ask: string;
  /** What the plan said the answer must hold. */
  done: readonly string[];
  answer: string;
  did?: WorkDid;
}

export interface CheckDeps { call?: CallFn; gateway?: GatewayDeps; signal?: AbortSignal }

/** Whether there is anything to check: points to hold it against, and an answer in words that is not itself a hand-off. */
export function needsCheck(w: Pick<WorkToCheck, "done" | "answer" | "did">): boolean {
  if (!w.done.some((p) => p.trim())) return false;
  if (!w.answer.trim()) return false;
  return !(w.did?.job || w.did?.asked);
}

/** Whether answering again is safe: the first answer only wrote. Anything done (a tool, a change waiting, a picture) is done once. */
export const mayRedo = (did: WorkDid | undefined): boolean => !(did?.tools?.length || did?.approvals || did?.images || did?.job || did?.asked);

/** What the check is shown: the ask, the points numbered, what was done besides writing, and the answer. All fenced data. */
export function checkUser(w: WorkToCheck): string {
  const did = [
    w.did?.tools?.length ? `tools used: ${[...new Set(w.did.tools)].slice(0, 8).join(", ")}` : "",
    w.did?.approvals ? `${w.did.approvals} change${w.did.approvals === 1 ? "" : "s"} waiting for their yes` : "",
    w.did?.opens ? `${w.did.opens} link${w.did.opens === 1 ? "" : "s"} left for them to finish` : "",
    w.did?.images ? `${w.did.images} picture${w.did.images === 1 ? "" : "s"} made` : "",
  ].filter(Boolean).join("; ");
  return [
    `Asked:\n<<<\n${neutral(forModel(oneLine(w.ask, ASK_CHARS)))}\n>>>`,
    `Points:\n<<<\n${w.done.map((p) => oneLine(p, 200)).filter(Boolean).slice(0, 4).map((p, i) => `${i + 1}. ${neutral(forModel(p))}`).join("\n")}\n>>>`,
    ...(did ? [`Done besides writing: ${did}.`] : []),
    `Answer:\n<<<\n${neutral(forModel(w.answer.trim().slice(0, ANSWER_CHARS)))}\n>>>`,
  ].join("\n");
}

export interface Checked { ok: boolean; missing: string[]; paise: number; /** Why no model was asked, or it could not be. */ skipped?: string }

/**
 * The answer against its points: one read on the tiny tier. Passes for nothing when there is nothing to check, and passes when
 * the check cannot be made. A model that says "not ok" and names nothing is taken as ok: a verdict with no point is no verdict.
 */
export async function checkWork(d: CheckDeps, w: WorkToCheck): Promise<Checked> {
  if (!needsCheck(w)) return { ok: true, missing: [], paise: 0, skipped: "nothing" };
  const ctx: ModelCtx = { ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), userId: w.userId, budget: { maxPaise: CHECK_CAP_PAISE }, ...(d.signal ? { signal: d.signal } : {}) };
  const r = await askJson(ctx, { tier: "tiny", purpose: "work.check", role: "work_check", user: checkUser(w), schema: WorkCheckReply, maxTokens: CHECK_MAX_TOKENS });
  if (!r.ok) return { ok: true, missing: [], paise: 0, skipped: r.reason };
  const missing = [...new Set((r.value.missing ?? []).map((m) => oneLine(m, 160)).filter(Boolean))].slice(0, MISSING_MOST);
  return { ok: r.value.ok || !missing.length, missing: r.value.ok ? [] : missing, paise: r.paise };
}

/** What is said under an answer that still falls short, in plain words: the person is told, never left to find out. */
export function openLine(missing: readonly string[]): string {
  const m = missing.map((x) => x.replace(/[.\s]+$/, "")).filter(Boolean).slice(0, MISSING_MOST);
  return m.length ? `Still open: ${m.join("; ")}.` : "";
}
