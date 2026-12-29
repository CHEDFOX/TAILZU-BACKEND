/**
 * WHAT A MESSAGE'S BOT IS HANDED OF THE FILES SENT WITH IT (docs/front-door.md section 6).
 *
 *   openFor(front, user, message)   the pictures, for the bot to look at itself; every other file, read (attachments.ts)
 *   filesMeant(turns, said)         the photos or files a message is about when it sends none
 *
 * A picture is shown to the bot that answers. It used to be told what another model had written of it, once, for the first question: a second
 * question about the same photo was answered from that and not from the photo. A picture that cannot be shown is read the old way.
 *
 * BOT_LOOKS=false puts the description back for everyone.
 */
import { fileRoom } from "../bots/prompt.js";
import { getConfig } from "../config.js";
import { madeIdOf } from "../media/link.js";
import { wantsFile } from "../office/tool.js";
import type { Front } from "./index.js";
import type { Picture, ReadResult } from "./attachments.js";
import type { AttachmentRef, FileNote } from "./types.js";

export interface Opened {
  pictures: Picture[];
  files: ReadResult["files"];
  notes: FileNote[];
  paise: number;
}

export async function openFor(front: Pick<Front, "readFiles" | "pictures" | "keptFiles">, userId: string, i: {
  refs: AttachmentRef[]; data: ReadonlyMap<string, Buffer>; question: string; maxPaise: number;
  /** What the ask itself may cost: how much of each file is worth reading for it (bots/prompt.ts fileRoom). */
  askPaise: number;
  /** The files the message is about when it sends none (filesMeant). */
  earlier?: readonly string[];
  signal?: AbortSignal;
}): Promise<Opened> {
  const looks = getConfig().BOT_LOOKS && (i.refs.length > 0 || !!i.earlier?.length);
  const pictures = looks ? await front.pictures(userId, i.refs, i.data, i.earlier ?? []).catch(() => [] as Picture[]) : [];
  const seen = new Set(pictures.map((p) => p.id));
  const again = i.earlier?.filter((id) => !seen.has(id)) ?? [];
  const rest = [...i.refs.filter((r) => !seen.has(r.id)), ...(again.length ? await front.keptFiles(userId, again).catch(() => []) : [])];
  const read = rest.length ? await front.readFiles(userId, rest, i.data, i.question, { maxPaise: i.maxPaise, chars: fileRoom(rest.length, i.askPaise), ...(i.signal ? { signal: i.signal } : {}) }) : null;
  const shown: FileNote[] = i.refs.filter((r) => seen.has(r.id)).map((r) => ({ id: r.id, name: r.name, kind: "image", status: "read" }));
  return { pictures, files: read?.files ?? [], notes: [...shown, ...(read?.notes ?? [])], paise: read?.paise ?? 0 };
}

interface PastTurn { role: "me" | "bot"; files?: ReadonlyArray<{ id: string; mime: string }>; opens?: ReadonlyArray<{ url: string }> }

/** Words that point back at a picture, in English, Hinglish and Hindi; and at any other file. */
const A_PICTURE = /\b(?:photo|picture|pic|image|screenshot|selfie|poster|tasveer|tasvir|foto)s?\b|फ़?ोटो|तस्वीर|चित्र/iu;

/**
 * THE FILES A MESSAGE IS ABOUT WHEN IT SENDS NONE, a photo or a document of theirs, or a file a bot made them (src/office): the newest of the
 * last exchange, or, when its words name one, the newest of its kind in the last few turns. Any other message is about something else, and is
 * sent none.
 */
export function filesMeant(turns: readonly PastTurn[], said: string): string[] {
  const picture = A_PICTURE.test(said), paper = wantsFile(said);
  for (const [i, t] of [...turns.slice(-(picture || paper ? 8 : 2))].reverse().entries()) {
    const sent = t.role === "me" ? (t.files ?? []) : (t.opens ?? []).flatMap((o) => { const id = madeIdOf(o.url); return id ? [{ id, mime: "" }] : []; });
    // Further back than the last exchange, only the kind they named; and a document of a moment ago is not "the photo".
    const ids = sent.filter((f) => (f.mime.startsWith("image/") ? picture || i < 2 : paper || (i < 2 && !picture))).map((f) => f.id);
    if (ids.length) return ids.slice(0, 4);
  }
  return [];
}
