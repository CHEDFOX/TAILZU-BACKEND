/**
 * A WALL BOT'S PICTURES (docs/wall3d.md): the bot as a living creature, photographed in Blender from its look, and served as plain pictures, so
 * every build of both apps shows them and nothing is drawn on the phone.
 *
 *   portraitOf(look, ask?)      its pictures, or null while there are none (the screens then draw the bot as they always have). With
 *                               `ask.viewer`, what is missing is queued to be made, and that viewer's Wall is told when it is there;
 *                               the loop only with `ask.move`, which a bot's own page asks for and a long feed of faces does not
 *   callPortraitOf(look, viewer) what it does on a video call, a loop each on nothing, or null; then it is queued, behind everything else
 *   portraitComing(look)        it is waiting to be made here, or being made now
 *   startPortraits(o)           read what there is and make what is asked for, one at a time. Returns the stop
 *   makePortrait(...)           one bot photographed: the same code for the house's, shipped in the image (scripts/wall3d.ts)
 *
 * Three pictures: `full`, the whole bot on nothing with its own shadow; `face`, its head; `move`, a loop of it alive and doing its
 * signature move (portraitMoves.ts). The two still ones come first, so a new bot is seen soon; its loop follows.
 *
 * WHERE THEY ARE. The house's bots' are shipped (tulmi/faces/wall, served at /faces/wall/). Everyone else's are made here and kept on
 * the media volume (MEDIA_DIR/wall3d, served at /media/wall3d/). A file is named by the look itself and PORTRAIT_V, so it never changes
 * and is cached for good, two bots with one look share it, and it says nothing of whose it is.
 *
 * WHAT IT MAY COST. It runs on the machine that serves the app: one at a time, on half its cores, at the lowest priority, no more than
 * QUEUE_MAX waiting and VIEWER_MAX asked for by one person. A machine with no Blender makes none, and nothing else changes.
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import type { Render } from "../cinema/scene/ports.js";
import { cleanLook, LOOK_KEYS } from "./look.js";
import { callLoops, loopOf, TICKS } from "./portraitMoves.js";

/** Raised when bot.py draws them differently: every name changes, and the old files are nobody's. */
export const PORTRAIT_V = 3;
/** As they are kept: the whole bot, its head, and its loop. */
export const FULL = { w: 720, h: 960 } as const;
export const FACE = 240;
/** As many points as a phone draws it on: its page shows it 217 by 289, three to a point. */
export const MOVE = { w: 648, h: 864 } as const;
export const CALL = { w: 540, h: 1080 } as const;
export const QUEUE_MAX = 80, VIEWER_MAX = 3;

export interface Portrait { full: string; face: string; move?: string }

/** The look's own name for its files. */
export function portraitKey(raw: unknown): string {
  const l = cleanLook(raw);
  return createHash("sha256").update(`${PORTRAIT_V}|${LOOK_KEYS.map((k) => l[k]).join("|")}`).digest("hex").slice(0, 16);
}

const origin = (): string => process.env.PUBLIC_ORIGIN || "https://api.x0bot.com";
export const shippedUrl = (file: string): string => `${origin()}/faces/wall/${file}`;
const madeUrl = (file: string): string => `${process.env.MEDIA_PUBLIC_URL || `${origin()}/media`}/wall3d/${file}`;

// ------------------------------------------------------------------ what there is
type Url = (file: string) => string;
/** Where its still pictures are, and its loop: a shipped bot's loop may be made here. `small`: a loop made before they were as large as a
 *  phone draws them. It is shown until the bot is looked at and a new one is made. */
interface Have { still?: Url; move?: Url; small?: Url; call?: Url }
const have = new Map<string, Have>();
interface Wanted { key: string; look: unknown; move: boolean; call: boolean; viewers: Set<string> }
const queue = new Map<string, Wanted>();
let making = false;
/** Looks that would not come out: not tried again until the next start. */
const failed = new Set<string>();

const NAME = /^([0-9a-f]{16})(-face|-move|-loop|-call-[a-z]+)?\.webp$/;
/** What a folder's names say is there. The still pictures count once both are. */
export function readNames(names: readonly string[]): Map<string, { still: boolean; move: boolean; small?: true; call?: true }> {
  const parts = new Map<string, Set<string>>();
  for (const n of names) {
    const m = NAME.exec(n);
    if (m) (parts.get(m[1]!) ?? parts.set(m[1]!, new Set()).get(m[1]!)!).add(m[2] ?? "");
  }
  return new Map([...parts].map(([k, p]) => [k, { still: p.has("") && p.has("-face"), move: p.has("-loop"), ...(p.has("-move") ? { small: true as const } : {}), ...(p.has("-call-rest") ? { call: true as const } : {}) }]));
}
async function load(dir: string, url: Url): Promise<void> {
  const names = await readdir(dir).catch(() => [] as string[]);
  for (const [k, v] of readNames(names)) have.set(k, { ...have.get(k), ...(v.still ? { still: url } : {}), ...(v.move ? { move: url } : {}), ...(v.small ? { small: url } : {}), ...(v.call ? { call: url } : {}) });
}

export const portraitComing = (look: unknown): boolean => making && queue.has(portraitKey(look));

export function portraitOf(look: unknown, ask: { viewer?: string; move?: boolean } = {}): Portrait | null {
  const key = portraitKey(look);
  const h = have.get(key);
  if (ask.viewer && making && (!h?.still || (ask.move && !h.move))) want(key, look, ask.viewer, { move: !!ask.move });
  if (!h?.still) return null;
  return { full: h.still(`${key}.webp`), face: h.still(`${key}-face.webp`), ...(h.move ? { move: h.move(`${key}-loop.webp`) } : h.small ? { move: h.small(`${key}-move.webp`) } : {}) };
}

/** Its pictures for a video call: one for each thing it does there (portraitMoves.ts CALL_STRIPS). The still one is made last, so one that is there says they all are. */
export function callPortraitOf(look: unknown, viewer?: string): Record<string, string> | null {
  const key = portraitKey(look), url = have.get(key)?.call;
  if (!url) { if (viewer && making) want(key, look, viewer, { call: true }); return null; }
  return Object.fromEntries(Object.keys(callLoops().ticks).map((w) => [w, url(`${key}-call-${w}.webp`)]));
}

function want(key: string, look: unknown, viewer: string, o: { move?: boolean; call?: boolean }): void {
  if (failed.has(key)) return;
  const w = queue.get(key);
  if (w) { if (w.viewers.size < 200) w.viewers.add(viewer); w.move ||= !!o.move; w.call ||= !!o.call; return; }
  if (queue.size >= QUEUE_MAX || [...queue.values()].filter((x) => x.viewers.has(viewer)).length >= VIEWER_MAX) return;
  queue.set(key, { key, look: cleanLook(look), move: !!o.move, call: !!o.call, viewers: new Set([viewer]) });
  wake?.();
}
let wake: (() => void) | null = null;

/** For the tests: nothing known, nothing waiting. */
export function forgetPortraits(): void { have.clear(); queue.clear(); failed.clear(); making = false; wake = null; }

// ------------------------------------------------------------------ making them
export interface Studio {
  render: Render;
  /** ffmpeg (cinema/ffmpeg.ts run). */
  run: (cmd: string, args: string[], timeoutMs: number) => Promise<{ code: number; stderr: string }>;
  /** bot.py and alive.py, one after the other, as they are on the disk (shared/bots/wall3d). */
  script: string;
  threads?: number;
}

/** The edge of a coat is thousands of half-seen hairs, and what is seen through is kept exactly: more than half of a loop. In so many steps it looks the same. */
export const softEdge = (steps: number): string => `format=rgba,lutrgb=a='round(val/${255 / steps})*${255 / steps}'`;

const scriptFor = (s: Studio, job: Record<string, unknown>): string =>
  // The job goes in as JSON inside a JSON string, which is a Python string too: nothing in it can be read as Python.
  `import json\nJOB = json.loads(${JSON.stringify(JSON.stringify(job))})\n${s.script}`;

async function shoot(s: Studio, look: unknown, frames: readonly object[], o: { w: number; h: number; samples: number; face?: boolean; timeoutMs: number; view?: "call" }): Promise<Buffer[]> {
  const threads = s.threads ?? Math.max(1, Math.floor(availableParallelism() / 2));
  const r = await s.render({
    script: scriptFor(s, { width: o.w, height: o.h, samples: o.samples, threads, nice: 19, ...(o.face ? { face: true } : {}), ...(o.view ? { view: o.view } : {}), bots: [{ id: "bot", look, frames }] }),
    move: false, timeoutMs: o.timeoutMs,
  });
  if (!r.ok) throw new Error(`${r.error}${r.log ? `: ${r.log.slice(-300)}` : ""}`);
  const shots = r.shots.map((x) => x.bytes);
  if (shots.length !== frames.length + (o.face ? 1 : 0)) throw new Error(`${shots.length} pictures came back for ${frames.length}`);
  return shots;
}

async function webp(s: Studio, args: string[], out: string): Promise<void> {
  // Written beside its name and moved onto it, so a half-written picture is never served.
  const tmp = `${out}.part.webp`;
  const r = await s.run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", ...args, tmp], 120_000);
  if (r.code !== 0) { await rm(tmp, { force: true }); throw new Error(`ffmpeg: ${r.stderr.slice(-200)}`); }
  await rename(tmp, out);
}

/** The still pictures, then the loop, into `dir`. `only`: one of the two, or what it does on a call. `on`: said as each is there. */
export async function makePortrait(s: Studio, raw: unknown, dir: string, o: { only?: "still" | "move" | "call"; on?: (what: "still" | "move") => void } = {}): Promise<string> {
  const look = cleanLook(raw), key = portraitKey(look), loop = loopOf(look.move);
  const work = await mkdtemp(path.join(tmpdir(), "wall3d-"));
  try {
    await mkdir(dir, { recursive: true });
    if (o.only === "call") {
      const { poses, ticks } = callLoops();
      const shots = await shoot(s, look, poses, { ...CALL, samples: 8, timeoutMs: 120 * 60_000, view: "call" });
      for (const [w, t] of Object.entries(ticks).sort(([a]) => (a === "rest" ? 1 : -1))) {
        await Promise.all(t.map((i, n) => writeFile(path.join(work, `${w}-${String(n).padStart(3, "0")}.png`), shots[i]!)));
        await webp(s, ["-framerate", String(TICKS), "-i", path.join(work, `${w}-%03d.png`), "-vf", softEdge(5), "-c:v", "libwebp_anim", "-loop", "0", "-q:v", "72", "-compression_level", "6"], path.join(dir, `${key}-call-${w}.webp`));
      }
      return key;
    }
    if (o.only !== "move") {
      const [full, face] = await shoot(s, look, loop.poses.slice(0, 1), { ...FULL, samples: 16, face: true, timeoutMs: 20 * 60_000 });
      await writeFile(path.join(work, "full.png"), full!);
      await writeFile(path.join(work, "face.png"), face!);
      await webp(s, ["-i", path.join(work, "face.png"), "-vf", `scale=${FACE}:${FACE}:flags=lanczos`, "-c:v", "libwebp", "-q:v", "84", "-compression_level", "6"], path.join(dir, `${key}-face.webp`));
      await webp(s, ["-i", path.join(work, "full.png"), "-c:v", "libwebp", "-q:v", "82", "-compression_level", "6"], path.join(dir, `${key}.webp`));
      o.on?.("still");
    }
    if (o.only !== "still") {
      const shots = await shoot(s, look, loop.poses, { ...MOVE, samples: 8, timeoutMs: 60 * 60_000 });
      // One file for every tick: the encoder keeps a picture that did not change once, for as long as it was held.
      await Promise.all(loop.ticks.map((i, n) => writeFile(path.join(work, `t-${String(n).padStart(3, "0")}.png`), shots[i]!)));
      await webp(s, ["-framerate", String(TICKS), "-i", path.join(work, "t-%03d.png"), "-vf", softEdge(15), "-c:v", "libwebp_anim", "-loop", "0", "-q:v", "72", "-compression_level", "6"], path.join(dir, `${key}-loop.webp`));
      o.on?.("move");
    }
    return key;
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface PortraitOptions {
  shippedDir: string;
  madeDir: string;
  /** Null, or a studio that is not ready: only the shipped ones, and those made before. */
  studio: (() => Promise<Studio | null>) | null;
  publish?: (userIds: Iterable<string>, topic: string) => void;
  topic: string;
  log?: { warn: (o: object, m: string) => void; info: (o: object, m: string) => void };
}

/** What there is, read; and what is asked for, made one after the other for as long as this runs. */
export async function startPortraits(o: PortraitOptions): Promise<() => void> {
  await load(o.madeDir, madeUrl);
  await load(o.shippedDir, shippedUrl);
  const studio = o.studio ? await o.studio().catch(() => null) : null;
  if (!studio) return () => undefined;
  let stopped = false, busy = false;
  making = true;
  const next = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    try {
      while (!stopped && queue.size) {
        // The still pictures of everyone waiting before anyone's loop, and every loop before anyone's call.
        const all = [...queue.values()];
        const lacks = (x: Wanted): "still" | "move" | "call" | null => { const h = have.get(x.key); return !h?.still ? "still" : x.move && !h.move ? "move" : x.call && !h.call ? "call" : null; };
        const w = all.find((x) => lacks(x) === "still") ?? all.find((x) => lacks(x) === "move") ?? all[0]!;
        const only = lacks(w);
        if (!only) { queue.delete(w.key); continue; }
        try {
          await makePortrait(studio, w.look, o.madeDir, { only });
          have.set(w.key, { ...have.get(w.key), [only]: madeUrl });
          if (!lacks(w)) queue.delete(w.key);
          // Its pictures for a call are for the next one: nothing on a screen now changes.
          if (only !== "call") o.publish?.(w.viewers, o.topic);
        } catch (err) {
          failed.add(w.key);
          queue.delete(w.key);
          o.log?.warn({ err: (err as Error)?.message?.slice(0, 300) }, "wall3d: a bot's picture could not be made");
        }
      }
    } finally { busy = false; }
  };
  wake = () => { void next(); };
  return () => { stopped = true; making = false; wake = null; };
}

/** The bot and what makes it alive, from the shared folder: read as one, in this order. */
export const readScript = async (sharedDir: string): Promise<string> =>
  (await Promise.all(["bot.py", "alive.py"].map((f) => readFile(path.join(sharedDir, "bots", "wall3d", f), "utf8")))).join("\n");
