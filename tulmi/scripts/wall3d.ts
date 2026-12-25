/**
 * THE HOUSE'S BOTS PHOTOGRAPHED, AND THE SETS THEY STAND IN (docs/wall3d.md): what tulmi/faces/wall holds. Run by hand after bot.py,
 * set.py, portraitMoves.ts or a house bot's look changes (raise PORTRAIT_V, or SET_V in wall3d.ts, first):
 *
 *   BLENDER=/path/to/blender npx tsx scripts/wall3d.ts [still|move|sets|prune] [part/of]     e.g.  still 1/2
 *
 * It makes only what is not there yet, so it can be stopped and run again. `prune` takes away what no house bot wears any more.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { blenderRunner } from "../src/cinema/scene/blender.js";
import { houseLooks } from "../src/wall/house/index.js";
import { makePortrait, portraitKey, readScript } from "../src/wall/portrait.js";
import { SETS } from "../src/wall/sets.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "..", "faces", "wall"), shared = path.join(here, "..", "..", "shared");
const [what = "still", part = "1/1"] = process.argv.slice(2);
const [n, of] = part.split("/").map(Number) as [number, number];
const bin = process.env.BLENDER || "blender";
const threads = Number(process.env.THREADS) || undefined;
await mkdir(dir, { recursive: true });

if (what === "sets") {
  const script = await readFile(path.join(shared, "bots", "wall3d", "set.py"), "utf8");
  const render = blenderRunner({ bin });
  for (const [name, s] of Object.entries(SETS).filter((_, i) => i % of === n - 1)) {
    const to = path.join(dir, `set-${name}.webp`);
    if (existsSync(to)) continue;
    const job = { here: path.join(shared, "bots", "wall3d"), out: "", size: 1080, samples: 40, sets: [{ name, colours: s.colours }] };
    const r = await render({ script: `import json, os\nJOB = json.loads(${JSON.stringify(JSON.stringify(job))})\nJOB["out"] = os.environ["CINEMA_OUT"]\n${script}`, move: false, timeoutMs: 20 * 60_000 });
    if (!r.ok) throw new Error(`${r.error}\n${r.log}`);
    const png = path.join(tmpdir(), `set-${name}.png`);
    await writeFile(png, r.shots[0]!.bytes);
    const w = await run("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-c:v", "libwebp", "-q:v", "82", "-compression_level", "6", to], 60_000);
    if (w.code !== 0) throw new Error(w.stderr);
    console.log(`set ${name}: ${Math.round(r.ms / 1000)}s`);
  }
} else {
  const looks = new Map(houseLooks().map((l) => [portraitKey(l), l]));
  if (what === "prune") {
    for (const f of await readdir(dir)) if (!f.startsWith("set-") && !looks.has(f.slice(0, 16))) { await rm(path.join(dir, f)); console.log(`gone ${f}`); }
  } else {
    const only = what as "still" | "move";
    const todo = [...looks].filter(([k], i) => i % of === n - 1 && !existsSync(path.join(dir, `${k}${only === "move" ? "-move" : ""}.webp`)));
    const studio = { render: blenderRunner({ bin }), run, script: await readScript(shared), ...(threads ? { threads } : {}) };
    for (const [i, [k, l]] of todo.entries()) {
      const t = Date.now();
      await makePortrait(studio, l, dir, { only });
      console.log(`${only} ${i + 1}/${todo.length} ${k} ${Math.round((Date.now() - t) / 1000)}s`);
    }
  }
}
