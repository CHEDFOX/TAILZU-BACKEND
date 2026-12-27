/**
 * Prints X0 Bot's map of itself as JSON: every pipeline as a short row of steps, with the models behind each step
 * (src/insights/manifest.ts; docs/insights.md).
 *
 *   npx tsx scripts/insights-map.ts                         this machine's settings (its .env), as the server would publish it
 *   npx tsx scripts/insights-map.ts --shipped               the code's own defaults, whatever is set here
 *   npx tsx scripts/insights-map.ts --shipped --out <file>  the same, written to a file
 *   npx tsx scripts/insights-map.ts --shipped --check <file>  says whether the file is still that map (exit 1 when it is not)
 *   npx tsx scripts/insights-map.ts --count                 how big the map is, instead of the map
 *
 * The team's dashboard (Xooteq Mail, "App insights") keeps a copy of the shipped map, so its Pipelines and Models pages have something
 * to show before a server has published its own. After a change to src/insights/pipelines.ts, to a default model or to one of cinema's
 * lists, write that copy again from a checkout of both repositories side by side:
 *
 *   npx tsx scripts/insights-map.ts --shipped --out ../../Xooteq-Mail/dashboard/server/insights/map.shipped.json
 *
 * The shipped map carries no time (atMs is 0), so writing it twice gives the same file. It calls no model, reads no database and
 * spends nothing.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildManifest } from "../src/insights/manifest.js";
import type { Manifest } from "../src/insights/types.js";

/** How big a map is: its areas, pipelines, steps, slots, and the different models behind them. */
function countOf(m: Manifest): { areas: number; pipelines: number; steps: number; slots: number; models: number } {
  const pipelines = m.areas.flatMap((a) => a.pipelines);
  return {
    areas: m.areas.length,
    pipelines: pipelines.length,
    steps: pipelines.reduce((n, p) => n + p.steps.length, 0),
    slots: m.slots.length,
    models: new Set(m.slots.flatMap((s) => s.models.map((x) => `${x.via}:${x.id}`))).size,
  };
}

function main(argv: string[]): number {
  const after = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const shipped = argv.includes("--shipped");
  const map = shipped ? buildManifest(0, { shipped: true }) : buildManifest();
  const text = `${JSON.stringify(map, null, 2)}\n`;
  const check = after("--check");
  if (check) {
    let have = "";
    try { have = readFileSync(check, "utf8"); } catch { /* no such file: not that map */ }
    const ok = have === text;
    console.log(ok ? `${check} is the map.` : `${check} is not the map any more: write it again with --out.`);
    return ok ? 0 : 1;
  }
  const out = after("--out");
  if (out) {
    writeFileSync(out, text);
    console.log(`Wrote ${out}: ${JSON.stringify(countOf(map))}`);
    return 0;
  }
  if (argv.includes("--count")) console.log(JSON.stringify(countOf(map)));
  else process.stdout.write(text);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
