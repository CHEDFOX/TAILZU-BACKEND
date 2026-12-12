// The art's face, every colour, as a 1536 px picture (the head's square, transparent round it): what the 3D head's visor wears.
//   node artpng.cjs <TAILZU-FRONTEND/tools/media/brand/visor-icon> <out dir>     (playwright on NODE_PATH)
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const src = process.argv[2], out = process.argv[3];
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1536, height: 1536 }, deviceScaleFactor: 1 });
  const files = fs.readdirSync(src).filter((f) => /^header-face(-[a-z]+)?\.svg$/.test(f));
  for (const f of files) {
    const svg = fs.readFileSync(path.join(src, f), "utf8").replace("<svg ", '<svg width="1536" height="1536" ');
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    const name = f === "header-face.svg" ? "red" : f.slice(12, -4);
    await p.screenshot({ path: path.join(out, name + ".png"), omitBackground: true, clip: { x: 0, y: 0, width: 1536, height: 1536 } });
  }
  await b.close();
})();
