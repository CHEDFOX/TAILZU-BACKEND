/**
 * ONE PLACE BLENDER CAN RUN: this machine. It is the Render port (ports.ts) over a process, and the simplest of the places
 * the loop can send a script — the same code serves a container on the VPS, since both are "there is a blender here".
 *
 *   blenderRunner(o)   → a Render the loop can use
 *
 * How it runs it: a folder of its own per render, the script written into it, and `blender --background --factory-startup
 * --python <script>`. Nothing goes through a shell, so nothing in a script can become an argument. The script is told where
 * to write and where the assets are through the environment, never through the scene (types.ts says why).
 *
 * Past its time it is killed, hard, and what it had written is still read: a render that got most of the way is worth more
 * than nothing. The log comes back cut to its last few thousand characters, which is where a Blender error always is.
 */
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Render, RenderJob, RenderOut, Shot } from "./ports.js";

/**
 * ONE AT A TIME, unless told otherwise. Two renders on the same machine do not go twice as fast: they share the same cores
 * and the same memory, and the pair takes longer than the two would have taken in turn — and on a box that is also serving
 * the app, they take the app down with them. So a render waits its turn.
 */
class Lanes {
  private free: number;
  private queue: Array<() => void> = [];
  constructor(n: number) { this.free = Math.max(1, n); }
  async take(): Promise<() => void> {
    if (this.free > 0) { this.free--; } else await new Promise<void>((go) => this.queue.push(go));
    let given = false;
    return () => {
      if (given) return;
      given = true;
      const next = this.queue.shift();
      if (next) next(); else this.free++;
    };
  }
  /** How many are waiting, for a caller that would rather say "in a minute" than queue. */
  get waiting(): number { return this.queue.length; }
}

/**
 * WHAT BLENDER IS TOLD, BUILT FROM NOTHING. It used to inherit the server's whole environment, which was tolerable while it only ever
 * read our own script. It parses files people bring now (library.ts), so it gets nothing of ours: no keys, no database address, no
 * token. Its home and temporary place are inside the render's own folder, which goes when the render does.
 */
export function runnerEnv(work: string, out: string, assets: Record<string, string>): Record<string, string> {
  return {
    PATH: "/usr/local/bin:/usr/bin:/bin",
    HOME: path.join(work, "home"),
    TMPDIR: path.join(work, "tmp"),
    LANG: "C.UTF-8",
    CINEMA_OUT: out,
    CINEMA_ASSETS: JSON.stringify(assets),
    // Blender's own start-up noise is not worth the log it fills.
    PYTHONUNBUFFERED: "1",
  };
}

/** The kinds of file a person's own thing may be written as: nothing else is ever put on the disk for Blender to open. */
export const FILE_EXTS = ["glb", "gltf", "obj", "stl", "ply", "fbx", "png", "jpg", "jpeg", "webp"] as const;

/** A name for a file on disk: letters, digits, dot, dash; never a path, never a leading dot. */
const safeFile = (s: string): string => s.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file";

/** The binary as a full path where the path says where, so that the bare environment above needs no PATH of ours to find it. */
function binaryPath(bin: string): string {
  if (bin.includes("/")) return bin;
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir) continue;
    const p = path.join(dir, bin);
    try { accessSync(p, constants.X_OK); return p; } catch { /* not here */ }
  }
  return bin;
}

export interface BlenderOpts {
  /** The binary. The default is whatever `blender` is on the path. */
  bin?: string;
  /** Where the per-render folders go. The default is the system's temporary place. */
  workDir?: string;
  /** Keep the folder after it runs (for working out why something looks wrong). */
  keepWork?: boolean;
  /** How many renders may run at once on this machine. One, unless the box is big and does nothing else. */
  lanes?: number;
  /** Told what the operator should know: a work folder that cannot be used. */
  log?: (line: string) => void;
}

/** The end of the log, which is where the reason is. */
const tail = (s: string, n = 4_000): string => (s.length > n ? `…${s.slice(-n)}` : s);

/** What the script stopped on, in Python's own last line ("KeyError: 'x'"), for the round that puts it right. No path on this machine is in it. */
export function pythonError(log: string): string {
  const lines = log.split("\n").map((l) => l.trim()).filter((l) => /^[A-Za-z_.]*(?:Error|Exception)\b/.test(l));
  return (lines[lines.length - 1] ?? "").replace(/(?:\/[\w.@-]+){2,}\/?/g, "a file").slice(0, 200);
}

/** What a render wrote, as the loop wants it: a picture, or the one clip. Only .png and video are pictures: scene.glb and scene.blend sit beside them and are never mistaken for one. */
async function gather(out: string): Promise<Shot[]> {
  let names: string[] = [];
  try { names = await readdir(out); } catch { return []; }
  const shots: Shot[] = [];
  const clip = names.find((f) => f.endsWith(".mp4") || f.endsWith(".mkv") || f.endsWith(".mov"));
  if (clip) {
    shots.push({ frame: 1, bytes: await readFile(path.join(out, clip)), mime: "video/mp4" });
    return shots;
  }
  const pics = names.filter((f) => f.endsWith(".png")).sort();
  for (const [i, f] of pics.entries()) {
    shots.push({ frame: i + 1, bytes: await readFile(path.join(out, f)), mime: "image/png" });
  }
  return shots;
}

/** The places already said to be closed to us: said once, not on every render. */
const closed = new Set<string>();

/**
 * A folder of one render's own, under the place it is told (CINEMA_WORK). That is a path on the machine this runs on, and in a container a
 * place on the host is not there and may not be made: then the system's temporary place does, because a render in the wrong place is
 * worth more than none.
 */
async function workFolder(told: string | undefined, log?: (line: string) => void): Promise<string> {
  const here = async (base: string): Promise<string> => { await mkdir(base, { recursive: true }); return mkdtemp(path.join(base, "cinema-")); };
  if (!told || told === tmpdir()) return here(tmpdir());
  try { return await here(told); } catch (err) {
    if (!closed.has(told)) { closed.add(told); log?.(`[cinema/scene] CINEMA_WORK (${told}) cannot be used (${(err as { code?: string }).code ?? "error"}): rendering in ${tmpdir()} instead`); }
    return here(tmpdir());
  }
}

export function blenderRunner(o: BlenderOpts = {}): Render & { waiting: () => number } {
  const bin = o.bin && o.bin.trim() ? o.bin.trim() : "blender";
  const lanes = new Lanes(o.lanes ?? 1);
  const run = async (job: RenderJob): Promise<RenderOut> => {
    const began = Date.now();
    const done = await lanes.take();
    let work = "";
    let log = "";
    // Everything from here is inside the try: a render that cannot even have a folder must still give its lane back, or every render
    // after it waits for ever.
    try {
      work = await workFolder(o.workDir, o.log);
      const out = path.join(work, "out");
      const scriptPath = path.join(work, "scene.py");
      await mkdir(out, { recursive: true });
      await writeFile(scriptPath, job.script, "utf8");
      await mkdir(path.join(work, "home"), { recursive: true });
      await mkdir(path.join(work, "tmp"), { recursive: true });

      // The person's own files, written into this render's folder under names of our making and kinds from a short list, then
      // named for the script like any asset. Our own assets (a sky) win a clash, so a file called "sky-studio" is not the sky.
      const given: Record<string, string> = {};
      const inDir = path.join(work, "in");
      let k = 0;
      for (const [name, f] of Object.entries(job.files ?? {})) {
        const ext = String(f.ext ?? "").toLowerCase().replace(/^\./, "");
        if (!(FILE_EXTS as readonly string[]).includes(ext)) continue;
        await mkdir(inDir, { recursive: true });
        const file = path.join(inDir, `${String(++k).padStart(2, "0")}-${safeFile(name)}.${ext}`);
        await writeFile(file, f.bytes);
        given[name] = file;
      }
      const assets = { ...given, ...(job.assets ?? {}) };

      let late = false, killed: string | null = null;
      const code = await new Promise<number | null>((resolve) => {
        // --disable-autoexec: a file that carries a script (a driver, a handler) is never run by opening it.
        const child = spawn(binaryPath(bin), ["--background", "--factory-startup", "--disable-autoexec", "--python", scriptPath, "--python-exit-code", "9"], {
          env: runnerEnv(work, out, assets),
          cwd: work,
          stdio: ["ignore", "pipe", "pipe"],
        });
        const add = (b: Buffer): void => { log = tail(log + b.toString("utf8"), 8_000); };
        child.stdout.on("data", add);
        child.stderr.on("data", add);
        const killer = setTimeout(() => { late = true; try { child.kill("SIGKILL"); } catch { /* it had already gone */ } }, Math.max(5_000, job.timeoutMs));
        child.on("error", (e) => { log = tail(`${log}\n${String(e)}`); clearTimeout(killer); resolve(null); });
        child.on("close", (c, signal) => { clearTimeout(killer); killed = signal; resolve(c); });
      });

      const shots = await gather(out);
      const blend = job.wantBlend ? await readFile(path.join(out, "scene.blend")).catch(() => undefined) : undefined;
      const glb = job.wantGlb ? await readFile(path.join(out, "scene.glb")).catch(() => undefined) : undefined;
      const exr = job.wantPasses ? await readFile(path.join(out, "passes.exr")).catch(() => undefined) : undefined;
      const ms = Date.now() - began;
      if (!shots.length) {
        const said = pythonError(log);
        const why = late ? `it ran past its ${Math.round(job.timeoutMs / 1000)} seconds`
          : killed ? `the machine stopped it (${killed}), most likely for memory`
          : code === null ? `${bin} could not be started`
          : code === 0 ? "it finished but wrote no picture" : `it stopped with code ${code}${said ? `: ${said}` : ""}`;
        return { ok: false, error: why, ms, log: tail(log) };
      }
      return { ok: true, shots, ...(blend ? { blend } : {}), ...(glb ? { glb } : {}), ...(exr ? { exr } : {}), ms, log: tail(log) };
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err), ms: Date.now() - began, log: tail(log) };
    } finally {
      done();
      if (work && !o.keepWork) await rm(work, { recursive: true, force: true }).catch(() => {});
    }
  };
  return Object.assign(run, { waiting: () => lanes.waiting });
}

/**
 * THE RENDERER THIS MACHINE IS, as the switches describe it (config.ts CINEMA_BLENDER, CINEMA_WORK) — the backend on its
 * own, with no app anywhere. `ready()` says whether there is a Blender here at all and which one, so a machine that has
 * none can say so instead of failing a job.
 */
export function renderHere(o: { bin?: string; workDir?: string; lanes?: number; log?: (line: string) => void } = {}): {
  render: Render;
  ready: () => Promise<{ ok: boolean; version: string | null }>;
  waiting: () => number;
} {
  const bin = o.bin?.trim() || "blender";
  const runner = blenderRunner({
    bin,
    ...(o.workDir?.trim() ? { workDir: o.workDir.trim() } : {}),
    ...(o.lanes ? { lanes: o.lanes } : {}),
    log: o.log ?? ((line) => console.warn(line)),
  });
  return {
    render: runner,
    ready: async () => { const version = await blenderVersion(bin); return { ok: !!version, version }; },
    waiting: runner.waiting,
  };
}

/** Whether a Blender is there at all, and which version — what a machine says about itself before it is sent work. */
export async function blenderVersion(bin = "blender"): Promise<string | null> {
  return new Promise((resolve) => {
    let said = "";
    const child = spawn(bin, ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
    child.stdout.on("data", (b: Buffer) => { said += b.toString("utf8"); });
    child.on("error", () => resolve(null));
    const killer = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } resolve(null); }, 10_000);
    child.on("close", () => {
      clearTimeout(killer);
      const m = /Blender\s+(\d+\.\d+(?:\.\d+)?)/i.exec(said);
      resolve(m ? m[1]! : null);
    });
  });
}
