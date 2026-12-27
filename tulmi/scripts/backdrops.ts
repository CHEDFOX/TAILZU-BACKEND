/**
 * THE BACKDROPS, PHOTOGRAPHED (docs/wall3d.md "Backdrops"): what tulmi/faces/backdrops holds. Run by hand after one is added to
 * src/wall/backdrops.ts, or backdrops.py changes (raise BACKDROP_V there, take the old pictures away, first):
 *
 *   BLENDER=/path/to/blender npx tsx scripts/backdrops.ts [name …]        every one that is not there yet, when none is named
 *
 * THREADS: the cores it may use. SMALL=1: a quick look, a third of the size, into the folder OUT.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { BACKDROPS, BACKDROP_NAMES, backdropFile, type BackdropName, type BackdropShape } from "../src/wall/backdrops.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const small = !!process.env.SMALL;
const dir = process.env.OUT || path.join(here, "..", "faces", "backdrops"), scene = path.join(here, "..", "..", "shared", "bots", "wall3d");
const names = (process.argv.slice(2).length ? process.argv.slice(2) : BACKDROP_NAMES) as BackdropName[];
await mkdir(dir, { recursive: true });
for (const shape of ["tall", "square"] as BackdropShape[]) {
  const todo = names.filter((n) => !existsSync(path.join(dir, backdropFile(n, shape))));
  for (const name of todo) {
    const t = Date.now(), work = await mkdtemp(path.join(tmpdir(), "backdrop-"));
    const size = (shape === "tall" ? 1280 : 1080) * (small ? 0.4 : 1);
    await writeFile(path.join(work, "job.json"), JSON.stringify({
      here: scene, out: work, shape, size, samples: small ? 10 : 32, threads: Number(process.env.THREADS) || 4, shots: [{ name, ...BACKDROPS[name] }],
    }));
    const said = await new Promise<string>((ok, no) => {
      const p = spawn(process.env.BLENDER || "blender", ["--background", "--factory-startup", "--disable-autoexec", "--python", path.join(scene, "backdrops.py"), "--", path.join(work, "job.json")]);
      let tail = "";
      const hear = (b: Buffer): void => { tail = (tail + b).slice(-3000); };
      p.stdout.on("data", hear); p.stderr.on("data", hear); p.on("error", no); p.on("close", () => ok(tail));
    });
    const png = path.join(work, `${name}-${shape}.png`), to = path.join(dir, backdropFile(name, shape));
    if (!existsSync(png)) throw new Error(said);
    const w = await run("ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", png, "-c:v", "libwebp", "-q:v", "84", "-compression_level", "6", `${to}.part.webp`], 60_000);
    if (w.code !== 0) throw new Error(w.stderr);
    await rename(`${to}.part.webp`, to);
    await rm(work, { recursive: true, force: true });
    console.log(`${name} ${shape}: ${Math.round((Date.now() - t) / 1000)}s`);
  }
}
