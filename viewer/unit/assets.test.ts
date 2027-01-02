import { describe, expect, it } from "vitest";
import { LIMITS } from "../../tulmi/src/artifacts/protocol.js";
import { handedIn, placed, readAssets, withAssets } from "../lib/assets.js";

const a = (name: string, mime = "image/png", data = "AAAA") => ({ name, mime, data });

describe("a page's files", () => {
  it("takes the kinds, names and sizes it may have, each name once", () => {
    expect(readAssets([a("x.png"), a("x.png"), a("../x.png"), a("y.svg", "image/svg+xml"), a("z.js", "text/javascript"), a("w.png", "image/png", "no\"quote"), null, a("m.glb", "model/gltf-binary")]).map((x) => x.name)).toEqual(["x.png", "m.glb"]);
    expect(readAssets("x")).toEqual([]);
    const big = "A".repeat(Math.ceil((LIMITS.assetBytes * 4) / 3 / 2) + 400);
    expect(readAssets([a("1.png", "image/png", big), a("2.png", "image/png", big), a("3.png")]).map((x) => x.name)).toEqual(["1.png"]);
  });

  it("puts a picture where it is named and leaves a model's name for its tag", () => {
    const files = [a("lamp.png"), a("lamp.glb", "model/gltf-binary")];
    expect(withAssets(`<img src="asset:lamp.png"><x0-model src="asset:lamp.glb" poster='asset:lamp.png'>`, files))
      .toBe(`<img src="data:image/png;base64,AAAA"><x0-model src="asset:lamp.glb" poster='data:image/png;base64,AAAA'>`);
    expect(withAssets("url(asset:lamp.png) asset:other.png myasset:lamp.png", files)).toBe("url(data:image/png;base64,AAAA) asset:other.png myasset:lamp.png");
    expect(handedIn(files).map((f) => f.name)).toEqual(["lamp.glb"]);
  });

  it("holds the place of a heavy one, whose bytes come on their own, and fills it", () => {
    const files = [a("lamp.png"), a("film.mp4", "video/mp4", "A".repeat(1_600_000))];
    expect(handedIn(files).map((f) => f.name)).toEqual(["film.mp4"]);
    const html = withAssets(`<img src="asset:lamp.png"><video src="asset:film.mp4"></video> play("asset:film.mp4.")`, files);
    expect(html.length).toBeLessThan(300);
    expect(html).not.toContain("asset:");
    expect(placed(html, new Map([["film.mp4", "blob:x"]]))).toBe(`<img src="data:image/png;base64,AAAA"><video src="blob:x"></video> play("blob:x.")`);
    expect(placed(html, new Map())).toBe(html);
  });
});
