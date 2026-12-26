/**
 * A PERSON'S OWN THINGS IN A SCENE (src/cinema/scene/{intake,things,assets,imagePy,blender}.ts, docs/cinema-3d.md 4f):
 *
 *   - Blender is started with an environment built from nothing: none of the server's variables get through, and the person's files are
 *     written under names of our making with only a short list of kinds
 *   - a file is held against its first bytes before Blender sees it: a .blend, a .gltf that points outside itself, a name that lies
 *   - the library keeps a model as the GLB the intake run wrote, an image as it came, under the person's own prefix; names are the scene's
 *     charset and unique; limits are settings; refusals are words; things go with the account
 *   - a scene names a model and an image; what it names is what is fetched; the script for it is written only when it is used
 *   - a door for each of those, and a person only ever reaches their own
 *
 * No Blender except the small block at the end, which runs the intake and a scene for real when Blender is on the machine.
 */
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Fastify from "fastify";
import multipart from "@fastify/multipart";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA_FILMS = "false"; });

const { blenderRunner, runnerEnv, blenderVersion } = await import("../src/cinema/scene/blender.js");
const { checkModelFile, checkImageFile, intakeScript, takeInModel, IntakeError, sizeLine } = await import("../src/cinema/scene/intake.js");
const { MemoryAssetStore, libraryKey } = await import("../src/cinema/scene/assets.js");
const { Things, ThingError, thingName } = await import("../src/cinema/scene/things.js");
const { namesIn, filesFor } = await import("../src/cinema/scene/library.js");
const { checkScene } = await import("../src/cinema/scene/check.js");
const { scriptFor } = await import("../src/cinema/scene/script.js");
const { SceneService } = await import("../src/cinema/scene/service.js");
const { MemorySceneStore } = await import("../src/cinema/scene/store.js");
const { MemoryBlobStore } = await import("../src/media/blob.js");
const { registerCinemaRoutes } = await import("../src/routes/bots/cinema.js");
const { ownerOfKey } = await import("../src/cinema/media.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");
type Node = import("../../shared/types/sdui.js").Node;
import type { Render, RenderJob } from "../src/cinema/scene/ports.js";
import type { CinemaService } from "../src/cinema/service.js";

const ME = "dev-user";
const YOU = "someone-else";

// ------------------------------------------------------------------------------------------------------------------- bytes to hand

/** The smallest real binary glTF: magic, version 2, total length, then its scene as one JSON chunk, padded with spaces. */
const glb = (extra = 40): Buffer => {
  const b = Buffer.alloc(20 + extra, " ");
  b.writeUInt32LE(extra, 12);
  b.writeUInt32LE(0x4e4f534a, 16);
  b.write("{}", 20, "latin1");
  b.write("glTF", 0, "latin1");
  b.writeUInt32LE(2, 4);
  b.writeUInt32LE(b.length, 8);
  return b;
};
const gltf = (o: unknown = { asset: { version: "2.0" }, buffers: [{ uri: "data:application/octet-stream;base64,AAAA", byteLength: 3 }] }): Buffer => Buffer.from(JSON.stringify(o));
const obj = Buffer.from("# a cube\nv 0 0 0\nv 1 0 0\nv 1 1 0\nf 1 2 3\n");
const stlAscii = Buffer.from("solid cube\n facet normal 0 0 1\n  outer loop\n   vertex 0 0 0\n   vertex 1 0 0\n   vertex 1 1 0\n  endloop\n endfacet\nendsolid cube\n");
const stlBinary = (): Buffer => { const b = Buffer.alloc(84 + 50 * 2); b.writeUInt32LE(2, 80); return b; };
const ply = Buffer.from("ply\nformat ascii 1.0\nelement vertex 3\nend_header\n0 0 0\n1 0 0\n1 1 0\n");
const fbx = Buffer.concat([Buffer.from("Kaydara FBX Binary  \0", "latin1"), Buffer.alloc(40)]);
const blend = Buffer.concat([Buffer.from("BLENDER-v400"), Buffer.alloc(60)]);

/** A PNG header with the colour type at byte 25 (6: with alpha), at the size given. */
const png = (w = 64, h = 32, colour = 6): Buffer => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  b[24] = 8;
  b[25] = colour;
  return b;
};

// ------------------------------------------------------------------------------------------------------------------- the runner

/** A "blender" that is a shell script: it prints what it was given and writes one picture, so the runner's whole job can be looked at. */
function fakeBlender(body: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), "fake-blender-"));
  const bin = path.join(dir, "blender");
  writeFileSync(bin, `#!/bin/sh\nprintf x > "$CINEMA_OUT/f_0001.png"\n${body}\n`);
  chmodSync(bin, 0o755);
  return bin;
}

describe("Blender is started with a bare environment", () => {
  it("builds it from nothing: only what the render needs, every path inside the render's own folder", () => {
    const e = runnerEnv("/w/cinema-abc", "/w/cinema-abc/out", { chair: "/w/cinema-abc/in/01-chair.glb" });
    expect(Object.keys(e).sort()).toEqual(["CINEMA_ASSETS", "CINEMA_OUT", "HOME", "LANG", "PATH", "PYTHONUNBUFFERED", "TMPDIR"]);
    expect(e.HOME.startsWith("/w/cinema-abc/")).toBe(true);
    expect(e.TMPDIR.startsWith("/w/cinema-abc/")).toBe(true);
    expect(JSON.parse(e.CINEMA_ASSETS)).toEqual({ chair: "/w/cinema-abc/in/01-chair.glb" });
  });

  it("really runs it that way: a secret in the server's environment never reaches the process", async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "do-not-leak-1";
    process.env.OPENROUTER_API_KEY = "do-not-leak-2";
    process.env.AWS_SECRET_ACCESS_KEY = "do-not-leak-3";
    try {
      const run = blenderRunner({ bin: fakeBlender("env"), workDir: mkdtempSync(path.join(tmpdir(), "work-")) });
      const out = await run({ script: "# nothing", move: false, timeoutMs: 10_000 });
      expect(out.ok).toBe(true);
      expect(out.log).not.toMatch(/do-not-leak/);
      expect(out.log).not.toMatch(/SUPABASE|OPENROUTER|AWS_|NODE_ENV|DEV_SKIP_AUTH|GROQ/);
      const names = out.log.split("\n").map((l) => l.split("=")[0]!).filter((n) => /^[A-Z_][A-Z0-9_]*$/.test(n));
      // The shell adds PWD (and OLDPWD, _ , SHLVL) of its own; nothing of ours is among them.
      const ours = names.filter((n) => !["PWD", "OLDPWD", "_", "SHLVL"].includes(n));
      expect(ours.sort()).toEqual(["CINEMA_ASSETS", "CINEMA_OUT", "HOME", "LANG", "PATH", "PYTHONUNBUFFERED", "TMPDIR"]);
    } finally {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      delete process.env.AWS_SECRET_ACCESS_KEY;
    }
  });

  it("writes a person's files into the render's folder under names of our making, with kinds from a short list", async () => {
    // The fake lists the folder the files were written to and what the script is told, then the run is over.
    const run = blenderRunner({ bin: fakeBlender(`ls "$CINEMA_OUT/../in"; echo "ASSETS=$CINEMA_ASSETS"; echo "HOME=$HOME"`), workDir: mkdtempSync(path.join(tmpdir(), "work-")) });
    const out = await run({
      script: "# nothing", move: false, timeoutMs: 10_000,
      assets: { "sky-studio": "/ours/studio.exr" },
      files: {
        chair: { bytes: Buffer.from("a"), ext: "glb" },
        "../../etc/passwd": { bytes: Buffer.from("b"), ext: "png" },
        "sky-studio": { bytes: Buffer.from("c"), ext: "png" },
        "evil.sh": { bytes: Buffer.from("d"), ext: "sh" },
        blendfile: { bytes: Buffer.from("e"), ext: "blend" },
        sneaky: { bytes: Buffer.from("f"), ext: "png/../x" },
        odd: { bytes: Buffer.from("g"), ext: "PNG" },
      },
    });
    expect(out.ok).toBe(true);
    const listed = out.log.split("\n").filter((l) => /^\d\d-.*\.[a-z]+$/.test(l));
    // Only the four of a listed kind were written (the clash is written too; it is just never the one named): every name is ours (a number, then letters, digits and dashes), no slash, no dot but the kind's.
    expect(listed.length).toBe(4);
    for (const f of listed) expect(f).toMatch(/^\d\d-[A-Za-z0-9_-]+\.(glb|png)$/);
    const assets = JSON.parse(/ASSETS=(\{.*\})/.exec(out.log)![1]!) as Record<string, string>;
    // Our own asset wins a clash with a person's file of the same name.
    expect(assets["sky-studio"]).toBe("/ours/studio.exr");
    expect(assets.chair).toMatch(/\/in\/01-chair\.glb$/);
    for (const p of Object.values(assets)) expect(p).not.toContain("..");
    expect(Object.keys(assets).some((k) => /sh$|blend/.test(k))).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------------------------- the first bytes

describe("a file is held against its first bytes before Blender sees it", () => {
  it("takes each kind it says it takes", () => {
    expect(checkModelFile("chair.glb", glb()).ext).toBe("glb");
    expect(checkModelFile("chair.gltf", gltf()).ext).toBe("gltf");
    expect(checkModelFile("chair.OBJ", obj).ext).toBe("obj");
    expect(checkModelFile("chair.stl", stlAscii).ext).toBe("stl");
    expect(checkModelFile("chair.stl", stlBinary()).ext).toBe("stl");
    expect(checkModelFile("chair.ply", ply).ext).toBe("ply");
    expect(checkModelFile("chair.fbx", fbx).ext).toBe("fbx");
  });

  it("refuses a .blend in words, by its name and by its bytes under any other name", () => {
    expect(() => checkModelFile("chair.blend", blend)).toThrow(/Blender file.*scripts/);
    expect(() => checkModelFile("chair.glb", blend)).toThrow(/Blender file/);
    expect(() => checkModelFile("chair.obj", blend)).toThrow(/Blender file/);
  });

  it("refuses a name that lies, in words", () => {
    expect(() => checkModelFile("chair.glb", obj)).toThrow(/not really a \.glb/);
    expect(() => checkModelFile("chair.obj", glb())).toThrow(/not really a \.obj/);
    expect(() => checkModelFile("chair.stl", Buffer.from("hello there"))).toThrow(/not really a \.stl/);
    expect(() => checkModelFile("chair.fbx", glb())).toThrow(/not really a \.fbx/);
    expect(() => checkModelFile("chair.gltf", Buffer.from("not json {"))).toThrow(/not really a \.gltf/);
    expect(() => checkModelFile("chair.ply", obj)).toThrow(/not really a \.ply/);
  });

  it("refuses anything else, and an empty file, and a .glb cut short", () => {
    expect(() => checkModelFile("run.exe", Buffer.from("MZ"))).toThrow(/can't take a \.exe/);
    expect(() => checkModelFile("noext", obj)).toThrow(/could not tell/);
    expect(() => checkModelFile("a.glb", Buffer.alloc(0))).toThrow(/empty|not really/);
    const cut = glb(); cut.writeUInt32LE(99_999, 8);
    expect(() => checkModelFile("a.glb", cut)).toThrow(/cut short/);
  });

  it("refuses a .gltf that points at files beside it, and takes one with everything embedded", () => {
    expect(() => checkModelFile("a.gltf", gltf({ asset: { version: "2.0" }, buffers: [{ uri: "a.bin", byteLength: 3 }] }))).toThrow(/other files/);
    expect(() => checkModelFile("a.gltf", gltf({ asset: { version: "2.0" }, buffers: [], images: [{ uri: "http://x.test/a.png" }] }))).toThrow(/other files/);
    expect(() => checkModelFile("a.gltf", gltf({ asset: { version: "2.0" }, images: [{ uri: "../../secret.png" }] }))).toThrow(/other files/);
    expect(checkModelFile("a.gltf", gltf({ asset: { version: "2.0" }, images: [{ bufferView: 0 }] })).ext).toBe("gltf");
  });

  it("a hostile name never decides anything: only its last dot-kind is read, and no part of it is echoed as a path", () => {
    expect(checkModelFile("../../../etc/passwd/../chair.glb", glb()).ext).toBe("glb");
    try { checkModelFile("x.<script>alert(1)</script>", obj); } catch (e) { expect(String((e as Error).message)).not.toContain("<"); }
  });

  it("images: PNG, JPEG and WebP by their bytes, their size and whether any is see-through", () => {
    expect(checkImageFile("logo.png", png(512, 256, 6))).toMatchObject({ ext: "png", width: 512, height: 256, alpha: true });
    expect(checkImageFile("tile.png", png(256, 256, 2))).toMatchObject({ alpha: false });
    expect(() => checkImageFile("logo.jpg", png())).toThrow(/really a PNG/);
    expect(() => checkImageFile("a.png", Buffer.from("GIF89a....................................."))).toThrow(/PNG, JPEG or WebP/);
    expect(() => checkImageFile("a.png", png(20_000, 20_000))).toThrow(/more than I can use/);
    expect(() => checkImageFile("a.png", Buffer.alloc(0))).toThrow(/empty/);
    const webp = Buffer.alloc(40); webp.write("RIFF", 0); webp.write("WEBP", 8); webp.write("VP8X", 12); webp[20] = 0x10; webp.writeUIntLE(99, 24, 3); webp.writeUIntLE(49, 27, 3);
    expect(checkImageFile("a.webp", webp)).toMatchObject({ ext: "webp", width: 100, height: 50, alpha: true });
  });
});

// ------------------------------------------------------------------------------------------------------------------- the intake script

describe("the intake script is ours", () => {
  it("is the same text for the same kind, puts in only the kind and our numbers, and never the file's own name", () => {
    expect(intakeScript("glb")).toBe(intakeScript("glb"));
    for (const k of ["glb", "gltf", "obj", "stl", "ply", "fbx"] as const) {
      const s = intakeScript(k);
      expect(s).toContain("ASSETS.get(\"upload\")");
      expect(s).toContain("MAX_TRIS = 2000000");
    }
    // A kind that is not on the list becomes the first one, never text of the caller's.
    expect(intakeScript("x\"; import os #" as never)).toContain("import_scene.gltf");
    expect(intakeScript("x\"; import os #" as never)).not.toContain("import os #");
    // Both import paths of a version are tried, so one script serves 3.4 and 4.0.
    expect(intakeScript("obj")).toContain("wm.obj_import");
    expect(intakeScript("obj")).toContain("import_scene.obj");
  });

  it("reads what the run said and puts a refusal in words (a render that is a fake here)", async () => {
    const said = (line: string, o: { glb?: boolean } = {}): Render => async () => ({
      ok: true, shots: [{ frame: 1, bytes: Buffer.from("png"), mime: "image/png" }], ms: 5, log: `noise\n${line}`, ...(o.glb === false ? {} : { glb: Buffer.from("GLB") }),
    });
    const ok = await takeInModel(said('cinema-intake: {"ok": true, "tris": 84, "parts": 1, "size": [0.5, 0.505, 0.91], "thumb": true}'), { bytes: glb(), ext: "glb" });
    expect(ok).toMatchObject({ tris: 84, size: [0.5, 0.505, 0.91] });
    expect(ok.thumb?.toString()).toBe("png");
    expect(sizeLine(ok.size)).toBe("0.5 x 0.505 x 0.91 m");
    const noThumb = await takeInModel(said('cinema-intake: {"ok": true, "tris": 1, "parts": 1, "size": [1, 1, 1], "thumb": false}'), { bytes: glb(), ext: "glb" });
    expect(noThumb.thumb).toBeNull();
    await expect(takeInModel(said('cinema-intake: {"refused": "tris", "tris": 3400000, "parts": 4}'), { bytes: glb(), ext: "glb" })).rejects.toThrow(/3\.4 million triangles.*up to 2\.0 million/);
    await expect(takeInModel(said('cinema-intake: {"refused": "parts", "tris": 5, "parts": 9000}'), { bytes: glb(), ext: "glb" })).rejects.toThrow(/9000 separate parts/);
    await expect(takeInModel(said('cinema-intake: {"error": "empty"}'), { bytes: glb(), ext: "glb" })).rejects.toThrow(/nothing to see/);
    await expect(takeInModel(said('cinema-intake: {"error": "import", "why": "/srv/secret/path"}'), { bytes: glb(), ext: "glb" })).rejects.toThrow(/could not open that file as a \.glb/);
    // A reason from Blender (which may name a path) is never what a person is shown.
    await expect(takeInModel(said('cinema-intake: {"error": "import", "why": "/srv/secret/path"}'), { bytes: glb(), ext: "glb" })).rejects.not.toThrow(/srv/);
    await expect(takeInModel(said('cinema-intake: {"ok": true, "tris": 1, "parts": 1, "size": [1,1,1], "thumb": true}', { glb: false }), { bytes: glb(), ext: "glb" })).rejects.toThrow(/clean copy/);
    await expect(takeInModel(async () => ({ ok: false, error: "it stopped with code 9", ms: 1, log: "Traceback ... /srv/x" }), { bytes: glb(), ext: "glb" })).rejects.toBeInstanceOf(IntakeError);
  });

  it("hands the run the file as `upload` of its own kind, and asks for the GLB back", async () => {
    let seen: RenderJob | null = null;
    await takeInModel(async (j) => { seen = j; return { ok: false, error: "x", ms: 1, log: "" }; }, { bytes: obj, ext: "obj" }).catch(() => undefined);
    expect(seen!.files).toEqual({ upload: { bytes: obj, ext: "obj" } });
    expect(seen!.wantGlb).toBe(true);
    expect(seen!.timeoutMs).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------------------------------------------------------------- the library

/** A runner that takes any model in as an 84-triangle, half-metre thing, and counts its runs. */
function takes(over: Partial<{ line: string; glb: Buffer }> = {}): { render: Render; runs: RenderJob[] } {
  const runs: RenderJob[] = [];
  return {
    runs,
    render: async (job) => {
      runs.push(job);
      return {
        ok: true, shots: [{ frame: 1, bytes: Buffer.from("thumb"), mime: "image/png" }], glb: over.glb ?? Buffer.from("OUR-GLB"), ms: 7,
        log: over.line ?? 'cinema-intake: {"ok": true, "tris": 84, "parts": 1, "size": [0.52, 0.55, 0.91], "thumb": true}',
      };
    },
  };
}

function things(o: { limits?: Partial<{ modelBytes: number; imageBytes: number; most: number }>; render?: Render; blobs?: InstanceType<typeof MemoryBlobStore> | null } = {}) {
  const store = new MemoryAssetStore();
  const blobs = o.blobs === null ? null : (o.blobs ?? new MemoryBlobStore());
  const t = takes();
  let n = 0;
  const svc = new Things({
    store, blobs, render: o.render ?? t.render,
    limits: () => ({ modelBytes: 60 * 1048576, imageBytes: 20 * 1048576, most: 200, ...(o.limits ?? {}) }),
    id: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, now: () => 1_000 + n,
  });
  return { svc, store, blobs: blobs as InstanceType<typeof MemoryBlobStore>, runs: t.runs };
}

describe("the library", () => {
  it("takes a model in, keeps OUR GLB and its picture under the person's own prefix, and never the file they sent", async () => {
    const { svc, blobs, runs } = things();
    const r = await svc.addModel(ME, { filename: "My Chair.OBJ", bytes: obj });
    expect(r).toMatchObject({ name: "my-chair", kind: "model", ext: "glb", tris: 84, bounds: [0.52, 0.55, 0.91], detail: "0.52 x 0.55 x 0.91 m" });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.files!.upload!.ext).toBe("obj");
    expect(r.fileKey).toBe(libraryKey(ME, r.id, "model.glb"));
    expect(r.fileKey.startsWith(`c/${ME}/lib/`)).toBe(true);
    expect(ownerOfKey(r.fileKey)).toBe(ME);
    expect((await blobs.get(r.fileKey))!.toString()).toBe("OUR-GLB");
    expect((await blobs.get(r.thumbKey!))!.toString()).toBe("thumb");
    // What was sent is not kept anywhere.
    expect([...blobs.objects.values()].some((o) => o.data.equals(obj))).toBe(false);
  });

  it("takes an image as it came, with its size and whether it is see-through for the scene model", async () => {
    const { svc, blobs, runs } = things();
    const r = await svc.addImage(ME, { filename: "Red Logo.png", bytes: png(512, 256, 6) });
    expect(r).toMatchObject({ name: "red-logo", kind: "image", ext: "png", detail: "image 512 x 256 px, transparent", thumbKey: null });
    expect(runs).toHaveLength(0);
    expect((await blobs.get(r.fileKey))!.equals(png(512, 256, 6))).toBe(true);
  });

  it("names are the scene's charset and unique for a person: one given must be free, one made from the file is made free", async () => {
    const { svc } = things();
    expect(thingName("  Café  Chair #2! ")).toBe("caf-chair-2");
    expect(thingName("a".repeat(80))).toHaveLength(40);
    const a = await svc.addModel(ME, { filename: "chair.glb", bytes: glb() });
    const b = await svc.addModel(ME, { filename: "chair.glb", bytes: glb() });
    expect([a.name, b.name]).toEqual(["chair", "chair-2"]);
    await expect(svc.addModel(ME, { filename: "x.glb", bytes: glb(), name: "Chair" })).rejects.toThrow(/already have something called chair/);
    await expect(svc.addImage(ME, { filename: "x.png", bytes: png(), name: "chair" })).rejects.toThrow(/already have something called chair/);
    await expect(svc.addModel(ME, { filename: "x.glb", bytes: glb(), name: "!!!" })).rejects.toThrow(/letters or numbers/);
    // Another person's names are their own.
    expect((await svc.addModel(YOU, { filename: "chair.glb", bytes: glb() })).name).toBe("chair");
  });

  it("holds the limits as settings, in words: a model's size, an image's size, how many things", async () => {
    const { svc } = things({ limits: { modelBytes: 100, imageBytes: 50, most: 2 } });
    await expect(svc.addModel(ME, { filename: "big.glb", bytes: glb(500) })).rejects.toThrow(/over 0 MB|over \d+ MB/);
    await expect(svc.addImage(ME, { filename: "big.png", bytes: Buffer.concat([png(), Buffer.alloc(100)]) })).rejects.toThrow(/too|over/);
    const small = things({ limits: { most: 2 } });
    await small.svc.addModel(ME, { filename: "a.glb", bytes: glb() });
    await small.svc.addImage(ME, { filename: "b.png", bytes: png() });
    await expect(small.svc.addModel(ME, { filename: "c.glb", bytes: glb() })).rejects.toThrow(/2 things in your library.*Delete some/);
    // The defaults are the ones in the brief.
    const lim = new Things({ store: new MemoryAssetStore(), blobs: null, render: takes().render }).limits();
    expect(lim).toEqual({ modelBytes: 50 * 1048576, imageBytes: 20 * 1048576, most: 200 });
  });

  it("refuses in words, never a code, and keeps nothing when it refuses", async () => {
    const { svc, store, blobs } = things();
    for (const [f, b] of [["a.blend", blend], ["a.glb", obj], ["a.exe", glb()], ["a.gltf", gltf({ asset: { version: "2.0" }, buffers: [{ uri: "a.bin" }] })]] as const) {
      const err = await svc.addModel(ME, { filename: f, bytes: b }).catch((e) => e as Error);
      expect(err).toBeInstanceOf(ThingError);
      expect((err as Error).message).toMatch(/^[A-Z].*[.]$/);
      expect((err as Error).message).not.toMatch(/\b(code|error|exception|undefined|null)\b/i);
    }
    const heavy = things({ render: takes({ line: 'cinema-intake: {"refused": "tris", "tris": 5000000, "parts": 1}' }).render });
    await expect(heavy.svc.addModel(ME, { filename: "h.glb", bytes: glb() })).rejects.toThrow(/5\.0 million triangles/);
    expect(await store.list(ME)).toHaveLength(0);
    expect(blobs.objects.size).toBe(0);
    expect(heavy.blobs.objects.size).toBe(0);
  });

  it("one intake at a time per person", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const slow: Render = async () => { await gate; return { ok: true, shots: [{ frame: 1, bytes: Buffer.from("t"), mime: "image/png" }], glb: Buffer.from("G"), ms: 1, log: 'cinema-intake: {"ok": true, "tris": 1, "parts": 1, "size": [1,1,1], "thumb": true}' }; };
    const { svc } = things({ render: slow });
    const first = svc.addModel(ME, { filename: "a.glb", bytes: glb() });
    await new Promise((r) => setTimeout(r, 5));
    await expect(svc.addModel(ME, { filename: "b.glb", bytes: glb() })).rejects.toThrow(/still taking your last file in/);
    release();
    await first;
  });

  it("renames and deletes, only their own; delete takes the files", async () => {
    const { svc, store, blobs } = things();
    const a = await svc.addModel(ME, { filename: "a.glb", bytes: glb() });
    const b = await svc.addImage(ME, { filename: "b.png", bytes: png() });
    expect((await svc.rename(ME, a.id, "Armchair")).name).toBe("armchair");
    await expect(svc.rename(ME, a.id, "b")).rejects.toThrow(/already have something called b/);
    await expect(svc.rename(YOU, a.id, "mine")).rejects.toThrow(/isn't in your library/);
    await expect(svc.remove(YOU, a.id)).rejects.toThrow(/isn't in your library/);
    await svc.remove(ME, a.id);
    expect(await store.get(ME, a.id)).toBeNull();
    expect(await blobs.get(a.fileKey)).toBeNull();
    expect(await blobs.get(a.thumbKey!)).toBeNull();
    expect(await blobs.get(b.fileKey)).not.toBeNull();
  });

  it("is the Library the build loop is handed: names with a line that says what each is, and the bytes behind a name", async () => {
    const { svc } = things();
    await svc.addModel(ME, { filename: "chair.glb", bytes: glb() });
    await svc.addImage(ME, { filename: "logo.png", bytes: png(512, 256, 6) });
    await svc.addModel(YOU, { filename: "theirs.glb", bytes: glb() });
    const lib = await svc.libraryFor(ME);
    expect(lib.list.map((l) => l.name).sort()).toEqual(["chair", "logo"]);
    expect(lib.list.find((l) => l.name === "chair")).toEqual({ name: "chair", kind: "model", note: "chair: 0.52 x 0.55 x 0.91 m" });
    expect(lib.list.find((l) => l.name === "logo")!.note).toBe("logo: image 512 x 256 px, transparent");
    expect((await lib.fetch("chair"))!.ext).toBe("glb");
    expect((await lib.fetch("chair"))!.bytes.toString()).toBe("OUR-GLB");
    expect((await lib.fetch("logo"))!.ext).toBe("png");
    expect(await lib.fetch("theirs")).toBeNull();
    expect(await lib.fetch("nothing")).toBeNull();
  });

  it("with no bucket it says so rather than losing the file", async () => {
    const { svc } = things({ blobs: null });
    await expect(svc.addImage(ME, { filename: "a.png", bytes: png() })).rejects.toThrow(/can't keep files/);
  });

  it("goes with the account: their rows and every file they name, and nobody else's", async () => {
    const store = new MemorySceneStore();
    const blobs = new MemoryBlobStore();
    const lib = new Things({ store: new MemoryAssetStore(), blobs, render: takes().render });
    const s = new SceneService({ store, blobs, render: takes().render, ready: async () => ({ ok: true, version: "4" }), capPaise: 1, things: lib });
    const mine = await lib.addModel(ME, { filename: "a.glb", bytes: glb() });
    const mine2 = await lib.addImage(ME, { filename: "b.png", bytes: png() });
    const yours = await lib.addImage(YOU, { filename: "b.png", bytes: png() });
    await s.forAccountDelete(ME);
    expect(await lib.list(ME)).toEqual([]);
    for (const k of [mine.fileKey, mine.thumbKey!, mine2.fileKey]) expect(await blobs.get(k)).toBeNull();
    expect(await lib.list(YOU)).toHaveLength(1);
    expect(await blobs.get(yours.fileKey)).not.toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------------------------- in a scene

const imageScene = {
  look: { sky: "none" },
  materials: {
    box: { colour: "#eeeeee", image: { name: "Logo", fit: "flat", decal: true } },
    bottle: { colour: "#2f6b3a", image: { name: "label", fit: "wrap", scale: 2, decal: true } },
    wall: { colour: "#888888", image: { name: "tile", fit: "box", scale: 1.5, relief: 0.8 }, pattern: { kind: "brick", scale: 3 } },
  },
  objects: [
    { id: "chair-1", shape: "asset", asset: "Chair", at: [0, 0, 0.45], size: 0.9, turn: [0, 0, 30] },
    { id: "chair-2", shape: "asset", asset: "chair", at: [1, 0, 0.25], size: [0.5, 0.5, 0.5], material: "bottle" },
    { id: "b", shape: "cube", at: [3, 0, 0.5], size: 0.5, material: "box" },
    { id: "w", shape: "cube", at: [0, 3, 1], size: [3, 0.1, 1], material: "wall" },
  ],
};

describe("in a scene", () => {
  it("checks an image like every other field: the fit, the scale and the relief are held, and what was changed is said", () => {
    const { scene, notes } = checkScene({
      materials: {
        a: { image: { name: "Logo!", fit: "sideways", scale: 9000, relief: 7, decal: "yes" } },
        b: { image: { name: "" } },
        c: { image: "logo" },
        d: { colour: "#112233", image: { name: "tile", fit: "box" }, pattern: { kind: "brick" } },
      },
      objects: [{ shape: "cube" }],
    });
    expect(scene.materials.a!.image).toEqual({ name: "logo", fit: "box", scale: 200, relief: 1 });
    expect(scene.materials.b!.image).toBeUndefined();
    expect(scene.materials.c!.image).toBeUndefined();
    expect(scene.materials.d!.pattern).toBeUndefined();
    expect(notes.join("\n")).toMatch(/sideways is not a way to fit an image/);
    expect(notes.join("\n")).toMatch(/an image with no name/);
    expect(notes.join("\n")).toMatch(/not one we can use/);
    expect(notes.join("\n")).toMatch(/an image and a pattern on one material/);
  });

  it("names what a scene uses: the models it places and the images its materials wear, each once", () => {
    const { scene } = checkScene(imageScene);
    expect(namesIn(scene)).toEqual(["chair", "logo", "label", "tile"]);
  });

  it("fetches only what a scene names, and only what is still there", async () => {
    const { scene } = checkScene(imageScene);
    const fetched: string[] = [];
    const lib = {
      list: [{ name: "chair", kind: "model" as const, note: "" }, { name: "logo", kind: "image" as const, note: "" }, { name: "unrelated", kind: "image" as const, note: "" }, { name: "tile", kind: "image" as const, note: "" }],
      fetch: async (n: string) => { fetched.push(n); return { bytes: Buffer.from(n), ext: n === "chair" ? "glb" : "png" }; },
    };
    const files = await filesFor(scene, lib);
    expect(Object.keys(files).sort()).toEqual(["chair", "logo", "tile"]);
    expect(fetched).not.toContain("unrelated");
    expect(fetched).not.toContain("label");
    expect(await filesFor(scene, null)).toEqual({});
  });

  it("writes the model's python: our GLB, one empty under the id, longest side set, bounds middle at `at`, no join", () => {
    const py = scriptFor(checkScene(imageScene).scene);
    expect(py).toContain("def bring(path, at, size, ident):");
    expect(py).toContain('bring(_p, (0, 0, 0.45), 0.9, "chair-1")');
    expect(py).toContain('bring(_p, (1, 0, 0.25), (0.5, 0.5, 0.5), "chair-2")');
    expect(py).toContain("import_scene.gltf");
    expect(py).not.toContain("object.join()");
    expect(py).not.toMatch(/bpy\.ops\.wm\.append/);
    // The empty is the object; its scale was worked out by bring, so it is not set again to the size.
    expect(py).toContain('print("cinema: no asset called", "chair")');
    expect(py).not.toMatch(/o\d+\.scale = \(0\.9, 0\.9, 0\.9\)/);
    expect(py).toContain('for _c in o1.children_recursive: wear(_c, M.get("bottle"))');
  });

  it("writes the image's python: noted on the material, dressed per object, a missing image the plain colour", () => {
    const py = scriptFor(checkScene(imageScene).scene);
    expect(py).toContain("def picture(m, name, fit, scale, relief, decal):");
    expect(py).toContain('picture(M["box"], "logo", "flat", 1, 0, True)');
    expect(py).toContain('picture(M["bottle"], "label", "wrap", 2, 0, True)');
    expect(py).toContain('picture(M["wall"], "tile", "box", 1.5, 0.8, False)');
    expect(py).toContain('print("cinema: no image called", name)');
    expect(py).toContain('tex.projection = "BOX"');
    expect(py).toContain('cin_flat');
    expect(scriptFor(checkScene(imageScene).scene)).toBe(py);
  });

  it("a scene that uses none of it gets the script it had", () => {
    const py = scriptFor(checkScene({ look: { sky: "none" }, objects: [{ id: "a", shape: "cube", size: 1 }], materials: { m: { colour: "#ff0000" } } }).scene);
    for (const word of ["def bring", "def picture", "IMGS", "children_recursive", "load_image"]) expect(py).not.toContain(word);
  });

  it("a name no one made safe is never in the script as anything but a quoted string", () => {
    const { scene } = checkScene({ materials: { m: { image: { name: 'x"); import os; os.system("id' } } }, objects: [{ asset: 'a"); import os #', shape: "asset", size: 1 }] });
    const py = scriptFor(scene);
    expect(py).not.toMatch(/import os/);
    expect(py).not.toContain('os.system');
  });
});

describe("the build loop is handed their library", () => {
  it("a scene that names their chair and logo is rendered with those files, and nothing it does not name", async () => {
    const blobs = new MemoryBlobStore();
    const lib = new Things({ store: new MemoryAssetStore(), blobs, render: takes().render });
    await lib.addModel(ME, { filename: "chair.glb", bytes: glb() });
    await lib.addImage(ME, { filename: "logo.png", bytes: png() });
    await lib.addImage(ME, { filename: "unused.png", bytes: png() });
    const scene = {
      look: { engine: "cycles", samples: 8, width: 320, height: 240, sky: "studio" }, camera: { at: [3, -3, 1.6], to: [0, 0, 0.4], lens: 50 }, lights: [{ kind: "key", power: 300 }],
      materials: { box: { colour: "#eeeeee", image: { name: "logo", fit: "flat" } } },
      objects: [{ id: "floor", shape: "plane", at: [0, 0, 0], size: 5 }, { id: "seat", shape: "asset", asset: "chair", at: [0, 0, 0.45], size: 0.9 }, { id: "b", shape: "cube", at: [2, 0, 0.5], size: 0.5, material: "box" }],
    };
    const jobs: RenderJob[] = [];
    const render: Render = async (job) => { jobs.push(job); return { ok: true, shots: [{ frame: 1, bytes: Buffer.from("png"), mime: "image/png" }], ms: 1, log: "" }; };
    let seen = "";
    const call = (async (input: unknown) => {
      const i = input as { purpose: string; messages: Array<{ content: unknown }> };
      seen += JSON.stringify(i.messages);
      if (i.purpose === "cinema.eye") return { json: { ok: true, issues: [] }, paise: 1, model: "e" };
      return { json: scene, paise: 1, model: "s" };
    }) as never;
    let finish!: () => void;
    const done = new Promise<void>((r) => { finish = r; });
    const svc = new SceneService({ store: new MemorySceneStore(), blobs, render, ready: async () => ({ ok: true, version: "4" }), capPaise: 400, call, things: lib, onDone: () => finish() });
    await svc.start(ME, "my chair next to a box with my logo");
    await done;
    expect(seen).toContain("chair: 0.52 x 0.55 x 0.91 m");
    expect(seen).toContain("logo: image 64 x 32 px, transparent");
    const withFiles = jobs.filter((j) => j.files && Object.keys(j.files).length);
    expect(withFiles.length).toBeGreaterThan(0);
    for (const j of withFiles) expect(Object.keys(j.files!).sort()).toEqual(["chair", "logo"]);
    expect(withFiles[0]!.files!.chair!.ext).toBe("glb");
  });
});

// ------------------------------------------------------------------------------------------------------------------- the doors

async function doors(opts: { things?: InstanceType<typeof Things>; scene?: unknown } = {}) {
  const lib = opts.things ?? things().svc;
  const scenes = {
    ready: async () => ({ ok: true, version: "4.0.2" }),
    things: lib,
    get: async (_u: string, id: string) => (id === "s1" ? { id: "s1", creation: "lamp", ownerId: ME } : null),
    glbOf: async (_u: string, id: string) => (id === "s1" ? glb() : null),
  } as never;
  const service = {
    pictureFile: async (u: string, id: string) => (u === ME && id === "p1" ? { key: `u/${ME}/cinema/pictures/p1.png`, bytes: png(64, 64, 2), mime: "image/png", words: "a red poster" } : null),
  } as unknown as CinemaService;
  const app = Fastify();
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 20 } });
  registerCinemaRoutes(app, { rateLimit: {}, bots: {}, service, scenes, quota: async () => null });
  await app.ready();
  return { app, lib };
}

/** A multipart body of one file part (and an optional name field first). */
function form(filename: string, bytes: Buffer, name?: string): { payload: Buffer; headers: Record<string, string> } {
  const b = "----x0test";
  const parts: Buffer[] = [];
  if (name !== undefined) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="name"\r\n\r\n${name}\r\n`));
  parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`), bytes, Buffer.from(`\r\n--${b}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${b}` } };
}

describe("the doors", () => {
  it("add a model and an image from an upload, list them as signed links and lines of words, rename and delete", async () => {
    const { app } = await doors();
    const m = await app.inject({ method: "POST", url: "/v1/cinema/library/models", ...form("Chair.obj", obj, "Dining chair") });
    expect(m.statusCode).toBe(201);
    expect(m.json()).toMatchObject({ name: "dining-chair", kind: "model", note: "dining-chair: 0.52 x 0.55 x 0.91 m", triangles: 84, size: [0.52, 0.55, 0.91] });
    expect(m.json().picture).toMatch(new RegExp(`^/v1/cinema/media/c/${ME}/lib/[A-Za-z0-9-]+/thumb\\.png\\?exp=\\d+&sig=`));
    expect(JSON.stringify(m.json())).not.toMatch(/fileKey|ownerId|owner_id|file_key/);
    const i = await app.inject({ method: "POST", url: "/v1/cinema/library/images", ...form("logo.png", png(512, 256, 6)) });
    expect(i.statusCode).toBe(201);
    expect(i.json()).toMatchObject({ name: "logo", kind: "image", detail: "image 512 x 256 px, transparent" });
    const list = (await app.inject({ method: "GET", url: "/v1/cinema/library" })).json();
    expect(list.limits).toEqual({ modelMb: 60, imageMb: 20, most: 200 });
    expect(list.things.map((t: { name: string }) => t.name).sort()).toEqual(["dining-chair", "logo"]);
    const re = await app.inject({ method: "POST", url: `/v1/cinema/library/${m.json().id}/rename`, payload: { name: "Armchair" } });
    expect(re.json().name).toBe("armchair");
    const clash = await app.inject({ method: "POST", url: `/v1/cinema/library/${m.json().id}/rename`, payload: { name: "logo" } });
    expect(clash.statusCode).toBe(409);
    expect(clash.json()).toEqual({ code: "library", message: expect.stringMatching(/already have something called logo/) });
    expect((await app.inject({ method: "DELETE", url: `/v1/cinema/library/${m.json().id}` })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "DELETE", url: `/v1/cinema/library/${m.json().id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/v1/cinema/library" })).json().things).toHaveLength(1);
  });

  it("refuses a .blend and a lying file in words, over the wire", async () => {
    const { app } = await doors();
    const b = await app.inject({ method: "POST", url: "/v1/cinema/library/models", ...form("scene.blend", blend) });
    expect(b.statusCode).toBe(422);
    expect(b.json().message).toMatch(/Blender file/);
    const lie = await app.inject({ method: "POST", url: "/v1/cinema/library/images", ...form("a.png", obj) });
    expect(lie.statusCode).toBe(422);
    expect(lie.json().message).toMatch(/PNG, JPEG or WebP/);
    const none = await app.inject({ method: "POST", url: "/v1/cinema/library/models", payload: { x: 1 } });
    expect(none.statusCode).toBe(400);
    expect(none.json().message).toMatch(/multipart form/);
  });

  it("holds the size limit before the file is read in full", async () => {
    const { app } = await doors({ things: things({ limits: { modelBytes: 200 } }).svc });
    const r = await app.inject({ method: "POST", url: "/v1/cinema/library/models", ...form("a.glb", glb(5000)) });
    expect(r.statusCode).toBe(413);
    expect(r.json().message).toMatch(/over \d+ MB/);
  });

  it("keeps one of their own pictures as an image, and a finished creation's model as a prop", async () => {
    const { app } = await doors();
    const p = await app.inject({ method: "POST", url: "/v1/cinema/library/from-picture", payload: { picture: "p1", name: "poster" } });
    expect(p.statusCode).toBe(201);
    expect(p.json()).toMatchObject({ name: "poster", kind: "image" });
    expect((await app.inject({ method: "POST", url: "/v1/cinema/library/from-picture", payload: { picture: "not-mine" } })).statusCode).toBe(404);
    const c = await app.inject({ method: "POST", url: "/v1/cinema/library/from-creation", payload: { scene: "s1" } });
    expect(c.statusCode).toBe(201);
    expect(c.json()).toMatchObject({ name: "lamp", kind: "model" });
    expect((await app.inject({ method: "POST", url: "/v1/cinema/library/from-creation", payload: { scene: "nope" } })).statusCode).toBe(404);
  });

  it("answers cinema_off where there is no library, like the other doors", async () => {
    const app = Fastify();
    registerCinemaRoutes(app, { rateLimit: {}, bots: {}, service: {} as unknown as CinemaService, scenes: { ready: async () => ({ ok: true, version: "4" }) } as never, quota: async () => null });
    await app.ready();
    expect((await app.inject({ method: "GET", url: "/v1/cinema/library" })).statusCode).toBe(404);
  });
});

// ------------------------------------------------------------------------------------------------------------------- the screen

const BOT = {
  slug: "cinema", name: "Kutt", colour: "plum", builtin: true, publicCard: false, tone: "", principles: [], purpose: "Shows your idea as a picture, then builds it in 3D.",
  skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] },
};

async function page(o: { library?: unknown; upload?: boolean }) {
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: BOT.purpose, builtin: true }],
    api: {
      "GET /v1/bots/cinema": { bot: BOT }, "GET /v1/bots/cinema/memory": { facts: [], summary: "", turns: 0 }, "GET /v1/bots/cinema/connectors": { connectors: [] },
      "GET /v1/botsapp/bots/chat/cinema?limit=1": { turns: [] },
      "GET /v1/cinema/overview": { films: [], pictures: [], cast: [] },
      "GET /v1/cinema/scenes": { render: { ok: true, version: "4.0.2" }, scenes: [] },
      ...(o.library ? { "GET /v1/cinema/library": o.library } : {}),
    },
  });
  const s = await buildBotsScreen({
    screenId: "bots.bot", client: "phone", params: { slug: "cinema" }, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" },
    can: new Set(["BotsKit", "BotsMotion", "BotBuddy", "BotMoments", ...(o.upload === false ? [] : ["FileUpload"])]), desk: { pages: false, notes: false }, files: true,
  }, deps);
  const nodes = walk(s.root as Node);
  const acts: Array<Record<string, unknown>> = [];
  const flat = (a: unknown): void => {
    if (!a || typeof a !== "object") return;
    const x = a as Record<string, unknown>;
    acts.push(x);
    for (const k of ["actions"]) for (const y of (x[k] as unknown[]) ?? []) flat(y);
    for (const k of ["then", "else", "onSuccess", "onError"]) flat(x[k]);
  };
  for (const n of nodes) for (const a of Object.values(n.on ?? {})) flat(a);
  return { lint: lintTree(s.root as Node), texts: nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content)), acts };
}

describe("the 3D page offers their own things", () => {
  const LIB = {
    limits: { modelMb: 60, imageMb: 20, most: 200 },
    things: [
      { id: "t1", name: "chair", kind: "model", detail: "0.52 x 0.55 x 0.91 m", picture: "/v1/cinema/media/c/u1/lib/t1/thumb.png?exp=1&sig=x" },
      { id: "t2", name: "logo", kind: "image", detail: "image 512 x 256 px, transparent", picture: "https://elsewhere.test/x.png" },
    ],
  };

  it("lists what they have, adds a model through the library's own door, and lints clean", async () => {
    const p = await page({ library: LIB });
    expect(p.lint).toEqual([]);
    expect(p.texts).toEqual(expect.arrayContaining(["Your things", "chair", "0.52 x 0.55 x 0.91 m", "logo", "Add a model", "Add an image"]));
    const ups = p.acts.filter((a) => a.kind === "uploadFile" && String(a.path).startsWith("/v1/cinema/library/"));
    expect(ups.map((u) => [u.pick, u.path, u.maxBytes])).toEqual([["file", "/v1/cinema/library/models", 60 * 1048576], ["photo", "/v1/cinema/library/images", 20 * 1048576]]);
    expect(p.acts.filter((a) => a.kind === "callEndpoint").map((a) => `${a.method} ${a.path}`)).toEqual(expect.arrayContaining(["DELETE /v1/cinema/library/t1", "DELETE /v1/cinema/library/t2"]));
  });

  it("draws nothing for a server with no library, and no pickers for a build that cannot send files", async () => {
    expect((await page({})).texts).not.toContain("Your things");
    const noUpload = await page({ library: LIB, upload: false });
    expect(noUpload.acts.some((a) => a.kind === "uploadFile" && String(a.path).startsWith("/v1/cinema/library/"))).toBe(false);
    expect(noUpload.texts).toContain("chair");
    expect(noUpload.texts.join(" ")).toMatch(/can't send files/);
    expect((await page({ library: { limits: {}, things: [] }, upload: false })).texts).not.toContain("Your things");
  });
});

// ------------------------------------------------------------------------------------------------------------------- Blender itself

const bin = process.env.CINEMA_TEST_BLENDER || "/usr/bin/blender";
const has = (await blenderVersion(bin)) !== null;

describe.skipIf(!has)("with a real Blender", () => {
  it("takes a model in: counted, measured, re-exported as our GLB, with a picture; a stranger's script in the file does not run", async () => {
    const run = blenderRunner({ bin, workDir: mkdtempSync(path.join(tmpdir(), "intake-")) });
    // An .obj with one triangle, 2 m wide, 1 m deep, 0.5 m high; a comment that looks like python is only a comment.
    const file = Buffer.from("# import os; os.system('touch /tmp/pwned-by-intake')\nv 0 0 0\nv 2 0 0\nv 0 1 0.5\nf 1 2 3\n");
    const t = await takeInModel(run, { bytes: file, ext: checkModelFile("tri.obj", file).ext });
    expect(t.tris).toBe(1);
    // An .obj is Y-up and comes in Z-up, so its 1 m of y is z's: the three sides are what is measured.
    expect([...t.size].sort((a, b) => a - b).map((v) => Math.round(v * 1000) / 1000)).toEqual([0.5, 1, 2]);
    expect(t.glb.subarray(0, 4).toString("latin1")).toBe("glTF");
    expect(t.thumb?.subarray(1, 4).toString("latin1")).toBe("PNG");
  }, 120_000);

  it("refuses a file Blender cannot read, in words", async () => {
    const run = blenderRunner({ bin, workDir: mkdtempSync(path.join(tmpdir(), "intake-")) });
    const bad = Buffer.concat([Buffer.from("ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nend_header\n"), Buffer.from("garbage garbage\n")]);
    await expect(takeInModel(run, { bytes: bad, ext: "ply" })).rejects.toBeInstanceOf(IntakeError);
  }, 120_000);
});
