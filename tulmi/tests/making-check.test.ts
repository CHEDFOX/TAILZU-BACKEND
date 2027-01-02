/**
 * THE LIVE CHECK (scripts/making-check.ts, docs/making-check.md): what it measures and says, over made-up makers; and the real services it puts
 * together, with real ffmpeg and only the models made up, so the first run on the server is about the models and not about the script.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.CINEMA = "true"; process.env.SUPABASE_URL = "https://live.example"; process.env.SUPABASE_SERVICE_KEY = "writes"; });

const asked: { purpose: string; user: string }[] = [];
const tone = (s: number): Buffer => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=frequency=220:duration=${s}`, "-f", "mp3", "pipe:1"]);
const have = (() => { try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; } })();

vi.mock("../src/pipeline/tts.js", async (real) => ({ ...(await real<object>()), synthesize: async () => ({ audio: tone(2.4), contentType: "audio/mpeg", usd: 0.01 }) }));
vi.mock("../src/notes/organise.js", async (real) => ({
  ...(await real<object>()),
  organise: async (n: { transcript: { text: string; speaker: string }[] }) => ({ title: "Diwali poster", summary: n.transcript.map((l) => `${l.speaker}: ${l.text}`).join(" / "), highlights: [{ speaker: "Speaker 1", text: "I'll talk to finance today." }], people: [] }),
}));
/** English for the cues it is asked about, in the order they were said. */
const EN = ["Rohan, will the Diwali poster be ready by Friday?", "Yes, but we need a bigger budget. Two lakh won't cover the photoshoot.", "Okay, I'll talk to the finance team today.", "And make the logo bigger, it looked small last time."];
vi.mock("../src/code/brain/gateway.js", async (real) => ({
  ...(await real<object>()),
  callModel: async (a: { purpose: string; messages: { role: string; content: unknown }[] }) => {
    const user = JSON.stringify(a.messages.filter((m) => m.role === "user").map((m) => m.content));
    asked.push({ purpose: a.purpose, user });
    const cues = (): { cues: { n: number; text: string }[] } => ({ cues: [...user.matchAll(/\\*"n\\*":\s*(\d+)/g)].map((m) => ({ n: Number(m[1]), text: EN[(Number(m[1]) - 1) % EN.length]! })) });
    const numbered = (of: (n: number) => object) => [...user.matchAll(/\\*"n\\*":\s*(\d+)/g)].map((m) => ({ n: Number(m[1]), ...of(Number(m[1])) }));
    const good = { scores: { action: 9, identity: 9, anatomy: 9, physics: 9, camera: 9, artifacts: 9, text: 10, sound: 9, quality: 9, match: 9 }, notes: [], safe: true };
    const json = a.purpose === "cinema.direct" ? { bible: bible({ style: "live", language: "en" }), shots: [{ ...card(1), cast: [], seconds: 10 }] }
      : a.purpose === "cinema.dub.adapt" || a.purpose === "cinema.dub.tighten" ? { lines: numbered((n) => ({ text: EN[(n - 1) % EN.length], direction: "warm" })) }
      : a.purpose === "cinema.recipe.read" ? { name: "Festival offer", blanks: [{ was: "Diwali", ask: "Occasion" }] }
      : a.purpose === "cinema.subs.translate" ? cues() : a.purpose === "cinema.picture.read" ? { kind: "poster", text: "30% OFF", aspect: "2:3", prompt: "A poster" }
      : good;
    return { json, text: JSON.stringify(json), costUsd: 0.001 };
  },
}));

const { bible, card } = await import("./cinema-rig.js");
const { CHECKS, inEnglish, noDatabase, readArgs, realKit, runChecks, SAID, TALK, wordsIn } = await import("../scripts/making-check.js");
const { supabase } = await import("../src/auth/supabase.js");
import type { Clip, Kit } from "../scripts/making-check.js";

const CLIP: Clip = { bytes: Buffer.from("clip"), ext: "mp4", seconds: 20, video: true, ours: true };
const SRT = `1\n00:00:00,600 --> 00:00:03,000\n${EN.join(" ")}\n`;
function madeUp(over: Partial<Kit> = {}): { kit: Kit; saved: string[]; again: unknown[] } {
  const saved: string[] = [], again: unknown[] = [];
  return {
    saved, again,
    kit: {
      picture: async (words) => ({ id: "p1", bytes: Buffer.from(words), type: "image/jpeg", note: null }),
      recipe: async () => ({ id: "r1", name: "Festival offer", words: "", blanks: [{ key: "b1", ask: "Occasion", was: "a Diwali poster" }] }),
      again: async (_id, o) => { again.push(o); return { bytes: Buffer.from("2"), type: "image/png", note: "It may not show the date." }; },
      film: async (_o, on) => { on("writing"); on("rendering"); return { video: Buffer.from("f"), why: "", seconds: 10.4, width: 720, height: 1280, sound: true }; },
      scene: async (_a, on) => { on("Laying it out"); return { picture: Buffer.from("s"), glb: Buffer.from("g"), why: "", rounds: 2 }; },
      clip: async () => CLIP,
      subtitles: async () => ({ srt: SRT, video: Buffer.from("v"), error: "", notes: [] }),
      dub: async () => ({ file: Buffer.from("d"), ext: "mp4", seconds: 20.1, heard: EN.join(" "), error: "", notes: [] }),
      meetingHears: async () => TALK.map((l, i) => ({ who: "Speaker 1", at: i, text: l.text })),
      notes: async () => ({ title: "T", summary: "S", highlights: ["H"] }),
      save: async (name) => { saved.push(name); return `/tmp/${name}`; },
      ...over,
    },
  };
}
const NAMES = Object.keys(CHECKS) as (keyof typeof CHECKS)[];

describe("what it reads", () => {
  it("the words said, in either script", () => {
    expect(wordsIn(TALK.map((l) => l.text).join(" "))).toHaveLength(SAID.length);
    expect(wordsIn(EN.join(" "))).toHaveLength(SAID.length);
    expect(wordsIn("Rohan, फ्राइडे तक बजट 2,00,000")).toEqual(["rohan", "friday", "budget", "lakh"]);
    expect(wordsIn("")).toEqual([]);
  });
  it("English, with a name or a number in it, from anything else", () => {
    expect(inEnglish(EN.join(" "))).toBe(true);
    expect(inEnglish(TALK[1]!.text)).toBe(false);
    expect(inEnglish("12:30 ...")).toBe(false);
  });
  it("what was typed", () => {
    expect(readArgs([])).toBeNull();
    expect(readArgs(["dubs"])).toBeNull();
    expect(readArgs(["all", "dub"])!.names).toEqual(NAMES);
    expect(readArgs(["dub", "--file", "/tmp/a.mp4", "--lips"])).toEqual({ names: ["dub"], file: "/tmp/a.mp4", lips: true });
  });
});

describe("a run", () => {
  it("makes each, saves what there is to look at, and says so", async () => {
    const k = madeUp(), out: string[] = [];
    expect(await runChecks(NAMES, k.kit, (l) => out.push(l))).toBe(0);
    expect(k.saved).toEqual(["1-poster.jpg", "2-poster-again.png", "3-film.mp4", "7-scene.png", "7-scene.glb", "4-subtitles.srt", "4-subtitled.mp4", "5-before.mp4", "5-dubbed.mp4", "6-meeting-notes.txt"]);
    // The blank that holds the festival is filled in with another, the rest of it as it stood.
    expect(k.again).toEqual([{ values: { b1: "a Holi poster" }, say: "" }]);
    const text = out.join("\n");
    expect(text).toContain("8 of 8 words said are in it.");
    expect(text).toContain("It may not show the date.");
    expect(text).toMatch(/Now look for yourself:[\s\S]*film: Watch it with sound/);
    expect(text).toContain("All 6 came out as they should.");
  });

  it("says what is not right, and one that breaks does not stop the next", async () => {
    const k = madeUp({
      film: async () => ({ video: Buffer.from("f"), why: "", seconds: 4, width: 1280, height: 720, sound: false }),
      picture: async () => { throw new Error("Out of credit."); },
      scene: async () => ({ picture: null, glb: null, why: "it stopped at \"model\", 4 paise spent", rounds: 0 }),
      subtitles: async () => ({ srt: SRT.replace(EN.join(" "), TALK.map((l) => l.text).join(" ")), video: null, error: "", notes: [] }),
      dub: async () => ({ file: Buffer.from("d"), ext: "mp4", seconds: 26, heard: "hello there", error: "", notes: [] }),
      meetingHears: async () => null,
    });
    const out: string[] = [];
    expect(await runChecks(NAMES, k.kit, (l) => out.push(l))).toBe(5);
    const text = out.join("\n");
    for (const t of ["It stopped: Out of credit.", "NO SOUND", "NOT in English.", "26.0 seconds long and the clip is 20.0", "missing: rohan", "no DEEPGRAM_API_KEY", "Nothing was built: it stopped at", "5 of 6 not right."]) expect(text).toContain(t);
    // Only what came out right is worth their time.
    expect(text.split("Now look for yourself:")[1]).not.toContain("film:");
  });

  it("a clip of theirs is measured only by what can be known of it", async () => {
    const k = madeUp({ clip: async () => ({ ...CLIP, ours: false }), dub: async () => ({ file: Buffer.from("d"), ext: "mp4", seconds: 20, heard: "Something else entirely.", error: "", notes: [] }) });
    const out: string[] = [];
    expect(await runChecks(["subtitles", "dub", "meeting"], k.kit, (l) => out.push(l))).toBe(0);
    expect(out.join("\n")).not.toContain("words said are in it");
  });
});

describe.skipIf(!have)("the real services, with only the models made up", () => {
  const dir = mkdtempSync(join(tmpdir(), "making-check-test-"));
  let english = false;
  const drawn: { prompt: string; refs: number }[] = [];
  const picture = have ? execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=200x300", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"]) : Buffer.alloc(0);
  beforeAll(() => {
    noDatabase(process.env);
    const list = readFileSync(new URL("./fixtures/openrouter-image-models.json", import.meta.url), "utf8"), cameras = readFileSync(new URL("./fixtures/openrouter-video-models.json", import.meta.url), "utf8");
    const take = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=360x640:r=24:d=10", "-f", "lavfi", "-i", "sine=frequency=300:duration=10", "-shortest", "-pix_fmt", "yuv420p", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"], { maxBuffer: 1e8 });
    vi.stubGlobal("fetch", async (url: string | URL, init?: { body?: unknown }) => {
      const at = String(url), json = (o: unknown) => new Response(typeof o === "string" ? o : JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
      if (at.endsWith("/images/models")) return json(list);
      if (at.includes("/models?")) return json({ data: [] });
      if (at.endsWith("/videos/models")) return json(cameras);
      if (at.endsWith("/images")) {
        const b = JSON.parse(String(init!.body)) as { prompt: string; input_references?: unknown[] };
        drawn.push({ prompt: b.prompt, refs: b.input_references?.length ?? 0 });
        return json({ data: [{ b64_json: picture.toString("base64"), media_type: "image/png" }], usage: { cost: 0.03 } });
      }
      if (at.endsWith("/audio/transcriptions")) {
        // Each line where the clip has it: a sine of 2.4 seconds, 0.7 between.
        const words = TALK.flatMap((l, i) => l.text.split(" ").map((w, j, all) => ({ word: w, start: 0.6 + i * 3.1 + (j * 2.2) / all.length, end: 0.6 + i * 3.1 + ((j + 0.9) * 2.2) / all.length, speaker: String(i % 2) })));
        if (english) return json({ language: "en", text: EN.join(" "), words: EN.join(" ").split(" ").map((w, i) => ({ word: w, start: i * 0.3, end: i * 0.3 + 0.2 })), usage: { cost: 0.002 } });
        return json({ language: "hi", text: TALK.map((l) => l.text).join(" "), words, usage: { cost: 0.002 } });
      }
      if (at.endsWith("/audio/speech")) {
        // The tool that lifts the voices out is down: the dub goes on without it, and says so.
        if ((JSON.parse(String(init!.body)) as { separate_tracks?: boolean }).separate_tracks) return new Response("{}", { status: 400 });
        english = true;
        return new Response(new Uint8Array(tone(2.2)), { status: 200, headers: { "content-type": "audio/mpeg" } });
      }
      if (at.endsWith("/videos")) return json({ id: "job1" });
      if (at.endsWith("/videos/job1")) return json({ status: "completed", unsigned_urls: ["https://openrouter.ai/api/v1/videos/job1/content"], usage: { cost: 0.5 } });
      if (at.endsWith("/videos/job1/content")) return new Response(new Uint8Array(take), { status: 200 });
      throw new Error(`nothing here answers ${at}`);
    });
  });
  afterAll(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });

  it("a poster is kept and made again in its look, and two people talking are subtitled and written up", async () => {
    expect(supabase()).toBeNull();
    const out: string[] = [];
    let usd = 0;
    const { kit, forget } = realKit({ dir, file: null, lips: false, spend: (x) => { usd += x; }, everyMs: 50 });
    const bad = await runChecks(["picture", "subtitles", "meeting"], kit, (l) => out.push(l));
    expect(out.join("\n")).toContain("All 3 came out as they should.");
    expect(bad).toBe(0);
    expect(usd).toBeCloseTo(0.04);
    expect(readdirSync(dir).sort()).toEqual(["1-poster.png", "2-poster-again.png", "4-subtitled.mp4", "4-subtitles.srt", "6-meeting-notes.txt"]);
    // The second was asked for as Holi, with the first one's look beside it.
    expect(drawn.at(0)!.refs).toBe(0);
    expect(drawn.at(-1)!.refs).toBe(1);
    expect(asked.filter((a) => a.purpose === "cinema.picture.read").at(-1)!.user).toContain("Holi");
    const srt = readFileSync(join(dir, "4-subtitles.srt"), "utf8");
    expect(srt).toContain("Diwali");
    expect(srt).toContain("-->");
    // Made once and used by both.
    expect(existsSync(join(dir, "4-subtitled.mp4"))).toBe(true);
    await forget();
    await expect(kit.recipe("nothing")).rejects.toThrow();
  }, 90_000);

  it("a film is filmed and cut, and the two are dubbed, to files that play", async () => {
    english = false;
    const out: string[] = [];
    const { kit, forget } = realKit({ dir, file: null, lips: false, spend: () => undefined, everyMs: 50 });
    await runChecks(["film", "dub"], kit, (l) => out.push(l));
    const text = out.join("\n");
    expect(text).toContain("All 2 came out as they should.");
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(["3-film.mp4", "5-before.mp4", "5-dubbed.mp4"]));
    expect(text).toMatch(/3-film\.mp4\n {2}\d+\.\d seconds, \d+×\d+, with sound/);
    await forget();
  }, 180_000);
});

describe("deploy/making-check.sh", () => {
  const here = mkdtempSync(join(tmpdir(), "making-check-sh-"));
  afterAll(() => rmSync(here, { recursive: true, force: true }));
  /** The script with a `docker` that only writes down what it was asked, and answers the check with `code`. */
  const sh = (args: string[], code = 0) => {
    const bin = join(here, "bin"), log = join(here, "log"), out = join(here, "out");
    mkdirSync(bin, { recursive: true });
    writeFileSync(log, "");
    writeFileSync(join(bin, "docker"), `#!/usr/bin/env bash\necho "$*" >> "${log}"\ncase "$*" in *making-check.js*) exit ${code};; "compose cp backend:"*) mkdir -p "\${@: -1}";; esac\n`, { mode: 0o755 });
    const r = spawnSync("bash", [fileURLToPath(new URL("../../deploy/making-check.sh", import.meta.url)), ...args], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MAKING_CHECK_OUT: out }, encoding: "utf8" });
    return { code: r.status, said: r.stdout, err: r.stderr, did: readFileSync(log, "utf8").trim().split("\n"), out };
  };

  it("with nothing asked, lists what there is and touches nothing", () => {
    const r = sh([]);
    expect([r.code, r.did]).toEqual([0, ["compose exec -T backend node dist/tulmi/scripts/making-check.js"]]);
  });
  it("runs what was asked, hands over a clip of theirs, and brings back what was made even when some of it was not right", () => {
    const clip = join(here, "my clip.mp4");
    writeFileSync(clip, "x");
    const r = sh(["subtitles", clip], 2);
    expect(r.err).toBe("");
    expect(r.code).toBe(2);
    expect(r.did).toEqual([
      `compose cp ${clip} backend:/tmp/making-check-clip.mp4`, "compose exec -T backend rm -rf /tmp/making-check",
      "compose exec -T backend node dist/tulmi/scripts/making-check.js subtitles --file /tmp/making-check-clip.mp4", "compose exec -T backend test -d /tmp/making-check",
      `compose cp backend:/tmp/making-check ${r.out}`,
    ]);
    expect(r.said).toContain(`scp -r root@91.108.104.168:${r.out} .`);
  });
  it("is in the image: the .dockerignore lets the script through", () => {
    expect(readFileSync(new URL("../../.dockerignore", import.meta.url), "utf8")).toContain("!tulmi/scripts/making-check.ts");
  });
});
