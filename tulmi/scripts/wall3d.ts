/**
 * THE HOUSE'S BOTS PHOTOGRAPHED (docs/wall3d.md): what tulmi/faces/wall holds. Run by hand after bot.py,
 * portraitMoves.ts or a house bot's look changes (raise PORTRAIT_V first; the rooms behind them are scripts/backdrops.ts):
 *
 *   BLENDER=/path/to/blender npx tsx scripts/wall3d.ts [still|move|prune] [part/of]     e.g.  still 1/2
 *
 * It makes only what is not there yet, so it can be stopped and run again. OUT: another folder to work in. `prune` takes away what no house bot wears any more.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/cinema/ffmpeg.js";
import { blenderRunner } from "../src/cinema/scene/blender.js";
import { houseLooks } from "../src/wall/house/index.js";
import { makePortrait, portraitKey, readScript } from "../src/wall/portrait.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.env.OUT || path.join(here, "..", "faces", "wall"), shared = path.join(here, "..", "..", "shared");
const [what = "still", part = "1/1"] = process.argv.slice(2);
const [n, of] = part.split("/").map(Number) as [number, number];
const bin = process.env.BLENDER || "blender";
const threads = Number(process.env.THREADS) || undefined;
await mkdir(dir, { recursive: true });

const looks = new Map(houseLooks().map((l) => [portraitKey(l), l]));
if (what === "prune") {
  for (const f of await readdir(dir)) if (!looks.has(f.slice(0, 16))) { await rm(path.join(dir, f)); console.log(`gone ${f}`); }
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
