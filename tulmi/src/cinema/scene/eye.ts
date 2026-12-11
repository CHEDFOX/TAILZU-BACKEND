/**
 * THE EYE ON A RENDER. A model that cannot see what it built will confidently hand back a black frame.
 *
 *   lookAt(ctx, o)   the ask and the picture → whether it is what was wanted, what is wrong, and the one change to make
 *
 * This is the half of the loop that makes the other half work. Building a scene blind is guesswork; building one, looking at
 * it and fixing the two things that are wrong is how a person does it. It runs on the vision tier, costs about as much as a
 * short answer, and never fails the job: an eye that is down or over budget simply means the round passes unjudged.
 *
 * TWO JUDGEMENTS, IN ORDER. Correctness first, as it always was: is it what was asked, whole, lit, standing on the floor. Then, only
 * once it is correct, whether the frame belongs in a film (`look`): light with direction and shape, a clear subject with room round
 * it, depth, nothing clipped. A prop built on its own is judged as that thing alone and not for its look (`looks: false`).
 *
 * MORE THAN ONE PICTURE. A complex layout is shown the camera's view and one from straight above, so things standing inside each
 * other can be seen; a scene that moves is shown the frames worth looking at. `more` is those, each with a few words that say what
 * it is, in the order they are sent.
 */
import { z } from "zod";
import { askJson, cut, fence, type ModelCtx } from "../../code/work/model.js";
import { missedOf, tellEye, type Treatment } from "../treatment/index.js";

export interface Verdict {
  ok: boolean;
  /** What is wrong, shortest first. Empty when nothing is. */
  issues: string[];
  /** The one change that would help most. */
  fix: string;
  /** How the frame looks as a film frame, 1 to 5, and the one change that would help most. Only when the eye was asked for it. */
  look?: { score: number; note: string };
  /** The checks of the treatment this render does not meet, in their own words. A render that misses one is not ok. */
  missed?: string[];
}

export const EyeReply = z.object({
  ok: z.boolean(),
  issues: z.array(z.string()).max(6).optional(),
  fix: z.string().optional(),
  look: z.object({ score: z.unknown().optional(), note: z.unknown().optional() }).optional(),
  missed: z.unknown().optional(),
});

/** What one look may cost, in paise. */
export const EYE_CAP_PAISE = 60;
const ASK_CHARS = 700;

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
    ...(wantLook ? ["", "Also say how the frame looks as a film frame (look)."] : ["", "Leave look out."]),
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
  const lookNote = cut(String(v.look?.note ?? "").replace(/\s+/g, " ").trim(), 200);
  const missed = checks ? missedOf(v.missed, o.treatment) : [];
  return {
    verdict: {
      // A check the picture does not meet counts against it: the purpose was the point.
      ok: v.ok === true && !missed.length,
      issues: (v.issues ?? []).map((s) => cut(String(s).replace(/\s+/g, " ").trim(), 140)).filter(Boolean).slice(0, 2),
      fix: cut(String(v.fix ?? "").replace(/\s+/g, " ").trim(), 200),
      ...(missed.length ? { missed } : {}),
      ...(wantLook && Number.isFinite(score) ? { look: { score: Math.min(5, Math.max(1, Math.round(score))), note: lookNote } } : {}),
    },
    paise: asked.paise,
  };
}
