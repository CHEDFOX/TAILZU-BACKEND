/**
 * THE ROUTING TABLE, PINNED (src/cinema/archetypes.ts, on OpenRouter's lists as read on 10 Dec 2026):
 *
 *   - the top three models for each archetype shot at each tier are written out below, so a change to any score, price or rule shows up
 *     as a diff in review (regenerate the readable version with scripts/cinema-routing.ts)
 *   - whatever the scores say, every pick obeys the hard rules: the tier, a last frame for a continuing shot, sound for a line
 *   - the same for pictures, by kind and tier, with the size asked for
 */
import { describe, expect, it } from "vitest";
import { ARCHETYPES, PICTURE_ARCHETYPES, pictureRows, routingRows, ROUTING_TIERS } from "../src/cinema/archetypes.js";
import { tierRank } from "../src/cinema/models.js";
import { datedImageModels, datedVideoModels } from "./cinema-dated.js";

const ids = (rows: ReturnType<typeof routingRows>) => Object.fromEntries(rows.map((r) => [`${r.archetype.id} / ${r.tier}`, r.top.map((c) => c.model.id)]));

describe("the routing table for films", () => {
  const rows = routingRows(datedVideoModels());

  it("has a row for every archetype at every tier, each with something to pick", () => {
    expect(rows).toHaveLength(ARCHETYPES.length * ROUTING_TIERS.length);
    for (const r of rows) expect(r.top.length, `${r.archetype.id} / ${r.tier}`).toBeGreaterThan(0);
  });

  it("obeys the hard rules in every row", () => {
    for (const r of rows) {
      for (const c of r.top) {
        const at = `${r.archetype.id} / ${r.tier}: ${c.model.id}`;
        expect(tierRank(c.model.tier), at).toBeLessThanOrEqual(tierRank(r.tier));
        if (r.archetype.card.link === "continue") expect(c.model.last, at).toBe(true);
        if (r.archetype.card.lines.length) expect(c.model.audio, at).toBe(true);
        expect(c.model.first, at).toBe(true);
      }
    }
  });

  it("never puts an understudy above its lead", () => {
    for (const r of rows) {
      const order = r.top.map((c) => c.model.id);
      for (const c of r.top) {
        const lead = c.model.under ? order.indexOf(c.model.under) : -1;
        if (lead >= 0) expect(lead, `${r.archetype.id} / ${r.tier}`).toBeLessThan(order.indexOf(c.model.id));
      }
    }
  });

  it("is pinned: the top three ids for each archetype at each tier", () => {
    expect(ids(rows)).toMatchInlineSnapshot(`
      {
        "animated-medium / draft": [
          "x-ai/grok-imagine-video-1.5-lite",
          "bytedance/seedance-2.0-fast",
          "heygen/heygen-video-1",
        ],
        "animated-medium / premium": [
          "alibaba/happyhorse-1.1",
          "bytedance/seedance-2.0",
          "bytedance/seedance-2.5",
        ],
        "animated-medium / standard": [
          "bytedance/seedance-2.5-flash",
          "bytedance/seedance-2.0",
          "alibaba/wan-3.0",
        ],
        "continues / draft": [
          "minimax/hailuo-3-max",
          "bytedance/seedance-2.0-mini",
          "google/veo-3.1-lite",
        ],
        "continues / premium": [
          "google/veo-3.1",
          "black-forest-labs/flux-3-video",
          "google/gemini-omni-1.2-flash",
        ],
        "continues / standard": [
          "google/gemini-omni-1.2-flash",
          "bytedance/seedance-2.5-flash",
          "bytedance/seedance-2.0",
        ],
        "fast-tracking / draft": [
          "minimax/hailuo-3-max",
          "bytedance/seedance-2.0-fast",
          "x-ai/grok-imagine-video-1.5-lite",
        ],
        "fast-tracking / premium": [
          "bytedance/seedance-2.5",
          "google/veo-3.1",
          "black-forest-labs/flux-3-video",
        ],
        "fast-tracking / standard": [
          "google/gemini-omni-1.2-flash",
          "bytedance/seedance-2.5-flash",
          "bytedance/seedance-2.0",
        ],
        "product-orbit / draft": [
          "minimax/hailuo-3-max",
          "x-ai/grok-imagine-video-1.5-lite",
          "heygen/heygen-video-1",
        ],
        "product-orbit / premium": [
          "black-forest-labs/flux-3-video",
          "google/veo-3.1",
          "google/gemini-omni-1.2-flash",
        ],
        "product-orbit / standard": [
          "google/gemini-omni-1.2-flash",
          "alibaba/wan-3.0",
          "alibaba/happyhorse-1.1",
        ],
        "spoken-close-up / draft": [
          "google/gemini-omni-1.1-flash",
          "google/veo-3.1-lite",
          "bytedance/seedance-2.0-fast",
        ],
        "spoken-close-up / premium": [
          "google/veo-3.1",
          "google/gemini-omni-1.2-flash",
          "black-forest-labs/flux-3-video",
        ],
        "spoken-close-up / standard": [
          "google/gemini-omni-1.2-flash",
          "google/veo-3.1-fast",
          "bytedance/seedance-2.5-flash",
        ],
        "unbroken-12s / draft": [
          "minimax/hailuo-3-max",
          "x-ai/grok-imagine-video-1.5-lite",
          "heygen/heygen-video-1",
        ],
        "unbroken-12s / premium": [
          "bytedance/seedance-2.5",
          "black-forest-labs/flux-3-video",
          "google/gemini-omni-1.2-flash",
        ],
        "unbroken-12s / standard": [
          "google/gemini-omni-1.2-flash",
          "bytedance/seedance-2.5-flash",
          "bytedance/seedance-2.0",
        ],
        "water-wide / draft": [
          "minimax/hailuo-3-max",
          "minimax/hailuo-2.3",
          "x-ai/grok-imagine-video-1.5-lite",
        ],
        "water-wide / premium": [
          "minimax/hailuo-3",
          "black-forest-labs/flux-3-video",
          "google/veo-3.1",
        ],
        "water-wide / standard": [
          "google/gemini-omni-1.2-flash",
          "minimax/hailuo-3",
          "alibaba/wan-3.0",
        ],
        "words-in-frame / draft": [
          "minimax/hailuo-3-max",
          "x-ai/grok-imagine-video-1.5-lite",
          "google/gemini-omni-1.1-flash",
        ],
        "words-in-frame / premium": [
          "black-forest-labs/flux-3-video",
          "black-forest-labs/flux-3-1-video",
          "minimax/hailuo-3",
        ],
        "words-in-frame / standard": [
          "minimax/hailuo-3",
          "google/gemini-omni-1.2-flash",
          "alibaba/wan-3.0",
        ],
      }
    `);
  });
});

describe("the routing table for pictures", () => {
  const rows = pictureRows(datedImageModels());

  it("has a row for every kind at every tier", () => {
    expect(rows).toHaveLength(PICTURE_ARCHETYPES.length * ROUTING_TIERS.length);
    for (const r of rows) expect(r.top.length, `${r.archetype.id} / ${r.tier}`).toBeGreaterThan(0);
  });

  it("obeys the hard rules, and asks for a size only for a premium picture", () => {
    for (const r of rows) {
      for (const c of r.top) {
        const at = `${r.archetype.id} / ${r.tier}: ${c.model.id}`;
        expect(tierRank(c.model.tier), at).toBeLessThanOrEqual(tierRank(r.tier));
        if (r.tier !== "premium") expect(c.resolution, at).toBe("");
        else if (c.resolution) expect(c.model.resolutions, at).toContain(c.resolution);
        if (r.archetype.ask.refs > 0) expect(c.model.maxRefs, at).toBeGreaterThan(0);
      }
    }
  });

  it("is pinned: the top three ids and the size asked, for each kind at each tier", () => {
    expect(Object.fromEntries(rows.map((r) => [`${r.archetype.id} / ${r.tier}`, r.top.map((c) => (c.resolution ? `${c.model.id} @ ${c.resolution}` : c.model.id))]))).toMatchInlineSnapshot(`
      {
        "edit / draft": [
          "google/gemini-3.1-flash-lite-image",
          "bytedance-seed/seedream-5-0-flash",
          "qwen/qwen-image-2.1-turbo",
        ],
        "edit / premium": [
          "google/gemini-nano-banana-2.1 @ 4K",
          "google/gemini-3-pro-image @ 4K",
          "google/gemini-nano-banana-3 @ 4K",
        ],
        "edit / standard": [
          "google/gemini-nano-banana-2.1",
          "google/gemini-nano-banana-3",
          "bytedance-seed/seedream-5-5",
        ],
        "illustration / draft": [
          "bytedance-seed/seedream-5-0-flash",
          "qwen/qwen-image-2.1-turbo",
          "google/gemini-3.1-flash-lite-image",
        ],
        "illustration / premium": [
          "tencent/hy-image-v3.5-preview @ 4K",
          "bytedance-seed/seedream-5-5 @ 2K",
          "black-forest-labs/flux-3-image @ 4K",
        ],
        "illustration / standard": [
          "tencent/hy-image-v3.5-preview",
          "bytedance-seed/seedream-5-0-flash",
          "bytedance-seed/seedream-5-5",
        ],
        "logo / draft": [
          "recraft/recraft-v4.1-vector",
        ],
        "logo / premium": [
          "recraft/recraft-v4.1-vector",
          "recraft/recraft-v4.1-pro-vector",
        ],
        "logo / standard": [
          "recraft/recraft-v4.1-vector",
          "recraft/recraft-v4.1-pro-vector",
        ],
        "photo / draft": [
          "bytedance-seed/seedream-5-0-flash",
          "qwen/qwen-image-2.1-turbo",
          "google/gemini-3.1-flash-lite-image",
        ],
        "photo / premium": [
          "bytedance-seed/seedream-5-5 @ 2K",
          "google/gemini-3-pro-image @ 4K",
          "black-forest-labs/flux-3-image @ 4K",
        ],
        "photo / standard": [
          "bytedance-seed/seedream-5-5",
          "black-forest-labs/flux-3-image",
          "bytedance-seed/seedream-5-0-flash",
        ],
        "portrait / draft": [
          "bytedance-seed/seedream-5-0-flash",
          "google/gemini-3.1-flash-lite-image",
          "qwen/qwen-image-2.1-turbo",
        ],
        "portrait / premium": [
          "google/gemini-3-pro-image @ 4K",
          "bytedance-seed/seedream-5-5 @ 2K",
          "google/gemini-nano-banana-2.1 @ 4K",
        ],
        "portrait / standard": [
          "bytedance-seed/seedream-5-5",
          "google/gemini-nano-banana-2.1",
          "google/gemini-nano-banana-3",
        ],
        "poster / draft": [
          "qwen/qwen-image-2.1-turbo",
          "bytedance-seed/seedream-5-0-flash",
          "google/gemini-3.1-flash-lite-image",
        ],
        "poster / premium": [
          "qwen/qwen-image-3-pro @ 2K",
          "openai/gpt-image-2",
          "google/gemini-3-pro-image @ 4K",
        ],
        "poster / standard": [
          "qwen/qwen-image-3-pro",
          "tencent/hy-image-v3.5-preview",
          "bytedance-seed/seedream-5-5",
        ],
        "product / draft": [
          "google/gemini-3.1-flash-lite-image",
          "bytedance-seed/seedream-5-0-flash",
          "qwen/qwen-image-2.1-turbo",
        ],
        "product / premium": [
          "google/gemini-3-pro-image @ 4K",
          "google/gemini-nano-banana-2.1 @ 4K",
          "google/gemini-nano-banana-3 @ 4K",
        ],
        "product / standard": [
          "google/gemini-nano-banana-2.1",
          "google/gemini-nano-banana-3",
          "bytedance-seed/seedream-5-5",
        ],
      }
    `);
  });
});
