/**
 * QUIET PHONE'S TWO DOORS (docs/quiet-phone.md): a row on You, and its place under "On this phone" in Settings, on an Android phone
 * whose build has it. The tap opens the phone's own screen for it, and that is all this server has to do with it: no page here,
 * nothing sent, nothing kept.
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, button, canQuietPhone, divider, listRow, meta } from "../../kit.js";

const SAYS = "A home screen made of words, and a wait before the apps that pull at you";
const OPEN: ActionSpec = { kind: "quiet.open", onUnavailable: { kind: "toast", message: "This phone can't change its home screen" } };

export const quietPhoneRows = (ctx: BotsCtx): Node[] => (canQuietPhone(ctx) ? [listRow({ label: "Quiet phone", sub: SAYS, onPress: OPEN })] : []);

export const quietPhoneSettings = (ctx: BotsCtx): Node[] =>
  canQuietPhone(ctx) ? [divider(), meta(`${SAYS}.`, { size: 13, lineHeight: 18 }), button("Quiet phone", OPEN, { kind: "secondary", size: "md" })] : [];
