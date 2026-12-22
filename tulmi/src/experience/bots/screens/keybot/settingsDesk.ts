/**
 * The Keybot's settingsDesk screen.
 */

import type { Node, ActionSpec, Condition } from "../../../../../../shared/types/sdui.js";
import type { KeybotSettingsView } from "../../../../keybot/views.js";
import {
  when, segmented, meta, type BotsCtx, row, col, text, switchMark, chip, box, C, icon, page, grow, divider, quietButton, open, SCREENS,
} from "../../kit.js";
import { write, CLAY, DESK_WIDTH, deskHead, twoCols, deskCard, kbd, couldntLoad } from "../keybotParts.js";
import { laptopKeys, keyList } from "./parts.js";

/** The one key's choices (gap 17): a Mac's three, a PC's two, for a window that has the one key (desktop.oneKey). Picked,
 *  main.js binds it at once (app:setConfig oneKey) and answers with the keys as bound. */
const MAC_KEYS = [{ label: "Fn", value: "fn" }, { label: "Right ⌥", value: "rightOption" }, { label: "Right ⌘", value: "rightCommand" }];
const PC_KEYS = [{ label: "Right Ctrl", value: "rightCtrl" }, { label: "Right Alt", value: "rightAlt" }];
function keyChoice(): Node[] {
  const pick = { kind: "desktop.config", key: "oneKey", value: "$state.desktop.oneKey" } as ActionSpec;
  const has: Condition = { truthy: "desktop.oneKey" };
  return [
    when({ all: [has, { eq: ["desktop.os", "mac"] }] }, segmented(MAC_KEYS, "desktop.oneKey", { onChange: pick })),
    when({ all: [has, { eq: ["desktop.os", "windows"] }] }, segmented(PC_KEYS, "desktop.oneKey", { onChange: pick })),
    when({ all: [has, { falsy: "desktop.oneKeyOn" }] }, meta("This key can't be used on this computer right now, so Keylessbord listens on the key above.", { size: 12 })),
    when({ eq: ["desktop.oneKey", "fn"] }, meta("If Fn opens emoji, set “Press 🌐 key to” to “Do Nothing” in Keyboard settings.", { size: 12 })),
  ];
}

/** A window that lets the person choose a key of their own for notes and for Ask (TAILZU-DESKTOP shared/keyChoice.js). */
export const KEY_CHOICE = "KeyChoice";
const KEY_WHY: Record<string, string> = {
  modifier: "Hold Ctrl, Alt or ⌘ with it, or use a function key.",
  key: "That key can't be used. Try a letter, a number or a function key.",
  same: "That is already the key for something else.",
  taken: "Another app is using that. Try a different one.",
  failed: "Couldn't set it. Try again.",
};
/**
 * YOUR OWN KEYS: one chord each for taking notes and for Ask, beside the Keylessbord key. Change listens for the next chord
 * pressed in the window (the action desktop.key; state.desktop.keyFor says which it listens for, keyWhy why a press was not
 * taken); Remove takes the key away. The window binds it and names it back (state.desktop.notesKey, askKey).
 */
function ownKeys(): Node[] {
  const one = (feature: "notes" | "ask", label: string, sub: string): Node[] => {
    const path = `desktop.${feature}Key`;
    const listening: Condition = { eq: ["desktop.keyFor", feature] };
    const choose = { kind: "desktop.key", feature } as ActionSpec;
    return [
      row([
        col([text(label, { size: 14, lineHeight: 19 }), meta(sub, { size: 12 })], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
        when({ all: [{ not: listening }, { truthy: path }] }, kbd("", path)),
        when({ all: [{ not: listening }, { falsy: path }] }, meta("No key", { size: 12 })),
        when(listening, text("Press the keys…", { size: 13, weight: 500, lineHeight: 17 })),
        when({ not: listening }, quietButton("Change", choose, { size: "md" })),
        when(listening, quietButton("Cancel", choose, { size: "md" })),
        when({ all: [{ not: listening }, { truthy: path }] }, quietButton("Remove", { kind: "desktop.key", feature, clear: true } as ActionSpec, { size: "md" })),
      ], { gap: 8, minHeight: 44, alignItems: "center" }),
      ...Object.entries(KEY_WHY).map(([why, words]) => when({ all: [listening, { eq: ["desktop.keyWhy", why] }] }, meta(words, { size: 12 }))),
      when({ all: [{ not: listening }, { truthy: `${path}Taken` }] }, meta("Another app is using this key right now, so it does nothing. Choose a different one.", { size: 12 })),
    ];
  };
  return [
    divider(),
    ...one("notes", "Take notes", "Starts and stops notes, silently."),
    ...one("ask", "Ask", "Ask anything, from anywhere."),
  ];
}

const COMMON_LANGS = [{ value: "en", label: "English" }, { value: "hi", label: "Hindi" }, { value: "hinglish", label: "Hinglish" }];

export function settingsDesk(ctx: BotsCtx, d: KeybotSettingsView | undefined) {
  const cfg = (key: string): ActionSpec => ({ kind: "desktop.config", key, value: "$toggle" } as ActionSpec);
  const deskToggle = (label: string, key: string, sub: string) => row([
    col([text(label, { size: 14, lineHeight: 19 }), meta(sub, { size: 12 })], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    switchMark(`desktop.${key}`),
  ], { gap: 14, paddingVertical: 8, minHeight: 44 }, cfg(key));
  const chosen = new Set((d?.languages ?? []).map((l) => l.value));
  const langChips = [...(d?.languages ?? []), ...COMMON_LANGS.filter((l) => !chosen.has(l.value))].map((l) => chip(l.label, {
    selected: chosen.has(l.value),
    onPress: write("POST", "/v1/keybot/language", { value: l.value, on: !chosen.has(l.value) }, undefined, "Couldn't change your languages. Try again."),
  }));
  const pillPreview = col([
    box([], { height: 6, width: "70%", borderRadius: 3, backgroundColor: C.track }),
    row([box([], { height: 6, width: "34%", borderRadius: 3, backgroundColor: C.track }), box([], { width: 1.5, height: 12, backgroundColor: C.ink })], { gap: 2 }),
    row([
      box([icon("mic", { size: 10, color: C.paper })], { width: 16, height: 16, borderRadius: 8, backgroundColor: CLAY, alignItems: "center", justifyContent: "center" }),
      row([4, 8, 5, 10, 6, 3, 7].map((h) => box([], { width: 2, height: h, borderRadius: 1, backgroundColor: CLAY })), { gap: 2 }),
      text("kal 7 baje", { size: 11, lineHeight: 14 }),
    ], { gap: 6, alignSelf: "flex-start", backgroundColor: C.paper, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingVertical: 4, paddingLeft: 4, paddingRight: 10 }),
  ], { gap: 6, backgroundColor: C.surface, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 });
  return page(ctx, {
    nav: "keybot", title: "Keyboard", gap: 18, maxWidth: DESK_WIDTH,
    body: [
      deskHead("Keyboard", "How Keylessbord listens and shows up on this computer."),
      twoCols([
        deskCard("Shortcut", [
          row([text("Keylessbord key", { size: 14, lineHeight: 19 }), grow(),
            when({ truthy: "desktop.hold" }, kbd("Fn", "desktop.holdKey")), when({ falsy: "desktop.hold" }, kbd("Ctrl+Space", "desktop.hotkey"))], { gap: 12, minHeight: 32 }),
          // The one key (gap 17): picked here, on a window that has it.
          ...keyChoice(),
          laptopKeys(),
          keyList(),
          // Their own keys for notes and for Ask, in a window that binds them.
          ...(ctx.can.has(KEY_CHOICE) ? ownKeys() : []),
          divider(),
          when({ truthy: "desktop.oneKey" }, deskToggle("Tap to keep listening", "tap", "Hands free. Tap the key again to stop.")),
          when({ falsy: "desktop.oneKey" }, deskToggle("Tap twice to keep listening", "tap", "Hands free. Tap the key again to stop.")),
          when({ truthy: "desktop.oneKey" }, meta("One key for everything. Keylessbord types it, Ask answers it, “take notes” starts notes, and a task goes to the right bot.", { size: 12 })),
          when({ falsy: "desktop.oneKey" }, row([meta("Change these keys in Settings.", { size: 12 }), grow(),
            quietButton("Open Settings", open(SCREENS.settings), { size: "md" })], { gap: 8 })),
        ]),
        deskCard("Languages", d ? [
          row([...langChips, row([text("+ Add a language", { size: 13, color: C.meta, lineHeight: 17 })], {
            paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: C.outline, borderStyle: "dashed",
          }, open(SCREENS.language))], { gap: 6, flexWrap: "wrap", paddingTop: 2, paddingBottom: 4 }),
          meta("Keylessbord hears and writes these, and switches mid-sentence, like you do.", { size: 12 }),
        ] : [couldntLoad("your languages")]),
      ], [
        deskCard("Pill", [
          pillPreview,
          deskToggle("Show the pill", "pill", "By your text cursor while Keylessbord listens"),
          deskToggle("Show the words as I speak", "live", "A line of what it heard, as you say it"),
        ]),
        deskCard("Listening", [
          deskToggle("Write while I pause", "pauseFlush", "Each pause puts in what you said so far"),
          deskToggle("Start with the computer", "autoStart", "Ready when you sign in"),
        ]),
      ], { gap: 14 }),
    ],
  });
}
