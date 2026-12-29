/**
 * THE CINEMA BOT'S ENGINE, THE PURE PARTS (src/cinema): the models as OpenRouter lists them, the router, the prompts, the price.
 *
 *   - OpenRouter's three ways of writing a price are all read, and the one that fits what we render wins
 *   - a model is used only when we have judged it and it animates from a first frame
 *   - the router never asks a model for what it cannot do (aspect, lines without sound, a continued shot without a last frame, a dearer tier)
 *     and a retake goes past a blamed model
 *   - the motion prompt describes what changes, not the still; a long one loses the sound before the action
 *   - a change to a card only changes the fingerprints of what it touches
 *   - the price: sheets only for who is seen twice, a reserve for retakes, shots no model can make listed
 */
import { describe, expect, it } from "vitest";
import { motionPrompt, stillPrint, stillPrompt, stillRefs, takePrint } from "../src/cinema/compile.js";
import { routeImage, stillModel } from "../src/cinema/imageModels.js";
import { catalog, frameSize, jobCatalog, renderRes, snapSeconds, usdPerSecond } from "../src/cinema/models.js";
import { videoBody } from "../src/cinema/openrouter.js";
import { boardQuote, filmQuote, RESERVE, sheetsNeeded } from "../src/cinema/quote.js";
import { frameOf } from "../src/cinema/cut.js";
import { ASPECTS, filmShape } from "../src/cinema/types.js";
import { editUsd, editable, filmedAs, needs, pickJob, route, wantsAudio, wantsLipSync, whyNone } from "../src/cinema/route.js";
import { bible, card, imageModels, liveVideo, shots, videoModels } from "./cinema-rig.js";
import { pictureResolution, type CatalogImageModel } from "../src/cinema/imageModels.js";
import { CRAFT, parseLive, resClass, type CatalogModel } from "../src/cinema/models.js";
import { SOFT, softness, UNDERSTUDY } from "../src/cinema/route.js";
import { datedImageModels, datedVideoBody, datedVideoLive, datedVideoModels } from "./cinema-dated.js";

const FX = 88;

describe("the request for a take", () => {
  const base = { model: "m", prompt: "p", seconds: 6, res: "1080p", aspect: "16:9" as const, first: "data:image/png;base64,AA", audio: true };

  it("sends a still as the first frame, and the next shot's landing as the last", () => {
    const b = videoBody({ ...base, last: "data:image/png;base64,BB" });
    expect(b.frame_images).toEqual([
      { type: "image_url", image_url: { url: "data:image/png;base64,AA" }, frame_type: "first_frame" },
      { type: "image_url", image_url: { url: "data:image/png;base64,BB" }, frame_type: "last_frame" },
    ]);
    expect(b.duration).toBe(6);
    expect(b.resolution).toBe("1080p");
    expect(b.aspect_ratio).toBe("16:9");
    expect(b.generate_audio).toBe(true);
    expect(b.input_references).toBeUndefined();
  });

  it("names a clip of ours by the job that made it, and uploads nothing", () => {
    const b = videoBody({ ...base, seconds: 0, res: "", aspect: "", first: "", source: { job: "job_123" } });
    expect(b.previous_job_id).toBe("job_123");
    expect(b.frame_images).toBeUndefined();
    expect(b.input_references).toBeUndefined();
    // Nothing that would have it re-frame, re-time or re-sound the clip it is mending.
    expect(b.duration).toBeUndefined();
    expect(b.resolution).toBeUndefined();
    expect(b.aspect_ratio).toBeUndefined();
    expect(b.generate_audio).toBeUndefined();
  });

  it("sends a clip as a reference when the job will not do, never as a frame", () => {
    const b = videoBody({ ...base, seconds: 0, res: "", aspect: "", first: "", source: { url: "data:video/mp4;base64,CC" } });
    expect(b.input_references).toEqual([{ type: "video_url", video_url: { url: "data:video/mp4;base64,CC" } }]);
    expect(b.frame_images).toBeUndefined();
  });

  /** A frame sent as `frame_images` takes precedence at OpenRouter and the recording would be ignored, so both go as references. */
  it("sends the still and our own recording together, as references", () => {
    const b = videoBody({ ...base, seconds: 0, voice: "data:audio/mpeg;base64,DD" });
    expect(b.input_references).toEqual([
      { type: "image_url", image_url: { url: "data:image/png;base64,AA" } },
      { type: "audio_url", audio_url: { url: "data:audio/mpeg;base64,DD" } },
    ]);
    expect(b.frame_images).toBeUndefined();
  });

  it("asks for an enlargement by its factor", () => {
    const b = videoBody({ ...base, seconds: 0, res: "", aspect: "", first: "", prompt: "", source: { job: "job_9" }, upscale: { factor: 2, creativity: 0 } });
    expect(b).toEqual({ model: "m", previous_job_id: "job_9", upscale_factor: 2, creativity: 0 });
  });
});

describe("the models as OpenRouter lists them", () => {
  const live = liveVideo();
  const byId = (id: string) => live.find((m) => m.id === id)!;

  it("reads durations, frames, sound and the passthrough parameters", () => {
    const kling = byId("kwaivgi/kling-v3.0-pro");
    expect(kling.durations[0]).toBe(3);
    expect(kling.durations.at(-1)).toBe(15);
    expect(kling.first && kling.last && kling.audio).toBe(true);
    expect(kling.passthrough).toContain("negative_prompt");
    expect(byId("runway/gen-4.5").last).toBe(false);
  });

  it("reads dollars a second, with and without sound, by resolution", () => {
    const veo = byId("google/veo-3.1");
    expect(usdPerSecond(veo, { res: "1080p", audio: true, aspect: "16:9" })).toBe(0.4);
    expect(usdPerSecond(veo, { res: "1080p", audio: false, aspect: "16:9" })).toBe(0.2);
    expect(usdPerSecond(veo, { res: "4K", audio: true, aspect: "16:9" })).toBe(0.6);
    const fast = byId("google/veo-3.1-fast");
    expect(usdPerSecond(fast, { res: "720p", audio: true, aspect: "16:9" })).toBe(0.1);
    expect(usdPerSecond(fast, { res: "1080p", audio: true, aspect: "16:9" })).toBe(0.12);
  });

  it("reads cents a second", () => {
    expect(usdPerSecond(byId("runway/gen-4.5"), { res: "720p", audio: false, aspect: "16:9" })).toBe(0.12);
  });

  it("reads Seedance's price per video token from the frame's pixels at 24 frames a second", () => {
    const usd = usdPerSecond(byId("bytedance/seedance-2.5"), { res: "720p", audio: true, aspect: "16:9" })!;
    expect(usd).toBeCloseTo((0.0000107 * 1280 * 720 * 24) / 1024, 5);
    expect(frameSize("720p", "9:16")).toEqual({ w: 720, h: 1280 });
  });

  it("prefers the image-to-video price to a price with no mode", () => {
    const m = { skus: { duration_seconds: "0.2", image_to_video_duration_seconds_720p: "0.1", text_to_video_duration_seconds_720p: "0.05" } };
    expect(usdPerSecond(m, { res: "720p", audio: false, aspect: "16:9" })).toBe(0.1);
  });

  it("uses only models we have judged, that start from a first frame", () => {
    const ids = catalog(live).map((m) => m.id);
    expect(ids).toContain("kwaivgi/kling-v3.0-std");
    expect(ids).toContain("alibaba/happyhorse-1.1");
    expect(ids).toContain("google/gemini-omni-1.2-flash");
    expect(ids).toContain("black-forest-labs/flux-3-video");
    // The one-job models work on a clip, not a still: they are never in the animators' catalog.
    expect(ids).not.toContain("heygen/avatar-iv");
    expect(ids).not.toContain("black-forest-labs/flux-video-edit");
    expect(ids).not.toContain("black-forest-labs/flux-video-upscale");
    expect(ids).not.toContain("runway/aleph-2");
  });

  it("finds the one-job models by their job, best first, with their own prices", () => {
    const edit = jobCatalog(live, "edit");
    expect(edit.map((m) => m.id)).toEqual(["black-forest-labs/flux-video-edit", "runway/aleph-2"]);
    expect(edit[0]!.usd).toBe(0.03);
    expect(edit[0]!.minUsd).toBe(0);
    const aleph = edit.find((m) => m.id === "runway/aleph-2")!;
    expect(aleph.usd).toBe(0.28);
    expect(aleph.minUsd).toBe(0.56);
    expect(jobCatalog(live, "lipsync").map((m) => m.id)).toEqual(["heygen/avatar-iv"]);
    expect(jobCatalog(live, "lipsync")[0]!.usd).toBe(0.05);
    expect(jobCatalog(live, "upscale").map((m) => m.id)).toEqual(["black-forest-labs/flux-video-upscale"]);
    expect(jobCatalog(live, "upscale")[0]!.usd).toBe(0.035);
  });

  it("charges an edit by the second, never under its floor", () => {
    const flux = jobCatalog(live, "edit")[0]!;
    expect(editUsd(flux, 6)).toBe(0.18);
    const aleph = jobCatalog(live, "edit").find((m) => m.id === "runway/aleph-2")!;
    expect(editUsd(aleph, 1)).toBe(0.56);
    expect(editUsd(aleph, 6)).toBe(1.68);
  });

  it("snaps a duration to the nearest the model makes, and clamps the resolution to what it has", () => {
    expect(snapSeconds({ durations: [4, 6, 8] }, 5)).toBe(6);
    expect(snapSeconds({ durations: [4, 6, 8] }, 12)).toBe(8);
    expect(renderRes({ resolutions: ["720p"] }, "premium")).toBe("720p");
    // 768p is that maker's 720p: a size of the same step is taken before the nearest below (it used to give 480p).
    expect(renderRes({ resolutions: ["480p", "768p"] }, "standard")).toBe("768p");
    expect(renderRes({ resolutions: ["480p", "1K"] }, "premium")).toBe("1K");
    expect(renderRes({ resolutions: ["480p", "1080p"] }, "standard")).toBe("480p");
    expect(renderRes({ resolutions: ["2K"] }, "draft")).toBe("2K");
  });
});

describe("the router", () => {
  const models = videoModels();
  const b = bible();

  it("keeps Kling's takes silent unless someone speaks: its sound cannot be told no music", () => {
    const kling = models.find((m) => m.id === "kwaivgi/kling-v3.0-std")!;
    const veo = models.find((m) => m.id === "google/veo-3.1-fast")!;
    expect(wantsAudio(card(1), kling)).toBe(false);
    expect(wantsAudio(card(1), veo)).toBe(true);
    expect(wantsAudio(card(1, { lines: [{ who: "ravi", text: "Haan" }] }), kling)).toBe(true);
  });

  it("puts a dialogue close-up on a model that speaks, and never on one without sound", () => {
    const c = card(1, { size: "close", lines: [{ who: "ravi", text: "Chai?" }] });
    const picks = route({ card: c, style: "live", aspect: "16:9", tier: "premium", models });
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.every((p) => p.model.audio)).toBe(true);
    expect(picks[0]!.audio).toBe(true);
  });

  it("only uses models that take a last frame for a shot that continues the one before", () => {
    const picks = route({ card: card(2, { link: "continue" }), style: "live", aspect: "16:9", tier: "premium", models });
    expect(picks.map((p) => p.model.id)).not.toContain("runway/gen-4.5");
    expect(picks.every((p) => p.model.last)).toBe(true);
  });

  it("keeps a film within its tier", () => {
    const draft = route({ card: card(1), style: "live", aspect: "16:9", tier: "draft", models });
    expect(draft.every((p) => p.model.tier === "draft")).toBe(true);
  });

  it("films a shape a model cannot make in the nearest it can, and prefers one that needs no cropping", () => {
    const square = route({ card: card(1), style: "live", aspect: "1:1", tier: "premium", models });
    // A model that makes squares is asked for a square.
    expect(square[0]!.filmedAs).toBe("1:1");
    expect(square[0]!.model.aspects).toContain("1:1");
    // Veo makes only 16:9 and 9:16: it is still offered, filmed wide and cropped in the cut, but it ranks below.
    const veo = square.find((p) => p.model.id === "google/veo-3.1")!;
    expect(veo).toBeTruthy();
    expect(veo.filmedAs).toBe("16:9");
    expect(square.indexOf(veo)).toBeGreaterThan(0);
  });

  it("never turns a tall film wide to film it", () => {
    const veo = models.find((m) => m.id === "google/veo-3.1")!;
    expect(filmedAs(veo, "9:16")).toBe("9:16");
    expect(filmedAs(veo, "4:5")).toBe("9:16");
    expect(filmedAs(veo, "21:9")).toBe("16:9");
    // A model with no shapes listed takes the film's own.
    expect(filmedAs({ aspects: [] }, "4:5")).toBe("4:5");
  });

  it("decides one shape to film a whole film in, so the stills and the takes agree", () => {
    expect(filmShape("16:9")).toBe("16:9");
    // A square loses less of the frame on its way to 4:5 than a 9:16 does (a fifth of the width against a third of the height).
    expect(filmShape("4:5")).toBe("1:1");
    expect(filmShape("5:4")).toBe("1:1");
    expect(filmShape("21:9")).toBe("16:9");
    expect(filmShape("3:4")).toBe("9:16");
  });

  it("frames every shape, both sides even", () => {
    expect(frameOf("16:9", 1080)).toEqual({ w: 1920, h: 1080 });
    expect(frameOf("9:16", 1080)).toEqual({ w: 1080, h: 1920 });
    expect(frameOf("1:1", 720)).toEqual({ w: 720, h: 720 });
    expect(frameOf("4:5", 1080)).toEqual({ w: 1080, h: 1350 });
    expect(frameOf("21:9", 1080)).toEqual({ w: 2520, h: 1080 });
    for (const a of ASPECTS) {
      const { w, h } = frameOf(a, 720);
      expect(w % 2).toBe(0);
      expect(h % 2).toBe(0);
    }
  });

  it("goes past a blamed model on a retake, and still uses it when nothing else is left", () => {
    const first = route({ card: card(1), style: "live", aspect: "16:9", tier: "standard", models })[0]!.model.id;
    const again = route({ card: card(1), style: "live", aspect: "16:9", tier: "standard", models, blamed: [first] });
    expect(again[0]!.model.id).not.toBe(first);
    const only = models.filter((m) => m.id === first);
    expect(route({ card: card(1), style: "live", aspect: "16:9", tier: "standard", models: only, blamed: [first] })[0]!.model.id).toBe(first);
  });

  it("puts a pinned model first, even above the film's tier", () => {
    const picks = route({ card: card(1, { pin: "google/veo-3.1" }), style: "live", aspect: "16:9", tier: "draft", models });
    expect(picks[0]!.model.id).toBe("google/veo-3.1");
  });

  it("reads what a shot needs from its card", () => {
    const n = needs(card(1, { size: "close", motion: 3, physics: true, move: "orbit" }), "live");
    expect(n.faces).toBeGreaterThan(1);
    expect(n.motion).toBe(1);
    expect(n.camera).toBe(1);
    expect(needs(card(1, { cast: [] }), "animated").faces).toBe(0);
  });

  it("says why when no model can make a shot", () => {
    const silent = models.filter((m) => !m.audio);
    const c = card(1, { lines: [{ who: "ravi", text: "Haan" }] });
    expect(route({ card: c, style: "live", aspect: "16:9", tier: "premium", models: silent })).toEqual([]);
    expect(whyNone({ card: c, style: "live", aspect: "16:9", tier: "premium", models: silent })).toBe("Spoken lines can't be filmed at this quality; move them to the voice-over or raise the quality.");
    expect(whyNone({ card: card(1), style: "live", aspect: "16:9", tier: "premium", models: [] })).not.toMatch(/model/i);
  });

  it("uses the picture models that spell for words, and a vector model for a logo", () => {
    const imgs = imageModels();
    const poster = routeImage({ kind: "poster", text: "MONSOON SALE", refs: 0, aspect: "9:16", tier: "premium" }, imgs);
    expect(["openai/gpt-image-2", "qwen/qwen-image-3-pro", "google/gemini-nano-banana-2.1"]).toContain(poster[0]!.model.id);
    const logo = routeImage({ kind: "logo", text: "Ravi's", refs: 0, aspect: "1:1", tier: "standard" }, imgs);
    expect(logo[0]!.model.s.vector).toBe(5);
    const edit = routeImage({ kind: "edit", text: null, refs: 2, aspect: "1:1", tier: "standard" }, imgs);
    expect(edit.every((c) => c.model.maxRefs >= 1)).toBe(true);
    expect(stillModel(imgs, 3)?.id).toBe("google/gemini-nano-banana-2.1");
  });
});

describe("the prompts", () => {
  const b = bible({
    characters: bible().characters.map((c) => ({ ...c, ref: `ref-${c.key}` })),
    places: bible().places.map((p) => ({ ...p, ref: `ref-${p.key}` })),
  });

  it("names each reference image by its number and gives it one role; the look frame last", () => {
    const c = card(4, { cast: ["ravi", "meera"] });
    const withLook = { ...b, lookRef: "ref-look" };
    expect(stillRefs(c, withLook, 14).map((r) => r.key)).toEqual(["ref-ravi", "ref-meera", "ref-stall", "ref-look"]);
    expect(stillRefs(c, withLook, 2).map((r) => r.key)).toEqual(["ref-ravi", "ref-meera"]);
    const p = stillPrompt(c, withLook, 14);
    expect(p).toContain("Reference image 1: the face, hair, build and clothes of Ravi");
    expect(p).toContain("Reference image 3: the place, the chai stall");
    expect(p).toContain("Reference image 4: the colour grade, the light and the film texture only");
    expect(p).toContain("No text");
    expect(p).not.toContain("16:9");
  });

  it("takes out the words that make a picture generic", () => {
    const p = stillPrompt(card(1, { frame: "An epic, cinematic shot of the stall, stunning" }), b, 14);
    expect(p).not.toMatch(/epic|cinematic|stunning/i);
  });

  it("names how the shot ends, and writes a busy Seedance shot as a timeline", () => {
    expect(motionPrompt(card(1), b, { dialect: "kling", maxChars: 2000, audio: false, seconds: 5 })).toContain("Ends on: Ravi looks up at the rain, smiling.");
    const busy = motionPrompt(card(3, { motion: 3, cast: ["meera"] }), b, { dialect: "seedance", maxChars: 2000, audio: true, seconds: 8 });
    expect(busy).toContain("TIMELINE: [0-6s]");
    expect(busy).toContain("[6-8s] The movement settles");
    expect(busy).toContain("ENDING STATE");
    expect(busy).toContain("no music");
  });

  it("writes lines the way Kling reads them", () => {
    const c = card(4, { lines: [{ who: "ravi", text: "Andar aa jao" }, { who: "meera", text: "Shukriya" }] });
    expect(motionPrompt(c, b, { dialect: "kling", maxChars: 2000, audio: true, seconds: 6 })).toContain('[Ravi, low, warm, unhurried Mumbai Hindi]: "Andar aa jao" Immediately, [Meera, quick, bright, a little breathless]: "Shukriya"');
  });

  it("asks for the words in frame when a shot has them", () => {
    expect(stillPrompt(card(1, { text: "RAVI CHAI" }), b, 14)).toContain('"RAVI CHAI"');
  });

  it("describes what moves, not the still, and writes lines the way the model reads them", () => {
    const c = card(4, { lines: [{ who: "ravi", text: "Andar aa jao" }] });
    const p = motionPrompt(c, b, { dialect: "veo", maxChars: 1800, audio: true, seconds: 6 });
    expect(p).toContain('Ravi says in a low, warm, unhurried Mumbai Hindi voice: "Andar aa jao"');
    expect(p).not.toContain("indigo cotton kurta");
    expect(p).toContain("Audio:");
    expect(p).toContain("No music");
    expect(motionPrompt(c, b, { dialect: "runway", maxChars: 1000, audio: false, seconds: 6 })).not.toContain("Audio:");
  });

  it("drops the sound and the light before the action and the ending when a prompt is too long", () => {
    const c = card(1, { action: "Ravi pours chai ".repeat(8), sound: "rain ".repeat(30) });
    const p = motionPrompt(c, b, { dialect: "seedance", maxChars: 360, audio: true, seconds: 5 });
    expect(p.length).toBeLessThanOrEqual(360);
    expect(p).toContain("Ravi pours chai");
    expect(p).toContain("Ends on:");
    expect(p).not.toContain("Audio:");
  });

  it("carries the fix from a failed take", () => {
    expect(motionPrompt(card(1), b, { dialect: "kling", maxChars: 2000, audio: false, seconds: 5, fix: "keep his left hand on the kettle" })).toContain("Important: Keep his left hand on the kettle.");
  });

  it("puts everything that is seen into the still: lens and depth, layers, people in full, atmosphere, light, grade, texture, purpose, a quality lock", () => {
    const p = stillPrompt(card(2, { size: "close" }), b, 14);
    for (const want of [
      "Close-up, eye-level, 35mm lens, shallow depth of field, focus on the eyes",
      "Composition: The kettle and tumblers in the foreground left",
      "a small scar on his left eyebrow",
      "Wearing: A faded indigo cotton kurta",
      "Setting: The chai stall, a tin-roofed wooden stall",
      "Atmosphere: Steam curling from the kettle",
      "Lighting: Soft cool daylight from the street behind, a bare 3200K bulb",
      "Colour grade: Warm highlights, teal shadows",
      "Texture: 35mm film; fine grain, soft halation",
      "Purpose: The viewer feels the comfort of a hot chai",
      "anatomically correct hands with five fingers",
    ]) expect(p).toContain(want);
  });

  it("puts everything that moves into the motion: the acting, the camera in detail, the air, the physics, the purpose, the sound", () => {
    const p = motionPrompt(card(2, { physics: true, crowd: true }), b, { dialect: "veo", maxChars: 1500, audio: true, seconds: 6 });
    for (const want of [
      "Camera: A slow push-in from medium to medium-close over the shot, focus holding on his hands then racking to his face",
      "Performance: He glances up at the roof, a small smile",
      "Atmosphere: Steam curling",
      "Physics: real weight and momentum",
      "Background people move naturally and independently",
      "Purpose: The viewer feels the comfort",
      "Audio: Rain on tin, kettle. No music, no subtitles.",
      "Ends on: Ravi looks up at the rain, smiling.",
    ]) expect(p).toContain(want);
    expect(p.length).toBeLessThanOrEqual(1500);
  });

  it("writes a busy Seedance shot beat by beat, each beat with its own share of the seconds", () => {
    const c = card(4, { action: "Ravi hands Meera a glass. She wraps both hands round it. She takes a first sip.", motion: 2 });
    const p = motionPrompt(c, b, { dialect: "seedance", maxChars: 2000, audio: true, seconds: 8 });
    expect(p).toContain("[0-2s] Ravi hands Meera a glass. [2-4s] She wraps both hands round it. [4-6s] She takes a first sip. [6-8s] The movement settles and holds.");
    expect(p).toContain("PERFORMANCE:");
    expect(p).toContain("CONTINUITY:");
  });

  it("keeps every prompt within the length its model reads best, and keeps what matters most", () => {
    for (const m of videoModels()) {
      const p = motionPrompt(card(3, { cast: ["meera"], lines: [{ who: "meera", text: "Ek chai, please!" }], physics: true }), b, { dialect: m.dialect, maxChars: m.maxPrompt, audio: m.audio, seconds: 6 });
      expect(p.length, m.id).toBeLessThanOrEqual(m.maxPrompt);
      expect(p, m.id).toContain("Ravi pours chai");
      expect(p, m.id).toMatch(/Ends on:|ENDING STATE/);
    }
  });

  it("still writes a prompt for a card from before the detailed fields", () => {
    const old = { ...card(1) } as Record<string, unknown>;
    for (const k of ["intent", "performance", "camera", "composition", "atmosphere"]) delete old[k];
    const c = old as unknown as Parameters<typeof motionPrompt>[0];
    expect(motionPrompt(c, b, { dialect: "veo", maxChars: 1500, audio: false, seconds: 5 })).toContain("Camera: The camera holds completely still");
    expect(stillPrompt(c, b, 14)).not.toContain("undefined");
  });

  it("changes only the fingerprints a change touches", () => {
    const c = card(2);
    const still = stillPrint(c, b, "16:9");
    const take = takePrint(c, b, "16:9", null);
    const newLine = { ...c, lines: [{ who: "ravi", text: "Garam chai!" }] };
    expect(stillPrint(newLine, b, "16:9")).toBe(still);
    expect(takePrint(newLine, b, "16:9", null)).not.toBe(take);
    const newCoat = bible({ characters: b.characters.map((x) => (x.key === "ravi" ? { ...x, wardrobe: "a red shawl" } : x)) });
    expect(stillPrint(c, newCoat, "16:9")).not.toBe(still);
    expect(stillPrint(c, b, "9:16")).not.toBe(still);
  });
});

describe("the price", () => {
  const script = { bible: bible(), shots: shots() };

  it("makes reference sheets only for who is seen in two shots or more", () => {
    expect(sheetsNeeded(script)).toEqual({ characters: ["ravi", "meera"], places: ["stall", "street"] });
    const once = { bible: bible(), shots: shots().slice(0, 2) };
    expect(sheetsNeeded(once)).toEqual({ characters: [], places: [] });
  });

  it("prices the storyboard: the look frame, the sheets, two stills for a shot with people, and the voice-over", () => {
    const q = boardQuote(script, { usd: 0.04 }, FX);
    expect(q.sheets).toBe(5);
    expect(q.stills).toBe(7);
    const vo = (script.shots[0]!.vo!.length / 1000) * 0.03;
    expect(q.paise).toBe(Math.ceil(Number(((12 * 0.04 + vo) * FX * 100).toFixed(6))));
  });

  it("prices the film shot by shot with a reserve for retakes", () => {
    const q = filmQuote(script, { aspect: "16:9", tier: "standard" }, videoModels(), FX);
    expect(q.missing).toEqual([]);
    expect(q.shots.every((s) => s.model && s.paise > 0)).toBe(true);
    expect(q.reserve).toBeGreaterThanOrEqual(Math.floor(q.video * RESERVE) - 1);
    expect(q.paise).toBe(q.video + q.reserve + q.extras);
    expect(q.extras).toBeGreaterThan(0);
  });

  it("lists the shots no model can make", () => {
    const silent = videoModels().filter((m) => !m.audio);
    const q = filmQuote(script, { aspect: "16:9", tier: "premium" }, silent, FX);
    expect(q.missing).toEqual([4]);
  });
});

describe("the lists as read on 10 Dec 2026", () => {
  const live = datedVideoLive();
  const byId = (id: string) => live.find((m) => m.id === id)!;

  it("reads all thirty-three, and what the list now says about each", () => {
    expect(live).toHaveLength(33);
    expect(byId("alibaba/happywan").tasks).toEqual(["generate", "edit", "extend"]);
    expect(byId("alibaba/happywan").inputs).toEqual(["text", "image", "video", "audio"]);
    expect(byId("alibaba/happywan").required).toEqual(["text"]);
    expect(byId("black-forest-labs/flux-3-1-video").qualities).toEqual(["low", "high"]);
    expect(byId("black-forest-labs/flux-video-upscale").upscale).toEqual({ min: 1.5, max: 3 });
    expect(byId("heygen/avatar-iv").required).toEqual(["image", "audio"]);
  });

  it("drops a duration of -1", () => {
    expect(datedVideoBody()).toMatchObject({ data: expect.arrayContaining([expect.objectContaining({ id: "bytedance/seedance-2.5", supported_durations: expect.arrayContaining([-1]) })]) });
    expect(byId("bytedance/seedance-2.5").durations.every((d) => d > 0)).toBe(true);
    expect(byId("bytedance/seedance-2.5").durations[0]).toBe(4);
  });

  it("skips whatever is malformed and never throws", () => {
    const [m] = parseLive({ data: [{ id: "x/y", supported_tasks: "generate", input_modalities: [null, { type: 3 }, { type: "text" }, "video"], required_input_modalities: ["text", 4], upscale_factor: { min: "a", max: 2 }, supported_qualities: [1, "low"] }] });
    expect(m).toMatchObject({ id: "x/y", inputs: ["text"], required: ["text"], qualities: ["low"] });
    expect(m!.tasks).toBeUndefined();
    expect(m!.upscale).toBeUndefined();
    const [bare] = parseLive({ data: [{ id: "a/b" }] });
    expect(bare!.inputs).toBeUndefined();
  });

  it("catalogs the three understudies, none of the five retired, and prices every model", () => {
    const cat = datedVideoModels();
    const get = (id: string) => cat.find((m) => m.id === id);
    expect(get("black-forest-labs/flux-3-1-video")?.under).toBe("black-forest-labs/flux-3-video");
    expect(get("alibaba/happywan")?.under).toBe("alibaba/wan-3.0");
    expect(get("alibaba/happywan-prime")?.under).toBe("alibaba/wan-3.0-prime");
    for (const id of ["kwaivgi/kling-v3.0-pro", "kwaivgi/kling-v3.0-std", "kwaivgi/kling-video-o1", "alibaba/wan-2.6", "alibaba/wan-2.7"]) {
      expect(get(id), id).toBeUndefined();
      expect(CRAFT[id], `${id} is kept in CRAFT`).toBeDefined();
    }
    for (const m of cat) expect(usdPerSecond(m, { res: renderRes(m, m.tier), audio: false, aspect: "16:9" }), m.id).not.toBeNull();
  });

  it("sets aside the dearer of two equally specific prices, and never a reference price", () => {
    const m = byId("black-forest-labs/flux-3-1-video");
    expect(usdPerSecond(m, { res: "720p", audio: false, aspect: "16:9" })).toBe(0.12);
    expect(usdPerSecond(m, { res: "1080p", audio: false, aspect: "16:9" })).toBe(0.22);
    // The order the prices are written in does not decide it.
    const flipped = { skus: Object.fromEntries(Object.entries(m.skus).reverse()) };
    expect(usdPerSecond(flipped, { res: "720p", audio: false, aspect: "16:9" })).toBe(0.12);
  });

  it("puts Avatar IV first for a lip sync, then Avatar 6, then its Turbo", () => {
    expect(jobCatalog(live, "lipsync").map((m) => m.id)).toEqual(["heygen/avatar-iv", "heygen/heygen-avatar-6", "heygen/heygen-avatar-6-turbo"]);
  });

  it("leaves out a one-job model the list says cannot take what its job needs, and trusts our own list when it says nothing", () => {
    const edit = byId("black-forest-labs/flux-video-edit");
    const noVideo = { ...edit, id: "runway/aleph-2", inputs: ["text", "image"] };
    const silent = { ...edit, id: "runway/aleph-2" };
    delete silent.inputs;
    expect(jobCatalog([edit, noVideo], "edit").map((m) => m.id)).toEqual(["black-forest-labs/flux-video-edit"]);
    expect(jobCatalog([edit, silent], "edit").map((m) => m.id).sort()).toEqual(["black-forest-labs/flux-video-edit", "runway/aleph-2"]);
    const up = byId("black-forest-labs/flux-video-upscale");
    expect(jobCatalog([{ ...up, inputs: ["text", "image"] }], "upscale")).toEqual([]);
    expect(jobCatalog([up], "upscale")).toHaveLength(1);
    const lip = byId("heygen/avatar-iv");
    expect(jobCatalog([{ ...lip, inputs: ["text", "image"] }], "lipsync")).toEqual([]);
  });
});

describe("understudies", () => {
  const video = datedVideoModels();
  const lead = video.find((m) => m.id === "black-forest-labs/flux-3-video")!;
  const understudy = video.find((m) => m.id === "black-forest-labs/flux-3-1-video")!;
  const ranked = (over: Partial<Parameters<typeof route>[0]> = {}, models: CatalogModel[] = [lead, understudy]) =>
    route({ card: card(1, { cast: [], text: "OPEN", motion: 0 }), style: "live", aspect: "16:9", tier: "premium", models, ...over }).map((c) => c.model.id);

  it("takes a little off the understudy's score, and none once it is proven", () => {
    const score = (o: Partial<Parameters<typeof route>[0]> = {}) => route({ card: card(1, { cast: [] }), style: "live", aspect: "16:9", tier: "premium", models: [understudy], ...o })[0]!.score;
    expect(UNDERSTUDY).toBe(0.75);
    expect(Math.round((score({ proven: [understudy.id] }) - score()) * 100) / 100).toBe(UNDERSTUDY);
  });

  it("never goes on before its lead while the lead can do the shot", () => {
    expect(ranked()).toEqual([lead.id, understudy.id]);
    // Even when it would outscore its lead: a better-scored copy still waits behind.
    const better = { ...understudy, s: { ...understudy.s, realism: 5, text: 5, faces: 5, motion: 5 }, id: "x/better", under: lead.id };
    const worse = { ...lead, s: { ...lead.s, text: 0, realism: 0 } };
    expect(ranked({}, [worse, better])).toEqual([worse.id, better.id]);
  });

  it("goes first when its lead is blamed", () => {
    expect(ranked({ blamed: [lead.id] })).toEqual([understudy.id]);
  });

  it("goes first when its lead cannot do the shot: a continuing shot needs a last frame, and Flux 3.1 takes only a first", () => {
    expect(understudy.last).toBe(false);
    expect(ranked({ card: card(1, { cast: [], link: "continue" }) })).toEqual([lead.id]);
    // Where the lead cannot (no sound for a line), the understudy goes on alone.
    const mute = { ...lead, audio: false };
    expect(ranked({ card: card(1, { cast: ["ravi"], lines: [{ who: "ravi", text: "Hi." }] }) }, [mute, understudy])).toEqual([understudy.id]);
  });

  it("goes first on a retake that blames the lead, when it scores best of the rest", () => {
    const all = video.filter((m) => m.tier === "premium");
    const first = ranked({}, all);
    const next = ranked({ blamed: [first[0]!] }, all);
    expect(next).not.toContain(first[0]);
    const other = { ...understudy, id: "x/other", under: undefined, s: { ...understudy.s, text: 1, realism: 1 } };
    expect(ranked({ blamed: [lead.id] }, [lead, other, understudy])[0]).toBe(understudy.id);
  });

  it("loses the handicap and the waiting once the record says it has earned the part", () => {
    const better = { ...understudy, s: { ...understudy.s, realism: 5, text: 5, faces: 5, motion: 5, camera: 5 } };
    const worse = { ...lead, s: { ...lead.s, text: 0, realism: 0 } };
    expect(ranked({}, [worse, better])).toEqual([worse.id, better.id]);
    expect(ranked({ proven: [better.id] }, [worse, better])).toEqual([better.id, worse.id]);
  });

  it("holds for pictures too: behind its lead, first when the lead is out, free once proven", () => {
    const imgs = datedImageModels();
    const ask = { kind: "portrait" as const, text: null, refs: 0, aspect: "1:1", tier: "standard" as const };
    const ids = (models: CatalogImageModel[], o?: { proven?: string[] }) => routeImage(ask, models, o).map((c) => c.model.id);
    const lead = "google/gemini-nano-banana-2.1";
    const under = "google/gemini-nano-banana-3";
    const full = ids(imgs);
    expect(full.indexOf(under)).toBeGreaterThan(full.indexOf(lead));
    expect(ids(imgs.filter((m) => m.id !== lead))).toContain(under);
    // A better-scored understudy still waits behind its lead, unless proven.
    const pool = imgs.filter((m) => m.id === lead || m.id === under).map((m) => (m.id === under ? { ...m, s: { ...m.s, realism: 5, faces: 5 } } : { ...m, s: { ...m.s, realism: 1, faces: 1 } }));
    expect(ids(pool)).toEqual([lead, under]);
    expect(ids(pool, { proven: [under] })).toEqual([under, lead]);
  });

  it("asks a premium picture for a size and scales the rough price", () => {
    const m = datedImageModels().find((x) => x.id === "google/gemini-3-pro-image")!;
    const [c] = routeImage({ kind: "photo", text: null, refs: 0, aspect: "1:1", tier: "premium", pin: m.id }, [m]);
    expect(c!.resolution).toBe(pictureResolution(m, "premium"));
    expect(c!.resolution).toBe("4K");
    expect(c!.usd).toBeCloseTo(m.usd * 1.8, 6);
    const [d] = routeImage({ kind: "photo", text: null, refs: 0, aspect: "1:1", tier: "premium" }, [{ ...m, resolutions: ["1K", "2K"] }]);
    expect(d!.usd).toBeCloseTo(m.usd * 1.3, 6);
    const [e] = routeImage({ kind: "photo", text: null, refs: 0, aspect: "1:1", tier: "premium" }, [{ ...m, resolutions: [] }]);
    expect(e).toMatchObject({ resolution: "", usd: m.usd });
  });
});

describe("the size a take is made at", () => {
  it("counts sizes in steps, whatever the maker calls them", () => {
    expect(["360p", "480p", "540p", "720p", "768p", "1080p", "1K", "2K", "4K"].map(resClass)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it("takes off a little for every step below the tier's own, and nothing for above", () => {
    expect(SOFT).toEqual({ draft: 0.4, standard: 1, premium: 2 });
    expect(softness("720p", "premium")).toBe(2);
    expect(softness("480p", "premium")).toBe(4);
    expect(softness("1080p", "premium")).toBe(0);
    expect(softness("4K", "premium")).toBe(0);
    expect(softness("480p", "standard")).toBe(1);
    expect(softness("720p", "standard")).toBe(0);
    expect(softness("480p", "draft")).toBe(0.4);
    expect(softness("2K", "draft")).toBe(0);
  });

  it("marks a premium model that can only make 720p two points below the same model at 1080p", () => {
    const runway = datedVideoModels().find((m) => m.id === "runway/gen-4.5")!;
    const flat = { ...runway, skus: { duration_seconds: "0.1" } };
    const score = (m: CatalogModel) => route({ card: card(1, { cast: [], move: "orbit", motion: 1 }), style: "live", aspect: "16:9", tier: "premium", models: [m] })[0]!;
    const small = score({ ...flat, resolutions: ["720p"] });
    const big = score({ ...flat, resolutions: ["720p", "1080p"] });
    expect([small.res, big.res]).toEqual(["720p", "1080p"]);
    expect(Math.round((big.score - small.score) * 100) / 100).toBe(2);
  });
});
