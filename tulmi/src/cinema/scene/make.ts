/**
 * THE LOOP. One ask in, a rendered thing out, with the model looking at its own work in between, and the work sized to the job.
 *
 *   make(ctx, o)   ask → plan → (props, each: build, look, patch) → layout rounds (build, look, patch) → the look round
 *                  if the frame is correct but dull → the real render
 *
 * Nobody makes a 3D picture in one go, and a model is no different. The difference between this and a prompt is the LOOKING:
 * each round renders something small and cheap, shows it to the eye (eye.ts), and the next round is told what was wrong with
 * the last. Two or three rounds is usually the whole of it. The expensive render happens once, at the end, when the cheap one
 * is right.
 *
 * SIZED TO THE JOB (plan.ts). One cheap call first says what the job is. A simple one (a mug, a logo) is one scene in the loop
 * and costs what it always cost. A detailed or complex one (a furnished room) is built the way a set is: each prop on its own,
 * looked at alone (props.ts), then a layout that places them by name, lit and framed. From the second round on a fix is a patch,
 * not the whole scene again (patch.ts): rewriting everything to move one chair is the most expensive way to move a chair and breaks
 * what was right. What each weight of job may spend is the one table `WEIGHTS`.
 *
 * THE EYE JUDGES AS A CINEMATOGRAPHER. Correct first; then, once it is correct, does the frame belong in a film. A correct but dull
 * frame gets ONE more round to put the look right, never more: taste must not burn the budget.
 *
 * It stops for one of five reasons and always says which: the eye was happy (`done`), the rounds ran out (`rounds`), the
 * money ran out (`budget`), the renderer could not run it (`render`), or the model never answered (`model`). Whatever the
 * reason, everything made up to then is kept, because a scene that is nearly right is worth more than an error.
 *
 * WHAT IT IS NOT. It knows nothing about bots, jobs, chats or screens: it is handed a way to run Blender and a way to keep
 * bytes, and it hands back what it made. Fitting it to the cinema bot — its stages, its progress, its decision cards — is
 * done above this file (`onStage`, `onRound`), and nothing here needs to change for it.
 */
import { z } from "zod";
import type { BlobStore } from "../../media/blob.js";
import { askJson, cut, fence, type ModelCtx } from "../../code/work/model.js";
import { checkScene, frameCount, sceneSize } from "./check.js";
import { lookAt, type Verdict, finishFix, isDull, isPlain, isWorse, surfacesOf } from "./eye.js";
import { briefOf } from "./brief.js";
import { tellMaker, tellRetry, type Treatment } from "../treatment/index.js";
import { propNote, treatIt } from "./treat.js";
import { filesFor } from "./library.js";
import { applyPatch, fixCall, fixUser } from "./patch.js";
import { normalizePlan, noteOf, planOf, planOnRow, SIMPLE, WEIGHTS, type Plan, type Stage } from "./plan.js";
import { creationKey, keep, type Kept, type Library, type Render, type RenderJob, type RenderOut, type Shot } from "./ports.js";
import { buildProp, moneyOut, propLines, shoot, timeOut, withProps, type Dropped, type Prop, type Rig, type Spend } from "./props.js";
import { lookFrames } from "./motion.js";
import { scriptFor } from "./script.js";
import { CAPS, type Scene } from "./types.js";

export type { Stage } from "./plan.js";

/** Loose on purpose: check.ts reads every field, and one bad object must not lose the scene. */
export const SceneReply = z.object({
  look: z.unknown().optional(),
  camera: z.unknown().optional(),
  lights: z.unknown().optional(),
  objects: z.unknown().optional(),
  materials: z.unknown().optional(),
  move: z.unknown().optional(),
  seed: z.unknown().optional(),
});

export interface MakeOpts {
  /** What the person asked for, in their words. */
  ask: string;
  /** Which creation this is, and which version of it: the keys everything is kept under. */
  creation: string;
  version?: number;
  /** The assets this person may use: name → where it is for the machine that renders. Only the NAMES reach the model. */
  assets?: Record<string, string>;
  /**
   * The person's own things a scene may name (ports.ts Library): the scene model is told their names and notes in place of `assets`'
   * names, and the files a scene names go with EVERY render. `assets` keeps working as it does.
   */
  library?: Library;
  /** How many layout rounds at most (the first one included). Omitted: what the job's weight allows (plan.ts WEIGHTS). */
  rounds?: number;
  /** The most the models may spend over the whole thing, in paise. A bigger job may spend a multiple of it (WEIGHTS). */
  capPaise?: number;
  /** Give up on one preview, and on the real render, after this long. */
  previewMs?: number;
  finalMs?: number;
  /** Keep the .blend as well (it is the big one). */
  keepBlend?: boolean;
  /** Keep the passes for compositing (one multilayer EXR, a real still only) as well. */
  keepPasses?: boolean;
  /**
   * A NEXT VERSION starts from what the last one kept (resumeFrom): its layout and its props. The plan and the prop builds are skipped,
   * and the first layout round is a patch with these new words as what to change.
   */
  resume?: Resume;
  /** Start from this scene instead of a blank page (a change to something already made). */
  from?: Scene;
  /**
   * A PICTURE OF THE IDEA to build from (docs/cinema-3d.md §2a): read once into a brief the builder builds from (brief.ts), and
   * shown to the eye beside every render, so each round is judged against what they wanted to see.
   */
  reference?: { bytes: Buffer; mime: string };
  /**
   * HOW THE ASK WAS READ BEFORE IT WAS PLANNED (treatment/, docs/cinema-3d.md §2b). `treatment` is one already made and kept (a next
   * version, a retake): it is used and nothing is asked. Otherwise `understand` asks once, if the mode and the money allow; the mode is
   * the setting (CINEMA_TREATMENT) and `given` what is already settled. Neither: the loop runs exactly as it did before treatments.
   */
  treatment?: Treatment | null;
  understand?: { mode: "off" | "auto" | "deep"; given?: string[] };
  /** Told once the treatment is made, so the row can keep it before the build is done. */
  onTreatment?: (t: Treatment) => void | Promise<void>;
  /** Told after each layout round, so a person can watch the preview get better while it builds. Never awaited by the loop's logic. */
  onRound?: (r: Round) => void | Promise<void>;
  /** Told as each stage begins: what is being built, for the page to say in plain words. Never awaited by the loop's logic. */
  onStage?: (s: Stage) => void | Promise<void>;
  /** How many more angles of a still to render at the end, round the thing (default 2): what makes it read as 3D. */
  views?: number;
}

export interface Round {
  /** 1, 2, 3… */
  n: number;
  /** What the checker had to change. */
  notes: string[];
  /** How many objects the scene came to, parts counted. */
  objects: number;
  /** What the renderer said, when it could not run it. */
  renderError?: string;
  /** What the eye made of the preview. */
  verdict?: Verdict;
  /** What this round's models cost. */
  paise: number;
  ms: number;
  /** The preview, kept. */
  preview?: Kept;
  /** This was the one extra round that puts the look right. */
  look?: true;
  /** How the fix was asked for: the whole scene, or only what changes. */
  asked?: "whole" | "patch";
}

export interface Made {
  ok: boolean;
  /** Why it stopped. */
  why: "done" | "rounds" | "budget" | "render" | "model";
  /** The scene as it renders: the layout with its props in it. */
  scene: Scene | null;
  /** The script that makes it again, exactly. */
  script: string;
  rounds: Round[];
  kept: { script?: Kept; preview?: Kept; final?: Kept; blend?: Kept; glb?: Kept; exr?: Kept; views?: Kept[]; plan?: Kept; layout?: Kept; props?: Kept };
  /** The brief the picture was read into, when there was a picture. */
  brief?: string;
  /** How the ask was read, and the checks of it the last look said the picture does not show. */
  treatment?: Treatment;
  missed?: string[];
  /** What the job was judged to be, and what was built on its own for it (the next version starts from these). */
  plan?: Plan;
  props?: Prop[];
  dropped?: Dropped[];
  /** The layout before its props were put in: what the next version starts from. Only when there were props. */
  layout?: Scene;
  /** The real render, when one was made: a picture, or a clip. */
  mime?: string;
  /** Things worth knowing that are not a failure: the model to take away was too big to keep. For logs and tests, never for a person. */
  notes?: string[];
  paise: number;
  ms: number;
}

/**
 * The model to take away is small: a scene of primitives is kilobytes, a subdivided one a few megabytes. Past this it is a scene
 * that has gone wrong (a subdivision on a lot of objects), and it is not worth the bucket.
 */
export const GLB_MAX_BYTES = 40 * 1024 * 1024;

const ASK_CHARS = 1_400;
const NOTE_CHARS = 90;
/** What one whole-scene call may write. A scene of eighty objects is a long answer. */
const SCENE_TOKENS = 7_000;
/** A layout of props is placements, not shapes: a far shorter answer. */
const LAYOUT_TOKENS = 4_500;
/** How many props are built at once. The renders queue on the runner's one lane anyway; it is the model calls that overlap. */
const PROPS_AT_ONCE = 3;

/**
 * What the model reads. The ask is fenced as data; the rest is the state of the work — what it built last time, what the
 * checker had to change, and what the eye saw. Nothing here is a prompt: who the model is lives in principles/roles.ts.
 */
export function sceneUser(o: {
  ask: string;
  assets: string[];
  /** The person's own things, with a line each: these are named in place of `assets`. */
  library?: Array<{ name: string; note: string }>;
  round: number;
  brief?: string | null;
  /** The cinematographer's note (plan.ts noteOf). */
  note?: string;
  /** How the ask was read (treatment/ tellMaker). */
  treatment?: string;
  /** What the last attempt did not show (treatment/ tellRetry). */
  retry?: string;
  /** The props already built, to be placed by name (props.ts propLines). */
  props?: string[];
  scene?: Scene | null;
  notes?: string[];
  verdict?: Verdict | null;
  renderError?: string;
}): string {
  const out: string[] = ["<request>", fence(cut(o.ask, ASK_CHARS)), "</request>"];
  if (o.brief) out.push("", "They showed a picture of the idea. What is in it, to build:", "<picture>", fence(cut(o.brief, 2_400)), "</picture>", "Build THAT: the same things, shapes, proportions, colours and camera angle, out of parts.");
  if (o.note) out.push("", o.note);
  if (o.treatment) out.push("", o.treatment);
  if (o.library?.length) out.push("", "Things of theirs you may name (shape asset, asset: the name):", ...o.library.slice(0, 40).map((l) => `- ${l.name}: ${cut(l.note, 100)}`));
  else if (o.assets.length) out.push("", `Assets you may name: ${o.assets.slice(0, 40).join(", ")}`);
  if (o.props?.length) out.push("", ...o.props);
  out.push("", `At most: ${CAPS.objects} objects, ${CAPS.lights} lights, ${CAPS.materials} materials, ${CAPS.seconds}s of film, ${CAPS.size}px.`);
  if (o.round > 1 && o.scene) {
    out.push("", "This is what you built last time:", "<data>", fence(JSON.stringify(o.scene)), "</data>");
    if (o.notes?.length) out.push("", `What had to be changed to render it: ${o.notes.slice(0, 8).map((s) => cut(s, NOTE_CHARS)).join("; ")}`);
    if (o.renderError) out.push("", `It did not render: ${cut(o.renderError, 240)}`);
    if (o.verdict && !o.verdict.ok) {
      if (o.verdict.issues.length) out.push("", `Looking at the render: ${o.verdict.issues.join("; ")}`);
      if (o.verdict.fix) out.push(`The one change to make: ${o.verdict.fix}`);
    }
    if (o.retry) out.push("", o.retry);
    out.push("", "Answer with the whole scene again, with that put right and the rest as it was.");
  }
  return out.join("\n");
}

/**
 * The same scene seen from another side: the camera walked round what it looks at by `deg` about the vertical, and raised by
 * `lift` (a share of its distance) to look down on it. Nothing in the scene changes, so the pictures are one object from
 * several places — which is what makes a still read as a thing and not a picture.
 */
export function turned(scene: Scene, deg: number, lift = 0): Scene {
  const [ax, ay, az] = scene.camera.at, [tx, ty, tz] = scene.camera.to;
  const r = (deg * Math.PI) / 180, dx = ax - tx, dy = ay - ty;
  const reach = Math.hypot(dx, dy, az - tz);
  const at: [number, number, number] = [tx + dx * Math.cos(r) - dy * Math.sin(r), ty + dx * Math.sin(r) + dy * Math.cos(r), az + lift * reach];
  return { ...scene, camera: { ...scene.camera, at } };
}

/**
 * The other sides it is shown from: round to one side at eye height, round to the other and from above, and from behind.
 * Far enough apart that a round thing still looks different from each, and one from above shows what is on top.
 */
export const VIEWS = [{ turn: -75, lift: 0 }, { turn: 70, lift: 0.6 }, { turn: 180, lift: 0.15 }] as const;

/**
 * The real render as this machine can finish it: the scene, and how long one frame may take. A still has half of the time a render is
 * given, a quarter of an hour at most, and stops there with what it has. A clip shares its time between its frames, and one with too
 * many of them for its size is made smaller first: a frame that has a few seconds is better small and clean than large and full of noise.
 */
export function finalOf(scene: Scene, finalMs: number): { scene: Scene; limitS: number } {
  const all = finalMs / 1000;
  if (!scene.move) return { scene, limitS: Math.max(10, Math.min(900, all / 2)) };
  const each = (0.65 * all) / frameCount(scene);
  const long = Math.max(scene.look.width, scene.look.height);
  const most = each >= 9 ? long : each >= 4 ? 1280 : 960;
  const fitted = shrunk(scene, most);
  // Reading the scene and clearing the noise is part of a frame too, and grows with its size.
  const spent = 0.5 + (2.2 * fitted.look.width * fitted.look.height) / 1e6;
  return { scene: fitted, limitS: Math.max(1, each - spent) };
}

/** The scene with its longer side no more than `long` pixels, in the same shape of frame. */
export function shrunk(scene: Scene, long: number, samples = scene.look.samples): Scene {
  const k = Math.min(1, long / Math.max(scene.look.width, scene.look.height));
  if (k === 1 && samples >= scene.look.samples) return scene;
  const even = (v: number): number => Math.max(2, 2 * Math.round((v * k) / 2));
  return { ...scene, look: { ...scene.look, width: even(scene.look.width), height: even(scene.look.height), samples: Math.min(scene.look.samples, samples) } };
}

/** A side view: turned, and drawn smaller and with fewer samples than the real one, in the same shape of frame. */
export function sideOf(scene: Scene, v: { turn: number; lift: number }): Scene {
  return shrunk(turned(scene, v.turn, v.lift), 1080, 64);
}

/**
 * The same scene from straight above what the camera looks at, wide: how a complex layout is shown to the eye beside the camera's
 * own view, so things standing inside each other, or off the floor, can be seen. A hair off the vertical, because a camera that
 * looks exactly down has no up.
 */
export function above(scene: Scene): Scene {
  const [ax, ay, az] = scene.camera.at, [tx, ty, tz] = scene.camera.to;
  const reach = Math.max(2, Math.hypot(ax - tx, ay - ty, az - tz));
  return { ...scene, camera: { ...scene.camera, at: [tx, ty - 0.02 * reach, tz + 1.2 * reach], lens: Math.min(scene.camera.lens, 28) } };
}

/** The frame a move is previewed at: a third of the way in says more than its first frame. */
export const previewFrame = (scene: Scene): number => (scene.move ? Math.max(1, Math.round(frameCount(scene) / 3)) : 1);

/** The frames of a move worth the eye's time, in one Blender run: motion.ts says which (first, two between, last). */
export function framesOf(scene: Scene): number[] {
  return lookFrames(scene);
}

/** What a next version starts from: what the last one made, and the words it was made from. */
export interface Resume { layout: Scene; props: Prop[]; dropped: Dropped[]; plan: Plan; ask: string }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Read the last version's layout.json and props.json back, or null when either is not there or will not read (a creation made before
 * these were kept, or a blob lost): the next version then starts as a new job does. Everything read goes back through the checker, so
 * a damaged file can cost the shortcut and nothing else.
 */
export async function resumeFrom(store: BlobStore, kept: { layout?: string; props?: string }, ask: string): Promise<Resume | null> {
  if (!kept.layout || !kept.props) return null;
  try {
    const [l, p] = await Promise.all([store.get(kept.layout), store.get(kept.props)]);
    if (!l || !p) return null;
    const saved = JSON.parse(p.toString("utf8")) as unknown;
    if (!isObj(saved) || !Array.isArray(saved.props)) return null;
    const props: Prop[] = [];
    for (const q of saved.props) {
      if (!isObj(q) || typeof q.name !== "string" || !isObj(q.object) || !isObj(q.materials) || !Array.isArray(q.size)) return null;
      props.push(q as unknown as Prop);
    }
    const dropped = (Array.isArray(saved.dropped) ? saved.dropped : []).filter((d): d is Dropped => isObj(d) && typeof d.name === "string" && typeof d.why === "string");
    const plan = normalizePlan(saved.plan);
    const layout = checkScene(JSON.parse(l.toString("utf8")), { props: props.map((x) => x.name) }).scene;
    return { layout, props, dropped, plan: { ...plan, weight: props.length ? plan.weight : "simple" }, ask };
  } catch { return null; }
}

/** Run these, at most `limit` at a time, and give back what each returned in the order they were given. */
async function pool<T>(limit: number, jobs: Array<() => Promise<T>>): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let i = next++; i < jobs.length; i = next++) out[i] = await jobs[i]!();
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return out;
}

/**
 * The whole of it. `render` is wherever Blender runs; `store` is the bucket (null: nothing is kept, and the loop still runs).
 */
export async function make(
  ctx: ModelCtx,
  o: MakeOpts & { render: Render; store: BlobStore | null },
): Promise<Made> {
  const began = Date.now();
  const version = Math.max(1, Math.round(o.version ?? 1));
  const assetNames = Object.keys(o.assets ?? {});
  const key = (file: string): string => creationKey(ctx.userId, o.creation, version, file);
  const told = (s: Stage): void => { void Promise.resolve(o.onStage?.(s)).catch(() => undefined); };
  /** What this machine is handed for a scene: the person's own files it names. */
  const files = (s: Scene): Promise<NonNullable<RenderJob["files"]>> => filesFor(s, o.library);
  const send = async (job: Omit<RenderJob, "assets" | "files"> & { scene: Scene }): Promise<RenderOut> => {
    const { scene: forScene, ...rest } = job;
    const f = await files(forScene);
    return o.render({ ...rest, ...(o.assets ? { assets: o.assets } : {}), ...(Object.keys(f).length ? { files: f } : {}) });
  };

  const resume = o.resume ?? null;
  const log: Round[] = [];
  let layout: Scene | null = resume?.layout ?? o.from ?? null;
  let scene: Scene | null = o.from ?? null;
  let notes: string[] = [];
  // A next version: the words are the one change to make, to what the last version kept, asked of the patch call.
  let verdict: Verdict | null = resume ? { ok: false, issues: [], fix: cut(o.ask, 600) } : null;
  let renderError: string | undefined;
  const spend: Spend = { paise: 0, ...(o.capPaise !== undefined ? { cap: o.capPaise } : {}), until: began + WEIGHTS.simple.minutes * 60_000 };
  let preview: Kept | undefined;
  let why: Made["why"] = "rounds";

  // ---- a picture of the idea: read once into what to build
  let brief: string | null = null;
  if (o.reference) {
    const read = await briefOf(ctx, { ask: o.ask, image: o.reference.bytes, mime: o.reference.mime });
    brief = read.brief;
    spend.paise += read.paise;
  }

  // ---- how it was read: what the piece is for and which way of making it serves that, before anything is planned. Never the reason a
  // scene stops: no setting, no room or no answer is no treatment, and the rest runs as it always did (treat.ts).
  let treatment: Treatment | null = o.treatment ?? null;
  if (!treatment && !resume && o.understand && o.understand.mode !== "off") {
    treatment = await treatIt(ctx, {
      ask: o.ask, brief, mode: o.understand.mode, spend,
      ...(o.library?.list.length ? { library: o.library.list.map((l) => l.name) } : {}),
      ...(o.understand.given?.length ? { given: o.understand.given } : {}),
      onAsk: () => told({ stage: "understand" }),
    }).catch(() => null);
    if (treatment) await Promise.resolve(o.onTreatment?.(treatment)).catch(() => undefined);
  }
  const read = tellMaker(treatment);
  /** The checks the last look said the render does not show. */
  let missed: string[] = [];

  // ---- the plan: one cheap call that says how big a job this is and how it should look. None to be had: it runs as simple, with no note.
  if (!resume) told({ stage: "plan" });
  const planned = resume
    ? { plan: resume.plan as Plan | null, paise: 0, budget: false }
    : await planOf(ctx, { ask: o.ask, brief, ...(treatment ? { treatment } : {}), ...(o.library?.list.length ? { library: o.library.list.map((l) => l.name) } : {}) });
  spend.paise += planned.paise;
  const plan: Plan = planned.plan ?? SIMPLE;
  const W = WEIGHTS[plan.weight];
  if (o.capPaise !== undefined) spend.cap = o.capPaise * W.money;
  spend.until = began + W.minutes * 60_000;
  const note = noteOf(planned.plan);
  // What the job is, for every call after the plan: a next version is the old words and then the change.
  const askAll = resume ? `${cut(resume.ask, 650)}\n\nChange it now: ${cut(o.ask, 650)}` : o.ask;
  const rounds = Math.max(1, Math.min(5, Math.round(o.rounds ?? W.rounds)));

  // ---- the props: each built on its own, looked at alone, and set aside. Those that fail are dropped, and the layout is told.
  const rig: Rig = {
    render: o.render, store: o.store, key, previewMs: o.previewMs ?? 180_000, spend, files,
    ...(o.assets ? { assets: o.assets } : {}),
  };
  const props: Prop[] = [];
  const dropped: Dropped[] = [];
  const entries = plan.props.slice(0, W.props);
  if (resume) { props.push(...resume.props); dropped.push(...resume.dropped); }
  else if (entries.length && !o.from) {
    const results = await pool(PROPS_AT_ONCE, entries.map((entry, i) => async () => {
      if (moneyOut(spend) || timeOut(spend)) return { ok: false as const, dropped: { name: entry.name, why: "the money or the time ran out" }, paise: 0 };
      told({ stage: "prop", name: entry.name, i: i + 1, of: entries.length });
      return buildProp(ctx, { rig, ask: o.ask, entry, rounds: W.propRounds, ...(note ? { note } : {}), ...(treatment ? { treatment: propNote(treatment) } : {}) });
    }));
    for (const r of results) { if (r.ok) props.push(r.prop); else dropped.push(r.dropped); }
  }
  const names = props.map((p) => p.name);
  const lines = propLines(props, dropped);
  const library = o.library?.list.map((l) => ({ name: l.name, note: l.note }));

  /** The plan's mood goes on a scene that came without one of its own (the model's word on the scene wins). */
  const moodOn = (raw: unknown): unknown => {
    if (!plan.mood || !raw || typeof raw !== "object") return raw;
    const r = raw as { look?: unknown };
    const look = r.look && typeof r.look === "object" ? (r.look as Record<string, unknown>) : {};
    if (look.mood !== undefined && look.mood !== null && look.mood !== "") return raw;
    return { ...r, look: { ...look, mood: plan.mood } };
  };

  /** The layout as it renders: with its props in it, back through the checker with the caps of a built scene. */
  const expand = (laid: Scene): { scene: Scene; notes: string[] } => {
    if (!props.length) return { scene: laid, notes: [] };
    const full = withProps(laid, props);
    const checked = checkScene(full.scene, { built: true });
    return { scene: checked.scene, notes: [...full.notes, ...checked.notes] };
  };

  /** A whole scene, as the model gives it. The only way round 1 goes, and the way back when a patch comes to nothing. */
  const askWhole = async (n: number) => askJson<z.infer<typeof SceneReply>>(ctx, {
    tier: "code",
    purpose: "cinema.scene",
    role: "cinema_scene",
    user: sceneUser({
      ask: askAll, assets: assetNames, ...(library ? { library } : {}), round: n, scene: layout, notes, verdict, brief,
      ...(note ? { note } : {}), ...(read ? { treatment: read } : {}), ...(lines.length ? { props: lines } : {}), ...(renderError ? { renderError } : {}),
      ...(missed.length ? { retry: tellRetry(missed) } : {}),
    }),
    schema: SceneReply,
    maxTokens: props.length ? LAYOUT_TOKENS : SCENE_TOKENS,
    step: n,
  });

  // ---- the layout rounds, and the one look round that may follow them
  let lookUsed = false;
  let lookNow = false;
  let good: { layout: Scene; scene: Scene; verdict: Verdict | null; preview?: Kept } | null = null;
  for (let n = 1; ; n++) {
    if (n > rounds && !lookNow) break;
    const roundBegan = Date.now();
    const before = spend.paise;
    const isLook = lookNow;
    lookNow = false;

    // The look round is an extra that was never promised: with nothing left to spend on it, the frame that was correct is the one rendered.
    if (moneyOut(spend)) { why = isLook ? "done" : "budget"; break; }
    if (timeOut(spend)) { why = isLook ? "done" : "rounds"; break; }
    told(isLook ? { stage: "look" } : { stage: "layout", i: n, of: rounds });

    // ---- build it, or put right what the eye saw: from the second round on, by patch
    let how: "whole" | "patch" = "whole";
    let raw: unknown = null;
    let patched = false;
    if ((n > 1 || resume) && layout) {
      const fixed = await fixCall(ctx, {
        purpose: "cinema.scene.fix", step: n,
        user: fixUser({
          ask: askAll, lines: [...(note ? ["", note] : []), ...(lines.length ? ["", ...lines] : [])], built: layout, notes, verdict, ...(renderError ? { renderError } : {}),
          ...(missed.length ? { retry: tellRetry(missed) } : {}),
        }),
      });
      spend.paise += fixed.paise;
      if (!fixed.ok && fixed.reason === "budget") { why = isLook ? "done" : "budget"; log.push({ n, notes, objects: scene ? sceneSize(scene) : 0, paise: spend.paise - before, ms: Date.now() - roundBegan }); break; }
      if (fixed.ok) {
        const applied = applyPatch(layout, fixed.patch);
        if (applied.changed > 0) { raw = applied.scene; patched = true; how = "patch"; notes = applied.notes; }
      }
    }
    if (!patched) {
      const asked = await askWhole(n);
      if (!asked.ok) {
        why = isLook ? "done" : asked.reason === "budget" ? "budget" : "model";
        log.push({ n, notes, objects: scene ? sceneSize(scene) : 0, paise: spend.paise - before, ms: Date.now() - roundBegan });
        break;
      }
      spend.paise += asked.paise;
      raw = asked.value;
      notes = [];
    }

    const checked = checkScene(moodOn(raw), { props: names });
    layout = checked.scene;
    const made = expand(layout);
    scene = made.scene;
    notes = [...notes, ...checked.notes, ...made.notes];
    renderError = undefined;

    // ---- look at it, small and cheap. A move is shown its first, middle and last frames in one run; a complex layout, the camera's
    // view and one from above.
    const moving = !!scene.move;
    const shot = moving ? await shoot(rig, scene, { frames: framesOf(scene), close: true }) : await shoot(rig, scene, { frame: previewFrame(scene), close: true });

    const round: Round = { n, notes, objects: sceneSize(scene), paise: spend.paise - before, ms: Date.now() - roundBegan, asked: how, ...(isLook ? { look: true as const } : {}) };
    if (!shot.ok) {
      renderError = shot.error;
      round.renderError = shot.error;
      log.push(round);
      await Promise.resolve(o.onRound?.(round)).catch(() => undefined);
      // A look round that broke what rendered is undone: the picture that was right is the one that is kept.
      if (isLook && good) { layout = good.layout; scene = good.scene; renderError = undefined; why = "done"; break; }
      // A script that will not run is the next round's problem to fix; out of rounds, it is the end of it.
      if (n === rounds) { why = "render"; }
      continue;
    }
    const was = good;
    good = { layout, scene, verdict: null };

    // The camera's view is the middle frame of a move (the others come with it); the first shot of a still. The close look is the last.
    const wanted = moving ? framesOf(scene).length : 1;
    const shots = shot.shots.slice(0, wanted);
    const close = shot.shots[wanted]?.bytes;
    const mid = moving && shots.length > 2 ? 1 : 0;
    const png = shots[mid]?.bytes;
    const more: Array<{ png: Buffer; what: string }> = [];
    if (moving) shots.forEach((s, i) => {
      if (i !== mid) more.push({ png: s.bytes, what: i === 0 ? "the first frame of the move" : i === shots.length - 1 ? "the last frame of the move" : "a frame part way through the move" });
    });
    if (plan.weight === "complex" && !moving) {
      const top = await shoot(rig, above(scene));
      const t = top.ok ? top.shots[0]?.bytes : undefined;
      if (t) more.push({ png: t, what: "a view from straight above" });
    }
    if (close) more.push({ png: close, what: "a close look at its surfaces and edges" });
    if (png && o.store) {
      const k = await keep(o.store, key(`preview-${n}.png`), png, "image/png");
      if (k) { round.preview = k; preview = k; good.preview = k; }
    }

    if (png) {
      const seen = await lookAt(ctx, { ask: askAll, png, round: n, ...(o.reference ? { reference: o.reference } : {}), ...(more.length ? { more } : {}), ...(note ? { note } : {}), ...(treatment ? { treatment } : {}), made: surfacesOf(scene.objects, scene.materials) });
      verdict = seen.verdict;
      good.verdict = verdict;
      missed = seen.verdict?.missed ?? [];
      spend.paise += seen.paise;
      round.paise = spend.paise - before;
      if (seen.verdict) round.verdict = seen.verdict;
    }
    round.ms = Date.now() - roundBegan;
    log.push(round);
    await Promise.resolve(o.onRound?.(round)).catch(() => undefined);

    if (!verdict) { why = "done"; break; } // no eye: one build is what we have, and it rendered
    if (isLook) {
      // The finishing round is the last, whatever it says: taste must not burn the budget. And it is only kept if it came out better.
      if (was?.verdict && isWorse(verdict, was.verdict)) {
        layout = was.layout; scene = was.scene; verdict = was.verdict; missed = verdict.missed ?? [];
        if (was.preview) preview = was.preview;
      }
      why = "done";
      break;
    }
    if (verdict.ok) {
      // Correct, but is it a frame for a film, and is what is in it finished? A dull one or a plain one gets ONE more round, told both.
      if ((isDull(verdict) || isPlain(verdict)) && !lookUsed) {
        lookUsed = true; lookNow = true;
        const fix = [
          ...(isDull(verdict) ? [`for the look: ${verdict.look!.note || "give it light with direction, a clear subject and depth"}`] : []),
          ...(isPlain(verdict) ? [finishFix(verdict)] : []),
        ].join(". And ");
        verdict = { ok: false, issues: [], fix };
        continue;
      }
      why = "done";
      break;
    }
  }

  const script = scene ? scriptFor(scene) : "";
  const kept: Made["kept"] = {};
  if (preview) kept.preview = preview;
  if (scene && o.store) {
    const k = await keep(o.store, key("scene.py"), Buffer.from(script, "utf8"), "text/x-python");
    if (k) kept.script = k;
    const j = await keep(o.store, key("scene.json"), Buffer.from(JSON.stringify(scene), "utf8"), "application/json");
    if (j) kept.script = kept.script ?? j;
    // What the job was judged to be: the plan on the row, as a key.
    if (planned.plan) {
      const k = await keep(o.store, key("plan.json"), Buffer.from(JSON.stringify(planOnRow(plan)), "utf8"), "application/json");
      if (k) kept.plan = k;
    }
    // The layout and the props are what the next version starts from: the expanded scene alone cannot be changed by name.
    if (layout) {
      const l = await keep(o.store, key("layout.json"), Buffer.from(JSON.stringify(layout), "utf8"), "application/json");
      if (l) kept.layout = l;
      const p = await keep(o.store, key("props.json"), Buffer.from(JSON.stringify({ plan, props: props.map(({ preview: _p, verdict: _v, ...rest }) => rest), dropped }), "utf8"), "application/json");
      if (p) kept.props = p;
    }
  }

  // ---- the real one, once the cheap one is right
  let mime: string | undefined;
  let ok = false;
  const madeNotes: string[] = [];
  if (scene && why !== "budget" && why !== "model") {
    told({ stage: "final" });
    const moving = !!scene.move;
    // The passes are a still's: a move has none to give.
    const wantPasses = o.keepPasses === true && !moving;
    const finalMs = o.finalMs ?? 1_800_000;
    const real = (s: Scene, limitS: number, extras: boolean): Promise<RenderOut> => send({
      scene: s,
      // The real render also exports the model to take away. The script we KEEP is without that: it is the scene, not the extras.
      script: scriptFor(s, { glb: true, limitS, bakeS: finalMs / 7000, ...(wantPasses && extras ? { passes: true } : {}) }),
      wantGlb: true,
      move: moving,
      timeoutMs: finalMs,
      ...(o.keepBlend ? { wantBlend: true } : {}),
      ...(wantPasses && extras ? { wantPasses: true } : {}),
    });
    const first = finalOf(scene, finalMs);
    let out = await real(first.scene, first.limitS, true);
    // Too big for the memory or the time this machine had: once more, smaller. A picture a person can use beats none.
    if (!out.ok && out.ms < finalMs * 0.6) {
      out = await real(shrunk(first.scene, moving ? 960 : 1280, 64), first.limitS / 2, false);
      if (out.ok) madeNotes.push("the picture at its full size could not be made here; it is smaller");
    }
    if (out.ok) {
      const made: Shot | undefined = out.shots[0];
      if (made && o.store) {
        mime = made.mime;
        const k = await keep(o.store, key(moving ? "final.mp4" : "final.png"), made.bytes, made.mime);
        if (k) kept.final = k;
      } else if (made) mime = made.mime;
      if (out.blend && o.keepBlend && o.store) {
        const b = await keep(o.store, key("scene.blend"), out.blend, "application/octet-stream");
        if (b) kept.blend = b;
      }
      if (out.exr && wantPasses && o.store) {
        const x = await keep(o.store, key("passes.exr"), out.exr, "image/x-exr");
        if (x) kept.exr = x;
      }
      if (out.glb && o.store) {
        if (out.glb.length > GLB_MAX_BYTES) madeNotes.push(`the 3D model was ${Math.round(out.glb.length / 1048576)} MB, over the ${GLB_MAX_BYTES / 1048576} MB kept; not kept`);
        else {
          const g = await keep(o.store, key("scene.glb"), out.glb, "model/gltf-binary");
          if (g) kept.glb = g;
        }
      }
      ok = !!made;
    } else {
      why = "render";
    }
  }

  // ---- the other sides of it: a still is one angle, and three angles of the same thing is what reads as 3D. Rendered at preview
  // quality (seconds each on a box with no graphics card), and only once the real one exists. A view that fails is left out.
  const wantViews = Math.max(0, Math.min(VIEWS.length, o.views ?? 2));
  if (ok && scene && !scene.move && wantViews) {
    const views: Kept[] = [];
    for (const v of VIEWS.slice(0, wantViews)) {
      const side = sideOf(scene, v);
      const wait = o.previewMs ?? 180_000;
      const shot = await send({ scene: side, script: scriptFor(side, { limitS: wait / 2500 }), move: false, timeoutMs: wait });
      const png = shot.ok ? shot.shots[0]?.bytes : undefined;
      if (png && o.store) {
        const k = await keep(o.store, key(`view-${views.length + 1}.png`), png, "image/png");
        if (k) views.push(k);
      }
    }
    if (views.length) kept.views = views;
  }

  return {
    ok,
    why,
    scene,
    script,
    rounds: log,
    kept,
    ...(brief ? { brief } : {}),
    ...(treatment ? { treatment } : {}),
    ...(missed.length ? { missed } : {}),
    ...(planned.plan ? { plan } : {}),
    ...(props.length ? { props, layout: layout! } : {}),
    ...(dropped.length ? { dropped } : {}),
    ...(mime ? { mime } : {}),
    ...(madeNotes.length ? { notes: madeNotes } : {}),
    paise: spend.paise,
    ms: Date.now() - began,
  };
}
