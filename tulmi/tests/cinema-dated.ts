/**
 * OpenRouter's live lists as they were read on 10 Dec 2026 (fixtures/openrouter-*-2026-12-10.json), for the tests that pin the routing.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { imageCatalog, parseImageLive } from "../src/cinema/imageModels.js";
import { catalog, parseLive } from "../src/cinema/models.js";

const fixture = (name: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8"));

export const datedVideoBody = () => fixture("openrouter-videos-2026-12-10.json");
export const datedVideoLive = () => parseLive(datedVideoBody());
export const datedVideoModels = () => catalog(datedVideoLive());
export const datedImageModels = () => imageCatalog(parseImageLive(fixture("openrouter-images-2026-12-10.json")));
