// The server's way onto someone's screen through their surfaces, for an app built before a feature (agent/relay.ts).
import { afterEach, describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { makeRelay, surfaceCaps, registerRelaySurfaces, relayDivert, RELAY_WAIT_MS } = await import("../src/agent/relay.js");
const { EventSink } = await import("../src/agent/protocol.js");
const { answerSurface } = await import("../src/routes/surfaces.js");

const U = { id: "u1" };
let undo: (() => void) | null = null;
afterEach(() => { undo?.(); undo = null; });

describe("the relay", () => {
  it("holds nothing for someone with no relay running, and does not take a page that is not one", () => {
    const r = makeRelay();
    expect(r.send("u1", "guide", { ui: {} })).toBe(false);
    r.present("u1", "relay");
    expect(r.send("u1", "guide", { ui: {} })).toBe(true);
    expect(r.send("u1", "https://evil", {})).toBe(false);
    expect(r.send("u1", "surface:Bad Name", {})).toBe(false);
  });

  it("hands over what is waiting at once, and a wait ends the moment something comes", async () => {
    const r = makeRelay();
    r.present("u1", "relay");
    r.send("u1", "surface:board", { open: true, title: "Ohm's law" });
    expect(await r.next("u1", 0)).toEqual([{ to: "surface:board", data: { open: true, title: "Ohm's law" } }]);
    const t0 = Date.now();
    const waiting = r.next("u1", 5000);
    setTimeout(() => r.send("u1", "guide", { ui: { act: "text", data: { step: 1 } } }), 30);
    expect(await waiting).toEqual([{ to: "guide", data: { ui: { act: "text", data: { step: 1 } } } }]);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(await r.next("u1", 20)).toEqual([]);
    expect(RELAY_WAIT_MS).toBeGreaterThan(5000);
  });

  it("forgets a surface not heard from, and what nobody fetched in time", () => {
    let t = 0;
    const r = makeRelay(() => t);
    r.present("u1", "relay");
    r.send("u1", "guide", { a: 1 });
    t += 10 * 60_000;
    expect(r.has("u1", "relay")).toBe(false);
    expect(surfaceCaps(r, "u1")).toEqual([]);
  });

  it("what a computer's surfaces can do, as the capabilities an app would declare", () => {
    const r = makeRelay();
    r.present("u1", "relay");
    expect(surfaceCaps(r, "u1")).toEqual(["UiEvents", "VoiceTags"]);
    r.present("u1", "board");
    expect(surfaceCaps(r, "u1")).toEqual(["UiEvents", "VoiceTags", "UiBoard"]);
  });

  it("remembers a sentence's feelings for the words the card was given", () => {
    const r = makeRelay();
    r.remember("u1", "Done! Told you.", "[happy] Done! [chuckles] Told you.");
    expect(r.spokenFor("u1", "Done! Told you.")).toBe("[happy] Done! [chuckles] Told you.");
    expect(r.spokenFor("u1", "Something else.")).toBe("Something else.");
    expect(r.spokenFor("u2", "Done! Told you.")).toBe("Done! Told you.");
  });
});

describe("which events go by the surfaces", () => {
  const run = (native: string[]) => {
    const r = makeRelay();
    r.present("u1", "relay");
    const lines: string[] = [];
    const sink = new EventSink((l) => lines.push(l), { divert: relayDivert(r, "u1", new Set(native)) });
    sink.emit({ t: "heard", text: "explain ohm's law", mode: "show" });
    sink.emit({ t: "ui", v: 1, act: "voice", data: { off: true } });
    sink.emit({ t: "ui", v: 1, act: "board", data: { open: true, title: "Ohm's law" } });
    sink.emit({ t: "say", text: "[warmly] Voltage is current times resistance." });
    sink.emit({ t: "done" });
    return { streamed: lines.map((l) => JSON.parse(l)), r };
  };

  it("an app built before them: the stream keeps the words; the board and the command go to their pages; the feelings are kept", async () => {
    const { streamed, r } = run([]);
    expect(streamed.map((e) => e.t)).toEqual(["heard", "say", "done"]);
    expect(streamed[1]).toEqual({ t: "say", text: "Voltage is current times resistance.", spoken: "[warmly] Voltage is current times resistance." });
    expect(await r.next("u1", 0)).toEqual([
      { to: "guide", data: { ui: { act: "voice", data: { off: true } } } },
      { to: "surface:board", data: { open: true, title: "Ohm's law" } },
    ]);
    expect(r.spokenFor("u1", "Voltage is current times resistance.")).toBe("[warmly] Voltage is current times resistance.");
  });

  it("an app that does them itself gets them in the stream as before, and its board still goes to the board surface", async () => {
    const { streamed, r } = run(["UiEvents", "VoiceTags"]);
    expect(streamed.map((e) => e.t)).toEqual(["heard", "ui", "say", "done"]);
    expect(await r.next("u1", 0)).toEqual([{ to: "surface:board", data: { open: true, title: "Ohm's law" } }]);
  });
});

describe("the surfaces' side", () => {
  it("the relay's hello, its wait and its voice (in opus, with the sentence's feelings), and the board's hello", async () => {
    const r = makeRelay();
    const asked: string[] = [];
    undo = registerRelaySurfaces(r, async (_u, text, format) => { asked.push(`${format}:${text}`); return { audio: Buffer.from("ogg"), contentType: "audio/opus" }; });
    expect((await answerSurface("relay", "hello", {}, U)).body).toEqual({ ok: true, waitMs: RELAY_WAIT_MS });
    expect(r.has("u1", "relay")).toBe(true);
    r.send("u1", "pill", { hi: 1 });
    expect((await answerSurface("relay", "next", {}, U)).body).toEqual({ messages: [{ to: "pill", data: { hi: 1 } }] });
    r.remember("u1", "Fine, let's fix it.", "[sighs] Fine, let's fix it.");
    const v = (await answerSurface("relay", "voice", { text: "Fine, let's fix it." }, U)).body as { ok: boolean; audio: string; mime: string };
    expect(v).toEqual({ ok: true, mime: "audio/opus", audio: Buffer.from("ogg").toString("base64") });
    expect(asked).toEqual(["opus:[sighs] Fine, let's fix it."]);
    expect((await answerSurface("board", "hello", {}, U)).body).toEqual({ ok: true });
    expect(r.has("u1", "board")).toBe(true);
  });

  it("a voice that cannot be had says why, and the card's own voice says it instead", async () => {
    const r = makeRelay();
    undo = registerRelaySurfaces(r, async () => ({ status: 429, code: "ask_voice_allowance", message: "resting" }));
    expect((await answerSurface("relay", "voice", { text: "Hi." }, U)).body).toEqual({ ok: false, code: "ask_voice_allowance" });
  });
});
