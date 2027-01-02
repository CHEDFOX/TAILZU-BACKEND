import { expect, test } from "@playwright/test";
import { boxGlb } from "./glb";
import { htmlDoc, load, openHost } from "./helpers";

const GREEN = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const box = { name: "box.glb", mime: "model/gltf-binary", data: boxGlb() };
const shot = { name: "box.png", mime: "image/png", data: GREEN };

test.beforeEach(async ({ page }) => { await openHost(page); });

/** The colour in the middle of an element, as it is on the screen. */
async function middle(page: import("@playwright/test").Page, sel: string): Promise<[number, number, number]> {
  const png = (await htmlDoc(page).locator(sel).screenshot()).toString("base64");
  return page.evaluate(async (b) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1).data;
    return [d[0]!, d[1]!, d[2]!] as [number, number, number];
  }, png);
}

test("a page's 3D model is drawn by its one tag: its surface's picture, lit by the page and not by the lights inside it", async ({ page }) => {
  const out = await load(page, { type: "html", content: `<body style="margin:0;background:#fff"><x0-model id="m" src="asset:box.glb" alt="A red box" poster="asset:box.png"></x0-model></body>` }, { assets: [box, shot] });
  expect(out.errors).toEqual([]);
  const m = htmlDoc(page).locator("#m");
  await expect(m).toHaveAttribute("data-state", "drawn");
  await expect(m).toHaveAttribute("aria-label", "A red box");
  await page.waitForTimeout(600);
  const [r, g, b] = await middle(page, "#m");
  expect(r).toBeGreaterThan(90);
  // Red, and neither burnt white by the 90,000 candela inside the file nor left black.
  expect(r - Math.max(g, b)).toBeGreaterThan(60);
});

test("a drag turns it, and the element the person points at is still the tag in the page's own source", async ({ page }) => {
  await load(page, { type: "html", content: `<p>One</p>\n<img id="i" src="asset:box.png"> <x0-model id="m" src="asset:box.glb"></x0-model>` }, { assets: [box, shot] });
  const doc = htmlDoc(page), m = doc.locator("#m");
  await expect(m).toHaveAttribute("data-state", "drawn");
  // The picture is there, and what stands after it on the line did not move.
  await expect(m).toHaveAttribute("data-tz-id", "2:34");
  expect(await doc.locator("#i").evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  const before = await m.screenshot();
  const at = (await m.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 120, at.y + at.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(before.equals(await m.screenshot())).toBe(false);
});

test("a page can put the model in a scene of its own", async ({ page }) => {
  const content = `<p id="o">…</p><script type="module">
    import { Box3 } from "three";
    const m = await window.tailzu.model("box.glb");
    const b = new Box3().setFromObject(m.scene);
    document.getElementById("o").textContent = [b.min.x, b.max.x, (await tailzu.file("asset:box.glb")).byteLength > 500].join(" ");
  </script>`;
  const out = await load(page, { type: "html", content }, { assets: [box] });
  expect(out.errors).toEqual([]);
  await expect(htmlDoc(page).locator("#o")).toHaveText("20 60 true");
});

test("a model that cannot be opened leaves its picture, or its words, and the page stays up", async ({ page }) => {
  const bad = { name: "bad.glb", mime: "model/gltf-binary", data: Buffer.from("not a model at all").toString("base64") };
  const out = await load(page, { type: "html", content: `<h1>Shop</h1><x0-model id="a" src="asset:bad.glb" alt="A lamp"></x0-model><x0-model id="b" src="asset:gone.glb" poster="asset:box.png"></x0-model>` }, { assets: [bad, shot] });
  expect(out.rendered?.version).toBe(1);
  const doc = htmlDoc(page);
  await expect(doc.locator("#a")).toHaveAttribute("data-state", "failed");
  await expect(doc.locator("#b")).toHaveAttribute("data-state", "failed");
  await expect(doc.locator("h1")).toHaveText("Shop");
  await expect(doc.locator("#a").locator("p")).toBeVisible();
  await expect(doc.locator("#b").locator("img")).toBeVisible();
});

test("only the kinds a page may have are taken, and a new version keeps the files it was given", async ({ page }) => {
  const svg = { name: "x.svg", mime: "image/svg+xml", data: Buffer.from("<svg/>").toString("base64") };
  const path = { name: "../up.png", mime: "image/png", data: GREEN };
  await load(page, { type: "html", content: `<img id="i" src="asset:box.png"><p id="t">a</p>` }, { id: "k", version: 1, assets: [svg, path, shot] });
  expect(await htmlDoc(page).locator("#i").evaluate((el: HTMLImageElement) => el.src.slice(0, 15))).toBe("data:image/png;");
  await load(page, { type: "html", content: `<img id="i" src="asset:box.png"><p id="t">b</p>` }, { id: "k", version: 2 });
  await expect(htmlDoc(page).locator("#t")).toHaveText("b");
  expect(await htmlDoc(page).locator("#i").evaluate((el: HTMLImageElement) => el.src.slice(0, 15))).toBe("data:image/png;");
  // Another artifact has none of them.
  await load(page, { type: "html", content: `<p id="t">c</p><script>document.title = String(typeof tailzu.model)</script><img id="i" src="asset:box.png">` }, { id: "other" });
  expect(await htmlDoc(page).locator("#i").evaluate((el: HTMLImageElement) => el.src)).toBe("asset:box.png");
});
