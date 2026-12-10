/**
 * Print what the model that understands a request is shown, for one sample request of each kind at each depth, with its size in
 * characters. No model is called.
 *
 *   npx tsx scripts/cinema-treatment.ts            the sizes
 *   npx tsx scripts/cinema-treatment.ts --text     the sizes and every message in full
 *
 * It is how a person reads what a deep call costs before paying for one (docs/cinema-treatment.md).
 */
import { ROLES } from "../src/principles/roles.js";
import { stableBlock } from "../src/principles/index.js";
import { askText, type UnderstandAsk } from "../src/cinema/treatment/index.js";

export const SAMPLES: readonly Omit<UnderstandAsk, "depth">[] = [
  { kind: "picture", request: "a photo of my bottle of AURUM cold-pressed oil for the online shop", refs: ["a photo of their product"], given: ["Frame 4:5"] },
  { kind: "film", request: "a 20 second ad for a steel water bottle: a runner at dawn", given: ["About 20 seconds", "Frame 9:16"] },
  { kind: "scene", request: "gold coins falling into a wooden bowl, slow, close" },
];

export function sizes(): { kind: string; depth: string; chars: number; text: string }[] {
  return SAMPLES.flatMap((s) => (["light", "deep"] as const).map((depth) => {
    const text = askText({ ...s, depth });
    return { kind: s.kind, depth, chars: text.length, text };
  }));
}

if (process.argv[1]?.endsWith("cinema-treatment.ts")) {
  const full = process.argv.includes("--text");
  console.log(`the role cinema_treatment: ${stableBlock("cinema_treatment").length} chars (identity ${ROLES.cinema_treatment.identity.length})`);
  for (const r of sizes()) {
    console.log(`${r.kind.padEnd(8)} ${r.depth.padEnd(6)} ${String(r.chars).padStart(6)} chars`);
    if (full) console.log(`${"-".repeat(70)}\n${r.text}\n${"-".repeat(70)}`);
  }
}
