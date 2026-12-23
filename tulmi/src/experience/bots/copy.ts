/**
 * COPY AND PASTE IN A CHAT (docs/copy-paste.md): everything a chat shows can be copied, and a picture pasted into its box goes
 * on the message. One place for the rules, because every chat draws the same three things — the person's words, a bot's
 * answer, a picture — and each client copies in its own way:
 *
 *   words    selectable (TextSelect): the system's own menu, a long press on the phone and a selection on the window.
 *            A phone without it gets a long press that copies the whole message. Every answer also carries Copy beside Share.
 *   picture  copyImage (CopyImage): the picture itself on the clipboard. A phone without it gets the share sheet on a long
 *            press (MediaSave), whose Copy does the same; the window also has its own right-click Copy Image.
 *   paste    onPasteFiles (PasteFiles) on the box: a picture pasted goes up like a picked photo (uploadFile pick
 *            "clipboard"). Pasted words stay words.
 *
 * Nothing here reads data or decides what a chat shows: only how what it shows is copied.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../shared/types/sdui.js";
import { COPY_IMAGE_CAPABILITY, MEDIA_SAVE_CAPABILITY, PASTE_FILES_CAPABILITY, TEXT_SELECT_CAPABILITY } from "../../../../shared/types/sdui.js";
import { atText, type BotsCtx } from "./kit.js";

const desk = (ctx: BotsCtx): boolean => ctx.client === "desktop";

/** A build whose Text honours `selectable`. */
export const canSelectText = (ctx: BotsCtx): boolean => ctx.can.has(TEXT_SELECT_CAPABILITY);
/** A build that puts a picture on the clipboard (copyImage). */
export const canCopyImage = (ctx: BotsCtx): boolean => ctx.can.has(COPY_IMAGE_CAPABILITY);
/** A build whose boxes take a pasted picture, and whose uploadFile knows pick "clipboard". */
export const canPasteFiles = (ctx: BotsCtx): boolean => ctx.can.has(PASTE_FILES_CAPABILITY);

/**
 * The words as a person would paste them: an answer's markdown marks taken off ("**Goa**" is "Goa", a "# " heading its
 * words), its lines and lists kept as they were written.
 */
export function plainWords(s: string): string {
  return String(s ?? "")
    .replace(/\r/g, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Words on the clipboard, said with `said`: each client's own action (the window's copyText, the phone's copyToClipboard). */
export function copyWords(ctx: BotsCtx, words: string, said = "Copied"): ActionSpec {
  return desk(ctx) ? { kind: "copyText", text: words, message: said } : { kind: "copyToClipboard", text: atText(words), toastMessage: said };
}

/** A Text whose words can be selected and copied, where the build can (TextSelect); as it was anywhere else. */
export function selectable(ctx: BotsCtx, n: Node): Node {
  return canSelectText(ctx) ? { ...n, props: { ...(n.props ?? {}), selectable: true } } : n;
}

/**
 * THE PERSON'S OWN WORDS, COPYABLE: selectable where the build can; on a phone that cannot, a long press copies the whole
 * message. The window selects any words without being asked, and right-click copies them (its own menu), so it gets only the
 * selectable mark. `box` is what holds the words (a bubble); `words` is what goes on the clipboard.
 */
export function copyableWords(ctx: BotsCtx, box: Node, words: string): Node {
  if (desk(ctx) || canSelectText(ctx) || !words.trim()) return box;
  return { ...box, on: { ...(box.on ?? {}), onLongPress: copyWords(ctx, words) } };
}

/**
 * What a long press on a picture does, on a phone: the picture on the clipboard (CopyImage); else, on one that saves media, the
 * share sheet with the picture in it, whose Copy puts it on the clipboard; else nothing. The window has no long press: it copies
 * a picture from its own right-click menu (TAILZU-DESKTOP src/main/contextMenu.js), so it is given nothing here.
 */
export function copyPictureAction(ctx: BotsCtx, url: string, name = "picture"): ActionRef | undefined {
  if (desk(ctx) || !/^https:\/\//i.test(url)) return undefined;
  if (canCopyImage(ctx)) return { kind: "copyImage", url, message: "Picture copied" };
  if (ctx.can.has(MEDIA_SAVE_CAPABILITY)) {
    const ext = /\.(png|jpe?g|webp|gif)(?:$|[?#])/i.exec(url)?.[1]?.toLowerCase() ?? "jpg";
    const base = name.replace(/[^\w .-]+/g, "").replace(/\.[a-z0-9]{2,4}$/i, "").trim().slice(0, 60) || "picture";
    return { kind: "download", url, filename: `${base}.${ext}`, then: "files" };
  }
  return undefined;
}

/** A picture (kit picture()) a long press copies, where the build can; as it was anywhere else. */
export function copyablePicture(ctx: BotsCtx, pic: Node, url: string, name?: string): Node {
  const copy = copyPictureAction(ctx, url, name);
  return copy ? { ...pic, on: { ...(pic.on ?? {}), onLongPress: copy } } : pic;
}
