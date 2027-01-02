/**
 * A 3D CREATION AS THE APPS READ IT: its status, its latest look, and every kept file as a signed link of ours. Read by the cinema routes
 * (routes/bots/cinema.ts) and by Xobe's chat, which draws it where it was asked for (cinema/make.ts).
 */
import { signMedia } from "../media.js";
import type { SceneRecord } from "./store.js";
import { readOf } from "./treat.js";

/** The picture id in one of their picture keys (media.ts pictureKey: u/<user>/cinema/pictures/<id>.<ext>), or null. */
export const pictureIdOf = (key: string): string | null => /\/cinema\/pictures\/([A-Za-z0-9_-]{1,64})\.[a-z0-9]+$/.exec(key)?.[1] ?? null;

export const sceneView = (r: SceneRecord): Record<string, unknown> => ({
  id: r.id, creation: r.creation, version: r.version, ask: r.ask, status: r.status, why: r.why,
  rounds: r.rounds, objects: r.objects, mime: r.mime, error: r.error, at: r.createdAt,
  // Only the keys that were kept, each as a signed link of ours and never the bucket's own address.
  ...(r.status === "working" && r.kept.stage ? { stage: r.kept.stage } : {}),
  ...(r.kept.preview ? { preview: signMedia(r.kept.preview) } : {}),
  ...(r.kept.final ? { picture: signMedia(r.kept.final) } : {}),
  ...(r.kept.script ? { script: signMedia(r.kept.script) } : {}),
  ...(r.kept.blend ? { blend: signMedia(r.kept.blend) } : {}),
  // The model to take away (one binary glTF), the same way as the script.
  ...(r.kept.glb ? { glb: signMedia(r.kept.glb) } : {}),
  // The passes for compositing (one multilayer EXR), only when they were asked for.
  ...(r.kept.exr ? { exr: signMedia(r.kept.exr) } : {}),
  // The other angles of it, and the picture of the idea it was built from.
  ...(r.kept.views?.length ? { views: r.kept.views.map((k) => signMedia(k)) } : {}),
  ...(r.refKey ? { reference: signMedia(r.refKey), ...(pictureIdOf(r.refKey) ? { from: pictureIdOf(r.refKey) } : {}) } : {}),
  // How it was read before it was made, in words a person reads (treatment/tell.ts), and what of it may not show.
  ...(readOf(r.kept.treatment) ? { read: readOf(r.kept.treatment) } : {}),
  ...(r.status !== "working" && r.kept.missed?.length ? { missed: r.kept.missed } : {}),
});
