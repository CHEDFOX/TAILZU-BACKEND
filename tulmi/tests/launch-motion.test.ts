/**
 * The phone's launch motion (experience/phone/launch.ts, shared/launch/launch.json): the file passes the app's rules and
 * the check finds what would not (an unknown field, name or function, a part that is not one, too many names); the
 * launch served is the file's or a pushed one with a higher v; a phone's bootstrap carries it whole and a desktop's does
 * not; the routes serve it and only the admin pushes or takes one back. When the app's repo sits beside this one, its
 * own compiler plays the same file.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const CONTROL = mkdtempSync(join(tmpdir(), "tz-launch-"));
const ENV = {
  CONTROL_DIR: CONTROL, ADMIN_SECRET: "launch-admin-secret-long-enough-0123456789",
  OPENROUTER_API_KEY: "test-openrouter-key", OPENAI_API_KEY: "test-openai-key", STT_PROVIDER: "openai", DEV_SKIP_AUTH: "true",
};
Object.assign(process.env, ENV);

// eslint-disable-next-line import/first
import { resetConfigForTests } from "../src/config.js";
// eslint-disable-next-line import/first
import {
  activeGlasses, activeLaunch, checkGlasses, checkLaunch, dropPushedLaunch, launchFlags, pushGlasses, pushLaunch, pushedGlassesFile, pushedLaunchFile,
  resetLaunchForTests, type LaunchSpec,
} from "../src/experience/phone/launch.js";
// eslint-disable-next-line import/first
import {
  activeFace, checkFace, dropPushedFace, faceBox, faceLanding, faceRig, pushFace, pushedFaceFile, type FaceSpec,
} from "../src/experience/phone/launchFace.js";
// eslint-disable-next-line import/first
import { registerLaunchRoutes } from "../src/routes/app/launchMotion.js";
// eslint-disable-next-line import/first
import { buildBootstrap } from "../src/experience/bootstrap/bootstrap.js";

const FILE = new URL("../../shared/launch/launch.json", import.meta.url);
const launch = (): LaunchSpec => JSON.parse(readFileSync(FILE, "utf8"));

beforeEach(() => {
  Object.assign(process.env, ENV);
  resetConfigForTests();
  rmSync(pushedLaunchFile(), { force: true });
  rmSync(pushedGlassesFile(), { force: true });
  rmSync(pushedFaceFile(), { force: true });
  rmSync(join(CONTROL, "launch-art"), { recursive: true, force: true });
  resetLaunchForTests();
});
afterAll(() => rmSync(CONTROL, { recursive: true, force: true }));

describe("the launch", () => {
  it("the file passes every rule", () => {
    expect(checkLaunch(launch())).toEqual([]);
  });

  it("finds what the app would not play", () => {
    const c = launch();
    const errs = checkLaunch({
      ...c, tail: 1, format: 2, length: 0,
      head: { dy: "wobble(t)", tail: 1 }, bar: { dy: "nobody + 1" }, strip: { let: [["x", "1"]] },
      gloves: { ...c.gloves, let: Array.from({ length: 12 }, (_, i) => [`g${i}`, "1"]) },
    });
    for (const want of ["tail: not something a launch has", "format: 1", "length: ms, up to 10000", "head.dy: unknown function wobble",
      "head.tail: not something the head has (dy, sway, sq, shut, shown)", "bar.dy: unknown name nobody", "strip.let: a new name and an expression"]) {
      expect(errs).toContain(want);
    }
    expect(errs.some((e) => e.startsWith("gloves: at most 32 names"))).toBe(true);
    expect(checkLaunch("x")).toEqual(["a launch: an object"]);
  });

  it("refuses a top-level let named like a part's own name, as the app does", () => {
    // The app compiles a launch's lets AGAIN FOR EACH PART, with that part's names already in its slots, so
    // `let side` or `let i` makes it throw the whole launch away (launchCore.ts launchLets). Checking them
    // against the common names alone let the server publish one no phone would play.
    const small = { v: 1, length: 900, pinchAt: 400 };
    for (const name of ["side", "cx", "half", "i", "n", "x", "d"]) {
      // The name is said, as launchCore.ts says it, so whoever pushed the launch knows which let to rename.
      expect(checkLaunch({ ...small, let: [["hundred", "100"], [name, "1"]] }), name)
        .toContain(`launch.let: a new name and an expression (${name} is already a name here)`);
    }
    // A name of its own still works, and is still readable inside a part.
    expect(checkLaunch({ ...small, let: [["hundred", "100"]], bar: { dy: "hundred * 0" } })).toEqual([]);
    // A top-level FORMULA may read only the common names: the bar and the head have no `side` or `i`, so the app
    // refuses `side * 0` there ("unknown name side") even though the gloves could compile it. Checked against the
    // phone itself: launchCore.ts launchMotion refuses all seven and plays `t * 0` and `barTop * 0`.
    for (const name of ["side", "cx", "half", "i", "n", "x", "d"]) {
      expect(checkLaunch({ ...small, let: [["k", `${name} * 0`]] }).length, name).toBeGreaterThan(0);
    }
    for (const name of ["t", "barTop", "mid", "Z"]) {
      expect(checkLaunch({ ...small, let: [["k", `${name} * 0`]] }), name).toEqual([]);
    }
    // And the file itself, whose lets are real, still passes.
    expect(checkLaunch(launch())).toEqual([]);
  });
});

describe("served, pushed and carried", () => {
  it("a pushed launch with a higher v is served, kept, and taken back", () => {
    const c = launch();
    expect(activeLaunch()?.v).toBe(c.v);
    expect(pushLaunch({ ...c })).toMatchObject({ ok: false, status: 409 });
    expect(pushLaunch({ ...c, v: c.v + 1, head: { dy: "boom(" } })).toMatchObject({ ok: false, status: 400 });
    const next = { ...c, v: c.v + 1, length: 1800 };
    expect(pushLaunch(next, { dry: true })).toEqual({ ok: true, v: c.v + 1 });
    expect(activeLaunch()?.v, "a dry run keeps nothing").toBe(c.v);
    expect(pushLaunch(next)).toEqual({ ok: true, v: c.v + 1 });
    resetLaunchForTests();
    expect(activeLaunch()?.length, "kept across a restart").toBe(1800);
    dropPushedLaunch();
    expect(activeLaunch()?.v).toBe(c.v);
  });

  it("a phone's bootstrap carries it whole; a desktop's does not", () => {
    expect(launchFlags()).toEqual({ "app.launch": launch(), "app.splash.look": glasses() });
    const flags = (formFactor?: "desktop") => (buildBootstrap({ onboarded: true, ...(formFactor ? { formFactor } : {}) }).flags ?? {}) as Record<string, unknown>;
    expect(flags()["app.launch"]).toEqual(launch());
    expect(flags("desktop")["app.launch"]).toBeUndefined();
    expect(JSON.stringify(launch()).length, "small enough to ride every phone's bootstrap").toBeLessThan(8000);
  });

  it("GET /v1/launch serves it (an ETag, a 304); PUT and DELETE are the admin's", async () => {
    const app = Fastify();
    registerLaunchRoutes(app, { rateLimit: undefined });
    await app.ready();
    const c = launch();
    const got = await app.inject({ method: "GET", url: "/v1/launch" });
    expect(got.statusCode).toBe(200);
    expect(got.json().v).toBe(c.v);
    expect((await app.inject({ method: "GET", url: "/v1/launch", headers: { "if-none-match": String(got.headers.etag) } })).statusCode).toBe(304);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch", payload: { ...c, v: c.v + 1 } })).statusCode).toBe(401);
    const admin = { "x-admin-secret": ENV.ADMIN_SECRET };
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch", headers: admin, payload: { ...c, v: c.v + 1, bar: { dy: "x(" } } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch", headers: admin, payload: { ...c, v: c.v + 1 } })).json()).toMatchObject({ ok: true, v: c.v + 1 });
    expect((await app.inject({ method: "GET", url: "/v1/launch" })).json().v).toBe(c.v + 1);
    expect((await app.inject({ method: "DELETE", url: "/v1/admin/launch", headers: admin })).json()).toMatchObject({ ok: true, v: c.v });
    await app.close();
  });
});

const GLASSES = new URL("../../shared/launch/glasses.json", import.meta.url);
const glasses = () => JSON.parse(readFileSync(GLASSES, "utf8")) as Record<string, unknown> & { v: number };
const RIG = { size: 1200, points: 180, box: { x: 32, y: 378, w: 1136, h: 444 }, light: { x: 48, y: 339, w: 797, h: 518 },
  glass: { x: 40, y: 387, w: 1120, h: 426.1, rTop: 36.6, rBottom: 206.6 } };
/** A look with the least a look needs: both phases, timed. */
const bare = (v: number, more: Record<string, unknown> = {}) => ({ v, wait: { length: 2000 }, open: { length: 500 }, ...more });
const ART = { glass: "/v1/launch/art/glass-v1.png", light: "/v1/launch/art/streaks-v1.png", frame: "/v1/launch/art/frame-v1.png" };

describe("the glasses: today's launch, on the same path", () => {
  it("the file passes and is the build's own launch: no art; the motion as formulas, the dissolve", () => {
    const g = glasses();
    expect(checkGlasses(g)).toEqual([]);
    expect(g.art).toBeUndefined();
    expect(g).toMatchObject({ format: 2, enterMs: 420, wait: { length: 2800, hold: 200, first: 1600 }, open: { length: 700, after: 120, shown: "1 - ease" } });
    expect(activeGlasses()?.v).toBe(g.v);
  });

  it("finds what the app would not draw as written", () => {
    const v = 2;
    expect(checkGlasses(bare(v))).toEqual([]);
    expect(checkGlasses({ v, wait: { length: 2000 } })).toEqual(["open: { length, after, let, light, scale, shown, curtain }"]);
    expect(checkGlasses(bare(v, { colour: "red" }))).toEqual(["colour: not something the glasses have"]);
    expect(checkGlasses(bare(v, { format: 1 }))).toEqual(["format: 2"]);
    expect(checkGlasses(bare(v, { enterMs: 5000, off: "yes" }))).toHaveLength(2);
    expect(checkGlasses(bare(v, { wait: { length: 50 } }))).toEqual(["wait.length: 120 to 20000 ms"]);
    expect(checkGlasses(bare(v, { open: { length: 500, curtain: "1 - u" } }))).toHaveLength(1);
    expect(checkGlasses(bare(v, { open: { length: 500, wobble: 1 } }))).toEqual(["open.wobble: not something open has"]);
    expect(checkGlasses(bare(v, { open: { length: 500, let: [["e", "t/L"]], shown: "1 - e" } }))).toEqual(["open.let: e is a constant (pi, tau, e)"]);
    expect(checkGlasses(bare(v, { wait: { length: 2000, let: [["s", "sin(tau*t/L)"]], light: "40*s", scale: "1 + 0.02*s" } }))).toEqual([]);
    expect(checkGlasses(bare(v, { wait: { length: 2000, light: "require('fs')" } }))).not.toEqual([]);
    expect(checkGlasses(bare(v, { art: ART }))).toEqual(["rig: art needs its own geometry (launchRig.ts's shape)"]);
    expect(checkGlasses(bare(v, { art: { ...ART, frame: "http://plain.example.com/f.png" }, rig: RIG }))).toEqual(["art.frame: an https URL or a path on this server"]);
    expect(checkGlasses(bare(v, { art: ART, rig: { ...RIG, box: { x: 0, y: 0, w: 0, h: 1 } } }))).toEqual(["rig.box: { x, y, w, h } inside the picture"]);
    expect(checkGlasses(bare(v, { art: ART, rig: RIG }))).toEqual([]);
    expect(checkGlasses(bare(0))).toEqual(["v: a whole number, 1 or more"]);
    expect(checkGlasses([])).toEqual(["a glasses look is an object"]);
  });

  it("a pushed look with a higher v is served and carried by a phone's bootstrap, beside the motion; a desktop's has neither", () => {
    const g = glasses();
    const fade = { ...g, v: g.v + 1, open: { length: 300, shown: "1 - t/L" } };
    expect(pushGlasses({ ...g, off: true })).toMatchObject({ ok: false, status: 409 });
    expect(pushGlasses(fade, { dry: true })).toEqual({ ok: true, v: g.v + 1 });
    expect(activeGlasses()?.v).toBe(g.v);
    expect(pushGlasses(fade)).toEqual({ ok: true, v: g.v + 1 });
    resetLaunchForTests();
    expect(activeGlasses()).toMatchObject({ v: g.v + 1, open: { length: 300 } });
    expect(launchFlags()["app.splash.look"]).toMatchObject({ open: { shown: "1 - t/L" } });
    expect(launchFlags()["app.launch"]).toEqual(activeLaunch());
    const flags = (formFactor?: "desktop") => (buildBootstrap({ onboarded: true, ...(formFactor ? { formFactor } : {}) }).flags ?? {}) as Record<string, unknown>;
    expect(flags()["app.splash.look"]).toMatchObject({ v: g.v + 1, open: { length: 300 } });
    expect(flags("desktop")["app.splash.look"]).toBeUndefined();
  });

  it("the routes: the look and its art served to anyone, pushed and taken back only by the admin", async () => {
    const app = Fastify();
    registerLaunchRoutes(app, { rateLimit: undefined });
    await app.ready();
    const g = glasses(), admin = { "x-admin-secret": ENV.ADMIN_SECRET };
    const got = await app.inject({ method: "GET", url: "/v1/launch/glasses" });
    expect(got.json()).toMatchObject({ v: g.v });
    expect((await app.inject({ method: "GET", url: "/v1/launch/glasses", headers: { "if-none-match": String(got.headers.etag) } })).statusCode).toBe(304);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/glasses", payload: { v: g.v + 1 } })).statusCode).toBe(401);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/glasses", headers: admin, payload: { ...g, v: g.v + 1, open: { length: 300, shown: "x(" } } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/glasses", headers: admin, payload: { ...g, v: g.v + 1, art: ART, rig: RIG } })).json()).toMatchObject({ ok: true, v: g.v + 1 });
    expect((await app.inject({ method: "GET", url: "/v1/launch/glasses" })).json().art).toEqual(ART);
    expect((await app.inject({ method: "DELETE", url: "/v1/admin/launch/glasses", headers: admin })).json()).toMatchObject({ ok: true, v: g.v });
    // The art: the shipped files, served as PNGs; a pushed one over them; nothing that is not a name or not a PNG.
    const art = await app.inject({ method: "GET", url: "/v1/launch/art/frame-v1.png" });
    expect(art.statusCode).toBe(200);
    expect(art.headers["content-type"]).toBe("image/png");
    expect([...art.rawPayload.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
    for (const bad of ["../launch.json", "Frame.png", "frame.jpg", "nope.png"]) expect((await app.inject({ method: "GET", url: `/v1/launch/art/${encodeURIComponent(bad)}` })).statusCode).toBe(404);
    const png = readFileSync(new URL("../../shared/launch/art/frame-v1.png", import.meta.url));
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/art/frame-v2.png", headers: { "content-type": "image/png" }, payload: png })).statusCode).toBe(401);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/art/frame-v2.png", headers: { ...admin, "content-type": "image/png" }, payload: Buffer.from("<html>") })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/art/frame-v2.png", headers: { ...admin, "content-type": "image/png" }, payload: png })).json()).toEqual({ ok: true, bytes: png.length });
    expect((await app.inject({ method: "GET", url: "/v1/launch/art/frame-v2.png" })).rawPayload.equals(png)).toBe(true);
    expect((await app.inject({ method: "DELETE", url: "/v1/admin/launch/art/frame-v2.png", headers: admin })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "GET", url: "/v1/launch/art/frame-v2.png" })).statusCode).toBe(404);
    await app.close();
  });

  it("the shipped art is the app's own, byte for byte, when the app's repo sits beside this one", () => {
    const app = new URL("../../../TAILZU-FRONTEND/app/assets/launch/", import.meta.url);
    for (const [ours, theirs] of [["glass-v1.png", "glass.png"], ["streaks-v1.png", "streaks.png"], ["frame-v1.png", "frame.png"]] as const) {
      let other: Buffer;
      try { other = readFileSync(new URL(theirs, app)); } catch { return; }
      expect(readFileSync(new URL(`../../shared/launch/art/${ours}`, import.meta.url)).equals(other)).toBe(true);
    }
  });
});

// ===================================================================== the launch that ends on the bot's face (format 3)

const FACE_FILE = new URL("../../shared/launch/face.json", import.meta.url);
const face = () => JSON.parse(readFileSync(FACE_FILE, "utf8")) as FaceSpec;

describe("the face look (format 3): the glasses fly to Xobe's header and the head grows round them", () => {
  it("the file passes, and says where it ends: points from the screen's left and the safe area's top", () => {
    const f = face();
    expect(checkFace(f)).toEqual([]);
    expect(f).toMatchObject({ format: 3, wait: { length: 1300, hold: 200, first: 1500 }, open: { length: 2900, handAt: 1700 }, land: { x: 35, y: 30, width: 23.5 } });
    // The dissolve the app plays for Reduce Motion, and when what is under it has no face: format 2's opening.
    expect(f.calm).toEqual(glasses().open);
    expect(activeFace()?.v).toBe(f.v);
    expect(JSON.stringify(f).length, "small enough to ride every capable phone's bootstrap").toBeLessThan(4000);
  });

  it("finds what the app would not play", () => {
    const f = face(), at = (more: Record<string, unknown>) => checkFace({ ...f, ...more });
    expect(at({})).toEqual([]);
    expect(at({ format: 2 })).toEqual(["format: 3"]);
    expect(at({ colour: "red" })).toEqual(["colour: not something the face look has"]);
    // The head is the build's own, round the build's own glasses: no server art, no rig.
    expect(at({ art: ART })).toEqual(["art: not something the face look has"]);
    expect(at({ rig: RIG })).toEqual(["rig: not something the face look has"]);
    expect(at({ land: undefined })).toEqual(["land: { x, y, width }, points from the screen's left and the safe area's top"]);
    expect(at({ land: { x: 35, y: 30, width: 2 } })).toEqual(["land.width: 8 to 120 pt"]);
    expect(at({ land: { x: -1, y: 900, width: 23.5, z: 1 } })).toHaveLength(3);
    expect(at({ calm: undefined })).toHaveLength(1);
    // `end` is the landing's size, read in open only.
    expect(at({ open: { ...f.open, size: "lerp(1, end, 1)" } })).toEqual([]);
    expect(at({ wait: { ...f.wait, scale: "1 + end" } })).toEqual(["wait.scale: unknown name end"]);
    expect(at({ calm: { ...f.calm, shown: "end" } })).toEqual(["calm.shown: unknown name end"]);
    expect(at({ open: { ...f.open, handAt: 5000 } })).toEqual(["open.handAt: inside the phase (at most its length)"]);
    expect(at({ open: { ...f.open, fly: "go(" } }).length).toBeGreaterThan(0);
    expect(at({ open: { ...f.open, wobble: 1 } })).toEqual(["open.wobble: not something open has"]);
    expect(at({ open: { ...f.open, let: [["e", "t/L"]] } })).toContain("open.let: e is a constant (pi, tau, e)");
    expect(at({ open: { ...f.open, length: 10 } })).toContain("open.length: 200 to 8000 ms");
    expect(at({ open: { ...f.open, fly: "require('fs')" } })).not.toEqual([]);
    expect(checkFace({ ...f, v: 0 })).toEqual(["v: a whole number, 1 or more"]);
    expect(checkFace([])).toEqual(["a face look is an object"]);
  });

  it("is served to a build that says LaunchFace only: every other build keeps format 2, byte for byte", () => {
    const g = glasses(), f = face();
    expect(launchFlags()["app.splash.look"]).toEqual(g);
    expect(launchFlags(false)["app.splash.look"]).toEqual(g);
    // A LaunchFace-only build (the ones in people's hands) lands on the face at the top centre of ITS screen: the centre
    // landing as points from its left (half its width), and no `center` key. Told no width, it gets the glasses, which dissolve.
    const { center, ...rest } = f;
    const left = { ...rest, land: { x: 196.5, y: center!.y, width: center!.width } };
    expect(launchFlags(true, false, 393)["app.splash.look"]).toEqual(left);
    expect(launchFlags(true)["app.splash.look"]).toEqual(g);
    expect(launchFlags(true, false)["app.splash.look"]).toEqual(g);
    // A screen too wide for the app's 0..400 points (a tablet) gets the glasses too, rather than a flight to the wrong place.
    expect(launchFlags(true, false, 1024)["app.splash.look"]).toEqual(g);
    // The older motion rides along for the builds that play it, whatever the look.
    expect(launchFlags(true)["app.launch"]).toEqual(activeLaunch());
    const flags = (o: { launchFace?: boolean; botFaces?: boolean; formFactor?: "desktop" } = {}) => (buildBootstrap({ onboarded: true, ...o }).flags ?? {}) as Record<string, unknown>;
    expect(flags()["app.splash.look"]).toEqual(g);
    expect(flags({ launchFace: false })["app.splash.look"]).toEqual(g);
    expect(flags({ launchFace: true, screenWidth: 393 } as never)["app.splash.look"]).toEqual(left);
    expect(flags({ launchFace: true })["app.splash.look"]).toEqual(g);
    expect(flags({ launchFace: false, botFaces: true })["app.splash.look"], "BotFaces alone is nothing").toEqual(g);
    expect(flags({ launchFace: true, formFactor: "desktop" })["app.splash.look"]).toBeUndefined();
    // 8.9.2's rule (control rules, shared/launch/rules) works on knobs that are not in the look: it stays as it was.
    expect(g).toMatchObject({ format: 2 });
  });

  it("serves the centre landing as it is to a build that says LaunchFace and BotFaces, as `land`, without a `center` key", () => {
    const f = face(), { center, ...rest } = f;
    expect(center).toEqual({ x: 0, y: 30, width: 23.5, from: "center" });
    const both = launchFlags(true, true)["app.splash.look"] as Record<string, unknown>;
    expect(both).toEqual({ ...rest, land: center });
    expect(both).not.toHaveProperty("center");
    expect(launchFlags(false, true)["app.splash.look"]).toEqual(glasses());
    const flags = (o: { launchFace?: boolean; botFaces?: boolean }) => (buildBootstrap({ onboarded: true, ...o }).flags ?? {}) as Record<string, unknown>;
    expect(flags({ launchFace: true, botFaces: true })["app.splash.look"]).toEqual(both);
    expect((flags({ launchFace: true, screenWidth: 412 } as never)["app.splash.look"] as FaceSpec).land).toEqual({ x: 206, y: 30, width: 23.5 });
    expect(faceLanding(true)!.land).toEqual(center);
    // The left landing is not served to anyone now (every LaunchFace phone lands at the top centre), so there is none to draw at.
    expect(faceLanding()).toBeNull();
  });

  it("checks `from`: left or centre, and a centre x is from the middle (-200 to 200)", () => {
    const f = face(), at = (more: Record<string, unknown>) => checkFace({ ...f, ...more });
    expect(at({ land: { ...f.land, from: "left" } })).toEqual([]);
    expect(at({ land: { x: -20, y: 30, width: 23.5, from: "center" } })).toEqual([]);
    expect(at({ land: { x: 0, y: 30, width: 23.5, from: "right" } })).toContain('land.from: "left" or "center"');
    expect(at({ land: { x: -20, y: 30, width: 23.5 } })).toContain("land.x: 0 to 400 pt");
    expect(at({ land: { x: 250, y: 30, width: 23.5, from: "center" } })).toContain("land.x: -200 to 200 pt from the middle");
    expect(at({ land: { x: 0, y: 30, width: 23.5, from: "center", z: 1 } })).toContain("land.z: not one of x, y, width, from");
    expect(at({ center: { x: 0, y: 30, width: 23.5 } })).toContain('center.from: "center"');
    expect(at({ center: { ...f.center, y: 900 } })).toContain("center.y: 0 to 400 pt");
    expect(at({ center: 1 })).toEqual(["center: { x, y, width, from }, as land, from the screen's middle"]);
  });

  it("a pushed face look with a higher v is served and kept across a restart; taking it back serves the file's", () => {
    const f = face(), next = { ...f, v: f.v + 1, center: { ...f.center!, y: 31 } };
    expect(pushFace({ ...f })).toMatchObject({ ok: false, status: 409 });
    expect(pushFace({ ...next, open: { ...f.open, fly: "boom(" } })).toMatchObject({ ok: false, status: 400 });
    expect(pushFace(next, { dry: true })).toEqual({ ok: true, v: f.v + 1 });
    expect(activeFace()?.v, "a dry run keeps nothing").toBe(f.v);
    expect(pushFace(next)).toEqual({ ok: true, v: f.v + 1 });
    resetLaunchForTests();
    expect(activeFace()).toMatchObject({ v: f.v + 1, center: { y: 31 } });
    expect(launchFlags(true, false, 393)["app.splash.look"]).toMatchObject({ land: { y: 31 } });
    // The header's face follows what is served: one number moves the launch's landing and the face it lands on.
    expect(faceLanding(true)?.land.y).toBe(31);
    dropPushedFace();
    expect(activeFace()?.v).toBe(f.v);
  });

  it("a pushed face look that is not whole is never served: the file's stands", () => {
    // Checked again when read, so a damaged file on the control volume cannot reach a phone.
    writeFileSyncJson(pushedFaceFile(), { ...face(), v: 9, land: { x: 1 } });
    resetLaunchForTests();
    expect(activeFace()?.v, "the file's, the pushed one is not whole").toBe(face().v);
  });

  it("draws the header's face to the same numbers: the glass is land.width wide and its middle is at land, from art geometry the app generated", () => {
    const rig = faceRig()!, land = face().land;
    expect(rig).toMatchObject({ size: 1200, points: 180, glass: { w: 1120 }, head: { w: 2073.7, h: 2073.7 } });
    const b = faceBox(land, rig);
    // The glass's share of the picture, drawn at this size, is the landing's width.
    expect(b.w * (rig.glass.w / rig.head.w)).toBeCloseTo(land.width, 6);
    // And the picture's top left, from the glasses' middle, puts the middle back at the glass's own place in the picture.
    const s = b.w / rig.head.w, gx = rig.glass.x + rig.glass.w / 2, gy = rig.glass.y + rig.glass.h / 2;
    expect(-b.left / s + rig.head.x).toBeCloseTo(gx, 6);
    expect(-b.top / s + rig.head.y).toBeCloseTo(gy, 6);
    // The head's ring is 43.5 pt: the box the face PNG (44 pt at 1x) is drawn in.
    expect(b.w).toBeGreaterThan(43);
    expect(b.w).toBeLessThan(44);
  });

  it("the routes: the face look served to anyone, pushed and taken back only by the admin", async () => {
    const app = Fastify();
    registerLaunchRoutes(app, { rateLimit: undefined });
    await app.ready();
    const f = face(), admin = { "x-admin-secret": ENV.ADMIN_SECRET };
    const got = await app.inject({ method: "GET", url: "/v1/launch/face" });
    expect(got.json()).toMatchObject({ v: f.v, format: 3 });
    expect((await app.inject({ method: "GET", url: "/v1/launch/face", headers: { "if-none-match": String(got.headers.etag) } })).statusCode).toBe(304);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/face", payload: { ...f, v: f.v + 1 } })).statusCode).toBe(401);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/face", headers: admin, payload: { ...f, v: f.v + 1, open: { ...f.open, fly: "x(" } } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/face?dry=1", headers: admin, payload: { ...f, v: f.v + 1 } })).json()).toMatchObject({ ok: true, dry: true });
    expect((await app.inject({ method: "PUT", url: "/v1/admin/launch/face", headers: admin, payload: { ...f, v: f.v + 1 } })).json()).toMatchObject({ ok: true, v: f.v + 1 });
    expect((await app.inject({ method: "DELETE", url: "/v1/admin/launch/face", headers: admin })).json()).toMatchObject({ ok: true, v: f.v });
    await app.close();
  });

  it("the art's geometry is the app's own, when the app's repo sits beside this one", () => {
    let theirs: string;
    try { theirs = readFileSync(new URL("../../../TAILZU-FRONTEND/app/src/launch/launchRig.ts", import.meta.url), "utf8"); } catch { return; }
    const rig = faceRig()!, head = `head: { x: ${rig.head.x}, y: ${rig.head.y}, w: ${rig.head.w}, h: ${rig.head.h} }`;
    expect(theirs).toContain(head);
    expect(theirs).toContain(`glass: { x: ${rig.glass.x}, y: ${rig.glass.y}, w: ${rig.glass.w}, h: ${rig.glass.h}, rTop: ${rig.glass.rTop}, rBottom: ${rig.glass.rBottom} }`);
  });
});

/** A JSON file written where a pushed look is kept, as a hand might leave it. */
function writeFileSyncJson(path: string, body: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(body));
}
