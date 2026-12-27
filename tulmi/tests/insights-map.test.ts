/**
 * THE MAP THE SERVER PUBLISHES OF ITSELF IS WHOLE AND HONEST (src/insights/pipelines.ts, slots.ts, manifest.ts; docs/insights.md).
 *
 *   WHOLE     ids are unique, every step's slots exist, a "rules" step has none and every other step has one, a row is two to seven steps,
 *             names and sentences are short and plain (no addresses, no file names, no jargon), every tier and every slot is used.
 *   HONEST    the slots follow the settings (a changed setting changes the slot and marks it "setting"), each ladder built in slots.ts is
 *             the one its own code builds, the defaults repeated there are config.ts's, and the model names written by hand are still in
 *             the files they were read from.
 *   COMPLETE  THE DRIFT GUARD: the source is read for the purposes model calls are made with, and one that is on no step fails here with
 *             its name and its file. So does a purpose on the map that no call is made with any more.
 *
 * HOW THE SOURCE IS READ (no compiler: every file that says "purpose" is lexed once, about a second in all). A purpose is found
 *   1. as `purpose: "…"` or `where: "…"` in an object that also says what a model call says (a tier, a level, a role, a model, maxTokens,
 *      a schema, a budget): that is what tells a model call's purpose from a bot's description or the page reader's reason for a read;
 *   2. as `purpose: "some.thing"` with no such sign but a value shaped like a purpose's name (a dot, a colon or an underscore in it): a
 *      wrapper is being handed its purpose, and a wrapper nobody listed must not hide a call;
 *   3. as `purpose: NAME` where NAME is a constant of the same file holding a string;
 *   4. handed in by position, to a function of the same file whose parameter is called purpose (or where) and which passes it on;
 *   5. as the fixed start of a template (`cinema.treatment.${kind}` is "cinema.treatment.").
 * Two doors rename what they are handed, and the reading follows them: the web tools put "web_" in front (code/webTools.ts), and the
 * artifact maker continues a cut-off answer under the same purpose with ".continue" after it (artifacts/model.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
});

import { modelLadder, videoLadder, visionLadder } from "../src/agent/llm.js";
import { STT_MODEL as LIVE_WORDS_MODEL } from "../src/botsBots/planCallLiveWords.js";
import { IMAGE_CRAFT } from "../src/cinema/imageModels.js";
import { CRAFT } from "../src/cinema/models.js";
import { ladderOf, MODEL_TIERS, resetTierTableForTests, tierSettings } from "../src/code/brain/tiers.js";
import { resetConfigForTests } from "../src/config.js";
import { buildManifest, moneySettings, SHIPPED_MONEY } from "../src/insights/manifest.js";
import { AREAS } from "../src/insights/pipelines.js";
import {
  CINEMA_JOBS, CINEMA_MUSIC, LIVE_CALL_WORDS, liveEngineOf, MAIL_CHAIN, MODERATION_MODEL, modelSettings, ORACLE_CHAINS, READ_ALOUD_FALLBACK, RECALL_TRANSCRIPT,
  resolveSlots, SHIPPED_MODELS, SLOT_IDS, slotsAsShipped, slotsNow, WATCH_MODELS, type ModelSettings,
} from "../src/insights/slots.js";
import type { Slot, Step } from "../src/insights/types.js";
import { sttModelName } from "../src/pipeline/stt/openai.js";
import { TTS_FALLBACK_MODEL, TTS_FALLBACK_UNTIL_MS } from "../src/pipeline/tts.js";
import { ladderFor } from "../src/pipeline/writing/model.js";
import { liveProvider } from "../src/routes/writing/live-engines.js";
import { FALLBACK_PRICES, fileEngines, STT_USD_PER_MINUTE } from "../src/usage/cost.js";
import { PARTS, taskOf } from "../src/usage/tokens.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "..", "src");
const REPO = path.join(here, "..", "..");

// ---------------------------------------------------------------------------------------------------------------- the environment

const touched = new Set<string>();
const before = new Map<string, string | undefined>();
/** Settings for one test: put back, and the config read again, when it ends. */
function set(vars: Record<string, string | undefined>): void {
  for (const [k, v] of Object.entries(vars)) {
    if (!touched.has(k)) { touched.add(k); before.set(k, process.env[k]); }
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetConfigForTests();
  resetTierTableForTests();
}
afterEach(() => {
  for (const k of touched) { const v = before.get(k); if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  touched.clear();
  before.clear();
  resetConfigForTests();
  resetTierTableForTests();
});

const byId = (slots: Slot[]): Map<string, Slot> => new Map(slots.map((s) => [s.id, s]));
const ids = (s: Slot | undefined): string[] => (s?.models ?? []).map((m) => m.id);

const pipelines = AREAS.flatMap((a) => a.pipelines.map((p) => ({ area: a, p })));
const steps = pipelines.flatMap(({ p }) => p.steps.map((s) => ({ p, s: s as Step })));
const at = (p: { id: string }, s: { id: string }): string => `${p.id} / ${s.id}`;

// ================================================================================================================ whole

describe("the map is whole", () => {
  it("has unique ids: areas, pipelines everywhere, steps within their pipeline, slots", () => {
    const twice = (list: string[]): string[] => list.filter((x, i) => list.indexOf(x) !== i);
    expect(twice(AREAS.map((a) => a.id))).toEqual([]);
    expect(twice(pipelines.map(({ p }) => p.id))).toEqual([]);
    for (const { p } of pipelines) expect(twice(p.steps.map((s) => s.id)), p.id).toEqual([]);
    expect(twice([...SLOT_IDS])).toEqual([]);
    // A pipeline says which area it is in, so the dashboard can show one by its id alone.
    for (const { area, p } of pipelines) expect(p.id.startsWith(`${area.id}.`), p.id).toBe(true);
  });

  it("resolves every slot there is, in order, each with a model that has a name", () => {
    const slots = resolveSlots(SHIPPED_MODELS, 0);
    expect(slots.map((s) => s.id)).toEqual([...SLOT_IDS]);
    for (const s of slots) {
      expect(s.models.length, s.id).toBeGreaterThan(0);
      expect(s.label.trim().length, s.id).toBeGreaterThan(2);
      for (const m of s.models) {
        expect(m.id.trim(), s.id).toBe(m.id);
        expect(m.id.length, s.id).toBeGreaterThan(2);
        // OpenRouter knows a model as "vendor/model"; a "@effort" or an "openai:" is ours, never part of the name.
        if (m.via === "openrouter") expect(m.id, s.id).toMatch(/^[a-z0-9-]+\/[A-Za-z0-9._:-]+$/);
        expect(m.id, s.id).not.toMatch(/@|^openai:/);
      }
      expect(new Set(s.models.map((m) => `${m.via}:${m.id}`)).size, s.id).toBe(s.models.length);
    }
  });

  it("names only slots that exist, and names every one of them", () => {
    const known = new Set<string>(SLOT_IDS);
    const named = new Set<string>();
    for (const { p, s } of steps) for (const slot of s.slots) { expect(known.has(slot), `${at(p, s)} names ${slot}`).toBe(true); named.add(slot); }
    expect([...known].filter((x) => !named.has(x))).toEqual([]);
  });

  it("uses every brain tier somewhere", () => {
    const named = new Set(steps.flatMap(({ s }) => s.slots));
    for (const tier of MODEL_TIERS) expect(named.has(`tier:${tier}`), tier).toBe(true);
  });

  it("gives a rules step no slots and no purposes, and every other step a slot", () => {
    for (const { p, s } of steps) {
      if (s.kind === "rules") { expect(s.slots, at(p, s)).toEqual([]); expect(s.purposes, at(p, s)).toEqual([]); }
      else expect(s.slots.length, at(p, s)).toBeGreaterThan(0);
      expect(new Set(s.slots).size, at(p, s)).toBe(s.slots.length);
      expect(new Set(s.purposes).size, at(p, s)).toBe(s.purposes.length);
    }
  });

  it("keeps a row readable: two to seven steps, a model somewhere in it, rules steps the fewer", () => {
    for (const { p } of pipelines) {
      expect(p.steps.length, p.id).toBeGreaterThanOrEqual(2);
      expect(p.steps.length, p.id).toBeLessThanOrEqual(7);
      const rules = p.steps.filter((s) => s.kind === "rules").length;
      expect(p.steps.length - rules, p.id).toBeGreaterThan(0);
      expect(rules, p.id).toBeLessThanOrEqual(2);
    }
    const all = steps.length, rules = steps.filter(({ s }) => s.kind === "rules").length;
    expect(rules / all).toBeLessThan(0.25);
  });

  it("says when an optional step runs, and only then", () => {
    for (const { p, s } of steps) {
      if (s.optional) { expect(s.when?.trim().length ?? 0, at(p, s)).toBeGreaterThan(3); expect(s.when!.length, at(p, s)).toBeLessThanOrEqual(40); }
      else expect(s.when, at(p, s)).toBeUndefined();
      // A row that is all "sometimes" does not say what the pipeline does.
    }
  });

  it("is written in short plain words: no addresses, no file names, no jargon", () => {
    const words = (t: string): number => t.trim().split(/\s+/).length;
    /** What a reader who never saw the code would trip on. */
    const SHORTHAND = /\b(?:STT|TTS|LLM|JSON|API|SDK|HTTP|HTTPS|POST|GET|URL|SQL|OCR|SFU|PCM|NDJSON|MCP|CAS|SSE|JWT)\b/;
    const JARGON = /\b(?:webhooks?|endpoints?|ffmpeg|tokens?|prompts?|schemas?|payloads?|regex|enum|async|webrtc|diariz\w*|tiers?|middleware|backend|frontend)\b/i;
    const ADDRESS = /\/v\d|\/[a-z]+\/|https?:|\.(?:ts|js|py|json|md)\b|[a-z]+_[a-z]+|\(\)|`|\$\{/;
    const plain = (text: string, where: string): void => {
      expect(text, where).toBe(text.trim());
      expect(SHORTHAND.test(text) || JARGON.test(text), `${where}: "${text}"`).toBe(false);
      expect(ADDRESS.test(text), `${where}: "${text}"`).toBe(false);
      expect(/[—–]|\s{2,}|\.\./.test(text), `${where}: "${text}"`).toBe(false);
    };
    const sentence = (text: string, where: string, max: number): void => {
      plain(text, where);
      expect(text.length, `${where}: "${text}"`).toBeLessThanOrEqual(max);
      expect(/[.?]$/.test(text), `${where}: "${text}"`).toBe(true);
      // One sentence: nothing ends inside it. (A colon carries a second thought; a full stop starts a second sentence.)
      expect(/[.?!]\s/.test(text.slice(0, -1)), `${where}: "${text}"`).toBe(false);
    };
    for (const a of AREAS) {
      plain(a.name, a.id);
      expect(words(a.name), a.id).toBeLessThanOrEqual(4);
      plain(a.what, a.id);
      expect(a.what.length, a.id).toBeLessThanOrEqual(130);
    }
    for (const { p } of pipelines) {
      plain(p.name, p.id);
      expect(words(p.name), p.id).toBeLessThanOrEqual(5);
      expect(p.name.length, p.id).toBeLessThanOrEqual(32);
      sentence(p.what, p.id, 120);
    }
    for (const { p, s } of steps) {
      plain(s.name, at(p, s));
      expect(words(s.name), `${at(p, s)}: "${s.name}"`).toBeLessThanOrEqual(4);
      expect(s.name.length, `${at(p, s)}: "${s.name}"`).toBeLessThanOrEqual(26);
      expect(/^[A-Z]/.test(s.name), at(p, s)).toBe(true);
      sentence(s.what, at(p, s), 130);
      if (s.when) plain(s.when, at(p, s));
      expect(s.id, at(p, s)).toMatch(/^[a-z]+$/);
    }
    // Two or three words is the rule; four is the exception.
    expect(steps.filter(({ s }) => words(s.name) === 4).length / steps.length).toBeLessThan(0.15);
  });

  it("covers the product: every area the app has", () => {
    expect(AREAS.map((a) => a.id)).toEqual([
      "keyboard", "ask", "talk", "bots", "nudj", "xode", "cinema", "wall", "lingo", "meetings", "notes", "sites", "web", "artifacts", "screens", "mail", "oracle", "safety",
    ]);
  });
});

// ================================================================================================================ honest

describe("the slots follow the settings", () => {
  it("repeats config.ts's defaults exactly (a default changed there and not in slots.ts or manifest.ts fails here, by name)", () => {
    const live = modelSettings();
    for (const k of Object.keys(SHIPPED_MODELS) as Array<keyof ModelSettings>) {
      if (k === "keys") continue;
      expect(live[k], k).toEqual(SHIPPED_MODELS[k]);
    }
    // The suite runs with free-for-all off (tests/setup.ts); the code's own default is what is checked here.
    set({ FREE_FOR_ALL: undefined });
    expect(moneySettings()).toEqual(SHIPPED_MONEY);
    expect(buildManifest(1, { shipped: true }).prices.sttUsdPerMinute).toEqual({ ...STT_USD_PER_MINUTE });
  });

  it("says which providers' keys are in place, and never a key", () => {
    expect(modelSettings().keys).toEqual({ groq: true, sarvam: false, deepgram: false, openai: false });
    set({ SARVAM_API_KEY: "secret-sarvam", DEEPGRAM_API_KEY: "secret-deepgram", OPENAI_API_KEY: "secret-openai" });
    expect(modelSettings().keys).toEqual({ groq: true, sarvam: true, deepgram: true, openai: true });
    expect(JSON.stringify(buildManifest(1))).not.toMatch(/secret-|"k"/);
  });

  it("marks every slot default with nothing set, and the workers' as shipped", () => {
    // Every key in place, as a real server has them: only then is this server the one that ships.
    set({ SARVAM_API_KEY: "k", DEEPGRAM_API_KEY: "k", OPENAI_API_KEY: "k" });
    for (const s of slotsNow(0)) expect(s.from, s.id).toBe(s.id.startsWith("worker:") ? "shipped" : "default");
    expect(slotsNow(0)).toEqual(slotsAsShipped(0));
  });

  it("CLEANUP_MODEL moves the writer and every ladder it is the last rung of", () => {
    set({ CLEANUP_MODEL: "acme/writer-9" });
    const now = byId(slotsNow(0));
    expect(ids(now.get("writer"))).toEqual(["acme/writer-9", "openai/gpt-5.4-mini", "anthropic/claude-haiku-5.5", "google/gemini-3.8-flash"]);
    expect(ids(now.get("portrait"))[0]).toBe("acme/writer-9");
    expect(ids(now.get("notes"))).toEqual(["acme/writer-9"]);
    expect(ids(now.get("translate"))).toEqual(["acme/writer-9"]);
    expect(ids(now.get("ask:text"))).toEqual(["openai/gpt-6-luna", "anthropic/claude-haiku-5.5", "acme/writer-9"]);
    expect(ids(now.get("nudj:text"))).toEqual(["acme/writer-9", "anthropic/claude-haiku-5.5"]);
    for (const id of ["writer", "portrait", "notes", "translate", "ask:text", "ask:picture", "ask:deep", "nudj:text"]) expect(now.get(id)?.from, id).toBe("setting");
    for (const id of ["meet", "ask:clip", "nudj:picture", "tier:cheap", "stt:file", "cinema:video"]) expect(now.get(id)?.from, id).toBe("default");
    expect(now.get("worker:mail")?.from).toBe("shipped");
  });

  it("the writer's own settings: the fallbacks, the portrait's model, the notes' and the meeting's", () => {
    set({ WRITER_FALLBACK_MODELS: " acme/spare , openai/gpt-5.4-mini ", PORTRAIT_MODEL: "acme/portrait", NOTES_MODEL: "acme/notes", MEET_MODEL: "acme/meet" });
    const now = byId(slotsNow(0));
    expect(ids(now.get("writer"))).toEqual(["openai/gpt-5.4-mini", "acme/spare"]);
    expect(ids(now.get("portrait"))).toEqual(["acme/portrait", "acme/spare", "openai/gpt-5.4-mini"]);
    expect(ids(now.get("meet"))).toEqual(["acme/meet", "acme/spare", "openai/gpt-5.4-mini"]);
    expect(ids(now.get("notes"))).toEqual(["acme/notes"]);
    for (const id of ["writer", "portrait", "meet", "notes"]) expect(now.get(id)?.from, id).toBe("setting");
    expect(now.get("translate")?.from).toBe("default");
  });

  it("CODE_MODEL_TIERS and CODE_INDIC_MODEL move the tiers, their prices, and nothing else", () => {
    set({ CODE_MODEL_TIERS: JSON.stringify({ cheap: { models: ["acme/cheap-1", "acme/cheap-2"], usdPerMIn: 2 }, strong: { maxTokens: 9000 } }) });
    let now = byId(slotsNow(0));
    expect(ids(now.get("tier:cheap"))).toEqual(["acme/cheap-1", "acme/cheap-2"]);
    expect(now.get("tier:cheap")).toMatchObject({ from: "setting", usdPerMIn: 2, usdPerMOut: 5, how: "ladder", setting: "CODE_MODEL_TIERS" });
    // The indic tier is the cheap ladder unless it is set on its own.
    expect(ids(now.get("tier:indic"))).toEqual(["acme/cheap-1", "acme/cheap-2"]);
    expect(now.get("tier:indic")?.from).toBe("setting");
    // A tier whose models and prices did not change is still as shipped, whatever else of it was set.
    expect(now.get("tier:strong")).toMatchObject({ from: "default", usdPerMIn: 3, usdPerMOut: 15 });
    expect(now.get("tier:tiny")?.from).toBe("default");
    expect(now.get("tier:review")).toMatchObject({ from: "default", how: "pool" });
    expect(now.get("writer")?.from).toBe("default");

    set({ CODE_MODEL_TIERS: undefined, CODE_INDIC_MODEL: "acme/indic" });
    now = byId(slotsNow(0));
    expect(ids(now.get("tier:indic"))).toEqual(["acme/indic", "tencent/hy4-flash", "deepseek/deepseek-v4.1-flash-1017", "anthropic/claude-haiku-5.5"]);
    expect(now.get("tier:indic")?.from).toBe("setting");
    expect(now.get("tier:cheap")?.from).toBe("default");
  });

  it("each tier's slot is the brain's own ladder and prices", () => {
    set({ CODE_MODEL_TIERS: JSON.stringify({ review: { models: ["acme/a", "other/b"] }, vision: { usdPerMOut: 9 } }), CODE_INDIC_MODEL: "acme/indic" });
    const now = byId(slotsNow(0));
    for (const tier of MODEL_TIERS) {
      const slot = now.get(`tier:${tier}`)!;
      expect(ids(slot), tier).toEqual(ladderOf(tier));
      expect([slot.usdPerMIn, slot.usdPerMOut], tier).toEqual([tierSettings(tier).usdPerMIn, tierSettings(tier).usdPerMOut]);
      expect(slot.models.every((m) => m.via === "openrouter"), tier).toBe(true);
    }
  });

  it("Ask's three ladders are the ones agent/llm.ts builds, as shipped and as set", () => {
    const same = (): void => {
      const now = byId(slotsNow(0));
      expect(ids(now.get("ask:text"))).toEqual(modelLadder());
      expect(ids(now.get("ask:picture"))).toEqual(visionLadder(false));
      expect(ids(now.get("ask:deep"))).toEqual(visionLadder(true));
      expect(ids(now.get("ask:clip"))).toEqual(videoLadder());
    };
    same();
    set({
      AGENT_MODEL: "acme/plan", AGENT_FALLBACK_MODELS: "acme/spare, acme/plan,,openai/gpt-5.4-mini", AGENT_VISION_MODEL: "acme/see", AGENT_VISION_FALLBACK_MODELS: "acme/see2 ,acme/see",
      AGENT_VISION_DEEP_MODEL: "acme/deep", AGENT_VIDEO_MODEL: "acme/clip", AGENT_VIDEO_FALLBACK_MODELS: "",
    });
    same();
    const now = byId(slotsNow(0));
    expect(ids(now.get("ask:text"))).toEqual(["acme/plan", "acme/spare", "openai/gpt-5.4-mini"]);
    expect(ids(now.get("ask:deep"))).toEqual(["acme/deep", "acme/see", "acme/see2", "openai/gpt-5.4-mini"]);
    expect(ids(now.get("ask:clip"))).toEqual(["acme/clip"]);
    expect(ids(now.get("nudj:picture"))).toEqual(["acme/see", "acme/see2"]);
    for (const id of ["ask:text", "ask:picture", "ask:deep", "ask:clip", "nudj:text", "nudj:picture"]) expect(now.get(id)?.from, id).toBe("setting");
  });

  it("the writer's ladder is the one pipeline/writing/model.ts tries", () => {
    expect(ids(byId(slotsNow(0)).get("writer"))).toEqual(ladderFor("openai/gpt-5.4-mini"));
    set({ CLEANUP_MODEL: "acme/w", WRITER_FALLBACK_MODELS: "acme/x,acme/w, acme/y" });
    const now = byId(slotsNow(0));
    expect(ids(now.get("writer"))).toEqual(ladderFor("acme/w"));
    expect(ids(now.get("meet"))).toEqual(ladderFor("anthropic/claude-haiku-5.5"));
  });

  it("a recording is heard by the engines the meter counts, then by OpenAI's recogniser when one alone fails", () => {
    const heardBy = (): string[] => fileEngines();
    let file = byId(slotsNow(0)).get("stt:file")!;
    expect(heardBy()).toEqual(["groq"]);
    expect(file).toMatchObject({ how: "ladder", from: "default", models: [{ id: "whisper-large-v3-turbo", via: "groq" }, { id: sttModelName("gpt-4o-mini-transcribe", true), via: "openrouter" }] });

    // "auto" with Sarvam: every leg hears the same clip at once.
    set({ STT_PROVIDER: "auto", SARVAM_API_KEY: "k" });
    file = byId(slotsNow(0)).get("stt:file")!;
    expect(heardBy()).toEqual(["sarvam", "groq"]);
    expect(file).toMatchObject({ how: "together", from: "setting", models: [{ id: "saaras:v3", via: "sarvam" }, { id: "whisper-large-v3-turbo", via: "groq" }] });
    set({ STT_AUTO_INCLUDE_DEEPGRAM: "true", DEEPGRAM_API_KEY: "k", DEEPGRAM_STT_MODEL: "nova-9" });
    file = byId(slotsNow(0)).get("stt:file")!;
    expect(heardBy()).toEqual(["sarvam", "groq", "deepgram"]);
    expect(file.models[2]).toEqual({ id: "nova-9", via: "deepgram" });

    // OpenAI's recogniser alone: by OpenRouter's name through OpenRouter, by its own asked directly; no second rung, it is the spare.
    set({ STT_PROVIDER: "openai", OPENAI_STT_MODEL: "gpt-4o-transcribe", STT_AUTO_INCLUDE_DEEPGRAM: undefined });
    expect(heardBy()).toEqual(["openai"]);
    expect(byId(slotsNow(0)).get("stt:file")).toMatchObject({ how: "ladder", from: "setting", models: [{ id: "openai/gpt-4o-transcribe", via: "openrouter" }] });
    set({ OPENAI_STT_VIA_OPENROUTER: "false", OPENAI_API_KEY: "k" });
    expect(byId(slotsNow(0)).get("stt:file")?.models).toEqual([{ id: "gpt-4o-transcribe", via: "openai" }]);

    set({ STT_PROVIDER: "sarvam", OPENAI_STT_MODEL: undefined, OPENAI_STT_VIA_OPENROUTER: undefined });
    expect(heardBy()).toEqual(["sarvam"]);
    expect(byId(slotsNow(0)).get("stt:file")?.models).toEqual([{ id: "saaras:v3", via: "sarvam" }, { id: "openai/gpt-4o-mini-transcribe", via: "openrouter" }]);
  });

  it("live speech is heard by the engine routes/writing/live-engines.ts opens, and by the second one beside it when it has a key", () => {
    const cases: Array<Record<string, string | undefined>> = [
      {},
      { SARVAM_API_KEY: "k" },
      { STT_LIVE_PROVIDER: "sarvam" },
      { STT_LIVE_PROVIDER: "sarvam", SARVAM_API_KEY: "k", DEEPGRAM_API_KEY: "k" },
      { STT_LIVE_PROVIDER: "openai" },
      { STT_LIVE_PROVIDER: "openai", OPENAI_STT_VIA_OPENROUTER: "false" },
      { STT_LIVE_PROVIDER: "openai", OPENAI_STT_VIA_OPENROUTER: "false", OPENAI_API_KEY: "k" },
      { STT_LIVE_PROVIDER: "openrouter" },
    ];
    const clear = { STT_LIVE_PROVIDER: undefined, SARVAM_API_KEY: undefined, DEEPGRAM_API_KEY: undefined, OPENAI_API_KEY: undefined, OPENAI_STT_VIA_OPENROUTER: undefined };
    for (const c of cases) { set({ ...clear, ...c }); expect(liveEngineOf(modelSettings()), JSON.stringify(c)).toBe(liveProvider()); }

    set({ ...clear });
    expect(byId(slotsNow(0)).get("stt:live")).toMatchObject({ how: "ladder", models: [{ id: "nova-2", via: "deepgram" }] });
    set({ SARVAM_API_KEY: "k" });
    expect(byId(slotsNow(0)).get("stt:live")).toMatchObject({ how: "together", models: [{ id: "nova-2", via: "deepgram" }, { id: "saaras:v3", via: "sarvam" }] });
    set({ STT_LIVE_PROVIDER: "sarvam", DEEPGRAM_API_KEY: "k" });
    expect(byId(slotsNow(0)).get("stt:live")?.models).toEqual([{ id: "saaras:v3", via: "sarvam" }, { id: "nova-2", via: "deepgram" }]);
    set({ STT_LIVE_DUAL: "false" });
    expect(byId(slotsNow(0)).get("stt:live")).toMatchObject({ how: "ladder", from: "setting", models: [{ id: "saaras:v3", via: "sarvam" }] });
    set({ STT_LIVE_PROVIDER: "openrouter", STT_LIVE_DUAL: undefined, SARVAM_API_KEY: undefined, DEEPGRAM_API_KEY: undefined });
    expect(byId(slotsNow(0)).get("stt:live")?.models).toEqual([{ id: "openai/gpt-4o-mini-transcribe", via: "openrouter" }]);
  });

  it("reading aloud: OpenRouter's voice, or OpenAI's with its one fallback while that model still exists", () => {
    expect(READ_ALOUD_FALLBACK).toEqual({ model: TTS_FALLBACK_MODEL, untilMs: TTS_FALLBACK_UNTIL_MS });
    expect(byId(slotsNow(0)).get("tts:read")?.models).toEqual([{ id: "elevenlabs/eleven-multilingual-v2", via: "openrouter" }]);
    set({ TTS_VIA_OPENROUTER: "false", OPENAI_API_KEY: "k" });
    expect(byId(slotsNow(TTS_FALLBACK_UNTIL_MS - 1)).get("tts:read")).toMatchObject({ from: "setting", models: [{ id: "gpt-realtime-2.1-mini", via: "openai" }, { id: "gpt-4o-mini-tts", via: "openai" }] });
    expect(byId(slotsNow(TTS_FALLBACK_UNTIL_MS)).get("tts:read")?.models).toEqual([{ id: "gpt-realtime-2.1-mini", via: "openai" }]);
    set({ OPENAI_TTS_MODEL: "tts-9" });
    expect(byId(slotsNow(0)).get("tts:read")?.models).toEqual([{ id: "tts-9", via: "openai" }]);
    // Ask's own voice is OpenRouter's: with that road closed, the same reader speaks for it.
    expect(byId(slotsNow(0)).get("tts:ask")?.models).toEqual([{ id: "tts-9", via: "openai" }]);
    set({ TTS_VIA_OPENROUTER: undefined, ASK_VOICE_MODEL: "acme/voice", OPENAI_REALTIME_MODEL: "gpt-realtime-9" });
    const now = byId(slotsNow(0));
    expect(now.get("tts:ask")).toMatchObject({ from: "setting", models: [{ id: "acme/voice", via: "openrouter" }] });
    expect(now.get("realtime")).toMatchObject({ from: "setting", models: [{ id: "gpt-realtime-9", via: "openai" }] });
  });

  it("who said what: the same three, OpenAI's first for a meeting in the room", () => {
    const now = byId(slotsNow(0));
    expect(now.get("diarize")?.models).toEqual([{ id: "elevenlabs/scribe-v2", via: "openrouter" }, { id: "nova-3", via: "deepgram" }, { id: "gpt-4o-transcribe-diarize", via: "openai" }]);
    expect(now.get("diarize:room")?.models.map((m) => m.via)).toEqual(["openai", "openrouter", "deepgram"]);
    // The order is notes/speakers.ts's own.
    const speakers = fs.readFileSync(path.join(SRC, "notes", "speakers.ts"), "utf8");
    expect(speakers).toMatch(/diarizeOpenRouter\(audio, format\)\) \?\? \(await diarizeDeepgram\(audio, format\)\) \?\? \(await diarizeOpenAI\(audio, format\)\)/);
    expect(speakers).toMatch(/diarizeOpenAI\(audio, format\)\) \?\? \(await diarizeOpenRouter\(audio, format\)\) \?\? \(await diarizeDeepgram\(audio, format\)\)/);
  });

  it("cinema's lists are the craft tables as shipped, and dubbing's are its settings", () => {
    const now = byId(slotsNow(0));
    expect(ids(now.get("cinema:video"))).toEqual(Object.keys(CRAFT));
    expect(ids(now.get("cinema:picture"))).toEqual(Object.keys(IMAGE_CRAFT));
    expect(now.get("cinema:video")?.how).toBe("pool");
    expect(ids(now.get("dub:hear"))).toEqual(["elevenlabs/scribe-v2", "microsoft/mai-transcribe-2.5", "fish-audio/transcribe-1-pro"]);
    set({ DUB_STT_MODELS: "acme/ears", DUB_VOICE_MODELS: "acme/v1, acme/v2", DUB_SEPARATE_MODELS: "acme/split", DUB_LIPSYNC_MODELS: "acme/lips" });
    const set2 = byId(slotsNow(0));
    expect(ids(set2.get("dub:hear"))).toEqual(["acme/ears"]);
    expect(ids(set2.get("dub:voice"))).toEqual(["acme/v1", "acme/v2"]);
    expect(ids(set2.get("dub:split"))).toEqual(["acme/split"]);
    expect(ids(set2.get("dub:lips"))).toEqual(["acme/lips"]);
    for (const id of ["dub:hear", "dub:voice", "dub:split", "dub:lips"]) expect(set2.get(id)?.from, id).toBe("setting");
  });
});

describe("the model names written by hand are still where they were read", () => {
  const read = (...parts: string[]): string | null => {
    const file = path.join(...parts);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  };

  it("cinema's one-job models, best first (cinema/models.ts JOBS)", () => {
    const text = read(SRC, "cinema", "models.ts")!;
    const block = text.slice(text.indexOf("const JOBS"), text.indexOf("};", text.indexOf("const JOBS")));
    const jobs = [...block.matchAll(/"([^"]+)":\s*\{\s*job:\s*"(\w+)",\s*prefer:\s*(\d+)/g)].map((m) => ({ id: m[1]!, job: m[2]!, prefer: Number(m[3]) }));
    expect(jobs.length).toBeGreaterThan(3);
    const of = (job: string): string[] => jobs.filter((j) => j.job === job).sort((a, b) => b.prefer - a.prefer).map((j) => j.id);
    expect([...CINEMA_JOBS.lipsync]).toEqual(of("lipsync"));
    expect([...CINEMA_JOBS.mend]).toEqual(of("edit"));
    expect([...CINEMA_JOBS.enlarge]).toEqual(of("upscale"));
    expect(jobs.length).toBe(CINEMA_JOBS.lipsync.length + CINEMA_JOBS.mend.length + CINEMA_JOBS.enlarge.length);
  });

  it("cinema's music, the live call's words, the safety model and Recall's transcript", () => {
    const sound = read(SRC, "cinema", "openrouter.ts")!;
    expect([...new Set(sound.match(/google\/lyria-[a-z0-9-]+/g))].sort()).toEqual([...CINEMA_MUSIC].sort());
    expect(LIVE_CALL_WORDS).toBe(LIVE_WORDS_MODEL);
    expect(read(SRC, "botsBots", "filter.ts")).toContain(`"${MODERATION_MODEL}"`);
    expect(read(SRC, "meet", "recall.ts")).toContain(`${RECALL_TRANSCRIPT}:`);
  });

  // The workers are their own packages beside this one. Where only this package was checked out there is nothing to read them from.
  it("the watch check's two models (media-worker)", () => {
    const text = read(REPO, "media-worker", "fetch_watch_models.py");
    if (text === null) return;
    expect([...new Set(text.match(/"Xenova\/[A-Za-z0-9-]+"/g))].sort()).toEqual([`"${WATCH_MODELS.words}"`, `"${WATCH_MODELS.sight}"`].sort());
  });

  it("Sribbu's chain (mail-worker) and Chamen's (oracle-worker, the profile it runs with)", () => {
    const mail = read(REPO, "mail-worker", "server", "config.ts");
    if (mail !== null) expect(mail).toContain(`env("MAIL_MODELS", "${MAIL_CHAIN}")`);
    const oracle = read(REPO, "oracle-worker", "app", "core", "config.py");
    if (oracle !== null) {
      const bot = oracle.slice(oracle.indexOf('"bot": {'));
      expect(bot).toContain(`"LLM_CHAIN_CHAT": "${ORACLE_CHAINS.chat}"`);
      expect(bot).toContain(`"LLM_CHAIN_DEEP": "${ORACLE_CHAINS.chat}"`);
      expect(bot).toContain(`"LLM_CHAIN_FAST": "${ORACLE_CHAINS.fast}"`);
      expect(oracle).toContain(`ORACLE_EMBED_MODEL: str = "${ORACLE_CHAINS.embed}"`);
    }
    const compose = read(REPO, "docker-compose.yml");
    if (compose !== null) expect(compose).toMatch(/ORACLE_PROFILE:\s*bot/);
    const worker = byId(slotsAsShipped(0));
    expect(worker.get("worker:mail")?.models).toEqual([{ id: "anthropic/claude-sonnet-5.5", via: "openrouter" }, { id: "google/gemini-3.8-flash", via: "openrouter" }]);
    expect(worker.get("worker:oracle")?.models[2]).toEqual({ id: "gpt-6.1-sol", via: "openai" });
    expect(worker.get("worker:oracle-fast")?.models[1]).toEqual({ id: "gpt-6-luna", via: "openai" });
  });
});

// ================================================================================================================ the manifest

describe("the manifest", () => {
  it("is the map with its slots resolved, and the numbers that read the rest of the database", () => {
    const m = buildManifest(1_800_000_000_000);
    const pkg = JSON.parse(fs.readFileSync(path.join(here, "..", "package.json"), "utf8")) as { version: string };
    expect(m).toMatchObject({ v: 1, app: "x0", name: "X0 Bot", version: pkg.version, atMs: 1_800_000_000_000, usdInr: 88, callLog: true });
    expect(m.areas.length).toBe(AREAS.length);
    expect(m.slots.map((s) => s.id)).toEqual([...SLOT_IDS]);
    expect(m.prices).toEqual({ sttUsdPerMinute: { ...STT_USD_PER_MINUTE }, ttsUsdPerMChars: 15, unlisted: { ...FALLBACK_PRICES } });
    // The suite's own setting (free-for-all off): the three months are what the meter allows.
    expect(m.plans).toEqual({ freeForAll: false, freeMonthUsd: 3, liteMonthUsd: 35, eliteMonthUsd: 450 });
    // Plain data: what is written to the database is what was built.
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });

  it("follows the settings for its numbers", () => {
    set({ CODE_USD_INR: "90", USAGE_FREE_MONTH_USD: "5", USAGE_LITE_STRETCHES_USD: "10,10,10,10,10", USAGE_ELITE_STRETCHES_USD: "100,100,100,100,100", USAGE_TTS_USD_PER_1M_CHARS: "30",
      USAGE_STT_USD_PER_MINUTE: JSON.stringify({ deepgram: 0.01 }), FREE_FOR_ALL: "true", INSIGHTS: "false" });
    const m = buildManifest(5);
    expect(m.usdInr).toBe(90);
    expect(m.plans).toEqual({ freeForAll: true, freeMonthUsd: 5, liteMonthUsd: 50, eliteMonthUsd: 500 });
    expect(m.prices.ttsUsdPerMChars).toBe(30);
    expect(m.prices.sttUsdPerMinute).toEqual({ ...STT_USD_PER_MINUTE, deepgram: 0.01 });
    expect(m.callLog).toBe(false);
  });

  it("files a purpose under the same part of the app as the token log does", () => {
    const m = buildManifest(1);
    expect(m.parts.length).toBe(PARTS.length);
    const partOf = (purpose: string): string => m.parts.find((p) => new RegExp(p.pattern).test(purpose.toLowerCase()))?.key ?? "f:other";
    const purposes = [...new Set(steps.flatMap(({ s }) => s.purposes))].map((p) => p.replace(/\.\*$/, ".x"));
    expect(purposes.length).toBeGreaterThan(100);
    for (const p of [...purposes, "Cinema.Watch.Describe", "nothing.known"]) expect(partOf(p), p).toBe(taskOf(p).key);
    for (const p of m.parts) expect(p.label.length, p.key).toBeGreaterThan(2);
  });

  it("is a copy: changing one manifest changes neither the map nor the next manifest", () => {
    const a = buildManifest(1);
    a.areas[0]!.pipelines[0]!.steps[0]!.slots.push("nothing");
    a.areas[0]!.pipelines[0]!.steps[0]!.purposes.length = 0;
    a.slots[0]!.models.length = 0;
    const b = buildManifest(1);
    expect(b.areas[0]!.pipelines[0]!.steps[0]).toEqual(AREAS[0]!.pipelines[0]!.steps[0]);
    expect(b.slots[0]!.models.length).toBeGreaterThan(0);
  });

  it("as shipped: no setting of this machine is read, and nothing in it is from a setting", () => {
    // A machine with no key at all, where the config cannot even be read.
    set({ OPENROUTER_API_KEY: undefined, GROQ_API_KEY: undefined, CLEANUP_MODEL: "acme/set-here", CODE_USD_INR: "99" });
    expect(() => buildManifest(1)).toThrow();
    const m = buildManifest(0, { shipped: true });
    expect(m).toMatchObject({ atMs: 0, usdInr: 88, callLog: true, plans: { freeForAll: true, freeMonthUsd: 3, liteMonthUsd: 35, eliteMonthUsd: 450 } });
    expect(new Set(m.slots.map((s) => s.from))).toEqual(new Set(["default", "shipped"]));
    expect(JSON.stringify(m)).not.toContain("acme/set-here");
    expect(buildManifest(0, { shipped: true })).toEqual(m);
  });
});

// ================================================================================================================ the drift guard

/** The source as it can be searched: comments and regular expressions blanked, and which characters are inside a string or a template. */
interface Lexed { code: string; text: Uint8Array }

function lex(src: string): Lexed {
  const out = src.split("");
  const text = new Uint8Array(src.length);
  const n = src.length;
  const blank = (a: number, b: number): void => { for (let k = a; k < b; k += 1) if (out[k] !== "\n") out[k] = " "; };
  const quoted = (i: number): number => {
    const q = src[i];
    let j = i + 1;
    while (j < n && src[j] !== q && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, n);
  };
  const template = (i: number): number => {
    let j = i + 1;
    while (j < n && src[j] !== "`") {
      if (src[j] === "\\") j += 2;
      else if (src[j] === "$" && src[j + 1] === "{") j = code(j + 2, true);
      else j += 1;
    }
    return Math.min(j + 1, n);
  };
  /** The last character of code that was not space: what a "/" after it means (a division, or the start of a regular expression). */
  let last = "";
  function code(from: number, inTemplate: boolean): number {
    let i = from, depth = 0;
    while (i < n) {
      const c = src[i]!, d = src[i + 1];
      if (c === "/" && d === "/") { let j = i; while (j < n && src[j] !== "\n") j += 1; blank(i, j); i = j; continue; }
      if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); const j = e < 0 ? n : e + 2; blank(i, j); i = j; continue; }
      if (c === '"' || c === "'") { const j = quoted(i); if (!inTemplate) text.fill(1, i, j); i = j; last = '"'; continue; }
      if (c === "`") { const j = template(i); if (!inTemplate) text.fill(1, i, j); i = j; last = '"'; continue; }
      if (c === "/" && (last === "" || "(,=:[!&|?{};+-*%<>~^".includes(last) || /\b(?:return|typeof|case|in|of|void|delete)$/.test(src.slice(Math.max(0, i - 8), i).trimEnd()))) {
        let j = i + 1, inClass = false, closed = false;
        while (j < n && src[j] !== "\n") {
          if (src[j] === "\\") { j += 2; continue; }
          if (src[j] === "[") inClass = true;
          else if (src[j] === "]") inClass = false;
          else if (src[j] === "/" && !inClass) { closed = true; break; }
          j += 1;
        }
        if (closed) { blank(i, j + 1); i = j + 1; last = ")"; continue; }
      }
      if (inTemplate) {
        if (c === "{") depth += 1;
        else if (c === "}") { if (depth === 0) return i + 1; depth -= 1; }
      }
      if (c.trim()) last = c;
      i += 1;
    }
    return i;
  }
  code(0, false);
  return { code: out.join(""), text };
}

const OPENS = "([{", CLOSES = ")]}";

/** Where the expression starting at `from` ends: the next comma, semicolon or closing bracket that is its own. */
function exprEnd(L: Lexed, from: number, stop: number = L.code.length): number {
  let depth = 0;
  for (let i = from; i < stop; i += 1) {
    if (L.text[i]) continue;
    const c = L.code[i]!;
    if (OPENS.includes(c)) depth += 1;
    else if (CLOSES.includes(c)) { if (depth === 0) return i; depth -= 1; }
    else if ((c === "," || c === ";") && depth === 0) return i;
  }
  return stop;
}
/** The bracket that encloses `at`, or -1. */
function opener(L: Lexed, at: number): number {
  let depth = 0;
  for (let j = at - 1; j >= 0; j -= 1) {
    if (L.text[j]) continue;
    const c = L.code[j]!;
    if (CLOSES.includes(c)) depth += 1;
    else if (OPENS.includes(c)) { if (depth > 0) depth -= 1; else return j; }
  }
  return -1;
}
function closer(L: Lexed, open: number): number {
  let depth = 0;
  for (let i = open; i < L.code.length; i += 1) {
    if (L.text[i]) continue;
    const c = L.code[i]!;
    if (OPENS.includes(c)) depth += 1;
    else if (CLOSES.includes(c)) { depth -= 1; if (depth === 0) return i; }
  }
  return L.code.length;
}
/** The object literal `at` is directly inside, as text; "" when it is not directly inside one. */
function objectAround(L: Lexed, at: number): string {
  const o = opener(L, at);
  return o >= 0 && L.code[o] === "{" ? L.code.slice(o, closer(L, o) + 1) : "";
}
/** The name of the function whose call `at` is an argument of ("askJson", "this.model.run"), or "". */
function calleeOf(L: Lexed, at: number): string {
  let o = opener(L, at);
  while (o >= 0 && L.code[o] !== "(") o = opener(L, o);
  if (o < 0) return "";
  return /([A-Za-z_$][\w$.]*)\s*(?:<[^<>()]*>)?\s*$/.exec(L.code.slice(Math.max(0, o - 80), o))?.[1] ?? "";
}
/** A call's arguments (or a parameter list's parameters when `types`: there "<" and ">" bracket too), as [from, to) ranges. */
function parts(L: Lexed, open: number, types = false): Array<[number, number]> {
  const end = closer(L, open);
  const out: Array<[number, number]> = [];
  let from = open + 1, depth = 0, angle = 0;
  for (let i = open + 1; i <= end; i += 1) {
    const c = i === end ? "," : L.text[i] ? "" : L.code[i]!;
    if (!c) continue;
    if (OPENS.includes(c)) depth += 1;
    else if (CLOSES.includes(c)) depth -= 1;
    else if (types && c === "<") angle += 1;
    else if (types && c === ">" && L.code[i - 1] !== "=" && angle > 0) angle -= 1;
    else if (c === "," && depth === 0 && angle === 0) { if (i > from) out.push([from, i]); from = i + 1; }
  }
  return out;
}

interface Literal { text?: string; prefix?: string }
/** The strings an expression can be: its own literals, not ones it is compared with or hands to a call inside it. A template gives its fixed start. */
function literals(L: Lexed, from: number, to: number): Literal[] {
  const out: Literal[] = [];
  let depth = 0;
  for (let i = from; i < to; i += 1) {
    if (!L.text[i]) { const c = L.code[i]!; if (OPENS.includes(c)) depth += 1; else if (CLOSES.includes(c)) depth -= 1; continue; }
    let j = i;
    while (j < L.code.length && L.text[j]) j += 1;
    const raw = L.code.slice(i, j), body = raw.slice(1, -1);
    const compared = /[!=]==?$/.test(L.code.slice(Math.max(from, i - 6), i).trimEnd()) || /^[!=]==?/.test(L.code.slice(j, j + 6).trimStart());
    if (depth === 0 && !compared) out.push(raw[0] === "`" && body.includes("${") ? { prefix: body.slice(0, body.indexOf("${")) } : { text: body });
    i = j - 1;
  }
  return out;
}

/** A purpose's name: lowercase words joined by dots, colons or underscores. */
const NAME = /^[a-z][a-z0-9_]*(?:[.:][a-z0-9_]+)*$/;
/** What an object that describes a model call says besides its purpose. */
const CALL_SIGNS = /\b(?:tier|level|role|model|maxTokens|max_tokens|schema|json|budget|capPaise|tokensIn)\b\s*[:,}]/;

interface Seen { purpose?: string; prefix?: string; file: string; line: number; how: string }

/**
 * NOT ANY CALL'S PURPOSE, though the reading finds it where one would be. Each needs its reason.
 *   call   what the token log and the call log file a call under when it came with no purpose at all (usage/tokens.ts, insights/calls.ts).
 */
const NOT_A_PURPOSE: ReadonlySet<string> = new Set(["call"]);

/**
 * DELIBERATELY NOT ON THE MAP: purposes real calls are made with that no step carries. Each needs its reason in a comment here.
 * (None today.)
 */
const NOT_ON_THE_MAP: ReadonlySet<string> = new Set<string>([]);

/** The doors that rename what they are handed. */
const WEB_PREFIX = "web_";
const CONTINUES = ".continue";

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".d.ts") ? [path.join(dir, e.name)] : []));
}

function readPurposes(): { seen: Seen[]; files: number; ms: number } {
  const t0 = Date.now();
  const seen: Seen[] = [];
  let files = 0;
  for (const file of walk(SRC)) {
    const raw = fs.readFileSync(file, "utf8");
    // Only a file that could hold one is lexed: it says "purpose", or it says "where" beside the things a model call says.
    if (!/\bpurpose\b/.test(raw) && !(/\bwhere\b/.test(raw) && /openRouterUsd|maxTokens|max_tokens/.test(raw))) continue;
    files += 1;
    const L = lex(raw), src = L.code;
    const rel = path.relative(SRC, file).replace(/\\/g, "/");
    const lineOf = (i: number): number => { let line = 1; for (let k = 0; k < i; k += 1) if (src.charCodeAt(k) === 10) line += 1; return line; };
    const add = (l: Literal, i: number, how: string): void => {
      // The web tools hand every purpose on with "web_" in front, and are the only door the files under web/ have to a model.
      const web = rel.startsWith("web/") ? WEB_PREFIX : "";
      if (l.text !== undefined) { if (NAME.test(l.text) && !NOT_A_PURPOSE.has(l.text)) seen.push({ purpose: web + l.text, file: rel, line: lineOf(i), how }); }
      else if (/^[a-z][a-z0-9_.:]*$/.test(l.prefix ?? "")) seen.push({ prefix: web + l.prefix, file: rel, line: lineOf(i), how });
    };

    // 1, 2, 3 and 5: `purpose: …` and `where: …` as a property of an object.
    const prop = /\b(purpose|where)\s*:\s*/g;
    for (let m = prop.exec(src); m; m = prop.exec(src)) {
      if (L.text[m.index]) continue;
      const beforeIt = src.slice(0, m.index).trimEnd().slice(-1);
      if (beforeIt !== "{" && beforeIt !== ",") continue;
      const start = m.index + m[0].length, end = exprEnd(L, start);
      let found = literals(L, start, end);
      const named = /^[A-Za-z_$][\w$]*$/.exec(src.slice(start, end).trim())?.[0];
      if (!found.length && named) {
        // A constant of this file holding the string.
        const decl = new RegExp(`\\bconst\\s+${named.replace(/\$/g, "\\$")}\\s*(?::[^=]+)?=\\s*`).exec(src);
        if (decl && !L.text[decl.index]) found = literals(L, decl.index + decl[0].length, exprEnd(L, decl.index + decl[0].length));
      }
      if (!found.length) continue;
      const isCall = CALL_SIGNS.test(objectAround(L, m.index).replace(m[0], " "));
      const callee = calleeOf(L, m.index);
      for (const l of found) {
        // With no sign of a model call beside it, only a value shaped like a purpose's name counts (and `where` is too common a word to guess at).
        const shaped = m[1] === "purpose" && /[.:_]/.test(l.text ?? l.prefix ?? "");
        if (!isCall && !shaped) continue;
        add(l, m.index, callee);
        // The artifact maker: the same purpose with ".continue" after it, when an answer was cut off.
        if (l.text !== undefined && NAME.test(l.text) && /(?:^|\.)run$/.test(callee)) add({ text: l.text + CONTINUES }, m.index, `${callee}, continued`);
      }
    }

    // 4: handed in by position to a function of this file that passes it on to a model call.
    for (const name of ["purpose", "where"]) {
      const short = new RegExp(`[{,]\\s*${name}\\s*[,}]`, "g");
      let passesOn = false;
      for (let s = short.exec(src); s && !passesOn; s = short.exec(src)) {
        const i = s.index + s[0].indexOf(name);
        passesOn = !L.text[i] && CALL_SIGNS.test(objectAround(L, i));
      }
      if (!passesOn) continue;
      const decl = /(?:\bfunction\s+([A-Za-z_$][\w$]*)\s*(?:<[^()]*>)?\s*\(|\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:<[^()]*>\s*)?\()/g;
      for (let d = decl.exec(src); d; d = decl.exec(src)) {
        if (L.text[d.index]) continue;
        const fn = (d[1] ?? d[2])!, open = d.index + d[0].length - 1;
        const k = parts(L, open, true).map(([a, b]) => src.slice(a, b).trim().split(/[?:=\s]/)[0]).indexOf(name);
        if (k < 0) continue;
        const call = new RegExp(`(?<![\\w$.])${fn.replace(/\$/g, "\\$")}\\s*(?:<[^()]*>)?\\s*\\(`, "g");
        for (let c = call.exec(src); c; c = call.exec(src)) {
          const copen = c.index + c[0].length - 1;
          if (copen === open || L.text[c.index]) continue;
          const arg = parts(L, copen)[k];
          if (arg) for (const l of literals(L, arg[0], arg[1])) if (l.text !== undefined) add(l, c.index, `${fn}(), argument ${k + 1}`);
        }
      }
    }
  }
  return { seen, files, ms: Date.now() - t0 };
}

describe("the drift guard: every purpose a model call is made with is on the map", () => {
  const { seen, files, ms } = readPurposes();
  const exact = new Set(steps.flatMap(({ s }) => s.purposes).filter((p) => !p.endsWith(".*")));
  /** "x.*" covers every purpose under x: "x.y", never x itself. */
  const under = [...new Set(steps.flatMap(({ s }) => s.purposes).filter((p) => p.endsWith(".*")).map((p) => p.slice(0, -1)))];
  const covered = (purpose: string): boolean => exact.has(purpose) || under.some((u) => purpose.startsWith(u) && purpose.length > u.length) || NOT_ON_THE_MAP.has(purpose);
  const coveredStart = (prefix: string): boolean => [...exact].some((p) => p.startsWith(prefix) && p.length > prefix.length) || under.some((u) => u.startsWith(prefix) || prefix.startsWith(u));
  const where = (s: Seen): string => `${s.purpose ?? `${s.prefix}\${…}`}  (${s.file}:${s.line}, ${s.how || "a call"})`;

  it("reads the source, and finds a purpose by each of the ways one is written", () => {
    // Every file that could hold one, once (about a second on an idle machine: no time is asserted, a busy one is not a failure).
    expect(files).toBeGreaterThan(100);
    expect(ms).toBeGreaterThanOrEqual(0);
    const has = (purpose: string, file: string): boolean => seen.some((s) => s.purpose === purpose && s.file === file);
    // In an object that says what a model call says.
    expect(has("bot.run", "bots/run.ts")).toBe(true);
    expect(has("keybot", "pipeline/writing/model.ts")).toBe(true);
    expect(has("plan:judge", "botsBots/planCallJudgeWords.ts")).toBe(true);
    expect(has("talk.live", "botsBots/talkLive.ts")).toBe(true);
    // Handed to a wrapper with nothing else that says "model".
    expect(has("cinema.scene.fix", "cinema/scene/make.ts")).toBe(true);
    // Either side of a choice, and a default.
    expect(has("cinema.dub.tighten", "cinema/dub/ask.ts") && has("cinema.dub.adapt", "cinema/dub/ask.ts")).toBe(true);
    expect(has("cinema.fix", "cinema/scene/patch.ts")).toBe(true);
    // Handed in by position.
    expect(has("brain.cards", "code/project/summarize.ts")).toBe(true);
    expect(has("cinema.subs.translate_again", "cinema/subs/ask.ts")).toBe(true);
    expect(has("plan:capture", "botsBots/planCapture.ts") && has("plan:glance", "botsBots/planCapture.ts")).toBe(true);
    // Renamed by its door.
    expect(has("web_research_final", "web/research.ts") && has("web_plan_search", "web/search/plan.ts")).toBe(true);
    expect(has("artifact.generate.continue", "artifacts/service.ts")).toBe(true);
    // The fixed start of a template.
    expect(seen.some((s) => s.prefix === "cinema.treatment." && s.file === "cinema/treatment/understand.ts")).toBe(true);
    // And not what only looks like one: the page reader's reason for a read, a bot's description, a comparison's other side.
    expect(seen.some((s) => s.purpose === "user" || s.purpose === "web_deep" || s.purpose === "deep" || s.purpose === "call")).toBe(false);
    expect(new Set(seen.map((s) => s.purpose ?? s.prefix)).size).toBeGreaterThan(110);
  });

  it("the two doors that rename a purpose still rename it the way the reading assumes", () => {
    expect(fs.readFileSync(path.join(SRC, "code", "webTools.ts"), "utf8")).toContain("purpose: `web_${req.purpose}`");
    expect(fs.readFileSync(path.join(SRC, "artifacts", "model.ts"), "utf8")).toContain('r.purpose + ".continue"');
    // The web tools are the only door the files under web/ have: nothing there reaches the brain by itself.
    for (const file of walk(path.join(SRC, "web"))) expect(/\bcallModel\s*\(/.test(lex(fs.readFileSync(file, "utf8")).code), file).toBe(false);
  });

  it("no call is made with a purpose that is on no step", () => {
    const missing = seen.filter((s) => (s.purpose !== undefined ? !covered(s.purpose) : !coveredStart(s.prefix!)));
    expect(missing.map(where), "add each to a step of src/insights/pipelines.ts (or, with its reason, to NOT_ON_THE_MAP in this test)").toEqual([]);
  });

  it("no step carries a purpose that no call is made with", () => {
    const made = new Set(seen.flatMap((s) => (s.purpose !== undefined ? [s.purpose] : [])));
    const starts = seen.flatMap((s) => (s.prefix !== undefined ? [s.prefix] : []));
    const stale = [...exact].filter((p) => !made.has(p) && !starts.some((start) => p.startsWith(start) && p.length > start.length));
    expect(stale, "these purposes are on the map and nowhere in the source: take them off their steps").toEqual([]);
    // A ".*" stands for something: a purpose that is made, or the start of one.
    const idle = under.filter((u) => !made.has(u.slice(0, -1)) && ![...made].some((p) => p.startsWith(u)) && !starts.some((start) => start.startsWith(u) || u.startsWith(start)));
    expect(idle.map((u) => `${u}*`)).toEqual([]);
    for (const p of NOT_ON_THE_MAP) expect(made.has(p), `${p} is excused and no longer made`).toBe(true);
  });
});
