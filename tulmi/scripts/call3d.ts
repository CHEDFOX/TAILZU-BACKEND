/**
 * XOBE ON THE CALL, PHOTOGRAPHED (docs/wall3d.md "Xobe on the call"): what tulmi/faces/call holds. Run by hand after xobe.py, set.py, his
 * poses below or his colours (src/experience/bots/callXobe.ts, where CALL_V goes up first) change:
 *
 *   BLENDER=/path/to/blender npx tsx scripts/call3d.ts [colour …]        every colour when none is named
 *
 * Each colour is one run of Blender for every pose, then a loop per thing he does, on nothing: what is behind him is a picture of its own
 * (scripts/backdrops.ts), and any of the one goes with any of the other. What is there already is left alone.
 * THREADS: the cores it may use. SMALL=1: a quick look, a third of the size, into the folder OUT.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { CALL_COLOURS, CALL_COLOUR_NAMES, CALL_LOOPS, callPictureName, type CallColourName, type CallLoop } from "../src/experience/bots/callXobe.js";

type Hand = [number, number, number, number?];
interface Pose {
  /** smile (-1 to 1), how open, how wide. */ mouth?: [number, number, number];
  blink?: number; happy?: number; look?: [number, number]; brow?: [number, number]; nod?: number; turn?: number; tilt?: number;
  hop?: number; lean?: number; perk?: number; l?: Hand; r?: Hand;
}
const REST: Pose = {};
const lerp = (a: number, b: number, k: number): number => Math.round((a + (b - a) * k) * 1000) / 1000;

// ------------------------------------------------------------------ each thing he does: its poses, and the ticks (12 a second) that show them
type Strip = Array<[Pose, number]>;
const HI: Pose = { mouth: [.9, .55, .8], brow: [.7, 0], perk: .6, tilt: -.25 };
const hello: Strip = [
  [REST, 3], [{ ...HI, mouth: [.8, .2, .7], r: [1.36, -.35, -.1] }, 1], [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, r: [1.32, .42, .25], hop: .2 }, 2],
  [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, r: [1.32, .42, .25], hop: .2 }, 2], [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, happy: 1, r: [1.32, .42, .25], hop: .2 }, 5],
  [{ ...HI, mouth: [.8, .2, .7], r: [1.36, -.35, -.1] }, 1], [REST, 10], [{ blink: 1 }, 1], [REST, 12],
];
const EAR = (k: number, more: Pose = {}): Pose => ({ tilt: lerp(0, .75, k), turn: lerp(0, .25, k), brow: [lerp(0, .7, k), 0], perk: lerp(0, 1, k), look: [0, lerp(0, .3, k)], ...more });
const listen: Strip = [
  [REST, 3], [EAR(.35), 1], [EAR(.75), 1], [EAR(1), 14], [EAR(1, { blink: 1 }), 1], [EAR(1), 8], [EAR(1, { nod: .45 }), 1], [EAR(1, { nod: .8, mouth: [.9, 0, .7] }), 2], [EAR(1, { nod: .45 }), 1], [EAR(1), 2],
  [EAR(1, { nod: .45 }), 1], [EAR(1, { nod: .8, mouth: [.9, 0, .7] }), 2], [EAR(1, { nod: .45 }), 1], [EAR(1), 10], [EAR(.75), 1], [EAR(.35), 1], [REST, 9], [{ blink: 1 }, 1], [REST, 8],
];
const CHIN: Hand = [.52, .02, .5, 1.55];
const PON = (turn: number, more: Pose = {}): Pose => ({ mouth: [.1, 0, .25], look: [turn * 1.4, 1], turn, tilt: -turn * .8, nod: -.25, brow: [.9, .2], r: CHIN, ...more });
const think: Strip = [
  [PON(.45), 9], [PON(.45, { r: [.52, -.04, .5, 1.55] }), 2], [PON(.45), 2], [PON(.45, { r: [.52, -.04, .5, 1.55] }), 2], [PON(.45), 6], [PON(.45, { blink: 1 }), 1],
  [PON(.1), 1], [PON(-.3), 9], [PON(-.3, { mouth: [-.2, 0, .1] }), 7], [PON(-.3, { blink: 1 }), 1], [PON(.1), 1],
];
/** Talking: shapes a mouth passes through, on a head that goes where the words do and hands that go with it. */
const M = { shut: [.5, 0, .55], a: [.45, .75, .6], e: [.7, .38, 1], o: [.1, .55, .12], u: [0, .22, .05], m: [.35, .12, .5], big: [.7, 1, .8] } as Record<string, [number, number, number]>;
const OPEN = { l: [-1.36, -.55, .25] as Hand, r: [1.36, -.55, -.25] as Hand };
const POINT = { l: [-1.36, -.62, .25] as Hand, r: [1.36, .02, -.35] as Hand };
const LEFTY = { l: [-1.36, -.02, .35] as Hand, r: [1.36, -.62, -.25] as Hand };
const SAY = (m: string, turn: number, nod: number, h: object, more: Pose = {}): Pose => ({ mouth: M[m]!, turn, nod, tilt: turn * .5, brow: [nod < 0 ? .7 : .2, 0], ...h, ...more });
const talk: Strip = [
  [SAY("m", 0, 0, OPEN), 1], [SAY("a", .1, .1, OPEN), 2], [SAY("e", .1, .1, OPEN), 1], [SAY("m", .1, .1, OPEN), 1], [SAY("o", .1, .1, OPEN), 2], [SAY("shut", .1, .1, OPEN), 1],
  [SAY("a", .3, -.2, POINT), 2], [SAY("e", .3, -.2, POINT), 2], [SAY("u", .3, -.2, POINT), 1], [SAY("big", .3, -.2, POINT), 2], [SAY("m", .3, -.2, POINT), 1], [SAY("e", .3, -.2, POINT), 1], [SAY("shut", .3, -.2, POINT, { blink: 1 }), 1],
  [SAY("o", 0, .25, OPEN), 2], [SAY("a", 0, .25, OPEN), 2], [SAY("m", 0, .25, OPEN), 1], [SAY("e", 0, .25, OPEN), 2], [SAY("shut", 0, .25, OPEN), 2],
  [SAY("a", -.3, -.1, LEFTY), 2], [SAY("u", -.3, -.1, LEFTY), 1], [SAY("e", -.3, -.1, LEFTY), 2], [SAY("m", -.3, -.1, LEFTY), 1], [SAY("big", -.3, -.1, LEFTY), 2], [SAY("o", -.3, -.1, LEFTY), 1], [SAY("e", -.3, -.1, LEFTY), 1], [SAY("shut", -.3, -.1, LEFTY, { blink: 1 }), 1],
];
const HA = (hop: number, open: number, lean = 0): Pose => ({ happy: 1, mouth: [1, open, 1], hop, lean, tilt: lean * .6, nod: -.3 * hop, brow: [.9, 0], perk: hop, l: [-1.35, -.45 + hop * .35, .3], r: [1.35, -.45 + hop * .35, -.3] });
const laugh: Strip = [[HA(0, .6), 1], [HA(.9, 1, .5), 2], [HA(.3, .7, .5), 1], [HA(.9, 1, -.5), 2], [HA(.3, .7, -.5), 1], [HA(.9, 1, .5), 2], [HA(.3, .7, .5), 1], [HA(0, .85), 2]];
const SAD = (m: [number, number, number], more: Pose = {}): Pose => ({ mouth: m, brow: [.3, 1.6], nod: .55, tilt: .5, look: [0, .5], perk: -.9, l: [-.42, -.42, .5, 1.5], r: [.42, -.42, -.5, 1.5], ...more });
const sorry: Strip = [
  [SAD([-.6, 0, .4]), 3], [SAD([-.4, .3, .4]), 2], [SAD([-.3, .5, .35]), 2], [SAD([-.6, 0, .4]), 1], [SAD([-.2, .3, .1]), 2], [SAD([-.4, .3, .4]), 2], [SAD([-.6, 0, .4], { blink: 1 }), 2],
  [SAD([-.3, .5, .35], { tilt: .1 }), 2], [SAD([-.4, .3, .4], { tilt: .1 }), 2], [SAD([-.6, 0, .4], { tilt: .1 }), 3],
];
const WOW = (m: [number, number, number], hop: number, more: Pose = {}): Pose => ({ mouth: m, brow: [1.7, 0], nod: -.35, hop, perk: 1.2, look: [0, .3], l: [-1.36, .05 + hop * .2, .1], r: [1.36, .05 + hop * .2, -.1], ...more });
const surprised: Strip = [
  [WOW([0, .9, .25], 1), 2], [WOW([0, .9, .25], .4), 4], [WOW([.3, .5, .5], .2), 2], [WOW([.2, .7, .2], .2), 2], [WOW([.4, .12, .5], .2), 1], [WOW([.3, .5, .5], .2), 2], [WOW([0, .9, .25], .4, { blink: 1 }), 1], [WOW([.2, .7, .2], .2), 3],
];
const STRIPS: Record<CallLoop, Strip> = { hello, listen, think, talk, laugh, sorry, surprised };

// ------------------------------------------------------------------ made
const here = path.dirname(fileURLToPath(import.meta.url));
const small = !!process.env.SMALL;
const dir = process.env.OUT || path.join(here, "..", "faces", "call"), scene = path.join(here, "..", "..", "shared", "bots", "wall3d");
const bin = process.env.BLENDER || "blender", threads = Number(process.env.THREADS) || 4;
const size = small ? { width: 240, height: 480, samples: 6 } : { width: 640, height: 1280, samples: 8 };

const poses: Pose[] = [], index = new Map<string, number>();
const at = (p: Pose): number => {
  const k = JSON.stringify(p);
  if (!index.has(k)) { index.set(k, poses.length); poses.push(p); }
  return index.get(k)!;
};
at(REST);
const ticks = Object.fromEntries(CALL_LOOPS.map((l) => [l, STRIPS[l].flatMap(([p, n]) => Array<number>(n).fill(at(p)))])) as Record<CallLoop, number[]>;
console.log(`${poses.length} poses; seconds: ${CALL_LOOPS.map((l) => `${l} ${(ticks[l].length / 12).toFixed(1)}`).join(", ")}`);

const blender = (args: string[]): Promise<void> => new Promise((ok, no) => {
  const p = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
  let tail = "";
  const hear = (b: Buffer): void => { tail = (tail + b).slice(-4000); };
  p.stdout.on("data", hear); p.stderr.on("data", hear);
  p.on("error", no);
  p.on("close", (c) => (c === 0 && !/Traceback/.test(tail) ? ok() : no(new Error(tail))));
});
const ff = async (args: string[], to: string): Promise<void> => {
  const r = await run("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", ...args, `${to}.part.webp`], 300_000);
  if (r.code !== 0) throw new Error(r.stderr);
  await rename(`${to}.part.webp`, to);
};

await mkdir(dir, { recursive: true });
const names = (process.argv.slice(2).length ? process.argv.slice(2) : CALL_COLOUR_NAMES) as CallColourName[];
for (const name of names) {
  const files = [...CALL_LOOPS, "rest" as const].map((w) => path.join(dir, callPictureName(name, w)));
  if (files.every((f) => existsSync(f))) continue;
  const t = Date.now();
  // Kept until the colour is finished, so a run that was stopped goes on from the frame it was at.
  const work = process.env.WORK ? path.join(process.env.WORK, name) : await mkdtemp(path.join(tmpdir(), "call3d-"));
  await mkdir(work, { recursive: true });
  const shot = (i: number): string => path.join(work, `x-${String(i).padStart(3, "0")}.png`);
  const frames = poses.map((p, i) => ({ id: String(i).padStart(3, "0"), ...p })).filter((_, i) => !existsSync(shot(i)));
  if (frames.length) {
    await writeFile(path.join(work, "job.json"), JSON.stringify({ here: scene, out: work, threads, nice: 10, ...size, colours: CALL_COLOURS[name], frames }));
    await blender(["--background", "--factory-startup", "--disable-autoexec", "--python", path.join(scene, "xobe.py"), "--", path.join(work, "job.json")]);
  }
  // Made up to the whole tall frame, so he and what is behind him are cut the same by any phone's screen.
  const whole = `pad=${size.width}:${size.height}:0:oh-ih:color=black@0,format=bgra`;
  await ff(["-i", shot(0), "-vf", whole, "-c:v", "libwebp", "-q:v", "82", "-compression_level", "6"], path.join(dir, callPictureName(name, "rest")));
  for (const l of CALL_LOOPS) {
    await Promise.all(ticks[l].map((i, n) => copyFile(shot(i), path.join(work, `${l}-${String(n).padStart(3, "0")}.png`))));
    await ff(["-framerate", "12", "-i", path.join(work, `${l}-%03d.png`), "-vf", whole, "-c:v", "libwebp_anim", "-loop", "0", "-q:v", "70", "-compression_level", "6"], path.join(dir, callPictureName(name, l)));
  }
  if (!process.env.WORK) await rm(work, { recursive: true, force: true });
  console.log(`${name}: ${Math.round((Date.now() - t) / 1000)}s`);
}
