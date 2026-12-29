/**
 * A FILE OF THEIRS TO WORK WITH, by its id: one they sent (src/media, kept thirty days), or one a recipe keeps its own copy of
 * ("kept:<key>", cinema/recipes), which is only ever read for the person whose folder it is in.
 */
import type { MediaService } from "../media/service.js";
import type { EditKind } from "./edit/types.js";
import { ownerOfKey, typeOfKey } from "./media.js";

export const KEPT = "kept:";
const KINDS: Readonly<Record<string, EditKind>> = { image: "image", video: "video", audio: "sound" };
/** What a kept file is opened as, when its ending says nothing: ffmpeg looks inside it anyway. */
const TYPES: Readonly<Record<EditKind, string>> = { image: "image/png", video: "video/mp4", sound: "audio/mpeg" };

export interface Upload { key: string; kind: EditKind; type: string; name: string; bytes(): Promise<Buffer | null> }

/** The kind stands in a kept file's name (recipes/service.ts copyIn): "file-1-sound.mp3". */
const KEPT_KEY = /\/cinema\/recipes\/[A-Za-z0-9_-]+\/file-\d+-(image|video|sound)\.[a-z0-9]+$/;

export function uploads(media: MediaService | null, files: { file(key: string): Promise<Buffer | null> }): (ownerId: string, id: string) => Promise<Upload | null> {
  return async (ownerId, id) => {
    if (id.startsWith(KEPT)) {
      const key = id.slice(KEPT.length), kind = KEPT_KEY.exec(key)?.[1] as EditKind | undefined;
      if (!kind || ownerOfKey(key) !== ownerId) return null;
      const type = typeOfKey(key);
      return { key, kind, type: type === "application/octet-stream" ? TYPES[kind] : type, name: "file", bytes: () => files.file(key).catch(() => null) };
    }
    const item = media ? await media.store.get(ownerId, id, { light: true }).catch(() => null) : null;
    const kind = item ? KINDS[item.kind] : undefined;
    return item && kind ? { key: item.id, kind, type: item.mime, name: item.name.replace(/\.[a-z0-9]{2,5}$/i, ""), bytes: () => media!.bytesOf(item).catch(() => null) } : null;
  };
}
