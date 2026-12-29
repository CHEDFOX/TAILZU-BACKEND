/**
 * Draws the signs of the update mail (tulmi/icons/signs/<glyph>.png), since no mail app draws an SVG.
 *
 *   npx tsx scripts/make-mail-signs.ts
 *
 * Needs a Chromium (Playwright's; PLAYWRIGHT and CHROMIUM as for make-app-icons.ts). Run by hand when a sign is added to
 * activitySigns.ts or a glyph changes (then raise SIGNS_V in src/you/updateMail/look.ts too); the files are committed and
 * served from /icons/signs/. Nothing here runs on the server.
 *
 * Each is the app's own line icon in white on nothing, 20 points at three times the size: the disc under it is the mail's.
 * `done` is the tick of a finished to-do with its black disc in the picture, so a mail app that turns a white mail dark
 * cannot turn the disc white under a white tick.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { GLYPHS } from "../src/experience/bots/screens/bots/activitySigns.js";
import { ICONS } from "../src/experience/bots/glyphs.js";

const OUT = path.join(path.dirname(new URL(import.meta.url).pathname), "../icons/signs");
fs.mkdirSync(OUT, { recursive: true });

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? "playwright") as { chromium: any }; // not a dependency: see the top
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ["--no-sandbox"] });
const page = await (await browser.newContext({ deviceScaleFactor: 3 })).newPage();

const line = (d: string, weight: number): string => `<path d="${d}" fill="none" stroke="#fff" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"/>`;
async function draw(name: string, size: number, inside: string): Promise<void> {
  await page.setContent(`<body style="margin:0"><svg width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block">${inside}</svg>`);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

for (const g of GLYPHS) await draw(g, 20, line(ICONS[g], 1.9));
await draw("done", 24, `<circle cx="12" cy="12" r="12" fill="#0a0a0a"/><g transform="translate(5 5) scale(${14 / 24})">${line(ICONS.check, 2.6)}</g>`);
await browser.close();
console.log(`${GLYPHS.length + 1} signs in ${path.relative(process.cwd(), OUT)}`);
