/**
 * XOBE WHILE YOU WAIT, PHOTOGRAPHED (docs/wall3d.md "Xobe while you wait"): what tulmi/faces/wait holds. Run by hand after waiting.py, xobe.py,
 * alive.py, the poses below or his colours (src/experience/bots/callXobe.ts) change; WAIT_V (src/experience/bots/waitXobe.ts) goes up first:
 *
 *   BLENDER=/path/to/blender npx tsx scripts/wait3d.ts [colour …]        every colour when none is named
 *
 * One run of Blender a colour, then a loop for each thing he does. What is there already is left alone.
 * THREADS: the cores it may use. WORK: a folder its pictures are kept in, so a run that was stopped goes on. OUT: another place to put the loops.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { softEdge } from "../src/wall/portrait.js";
import { CALL_COLOURS, CALL_COLOUR_NAMES, type CallColourName } from "../src/experience/bots/callXobe.js";
import { WAIT_PICTURES, waitPictureName, type WaitPicture } from "../src/experience/bots/waitXobe.js";
import { FPS, move, type Hand, type Pose, type Strip } from "./springs.js";

interface Held extends Pose { hold?: "book" | "glass" | "pad" | "sign"; flip?: number; tongue?: number }
const both = (x: number, y: number, z: number): { l: Hand; r: Hand } => ({ l: [-x, y, .25, z], r: [x, y, -.25, z] });

// The message is to our right of him and level with him: he turns to it, has it, and is pleased.
const AT_IT: Pose = { look: [1, .15], turn: .5, brow: [.7, 0], mouth: [.4, 0, .4], perk: .6, ...both(1.02, -.5, 1.5) };
const got: Strip = [
  [AT_IT, 5], [{ ...AT_IT, mouth: [.3, .9, .45], turn: .6, tilt: -.2, r: [1.62, .15, -.5, 1.3] }, 5], [{ ...AT_IT, mouth: [.2, 0, .15], nod: .3 }, 4],
  [{ mouth: [1, .5, .8], happy: 1, hop: .5, perk: .8, ...both(1.02, -.5, 1.5) }, 6], [{ ...AT_IT, mouth: [.8, 0, .7] }, 9], [{ ...AT_IT, blink: 1 }, 1],
];
/** His hands on the edge of the box: under his chin, and everything below them is behind it. */
const PAWS = both(.92, -.22, 1.6);
const UP = (turn: number, more: Pose = {}): Pose => ({ look: [turn * 2, .95], turn, tilt: -turn * .9, brow: [.8, .1], mouth: [.15, 0, .28], ...PAWS, ...more });
const TAP = (up: number, turn: number): Pose => UP(turn, { r: [.92, -.22 + up, -.25 - up, 1.6] });
const peek: Strip = [
  [UP(.4), 9], [UP(.4, { blink: 1 }), 1], [UP(.1), 3], [TAP(.24, -.35), 2], [TAP(0, -.35), 2], [TAP(.24, -.35), 2], [TAP(0, -.35), 7],
  [UP(0, { look: [0, 0], blink: 1 }), 1], [UP(0, { look: [0, 0], mouth: [.8, 0, .6], tilt: -.4, perk: .5 }), 9], [UP(.3), 5],
];
const BOOK = (x: number, more: Pose = {}): Pose => ({ look: [x, -1], nod: .5, mouth: [.3, 0, .4], ...both(.80, -.62, 1.75), ...more });
const read: Strip = [[BOOK(-.7), 4], [BOOK(0), 4], [BOOK(.7), 5], [BOOK(-.7, { nod: .4 }), 6], [BOOK(.1), 4], [BOOK(.7, { mouth: [.2, .35, .2], brow: [1, 0] }), 5]];
const LENS = (turn: number, more: Pose = {}): Pose => ({ look: [turn * 1.6, .1], turn, brow: [.9, 0], mouth: [.2, .25, .2], l: [-.5, -1.95, .5, 1.62], r: [1.40 + turn * .12, .40, -.4, 2], ...more });
const search: Strip = [[LENS(.35), 7], [LENS(0, { hop: .15 }), 4], [LENS(-.35), 8], [LENS(0, { hop: .15, mouth: [.4, .1, .4] }), 5]];
const PEN = (i: number): Pose => ({ look: [(i % 6) * .14 - .3, -1], nod: .6, tilt: .3, mouth: [.1, .12, .12], l: [-.62, -.85, .3, 1.7], r: [.50 + (i % 6) * .06, i % 2 ? -.44 : -.56, -.4, 2.15] });
const write: Strip = Array.from({ length: 24 }, (_, i) => [PEN(i), 1] as [Pose, number]);
const SAY = (o: number, w: number, turn = 0): Pose => ({ mouth: [.6, o, w], look: [turn, .3], turn: turn * .5, nod: -.1 + o * .2 });
const say: Strip = [[SAY(.6, .6), 2], [SAY(.25, .9), 2], [SAY(.7, .3, .4), 2], [SAY(.1, .5, .4), 2], [SAY(.8, .8, .4), 3], [SAY(.2, .4), 2], [SAY(.6, .2, -.4), 2], [SAY(.4, .8, -.4), 2], [SAY(0, .7, -.4), 4], [{ ...SAY(0, .7), blink: 1 }, 1], [SAY(.3, .6), 2]];
/** Only the hand, and the sign in it: it sways, and now and then is shaken so it is seen. */
const SIGN = (sway: number, up = 0): Pose => ({ r: [.02 + sway * .3, -.62 + up, sway, 1.7] });
const stop: Strip = [[SIGN(.12), 6], [SIGN(-.12), 7], [SIGN(.10), 7], [SIGN(-.22, .12), 2], [SIGN(.22, .12), 2], [SIGN(-.18, .08), 2], [SIGN(.16), 2], [SIGN(0), 4]];
const STRIPS: Record<WaitPicture, Strip> = { got, peek, read, search, write, say, stop };
/** Two of them have the tongue for it; the others put a hand out. */
const LICKS = new Set<string>(["frog", "chameleon"]);
const HOLDS: Partial<Record<WaitPicture, Held["hold"]>> = { read: "book", search: "glass", write: "pad", stop: "sign" };

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.OUT || path.join(here, "..", "faces", "wait"), scene = path.join(here, "..", "..", "shared", "bots", "wall3d");
const bin = process.env.BLENDER || "blender", threads = Number(process.env.THREADS) || 4;
const SIZE = { width: 352, height: 704, samples: 6, soft: true };
/** The sign and the hand are all there is in their picture, so it is taken closer. */
const CLOSE = "crop=234:316:66:112";
/** As it is shown (askWait.ts WAIT_TALL, 42 points), at the four pixels a point of the sharpest phones; taken nearly three times larger, so its edge is smooth. */
const SHOWN = "scale=124:167:flags=lanczos";

const blender = (args: string[]): Promise<void> => new Promise((ok, no) => {
  const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
  let tail = "";
  const hear = (b: Buffer): void => { tail = (tail + b).slice(-4000); };
  p.stdout.on("data", hear); p.stderr.on("data", hear);
  p.on("error", no);
  p.on("close", (c) => (c === 0 && !/Traceback/.test(tail) ? ok() : no(new Error(tail))));
});

await mkdir(dir, { recursive: true });
const names = (process.argv.slice(2).length ? process.argv.slice(2) : CALL_COLOUR_NAMES) as CallColourName[];
for (const name of names) {
  if (WAIT_PICTURES.every((w) => existsSync(path.join(dir, waitPictureName(name, w))))) continue;
  const t = Date.now(), licks = LICKS.has(CALL_COLOURS[name].kind);
  const loops = WAIT_PICTURES.map((w, i) => [w, move(STRIPS[w], i + 11).map((p, k, all): Held & { id: string } => ({
    ...p, id: `${w}-${String(k).padStart(3, "0")}`,
    ...(HOLDS[w] ? { hold: HOLDS[w] } : {}),
    // The page turns as his eyes go back to the start of a line.
    ...(w === "read" ? { flip: Math.min(1, Math.max(0, (k / all.length - .46) / .24)) } : {}),
    ...(w === "got" && licks ? { tongue: [0, 0, 0, 0, .15, .7, 1, 1, .8, .35][k] ?? 0, r: [1.02, -.5, -.25, 1.5] as Hand } : {}),
  }))] as const);
  const work = process.env.WORK ? path.join(process.env.WORK, name) : await mkdtemp(path.join(tmpdir(), "wait3d-"));
  await mkdir(work, { recursive: true });
  const frames = loops.flatMap(([, f]) => f).filter((f) => !existsSync(path.join(work, `x-${f.id}.png`))).filter((_, i) => !process.env.EVERY || i % Number(process.env.EVERY) === 0);
  if (frames.length) {
    await writeFile(path.join(work, "job.json"), JSON.stringify({ here: scene, out: work, threads, nice: 10, eyes: 2, ...SIZE, colours: CALL_COLOURS[name], frames }));
    await blender(["--background", "--factory-startup", "--disable-autoexec", "--python", path.join(scene, "waiting.py"), "--", path.join(work, "job.json")]);
  }
  if (process.env.EVERY) continue;
  for (const [w] of loops) {
    const to = path.join(dir, waitPictureName(name, w));
    const r = await run("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-framerate", String(FPS), "-i", path.join(work, `x-${w}-%03d.png`), "-vf", `${w === "stop" ? `${CLOSE},` : ""}${SHOWN},${softEdge(15)}`,
      "-c:v", "libwebp_anim", "-loop", "0", "-q:v", "86", "-compression_level", "6", `${to}.part.webp`], 120_000);
    if (r.code !== 0) throw new Error(r.stderr);
    await rename(`${to}.part.webp`, to);
  }
  if (!process.env.WORK) await rm(work, { recursive: true, force: true });
  console.log(`${name}: ${loops.reduce((a, [, f]) => a + f.length, 0)} pictures, ${Math.round((Date.now() - t) / 1000)}s`);
}
