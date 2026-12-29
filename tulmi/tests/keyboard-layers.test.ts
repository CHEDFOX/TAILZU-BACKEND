/**
 * THE KEYBOARD'S OTHER PAGES (experience/keyboard/layers.ts) and swiping, as a person turns them on:
 *
 *   - none asked for: the same object; each one asked for adds its key and its page, on both platforms
 *   - whatever page is up, it is a tools row and five key rows, or the frame and the rows stop agreeing
 *   - no key leads to a page that isn't there, and every page has a way back to letters
 *   - Hindi can be written: every letter, sign and matra is on a key once
 *   - they come with the taller keys and with the mic beside space
 */
import { describe, expect, it } from "vitest";
import type { Condition, KeyboardNode } from "../../shared/types/sdui.js";

process.env.NODE_ENV = "test";
const { buildKeyboardConfig } = await import("../src/experience/keyboard/config.js");
const { withKeybotKeyboard } = await import("../src/keybot/keyboard.js");
const { EMOJI, HINDI_MORE_ROWS, HINDI_ROWS } = await import("../src/experience/keyboard/layers.js");

type Cfg = ReturnType<typeof buildKeyboardConfig>;
type State = Record<string, unknown>;
const PLATFORMS = ["ios", "android"] as const;
const build = (platform: (typeof PLATFORMS)[number]) => buildKeyboardConfig(undefined, "kb-user", { platform });

/** The conditions as both keyboards read them (SDUIRenderer.swift evaluate, SDUIRenderer.kt evaluate). */
const read = (path: string, s: State): unknown => s[path.replace(/^state\./, "")];
function shows(c: Condition | undefined, s: State): boolean {
  if (!c) return true;
  const x = c as Record<string, unknown>;
  if (x.all) return (x.all as Condition[]).every((k) => shows(k, s));
  if (x.any) return (x.any as Condition[]).some((k) => shows(k, s));
  if (x.eq) return read((x.eq as string[])[0]!, s) === (x.eq as unknown[])[1];
  if (x.neq) return read((x.neq as string[])[0]!, s) !== (x.neq as unknown[])[1];
  if (x.truthy) return !!read(x.truthy as string, s);
  if (x.falsy) return !read(x.falsy as string, s);
  throw new Error(`a condition this test does not know: ${JSON.stringify(c)}`);
}
const screen = (cfg: Cfg, layoutId: string, more: State = {}): KeyboardNode[] =>
  (cfg.root!.children ?? []).filter((r) => shows(r.visibleIf, { layoutId, appearance: "dark", hasMultipleKeyboards: true, ...more }));
const keyRows = (rows: KeyboardNode[]) => rows.filter((r) => !(r.children ?? []).some((c) => c.type === "SuggestionBar"));
const chars = (rows: KeyboardNode[]) => rows.flatMap((r) => (r.children ?? []).map((c) => String(c.props?.char ?? `<${c.type}>`)));
const goes = (n: KeyboardNode): string[] => [...JSON.stringify(n.on ?? {}).matchAll(/"kind":"switchLayout","language":"([^"]+)"/g)].map((m) => m[1]!);
const all = { emoji: true, hindi: true, swipe: true };

describe.each(PLATFORMS)("%s", (platform) => {
  const cfg = build(platform);

  it("none asked for is the keyboard as it was", () => {
    expect(withKeybotKeyboard(cfg, { emoji: false, hindi: false, swipe: false })).toBe(cfg);
  });

  it("every page is five key rows, whichever were asked for", () => {
    for (const k of [{ emoji: true }, { hindi: true }, all]) {
      const out = withKeybotKeyboard(cfg, k);
      for (const l of out.layouts) {
        expect(keyRows(screen(out, l.language)).length, `${JSON.stringify(k)} ${l.language}`).toBe(5);
        expect(screen(out, l.language).length).toBe(6);
      }
    }
    const out = withKeybotKeyboard(cfg, all);
    for (const kind of EMOJI) expect(keyRows(screen(out, "emoji", { "user.emojiKind": kind.id })).length, kind.id).toBe(5);
  });

  it("the taller keys and the mic beside space reach them too", () => {
    const out = withKeybotKeyboard(cfg, { ...all, height: "tall", keyAt: "left" });
    for (const l of out.layouts) expect(keyRows(screen(out, l.language)).every((r) => r.style?.height === 48), l.language).toBe(true);
    // One mic for the dark look and one for the light, each with its own condition: both are just left of space.
    expect(chars(screen(out, "hi")).join(" ")).toContain("<MicKey> <MicKey> <SpaceKey>");
  });

  it("every key that goes to a page goes to one that is there, and every page leads back to letters", () => {
    const out = withKeybotKeyboard(cfg, all);
    const listed = new Set(out.layouts.map((l) => l.language));
    const next = (l: string) => screen(out, l).flatMap((r) => (r.children ?? []).flatMap(goes));
    for (const l of listed) {
      for (const to of next(l)) expect(listed.has(to), `${l} → ${to}`).toBe(true);
      const seen = new Set([l]);
      for (const at of seen) for (const to of next(at)) seen.add(to);
      expect(seen.has("en"), `${l} never gets back`).toBe(true);
    }
    // Hindi's numbers come back to Hindi, and English's to English.
    expect(next("hi123")).toEqual(expect.arrayContaining(["hi", "hisym"]));
    expect(next("hi123")).not.toContain("en");
    expect(next("123")).not.toContain("hi");
  });

  it("the keys beside space take their room from space, and only one row is that wide", () => {
    const flexes = (rows: KeyboardNode[]) => {
      const row = rows.find((r) => (r.children ?? []).some((c) => c.type === "SpaceKey"))!;
      return (row.children ?? []).reduce((n, c) => n + Number(c.style?.flex ?? 0), 0);
    };
    const was = flexes(screen(cfg, "en"));
    for (const k of [{ emoji: true }, { hindi: true }, { emoji: true, hindi: true }]) {
      expect(flexes(screen(withKeybotKeyboard(cfg, k), "en")), JSON.stringify(k)).toBeCloseTo(was, 5);
    }
    // @ stays until both need the room.
    expect(chars(screen(withKeybotKeyboard(cfg, { emoji: true }), "en"))).toContain("@");
    expect(chars(screen(withKeybotKeyboard(cfg, { emoji: true, hindi: true }), "en"))).not.toContain("@");
  });
});

describe("what is on them", () => {
  it("eight kinds of 32, none twice in its kind, each opened by its own key", () => {
    expect(EMOJI).toHaveLength(8);
    for (const k of EMOJI) {
      expect(k.all, k.id).toHaveLength(32);
      expect(new Set(k.all).size, k.id).toBe(32);
      for (const e of k.all) expect([...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(e)], `${k.id} ${e}`).toHaveLength(1);
    }
  });

  it("Hindi can be written: every letter and sign once", () => {
    const keys = [...HINDI_ROWS, ...HINDI_MORE_ROWS].flat();
    expect(new Set(keys).size).toBe(keys.length);
    const needed = "अआइईउऊऋएऐओऔऑकखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळािीुूृेैोौॉंँः़्";
    expect([...needed].filter((c) => !keys.includes(c))).toEqual([]);
    // Words people write, from those keys and nothing else.
    for (const word of "नमस्ते कृपया डॉक्टर पढ़ाई हूँ ज़रूरत श्री क्षमा ज्ञान ऋषि दुःख".split(" ")) {
      expect([...word.normalize("NFD")].filter((c) => !keys.includes(c)), word).toEqual([]);
    }
  });

  it("a letter from ⇧ goes in and the first page is back", () => {
    const out = withKeybotKeyboard(build("ios"), { hindi: true });
    const kha = screen(out, "hi2").flatMap((r) => r.children ?? []).find((c) => c.props?.char === "ख")!;
    expect(kha.on?.onPress).toEqual({ kind: "sequence", actions: [{ kind: "insertText", text: "ख" }, { kind: "switchLayout", language: "hi" }] });
  });

  it("sliding is on only for who chose it, with each word to match once", () => {
    const flags = (c: Cfg) => c.flags as Record<string, unknown>;
    expect(flags(build("ios"))["kb.swipe.enabled"]).toBe(false);
    const on = flags(withKeybotKeyboard(build("ios"), { swipe: true }));
    expect(on["kb.swipe.enabled"]).toBe(true);
    const words = [...(on["kb.swipe.coreWords"] as string[]), ...(on["kb.swipe.extraWords"] as string[])];
    const extra = on["kb.swipe.extraWords"] as string[];
    expect(new Set(extra).size).toBe(extra.length);
    expect(extra.filter((w) => (on["kb.swipe.coreWords"] as string[]).includes(w))).toEqual([]);
    expect(words.length).toBeGreaterThan(1500);
    for (const w of ["kal", "hain", "yesterday", "doctor", "birthday", "haven't"]) expect(words, w).toContain(w);
  });
});
