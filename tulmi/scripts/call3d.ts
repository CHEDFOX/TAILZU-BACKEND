/**
 * XOBE ON THE CALL, PHOTOGRAPHED (docs/wall3d.md "Xobe on the call"): what tulmi/faces/call holds. Run by hand after xobe.py, alive.py, his
 * poses below or his colours (src/experience/bots/callXobe.ts, where CALL_V goes up first) change:
 *
 *   BLENDER=/path/to/blender npx tsx scripts/call3d.ts [colour …]        every colour when none is named
 *
 * What is written below are the poses he passes through. Between them he moves as something with weight does (move, below), breathes, and his eyes
 * are never quite still, so every picture of a loop is another one: about 180 a colour, which is some hours for all of them.
 *
 * Each colour is one run of Blender for every picture, then a loop per thing he does, on nothing: what is behind him is a picture of its own
 * (scripts/backdrops.ts), and any of the one goes with any of the other. What is there already is left alone.
 * THREADS: the cores it may use. SMALL=1: a quick look, less than half the size, into the folder OUT. EVERY=8: only every eighth picture, held.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { softEdge } from "../src/wall/portrait.js";
import { CALL_COLOURS, CALL_COLOUR_NAMES, CALL_LOOPS, callPictureName, type CallColourName, type CallLoop } from "../src/experience/bots/callXobe.js";

type Hand = [number, number, number, number?];
interface Pose {
  /** smile (-1 to 1), how open, how wide. */ mouth?: [number, number, number];
  blink?: number; happy?: number; look?: [number, number]; brow?: [number, number]; nod?: number; turn?: number; tilt?: number;
  hop?: number; lean?: number; perk?: number; breath?: number; lag?: number; l?: Hand; r?: Hand;
}
/** His hands at rest, one on the other. */
const LAP = { l: [-.50, -1.72, .5, 1.62] as Hand, r: [.50, -1.80, -.5, 1.66] as Hand };
const REST: Pose = {};
const lerp = (a: number, b: number, k: number): number => Math.round((a + (b - a) * k) * 1000) / 1000;

// ------------------------------------------------------------------ each thing he does: its poses, and the ticks (12 a second) that show them
type Strip = Array<[Pose, number]>;
const HI: Pose = { mouth: [.9, .55, .8], brow: [.7, 0], perk: .6, tilt: -.25 };
const hello: Strip = [
  [REST, 3], [{ ...HI, mouth: [.8, .2, .7], r: [1.36, -.35, -.1] }, 1], [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, r: [1.32, .42, .25], hop: .2 }, 2],
  [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, r: [1.32, .42, .25], hop: .2 }, 2], [{ ...HI, r: [1.42, .32, -.45], hop: .5 }, 2], [{ ...HI, happy: 1, r: [1.32, .42, .25], hop: .2 }, 5],
  [{ ...HI, mouth: [.8, .2, .7], r: [1.36, -.35, -.1] }, 1], [REST, 6], [{ blink: 1 }, 1], [REST, 7],
];
const EAR = (k: number, more: Pose = {}): Pose => ({ tilt: lerp(0, .75, k), turn: lerp(0, .25, k), brow: [lerp(0, .7, k), 0], perk: lerp(0, 1, k), look: [0, lerp(0, .3, k)], ...more });
const listen: Strip = [
  [REST, 3], [EAR(.35), 1], [EAR(.75), 1], [EAR(1), 10], [EAR(1, { blink: 1 }), 1], [EAR(1), 8], [EAR(1, { nod: .45 }), 1], [EAR(1, { nod: .8, mouth: [.9, 0, .7] }), 2], [EAR(1, { nod: .45 }), 1], [EAR(1), 2],
  [EAR(1, { nod: .45 }), 1], [EAR(1, { nod: .8, mouth: [.9, 0, .7] }), 2], [EAR(1, { nod: .45 }), 1], [EAR(1), 7], [EAR(.75), 1], [EAR(.35), 1], [REST, 5], [{ blink: 1 }, 1], [REST, 2],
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

// ------------------------------------------------------------------ from poses to movement
/** Pictures a second in a loop. The strips above are written in twelfths. */
const FPS = 10;
/** Every number of a pose that moves, and how quickly it answers (turns a second), and how firmly it stops (1: with no swing). */
const WAYS: Array<{ of: (p: Pose) => number[]; quick: number; firm: number }> = [
  { of: (p) => p.mouth ?? [.7, 0, .6], quick: 5, firm: 1 },
  { of: (p) => p.look ?? [0, 0], quick: 6, firm: 1 },
  { of: (p) => [p.happy ?? 0], quick: 5, firm: 1 },
  { of: (p) => p.brow ?? [0, 0], quick: 3, firm: .9 },
  { of: (p) => [p.nod ?? 0, p.turn ?? 0, p.tilt ?? 0, p.lean ?? 0], quick: 2.1, firm: .72 },
  { of: (p) => [p.hop ?? 0, p.perk ?? 0], quick: 2.8, firm: .62 },
  { of: (p) => { const h = p.l ?? LAP.l; return [h[0], h[1], h[2], h[3] ?? 1.25]; }, quick: 2.2, firm: .70 },
  { of: (p) => { const h = p.r ?? LAP.r; return [h[0], h[1], h[2], h[3] ?? 1.25]; }, quick: 2.2, firm: .70 },
];
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
/** A strip as pictures: each number is drawn to its pose as by a spring, round and round until the end runs into the beginning. */
function move(strip: Strip, seed: number): Pose[] {
  const long = strip.reduce((a, [, n]) => a + n, 0) / 12, n = Math.round(long * FPS), SUB = 24, dt = 1 / FPS / SUB;
  const key = (t: number): Pose => { let k = ((t % long) + long) % long * 12; for (const [p, d] of strip) { if (k < d) return p; k -= d; } return strip[0]![0]; };
  // Small glances: a living eye moves a little a few times a second, and holds.
  let s = seed * 7919 + 17;
  const chance = (): number => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const glances = Array.from({ length: Math.max(1, Math.round(long / .7)) }, () => [(chance() - .5) * .26, (chance() - .5) * .16] as const);
  const at = WAYS.map((w) => w.of(key(0)).map((x) => ({ x, v: 0 })));
  const out: Pose[] = [];
  for (let i = -2 * n; i < n; i += 1) {
    if (i >= 0) {
      const [mouth, look, [happy], brow, [nod, turn, tilt, lean], [hop, perk], l, r] = at.map((w) => w.map((c) => r3(c.x))) as number[][] as [number[], number[], [number], number[], number[], number[], number[], number[]];
      const swing = at[4]!, breaths = Math.round(long / 3);
      // A blink: shut quickly, opened a little slower, each on the picture nearest to where it is written.
      let blink = 0, k = 0;
      for (const [p, d] of strip) {
        if ((p.blink ?? 0) >= 1) { const c = Math.round(k / 12 * FPS), off = ((i - c) % n + n) % n; blink = Math.max(blink, off < Math.max(1, Math.round((d - 1) / 12 * FPS)) ? 1 : off === n - 1 || off === Math.max(1, Math.round((d - 1) / 12 * FPS)) ? .5 : 0); }
        k += d;
      }
      out.push({ mouth: mouth as [number, number, number], look: look as [number, number], happy: Math.min(1, Math.max(0, happy!)), brow: brow as [number, number], nod, turn, tilt, lean, hop, perk, l: l as Hand, r: r as Hand, ...(blink ? { blink } : {}),
        breath: breaths ? r3(.5 - .5 * Math.cos(2 * Math.PI * breaths * i / n)) : 0, lag: r3(Math.max(-1.4, Math.min(1.4, -(swing[2]!.v + .6 * swing[1]!.v + .8 * swing[3]!.v) * .16))) });
    }
    for (let j = 0; j < SUB; j += 1) {
      const t = (i + j / SUB) / FPS, p = key(t), g = glances[Math.floor(((t % long) + long) % long / long * glances.length)]!;
      WAYS.forEach((w, a) => w.of(p).forEach((to, b) => {
        const c = at[a]![b]!, o = 2 * Math.PI * w.quick, aim = a === 1 ? to + g[b]! : to;
        c.v += (o * o * (aim - c.x) - 2 * w.firm * o * c.v) * dt;
        c.x += c.v * dt;
      }));
    }
  }
  return out;
}

// ------------------------------------------------------------------ made
const here = path.dirname(fileURLToPath(import.meta.url));
const small = !!process.env.SMALL, every = Number(process.env.EVERY) || 1;
const dir = process.env.OUT || path.join(here, "..", "faces", "call"), scene = path.join(here, "..", "..", "shared", "bots", "wall3d");
const bin = process.env.BLENDER || "blender", threads = Number(process.env.THREADS) || 4;
const size = small ? { width: 240, height: 480, samples: 6 } : { width: 512, height: 1024, samples: 8 };

const poses: Pose[] = [{ ...LAP, breath: .3 }];
const ticks = {} as Record<CallLoop, number[]>;
CALL_LOOPS.forEach((l, i) => { const m = move(STRIPS[l], i + 1); ticks[l] = m.map((_, k) => poses.length + k); poses.push(...m); });
console.log(`${poses.length} pictures; seconds: ${CALL_LOOPS.map((l) => `${l} ${(ticks[l].length / FPS).toFixed(1)}`).join(", ")}`);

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
  const shot = (i: number): string => path.join(work, `x-${String(i - i % every).padStart(3, "0")}.png`);
  const frames = poses.map((p, i) => ({ id: String(i).padStart(3, "0"), ...p })).filter((_, i) => i % every === 0 && !existsSync(shot(i)));
  if (frames.length) {
    await writeFile(path.join(work, "job.json"), JSON.stringify({ here: scene, out: work, threads, nice: 10, ...size, colours: CALL_COLOURS[name], frames }));
    await blender(["--background", "--factory-startup", "--disable-autoexec", "--python", path.join(scene, "xobe.py"), "--", path.join(work, "job.json")]);
  }
  // Made up to the whole tall frame, so he and what is behind him are cut the same by any phone's screen.
  const whole = `pad=${size.width}:${size.height}:0:oh-ih:color=black@0`;
  await ff(["-i", shot(0), "-vf", `${whole},${softEdge(15)}`, "-c:v", "libwebp", "-q:v", "78", "-compression_level", "6"], path.join(dir, callPictureName(name, "rest")));
  for (const l of CALL_LOOPS) {
    await Promise.all(ticks[l].map((i, n) => copyFile(shot(i), path.join(work, `${l}-${String(n).padStart(3, "0")}.png`))));
    await ff(["-framerate", String(FPS), "-i", path.join(work, `${l}-%03d.png`), "-vf", `${whole},${softEdge(5)}`, "-c:v", "libwebp_anim", "-loop", "0", "-q:v", "55", "-compression_level", "6"], path.join(dir, callPictureName(name, l)));
  }
  if (!process.env.WORK) await rm(work, { recursive: true, force: true });
  console.log(`${name}: ${Math.round((Date.now() - t) / 1000)}s`);
}
