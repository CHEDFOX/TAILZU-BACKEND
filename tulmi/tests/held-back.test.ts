/**
 * A page the phone's crash guard held back is drawn anyway (experience/phone/heldBack.ts): its own tree is sent as its root's
 * fallback, only to a phone that says it held the page back, and only for a page that states no `needs`.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { ScreenResponse } from "../../shared/types/sdui.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.STT_PROVIDER = "groq";
process.env.NODE_ENV = "test";
process.env.MEDIA_DIR = "/tmp/tailzu-test-media";
process.env.DEV_SKIP_AUTH = "false";
process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_ANON_KEY = "anon";
process.env.STATIC_BEARER_TOKENS = "test-static-token-0123456789";
process.env.BOTS_APP = "true";

const { drawHeldBack, heldBack } = await import("../src/experience/phone/heldBack.js");
const { buildApp } = await import("../src/server.js");
const { resetConfigForTests } = await import("../src/config.js");

const TREE = { type: "Column", props: { gap: 4 }, children: [{ type: "Text", props: { text: "hi" } }] };
const page = (extra: Record<string, unknown> = {}, root: Record<string, unknown> | null = TREE) =>
  ({ schemaVersion: 1, screenId: "bots.talk", ...(root ? { root } : {}), ...extra }) as unknown as ScreenResponse;

describe("what a phone says it held back", () => {
  it("is nothing when the list is not an array", () => {
    for (const v of [undefined, null, "bots.talk", 5, { 0: "bots.talk" }]) expect(heldBack(v)).toEqual([]);
  });
  it("drops entries that are not ids: numbers, empty strings and strings longer than 64", () => {
    expect(heldBack(["a", 3, "", null, "b".repeat(64), "c".repeat(65), {}])).toEqual(["a", "b".repeat(64)]);
  });
  it("looks only at the first 8 entries", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i}`);
    expect(heldBack(ids)).toEqual(ids.slice(0, 8));
  });
});

describe("drawing a held-back page", () => {
  it("returns the very same screen when the phone says nothing, or names another screen", () => {
    const s = page();
    expect(drawHeldBack(s, undefined)).toBe(s);
    expect(drawHeldBack(s, ["bots.activities"])).toBe(s);
  });
  it("returns the very same screen when it has no root", () => {
    const s = page({}, null);
    expect(drawHeldBack(s, ["bots.talk"])).toBe(s);
  });
  it("keeps a page's own fallback", () => {
    const s = page({}, { type: "Column", fallback: { type: "Text", props: { text: "own" } } });
    expect(drawHeldBack(s, ["bots.talk"])).toBe(s);
  });
  it("leaves a page that states needs as it is", () => {
    const s = page({ needs: ["rules"] });
    expect(drawHeldBack(s, ["bots.talk"])).toBe(s);
  });
  it("sends the page's own tree as its root fallback when the phone names the page", () => {
    const s = page({ title: "Talk" });
    const before = JSON.parse(JSON.stringify(s));
    const out = drawHeldBack(s, ["x", "bots.talk"]);
    expect(out).not.toBe(s);
    expect(out.root.fallback).toEqual(before.root);
    const { fallback: _f, ...rest } = out.root;
    expect(rest).toEqual(before.root);
    const { root: _r, ...outRest } = out;
    const { root: _r2, ...beforeRest } = before;
    expect(outRest).toEqual(beforeRest);
  });
  it("does not change the screen or its root it was given", () => {
    const s = page();
    const before = JSON.parse(JSON.stringify(s));
    drawHeldBack(s, ["bots.talk"]);
    expect(s).toEqual(before);
    expect(s.root.fallback).toBeUndefined();
  });
  it("gives a tree that can be written out, with no fallback inside the fallback", () => {
    const out = JSON.parse(JSON.stringify(drawHeldBack(page(), ["bots.talk"])));
    expect(out.root.fallback.type).toBe("Column");
    expect(out.root.fallback.fallback).toBeUndefined();
  });
  it("counts an empty needs as no needs", () => {
    const out = drawHeldBack(page({ needs: [] }), ["bots.talk"]);
    expect(out.root.fallback).toBeDefined();
  });
});

describe("the screen route", () => {
  it("sends every screen it answers through drawHeldBack, after localize", () => {
    const src = readFileSync(new URL("../src/routes/app/appScreens.ts", import.meta.url), "utf8");
    expect(src.split("reply.send(drawHeldBack(await localize(").length - 1).toBe(3);
  });

  describe("for a phone", () => {
    let server: FastifyInstance;
    beforeAll(async () => { server = await buildApp(); await server.ready(); });
    afterAll(async () => { await server.close(); resetConfigForTests(); });
    const ask = (off?: string[]) => server.inject({
      method: "POST", url: "/v1/app/screen", headers: { authorization: "Bearer test-static-token-0123456789" },
      payload: { screenId: "bots.talk", capabilities: { platform: "ios", appVersion: "1.0.0", components: ["BotsKit"], device: { formFactor: "phone", width: 390, height: 844 }, ...(off ? { off } : {}) } },
    });
    it("draws bots.talk through its fallback when the phone held it back, and as ever when it did not", async () => {
      const held = await ask(["bots.talk"]);
      expect(held.statusCode).toBe(200);
      const root = held.json().root;
      expect(root.fallback).toBeDefined();
      expect(root.fallback.type).toBe(root.type);
      expect(root.fallback.children?.length).toBe(root.children?.length);
      const plain = await ask();
      expect(plain.json().root.fallback).toBeUndefined();
    });
  });
});
