/**
 * WHAT A MESSAGE'S BOT IS HANDED OF THE FILES SENT WITH IT (docs/front-door.md section 6).
 *
 *   openFor(front, user, message)   the pictures, for the bot to look at itself; every other file, read (attachments.ts)
 *   photosMeant(turns, said)        the photos a message is about when it sends none
 *
 * A picture is shown to the bot that answers. It used to be told what another model had written of it, once, for the first question: a second
 * question about the same photo was answered from that and not from the photo. A picture that cannot be shown is read the old way.
 *
 * BOT_LOOKS=false puts the description back for everyone.
 */
import { fileRoom } from "../bots/prompt.js";
import { getConfig } from "../config.js";
import type { Front } from "./index.js";
import type { Picture, ReadResult } from "./attachments.js";
import type { AttachmentRef, FileNote } from "./types.js";

export interface Opened {
  pictures: Picture[];
  files: ReadResult["files"];
  notes: FileNote[];
  paise: number;
}

export async function openFor(front: Pick<Front, "readFiles" | "pictures">, userId: string, i: {
  refs: AttachmentRef[]; data: ReadonlyMap<string, Buffer>; question: string; maxPaise: number;
  /** What the ask itself may cost: how much of each file is worth reading for it (bots/prompt.ts fileRoom). */
  askPaise: number;
  /** The photos the message is about when it sends none (photosMeant). */
  earlier?: readonly string[];
  signal?: AbortSignal;
}): Promise<Opened> {
  const looks = getConfig().BOT_LOOKS && (i.refs.length > 0 || !!i.earlier?.length);
  const pictures = looks ? await front.pictures(userId, i.refs, i.data, i.earlier ?? []).catch(() => [] as Picture[]) : [];
  const seen = new Set(pictures.map((p) => p.id));
  const rest = i.refs.filter((r) => !seen.has(r.id));
  const read = rest.length ? await front.readFiles(userId, rest, i.data, i.question, { maxPaise: i.maxPaise, chars: fileRoom(rest.length, i.askPaise), ...(i.signal ? { signal: i.signal } : {}) }) : null;
  const shown: FileNote[] = i.refs.filter((r) => seen.has(r.id)).map((r) => ({ id: r.id, name: r.name, kind: "image", status: "read" }));
  return { pictures, files: read?.files ?? [], notes: [...shown, ...(read?.notes ?? [])], paise: read?.paise ?? 0 };
}

interface SentTurn { role: "me" | "bot"; files?: ReadonlyArray<{ id: string; mime: string }> }

/** Words that point back at a picture, in English, Hinglish and Hindi. */
const A_PICTURE = /\b(?:photo|picture|pic|image|screenshot|selfie|poster|tasveer|tasvir|foto)s?\b|फ़?ोटो|तस्वीर|चित्र/iu;

/**
 * THE PHOTOS A MESSAGE IS ABOUT WHEN IT SENDS NONE: those they sent just before it, or, when its words name a picture, the newest in the last
 * few turns. Any other message is about something else, and is not sent a photo to look at.
 */
export function photosMeant(turns: readonly SentTurn[], said: string): string[] {
  const back = A_PICTURE.test(said) ? 8 : 2;
  for (const t of [...turns.slice(-back)].reverse()) {
    if (t.role !== "me") continue;
    const ids = (t.files ?? []).filter((f) => f.mime.startsWith("image/")).map((f) => f.id);
    if (ids.length) return ids.slice(0, 4);
  }
  return [];
}
