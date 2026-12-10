/**
 * Prints the cinema bot's routing table as markdown: for each archetype shot at each tier, the top three video models (score, dollars a
 * second, the shape and size it films at), and for each kind of picture at each tier, the top three image models and the size asked for.
 * Also the understudies and who they stand behind, and the models in our lists that the lists did not carry. Internal: never shown to a
 * person (it names models and prices).
 *
 *   npx tsx scripts/cinema-routing.ts           from the lists saved on 10 Dec 2026 (tests/fixtures/openrouter-*-2026-12-10.json)
 *   npx tsx scripts/cinema-routing.ts --live    from OpenRouter's public lists, read now (no key needed)
 *
 * docs/cinema-routing.md is this output under a short opening paragraph. It calls no model and spends nothing.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { pictureRows, routingRows } from "../src/cinema/archetypes.js";
import { IMAGE_CRAFT, imageCatalog, parseImageLive } from "../src/cinema/imageModels.js";
import { CRAFT, catalog, parseLive } from "../src/cinema/models.js";

const DATED = "2026-12-10";
const fixture = (name: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../tests/fixtures/${name}`, import.meta.url)), "utf8"));

async function lists(live: boolean): Promise<{ date: string; video: unknown; images: unknown }> {
  if (!live) return { date: DATED, video: fixture(`openrouter-videos-${DATED}.json`), images: fixture(`openrouter-images-${DATED}.json`) };
  const get = async (path: string): Promise<unknown> => {
    const r = await fetch(`https://openrouter.ai/api/v1/${path}`);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };
  return { date: new Date().toISOString().slice(0, 10), video: await get("videos/models"), images: await get("images/models") };
}

const cell = (s: string): string => s.replace(/\|/g, "\\|");
const usd = (n: number): string => `$${n.toFixed(n < 0.1 ? 3 : 2)}`;

export async function render(live: boolean): Promise<string> {
  const { date, video, images } = await lists(live);
  const liveVideo = parseLive(video);
  const liveImages = parseImageLive(images);
  const models = catalog(liveVideo);
  const imageModels = imageCatalog(liveImages);
  const out: string[] = [];

  out.push(`The lists were read on **${date}**${live ? " (live)" : ""}: ${liveVideo.length} video models and ${liveImages.length} image models, of which ${models.length} and ${imageModels.length} are judged by us and usable.`, "");

  out.push("## Understudies", "");
  out.push("A model the maker says succeeds one we have judged, not yet judged by us: it carries its lead's scores, is marked down a little and never goes on before its lead while the lead can do the shot.", "");
  out.push("| Understudy | Stands behind | Live |", "| --- | --- | --- |");
  const liveIds = new Set([...models.map((m) => m.id), ...imageModels.map((m) => m.id)]);
  for (const [id, c] of [...Object.entries(CRAFT), ...Object.entries(IMAGE_CRAFT)]) if (c.under) out.push(`| \`${id}\` | \`${c.under}\` | ${liveIds.has(id) ? "yes" : "no"} |`);
  out.push("");

  out.push("## Judged by us, not on the list that day", "");
  const gone = (judged: string[], liveList: { id: string }[]) => judged.filter((id) => !liveList.some((m) => m.id === id));
  const goneVideo = gone(Object.keys(CRAFT), liveVideo);
  const goneImages = gone(Object.keys(IMAGE_CRAFT), liveImages);
  out.push(goneVideo.length ? `Video: ${goneVideo.map((id) => `\`${id}\``).join(", ")}.` : "Video: none.", "");
  out.push(goneImages.length ? `Pictures: ${goneImages.map((id) => `\`${id}\``).join(", ")}.` : "Pictures: none.", "");
  out.push("Each stays in our lists and is used again the day it returns.", "");

  out.push("## Films", "");
  out.push("The top three for each archetype shot (a 16:9 film) at each tier: score, dollars a second, and what it films at (shape, size, seconds).", "");
  out.push("| Shot | Tier | First | Second | Third |", "| --- | --- | --- | --- | --- |");
  for (const r of routingRows(models)) {
    const cells = [0, 1, 2].map((i) => {
      const c = r.top[i];
      return c ? cell(`\`${c.model.id}\` ${c.score} · ${usd(c.usd)}/s · ${c.filmedAs} ${c.res} ${c.seconds}s`) : "";
    });
    out.push(`| ${cell(r.archetype.label)} | ${r.tier} | ${cells.join(" | ")} |`);
  }
  out.push("");

  out.push("## Pictures", "");
  out.push("The top three for each kind of picture at each tier: score, a rough dollars an image, and the size asked for (none shown: the model's own default, about 1K).", "");
  out.push("| Picture | Tier | First | Second | Third |", "| --- | --- | --- | --- | --- |");
  for (const r of pictureRows(imageModels)) {
    const cells = [0, 1, 2].map((i) => {
      const c = r.top[i];
      return c ? cell(`\`${c.model.id}\` ${c.score} · ${usd(c.usd)}${c.resolution ? ` · ${c.resolution}` : ""}`) : "";
    });
    out.push(`| ${cell(r.archetype.label)} | ${r.tier} | ${cells.join(" | ")} |`);
  }
  out.push("");
  return out.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  render(process.argv.includes("--live")).then((s) => process.stdout.write(s), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
