/**
 * THE KEYBOARD'S OTHER PAGES: emoji, and Hindi in its own letters. Each is a person's choice on Keylessbord's keyboard page
 * (keybot/keyboard.ts adds it), and all of it is tree: every keyboard that walks `root` draws them, with no app update.
 *
 *   emoji   a key beside space opens it. Eight kinds of 32, four rows of eight; the row under them picks the kind, goes back and deletes.
 *   Hindi   the अ key beside 123 opens it. The keys are InScript, the layout India's standard keyboards print; ⇧ holds the rest of each
 *           row. It has numbers and symbols of its own, so ABC there comes back to Hindi and not to English.
 *
 * Every page is five key rows of KEY_ROW: one frame serves them all (config.ts, "THE NUMBER ROW").
 */
import type { KeyboardConfigResponse, KeyboardNode } from "../../../../shared/types/sdui.js";
import { kLetter, KEY_FILL_FUNCTION, KEY_TEXT_FUNCTION } from "./keys.js";

/** A key row's height, as config.ts builds every one. */
const KEY_ROW = 44;

export const EMOJI_LAYER = "emoji";
export const HINDI_LAYER = "hi";
/** Hindi's ⇧ page, and its own numbers and symbols. */
export const HINDI_MORE = "hi2";
const HINDI_NUMBERS = "hi123";
const HINDI_SYMBOLS = "hisym";

const list = (s: string): string[] => s.trim().split(/\s+/);

/** Eight kinds, each named by its own key. The first is what the page opens on. Nothing newer than Emoji 12, so an older phone draws them all. */
export const EMOJI: ReadonlyArray<{ id: string; key: string; all: readonly string[] }> = [
  { id: "faces", key: "😀", all: list("😀 😂 🤣 😊 😍 🥰 😘 😅 😉 😎 🤩 🥳 😇 🙂 😜 🤗 🤔 🤭 🤫 😏 😒 🙄 😬 😴 😢 😭 😤 😡 🤯 😱 🥺 😳") },
  { id: "hands", key: "👍", all: list("👍 👎 👌 ✌️ 🤞 🤟 🤘 🤙 👋 👏 🙌 🙏 🤝 💪 👊 ✊ 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🤲 ✍️ 🤳 🙋 🤷 🤦 🙆 🙅") },
  { id: "hearts", key: "❤️", all: list("❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💕 💞 💓 💗 💖 💘 💝 💯 🔥 ✨ ⭐ 🌟 💫 💥 🎉 🎊 🎂 🎁 🎈 💐 🌹 💋 💤") },
  { id: "food", key: "🍕", all: list("☕ 🍵 🥤 🍺 🍻 🥂 🍷 🧃 🍕 🍔 🍟 🌭 🥪 🌮 🍝 🍜 🍛 🍚 🥗 🍳 🍞 🧀 🍗 🍿 🍩 🍪 🍫 🍰 🍦 🍎 🍌 🥭") },
  { id: "nature", key: "🐶", all: list("🐶 🐱 🐭 🐰 🦊 🐻 🐼 🐯 🦁 🐮 🐷 🐵 🙈 🙉 🙊 🐘 🐔 🐧 🦜 🦋 🐝 🐢 🐍 🐟 🌸 🌻 🌴 🌿 🌞 🌙 🌧️ 🌈") },
  { id: "going", key: "🚗", all: list("🚗 🛺 🚕 🚌 🚇 🚆 ✈️ 🛵 🚲 🚶 🏃 ⛽ 🚦 📍 🗺️ 🏠 🏢 🏥 🏫 🏦 🏨 🕌 🛕 ⛪ 🏖️ 🏔️ 🧳 🛒 ⚽ 🏏 🏸 🏆") },
  { id: "things", key: "💻", all: list("💻 📱 📞 📷 🎥 🎧 🎵 🎤 📺 ⏰ 📅 📝 📎 📌 📦 📧 📄 📊 📈 📉 💡 🔑 🔒 💰 💳 🧾 🎓 👓 👕 👟 💍 💊") },
  { id: "signs", key: "✅", all: list("✅ ❌ ❗ ❓ ⚠️ 🚫 ⛔ 🆗 🆕 🔴 🟢 🟡 🔵 ⚪ ⚫ ➕ ➖ ✔️ ➡️ ⬅️ ⬆️ ⬇️ 🔄 🔔 🔕 🔍 💬 👀 🧠 🇮🇳 🏁 ♻️") },
];

/** InScript, one string a row: as it is, and with ⇧. */
export const HINDI_ROWS = [list("ौ ै ा ी ू ब ह ग द ज ड"), list("ो े ् ि ु प र क त च ट"), list("ं म न व ल स य ॉ ़")];
export const HINDI_MORE_ROWS = [list("औ ऐ आ ई ऊ भ ङ घ ध झ ढ"), list("ओ ए अ इ उ फ ृ ख थ छ ठ"), list("ँ ण ञ ऋ ळ श ष ऑ ः")];

const on = (layer: string): KeyboardNode["visibleIf"] => ({ eq: ["state.layoutId", layer] });
const goKey = (char: string, layer: string, flex: number, fontSize = 16): KeyboardNode => ({
  type: "LetterKey", props: { char }, on: { onPress: { kind: "switchLayout", language: layer } },
  style: { flex, bg: KEY_FILL_FUNCTION, fg: KEY_TEXT_FUNCTION, fontSize, fontWeight: "regular" },
});
const keyRow = (layer: string, children: KeyboardNode[]): KeyboardNode => ({ type: "Row", style: { gap: 6, height: KEY_ROW }, visibleIf: on(layer), children });
const backspace = (flex: number): KeyboardNode => ({ type: "BackspaceKey", style: { flex, bg: KEY_FILL_FUNCTION, fg: KEY_TEXT_FUNCTION } });

// ------------------------------------------------------------------ emoji
/** The kind on show, in the tree's own state. Unset is the first. */
const KIND = "emojiKind";
const onKind = (id: string, first: boolean): KeyboardNode["visibleIf"] => ({
  all: [on(EMOJI_LAYER)!, first ? { any: [{ falsy: `state.user.${KIND}` }, { eq: [`state.user.${KIND}`, id] }] } : { eq: [`state.user.${KIND}`, id] }],
});

function emojiRows(hindi: boolean): KeyboardNode[] {
  const rows: KeyboardNode[] = [];
  EMOJI.forEach((kind, k) => {
    for (let i = 0; i < kind.all.length; i += 8) {
      rows.push({
        type: "Row", style: { gap: 6, height: KEY_ROW }, visibleIf: onKind(kind.id, k === 0),
        children: kind.all.slice(i, i + 8).map((char) => ({ type: "LetterKey", props: { char }, style: { flex: 1, bg: "#00000000", fontSize: 27 } })),
      });
    }
  });
  rows.push(keyRow(EMOJI_LAYER, [
    goKey("ABC", "en", 1.7, 15),
    ...(hindi ? [goKey("अ", HINDI_LAYER, 1.2, 17)] : []),
    ...EMOJI.map((kind): KeyboardNode => ({
      type: "LetterKey", props: { char: kind.key }, on: { onPress: { kind: "setState", path: KIND, value: kind.id } },
      style: { flex: 1, bg: "#00000000", fontSize: 19 },
    })),
    backspace(1.4),
  ]));
  return rows;
}

// ------------------------------------------------------------------ Hindi
/** ⇧ is a page, not a shift: these letters have no capitals. One letter from it and the first page is back, as a shift does. */
const once = (char: string): KeyboardNode => ({
  type: "LetterKey", props: { char }, style: { flex: 1, fontSize: 21, fontWeight: "regular" },
  on: { onPress: { kind: "sequence", actions: [{ kind: "insertText", text: char }, { kind: "switchLayout", language: HINDI_LAYER }] } },
});
const hindiKey = (char: string): KeyboardNode => ({ ...kLetter(char), style: { flex: 1, fontSize: 21, fontWeight: "regular" } });

function hindiPage(layer: string, rows: string[][], key: (c: string) => KeyboardNode, shift: KeyboardNode): KeyboardNode[] {
  return [
    keyRow(layer, rows[0]!.map(key)),
    keyRow(layer, rows[1]!.map(key)),
    keyRow(layer, [shift, ...rows[2]!.map(key), backspace(1.35)]),
  ];
}

/** Which page of the letters' or the numbers' a row is on, and the same row on Hindi's. */
const TO_HINDI: Record<string, string> = { en: HINDI_LAYER, "123": HINDI_NUMBERS, sym: HINDI_SYMBOLS };
const layersOf = (n: KeyboardNode): string[] =>
  [...JSON.stringify(n.visibleIf ?? {}).matchAll(/"state\.layoutId","([^"]+)"/g)].map((m) => m[1]!);
const anyOf = (ids: string[]): KeyboardNode["visibleIf"] => (ids.length === 1 ? on(ids[0]!) : { any: ids.map((id) => on(id)!) });
/** The same key, going to Hindi's page where it went to English's. */
function toHindi(n: KeyboardNode): KeyboardNode {
  const press = n.on?.onPress;
  const goes = press && typeof press === "object" && press.kind === "switchLayout" ? press.language : undefined;
  if (!goes || !TO_HINDI[goes]) return n;
  return { ...n, props: { ...n.props, ...(goes === "en" ? { char: "अआ" } : {}) }, on: { ...n.on, onPress: { kind: "switchLayout", language: TO_HINDI[goes]! } } };
}

function withHindi(rows: KeyboardNode[]): KeyboardNode[] {
  const out: KeyboardNode[] = [];
  const isBottom = (r: KeyboardNode) => (r.children ?? []).some((c) => c.type === "SpaceKey");
  for (const row of rows) {
    const ids = layersOf(row);
    const numbers = ids.filter((id) => id === "123" || id === "sym");
    out.push(row);
    if (row.type !== "Row" || !ids.length) continue;
    if (isBottom(row) && ids.includes("en")) {
      // Hindi's bottom row: English's, with ABC where अ is, and the danda where the period is.
      const kids = (row.children ?? []).map((c) => (c.props?.char === "." ? { ...c, props: { ...c.props, char: "।" } } : toHindi(c)));
      out.push({ ...row, visibleIf: anyOf([HINDI_LAYER, HINDI_MORE]), children: kids });
    } else if (ids.includes("en") && numbers.length) {
      // The number row stays on top of every page, Hindi's too.
      out[out.length - 1] = { ...row, visibleIf: anyOf([...ids, HINDI_LAYER, HINDI_MORE, HINDI_NUMBERS, HINDI_SYMBOLS]) };
    } else if (numbers.length) {
      out.push({ ...row, visibleIf: anyOf(numbers.map((id) => TO_HINDI[id]!)), children: (row.children ?? []).map(toHindi) });
    }
  }
  const pages = [
    ...hindiPage(HINDI_LAYER, HINDI_ROWS, hindiKey, goKey("⇧", HINDI_MORE, 1.35, 18)),
    ...hindiPage(HINDI_MORE, HINDI_MORE_ROWS, once, goKey("⇧", HINDI_LAYER, 1.35, 18)),
  ];
  // Above the first bottom row, so each page's rows come in the order they are on the screen.
  out.splice(out.findIndex(isBottom), 0, ...pages);
  return out;
}

/** Keys added beside space: the widths they need come out of the space bar, and with both the @ gives way (it is on 123 too). */
function beside(row: KeyboardNode, o: { emoji: boolean; language?: KeyboardNode }): KeyboardNode {
  const narrow = 1.29;
  const both = o.emoji && !!o.language;
  const kids = (row.children ?? []).filter((c) => !(both && c.props?.char === "@"));
  const space = kids.findIndex((c) => c.type === "SpaceKey");
  const s = kids[space]!;
  const taken = (o.emoji ? narrow : 0) + (o.language ? narrow : 0) - (both ? narrow : 0);
  kids[space] = { ...s, style: { ...s.style, flex: Number(s.style?.flex ?? 5.2) - taken } };
  if (o.emoji) kids.splice(space + 1, 0, goKey("🙂", EMOJI_LAYER, narrow, 20));
  if (o.language) kids.splice(1, 0, o.language);
  return { ...row, children: kids };
}

/** The config with the pages a person asked for; the same object when they asked for none. */
export function withKeyboardLayers<T extends KeyboardConfigResponse>(cfg: T, want: { emoji?: boolean; hindi?: boolean }): T {
  if (!cfg.root?.children || (!want.emoji && !want.hindi)) return cfg;
  let rows = cfg.root.children;
  const layouts = [...cfg.layouts];
  const add = (language: string, displayName: string) => { layouts.push({ language, displayName, rows: [] }); };
  if (want.hindi) {
    rows = withHindi(rows);
    // Each is listed because a keyboard goes only to a layer that is.
    add(HINDI_LAYER, "हिन्दी"); add(HINDI_MORE, "हिन्दी ⇧"); add(HINDI_NUMBERS, "अंक"); add(HINDI_SYMBOLS, "चिह्न");
  }
  rows = rows.map((row) => {
    if (!(row.children ?? []).some((c) => c.type === "SpaceKey")) return row;
    const ids = layersOf(row);
    const english = ids.includes("en"), hindi = ids.includes(HINDI_LAYER);
    if (!english && !hindi) return row;
    const language = !want.hindi ? undefined : english ? goKey("अ", HINDI_LAYER, 1.29, 18) : goKey("A", "en", 1.29, 17);
    return beside(row, { emoji: !!want.emoji, language });
  });
  if (want.emoji) {
    rows = [...rows, ...emojiRows(!!want.hindi)];
    add(EMOJI_LAYER, "Emoji");
  }
  return { ...cfg, layouts, root: { ...cfg.root, children: rows } };
}
