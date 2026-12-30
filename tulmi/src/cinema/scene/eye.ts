/**
 * THE EYE ON A RENDER. A model that cannot see what it built will confidently hand back a black frame.
 *
 *   lookAt(ctx, o)   the ask and the picture → whether it is what was wanted, what is wrong, and the one change to make
 *
 * This is the half of the loop that makes the other half work. Building a scene blind is guesswork; building one, looking at
 * it and fixing the two things that are wrong is how a person does it. It runs on the vision tier, costs about as much as a
 * short answer, and never fails the job: an eye that is down or over budget simply means the round passes unjudged.
 *
 * THREE JUDGEMENTS, IN ORDER. Correctness first, as it always was: is it what was asked, whole, lit, standing on the floor. Then, only
 * once it is correct, whether the frame belongs in a film (`look`): light with direction and shape, a clear subject with room round
 * it, depth, nothing clipped. And how well the thing itself is finished (`finish`), on every run and for every prop: whether its
 * surfaces are the materials they should be with the detail those have up close, whether its edges catch the light, whether its parts
 * are modelled or only blocked in. It judges that from a close look rendered for it (script.ts `close`) and is told what each surface is
 * made of (surfacesOf), so what it sends back names the thing to change. A prop is judged alone and not for its look (`looks: false`).
 *
 * MORE THAN ONE PICTURE. A complex layout is shown the camera's view and one from straight above, so things standing inside each
 * other can be seen; a scene that moves is shown the frames worth looking at. `more` is those, each with a few words that say what
 * it is, in the order they are sent.
 */
import { z } from "zod";
import { askJson, cut, fence, type ModelCtx } from "../../code/work/model.js";
import { missedOf, tellEye, type Treatment } from "../treatment/index.js";
import type { Material, Obj } from "./types.js";

export interface Verdict {
  ok: boolean;
  /** What is wrong, shortest first. Empty when nothing is. */
  issues: string[];
  /** The one change that would help most. */
  fix: string;
  /** How the frame looks as a film frame, 1 to 5, and the one change that would help most. Only when the eye was asked for it. */
  look?: { score: number; note: string };
  /** How well the thing is finished, 1 to 5: its materials, their detail up close, its edges, its parts. */
  finish?: { score: number; note: string };
  /** The checks of the treatment this render does not meet, in their own words. A render that misses one is not ok. */
  missed?: string[];
}

export const EyeReply = z.object({
  ok: z.boolean(),
  issues: z.array(z.string()).max(6).optional(),
  fix: z.string().optional(),
  look: z.object({ score: z.unknown().optional(), note: z.unknown().optional() }).optional(),
  finish: z.object({ score: z.unknown().optional(), note: z.unknown().optional() }).optional(),
  missed: z.unknown().optional(),
});

/** What one look may cost at its very worst, in paise: five pictures, the longest words round them, and an answer as long as is allowed. */
export const EYE_CAP_PAISE = 120;
const ASK_CHARS = 700;

/** The look that is sent back once: 2 and below. The finish that is: 3 and below, which is what plain is. */
export const LOOK_AGAIN = 2;
export const FINISH_AGAIN = 3;

/** Correct, but its surfaces or its edges are plain. */
export const isPlain = (v: Verdict): boolean => !!v.finish && v.finish.score <= FINISH_AGAIN;
/** Correct, but the frame is dull. */
export const isDull = (v: Verdict): boolean => !!v.look && v.look.score <= LOOK_AGAIN;

/** Whether a round came out worse than the one before it: wrong where that was right, or lower in what both were scored for. */
export function isWorse(now: Verdict, was: Verdict): boolean {
  if (now.ok !== was.ok) return was.ok;
  const by = (a?: { score: number }, b?: { score: number }): number => (a && b ? a.score - b.score : 0);
  return by(now.look, was.look) + by(now.finish, was.finish) < 0;
}

/** What a finishing round is told to do, in the eye's own words. */
export const finishFix = (v: Verdict): string => `for the finish: ${v.finish?.note || "give its surfaces the materials they really are, with their detail, and round its hard edges"}`;

/** What everything wears, said shortly: which material is on what, and what there is to it. Facts, so a note can name what to change. */
export function surfacesOf(objects: Obj | readonly Obj[], materials: Record<string, Material>): string {
  const on = new Map<string, string[]>();
  const walk = (o: Obj): void => { if (o.material) on.set(o.material, [...(on.get(o.material) ?? []), o.id]); o.parts?.forEach(walk); };
  (Array.isArray(objects) ? (objects as readonly Obj[]) : [objects as Obj]).forEach(walk);
  return [...on].slice(0, 16).map(([k, ids]) => {
    const m = materials[k];
    if (!m) return "";
    const has = [
      m.pattern ? `${m.pattern.kind} pattern` : m.image ? "an image" : "one even colour", m.glass ? "glass" : m.metallic > 0.5 ? "metal" : "", m.coat ? "coat" : "", m.flakes ? "flakes" : "",
      m.sheen ? "sheen" : "", m.soft ? "soft" : "", m.emission ? "glows" : "",
    ].filter(Boolean).join(", ");
    return `${k} (${has}) on ${ids.slice(0, 4).join(", ")}${ids.length > 4 ? ` and ${ids.length - 4} more` : ""}`;
  }).filter(Boolean).join("; ");
}

/** The picture, as a model is given one. */
export const asDataUrl = (png: Buffer, mime = "image/png"): string => `data:${mime};base64,${png.toString("base64")}`;

/**
 * One look at one render. `ask` is what the person wanted, in their words; `png` is the preview just made. A verdict comes
 * back for the next round to read, or null when the eye could not be asked.
 */
export async function lookAt(ctx: ModelCtx, o: {
  ask: string;
  png: Buffer;
  round: number;
  reference?: { bytes: Buffer; mime: string };
  /** More pictures of the same thing, after the first: a view from above, the frames of a move. Said in words, in order. */
  more?: Array<{ png: Buffer; what: string }>;
  /** The cinematographer's note (plan.ts): what the frame was meant to be. */
  note?: string;
  /** A prop built on its own: judge that thing alone, whatever the ask says, and do not judge the look. */
  alone?: string;
  /** Judge the look as well (default: yes, unless `alone`). */
  looks?: boolean;
  /** Judge how well it is finished, with what its surfaces are made of (surfacesOf). Absent: the finish is not asked about. */
  made?: string;
  /** How the request was read (treatment/): its checks are judged too, for the whole scene and never for a prop on its own. */
  treatment?: Treatment | null;
}): Promise<{ verdict: Verdict | null; paise: number }> {
  const wantLook = o.looks ?? !o.alone;
  const checks = o.alone ? "" : tellEye(o.treatment);
  // Built from a picture of the idea (brief.ts): the eye sees that picture first and the render second, and judges how close
  // the one is to the other, which is the whole point of starting from a picture.
  const user = [
    `<request>`, fence(cut(o.ask, ASK_CHARS)), `</request>`,
    ...(o.alone ? ["", `This render is ONE THING built on its own, to be placed in a larger scene later: ${cut(o.alone, 200)}. Judge only whether it is a convincing, whole, well-made one of those. The rest of the request is not its business.`] : []),
    ...(o.note && wantLook ? ["", cut(o.note, 400)] : []),
    ...(o.reference ? ["", "The first picture is the idea they want built. The second is the render to judge against it."] : []),
    ...(o.more?.length ? ["", `More pictures of the same render follow the camera's own: ${o.more.map((m) => cut(m.what, 80)).join("; ")}.`] : []),
    ...(checks ? ["", checks] : []),
    ...(o.made !== undefined ? ["", `What its surfaces are made of, for naming what to change: ${cut(o.made, 900) || "nothing said"}.`] : []),
    ...(wantLook ? ["", "Also say how the frame looks as a film frame (look)."] : ["", "Leave look out."]),
    ...(o.made !== undefined ? ["Say how well it is finished (finish)."] : []),
  ].join("\n");
  const asked = await askJson<z.infer<typeof EyeReply>>(ctx, {
    tier: "vision",
    purpose: "cinema.eye",
    role: "cinema_eye",
    user,
    pictures: [...(o.reference ? [asDataUrl(o.reference.bytes, o.reference.mime)] : []), asDataUrl(o.png), ...(o.more ?? []).map((m) => asDataUrl(m.png))],
    schema: EyeReply,
    maxTokens: 600,
    step: o.round,
  });
  if (!asked.ok) return { verdict: null, paise: 0 };
  const v = asked.value;
  const score = Number(v.look?.score);
  const said = (s: unknown): string => cut(String(s ?? "").replace(/\s+/g, " ").trim(), 200);
  const done = Number(v.finish?.score);
  const held = (s: number): number => Math.min(5, Math.max(1, Math.round(s)));
  const missed = checks ? missedOf(v.missed, o.treatment) : [];
  return {
    verdict: {
      // A check the picture does not meet counts against it: the purpose was the point.
      ok: v.ok === true && !missed.length,
      issues: (v.issues ?? []).map((s) => cut(String(s).replace(/\s+/g, " ").trim(), 140)).filter(Boolean).slice(0, 2),
      fix: cut(String(v.fix ?? "").replace(/\s+/g, " ").trim(), 200),
      ...(missed.length ? { missed } : {}),
      ...(wantLook && Number.isFinite(score) ? { look: { score: held(score), note: said(v.look?.note) } } : {}),
      ...(o.made !== undefined && Number.isFinite(done) ? { finish: { score: held(done), note: said(v.finish?.note) } } : {}),
    },
    paise: asked.paise,
  };
}
