/**
 * Draws the letters a site's own mark is made of (tulmi/icons/letters.bin), for src/sites/mark.ts.
 *
 *   npx tsx scripts/make-letter-marks.ts
 *
 * Needs a Chromium (Playwright's; PLAYWRIGHT and CHROMIUM as for make-app-icons.ts). Run by hand when the letters change;
 * the file it writes is committed. Nothing here runs on the server: at run time a mark is the letter's coverage, read from
 * that file, laid over a rounded square of the site's colour (mark.ts), with no font engine and no browser.
 *
 * WHAT IS IN THE FILE. A-Z and 0-9 in Geist SemiBold (fonts/geist-semibold.ttf, the app's own face, OFL), each as SIZE×SIZE
 * bytes of coverage (0 to 255), centred on the tile by the glyph's own ink, not its line box — so an "A" and a "g" sit in the
 * middle the same. Deflated. Layout: "X0LM", SIZE (2 bytes), the count (1 byte), the characters, then the masks in order.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";

const SIZE = 96;
/** The letter's cap height as a share of the tile. */
const CAP = 0.44;
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const here = path.dirname(new URL(import.meta.url).pathname);
const font = fs.readFileSync(path.join(here, "../fonts/geist-semibold.ttf")).toString("base64");

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? "playwright") as { chromium: any }; // not a dependency: see the top
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setContent(`<style>@font-face{font-family:G;src:url(data:font/ttf;base64,${font})}</style><canvas id=c width=${SIZE} height=${SIZE}></canvas>`);
// These run in the page, where there is a document (this project's own types have no DOM).
await page.evaluate(() => (globalThis as any).document.fonts.load("600 64px G"));

const masks: number[][] = await page.evaluate(({ size, cap, chars }: { size: number; cap: number; chars: string }) => {
  const c = (globalThis as any).document.getElementById("c");
  const g = c.getContext("2d");
  // The face's cap height, measured on an "H", sets the size for every letter.
  g.font = "600 100px G";
  const h = g.measureText("H");
  const px = (size * cap) / ((h.actualBoundingBoxAscent + h.actualBoundingBoxDescent) / 100);
  const out: number[][] = [];
  for (const ch of chars) {
    g.clearRect(0, 0, size, size);
    g.font = `600 ${px}px G`;
    g.fillStyle = "#fff";
    const m = g.measureText(ch);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, hh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const x = (size - w) / 2 + m.actualBoundingBoxLeft, y = (size - hh) / 2 + m.actualBoundingBoxAscent;
    g.fillText(ch, x, y);
    const d = g.getImageData(0, 0, size, size).data;
    const a: number[] = [];
    for (let i = 3; i < d.length; i += 4) a.push(d[i]!);
    out.push(a);
  }
  return out;
}, { size: SIZE, cap: CAP, chars: CHARS });
await browser.close();

const head = Buffer.alloc(7);
head.write("X0LM", 0, "ascii");
head.writeUInt16BE(SIZE, 4);
head.writeUInt8(CHARS.length, 6);
const file = deflateSync(Buffer.concat([head, Buffer.from(CHARS, "ascii"), Buffer.from(masks.flat())]), { level: 9 });
fs.writeFileSync(path.join(here, "../icons/letters.bin"), file);
console.log(`icons/letters.bin: ${CHARS.length} letters at ${SIZE}px, ${file.length} bytes`);
