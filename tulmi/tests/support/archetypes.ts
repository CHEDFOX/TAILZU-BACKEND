/**
 * THE SHOTS AND PICTURES THE ROUTING TABLE IS READ FROM. A handful of archetypes, each the plainest example of one thing a shot or a
 * picture asks of a model: a spoken close-up, a fast tracking shot, water, an orbit, words in frame, an animated look, a shot that
 * carries on, a long unbroken move. Pure data and two small functions, shared by the test that pins the table (tests/cinema-routing.test.ts)
 * and the script that prints it (scripts/cinema-routing.ts). Internal: nothing here is ever shown to a person.
 */
import { routeImage, type CatalogImageModel, type ImageAsk, type ImageChoice } from "../../src/cinema/imageModels.js";
import type { CatalogModel } from "../../src/cinema/models.js";
import { route, type Choice } from "../../src/cinema/route.js";
import type { Aspect, ShotCard, Style, Tier } from "../../src/cinema/types.js";

export const ROUTING_TIERS: readonly Tier[] = ["draft", "standard", "premium"];

/** A plain card; each archetype changes only what makes it that kind of shot. */
const card = (over: Partial<ShotCard>): ShotCard => ({
  n: 1, beat: "", intent: "", size: "medium", angle: "eye", move: "static", lens: 35, cast: [], place: "stall", action: "", performance: "", camera: "",
  frame: "", composition: "", atmosphere: "", end: "", light: "", seconds: 5, lines: [], vo: null, sound: "", link: "cut", motion: 1, physics: false,
  crowd: false, text: null, pin: null, ...over,
});

export interface Archetype { id: string; label: string; style: Style; card: ShotCard }

export const ARCHETYPES: readonly Archetype[] = [
  { id: "spoken-close-up", label: "a spoken close-up", style: "live", card: card({ size: "close", cast: ["a"], lines: [{ who: "a", text: "Come in." }], sound: "room tone", motion: 0 }) },
  { id: "fast-tracking", label: "fast action, tracking, two people", style: "live", card: card({ size: "medium", move: "tracking", cast: ["a", "b"], motion: 3 }) },
  { id: "water-wide", label: "water physics, wide", style: "live", card: card({ size: "wide", physics: true, motion: 2, sound: "rain, running water" }) },
  { id: "product-orbit", label: "a product orbit", style: "live", card: card({ size: "insert", move: "orbit", motion: 1 }) },
  { id: "words-in-frame", label: "words in frame", style: "live", card: card({ size: "wide", text: "OPEN", motion: 0 }) },
  { id: "animated-medium", label: "an animated-style medium shot", style: "animated", card: card({ size: "medium", cast: ["a"], motion: 2 }) },
  { id: "continues", label: "a shot that continues the one before", style: "live", card: card({ size: "medium", cast: ["a"], link: "continue", motion: 1 }) },
  { id: "unbroken-12s", label: "a 12-second unbroken move", style: "live", card: card({ size: "full", move: "tracking", cast: ["a"], seconds: 12, motion: 2 }) },
];

export interface RoutingRow { archetype: Archetype; tier: Tier; top: Choice[] }

/** Each archetype at each tier: the ranked list the router gives (the first is used), cut to the top `take`. */
export function routingRows(models: readonly CatalogModel[], o: { aspect?: Aspect; take?: number; proven?: readonly string[] } = {}): RoutingRow[] {
  return ARCHETYPES.flatMap((archetype) => ROUTING_TIERS.map((tier) => ({
    archetype, tier,
    top: route({ card: archetype.card, style: archetype.style, aspect: o.aspect ?? "16:9", tier, models, ...(o.proven ? { proven: o.proven } : {}) }).slice(0, o.take ?? 3),
  })));
}

export interface PictureArchetype { id: string; label: string; ask: Omit<ImageAsk, "tier"> }

export const PICTURE_ARCHETYPES: readonly PictureArchetype[] = [
  { id: "photo", label: "a photo", ask: { kind: "photo", text: null, refs: 0, aspect: "3:2" } },
  { id: "portrait", label: "a portrait of someone kept in the cast", ask: { kind: "portrait", text: null, refs: 1, aspect: "3:4" } },
  { id: "product", label: "a product shot", ask: { kind: "product", text: null, refs: 1, aspect: "1:1" } },
  { id: "poster", label: "a poster with words", ask: { kind: "poster", text: "MONSOON SALE", refs: 0, aspect: "2:3" } },
  { id: "illustration", label: "an illustration", ask: { kind: "illustration", text: null, refs: 0, aspect: "1:1" } },
  { id: "logo", label: "a logo", ask: { kind: "logo", text: null, refs: 0, aspect: "1:1" } },
  { id: "edit", label: "an edit of a photo", ask: { kind: "edit", text: null, refs: 1, aspect: "1:1" } },
];

export interface PictureRow { archetype: PictureArchetype; tier: Tier; top: ImageChoice[] }

export function pictureRows(models: readonly CatalogImageModel[], o: { take?: number; proven?: readonly string[] } = {}): PictureRow[] {
  return PICTURE_ARCHETYPES.flatMap((archetype) => ROUTING_TIERS.map((tier) => ({
    archetype, tier,
    top: routeImage({ ...archetype.ask, tier }, models, o.proven ? { proven: o.proven } : {}).slice(0, o.take ?? 3),
  })));
}
