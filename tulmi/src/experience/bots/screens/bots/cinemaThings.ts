/**
 * YOUR THINGS, ON THE 3D PAGE (docs/cinema-3d.md 4f): the models and images a person brought, to name in a scene, and the two ways to add one.
 *
 *   a card   what they have, each with its picture and what it is ("chair: 0.52 x 0.55 x 0.91 m"), a Remove for each
 *   Add a model   the app's file picker (uploadFile, pick "file") sent to the library's door, which takes .glb, .gltf, .obj, .stl, .ply, .fbx
 *   Add an image  the photo picker, sent to the library's image door
 *
 * THE UPLOAD GOES TO OUR OWN DOOR, NOT /v1/files. The media reader behind /v1/files reads documents, pictures and sound and does not read 3D
 * files, so a model cannot go through it; uploadFile's `path` (shared/types/sdui.ts) is what sends the same multipart `file` part to the
 * library instead. It needs the build to declare FileUpload like the subtitle and dubbing pickers do, and to honour `path`.
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, button, card, col, row, listCard, listRow, meta, picture, primaryButton, call, seq, C } from "../../kit.js";
import { canUpload } from "../../media.js";
import { toast } from "../firstRun/parts.js";
import { abs } from "./cinemaScreens.js";
import { LIBRARY, type ScenesData } from "./cinema3dData.js";

const refresh: ActionSpec = { kind: "refresh" };
const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);

/** The picker, sent to one of the library's doors. A refusal is shown in the server's own words ("That is a Blender file…"). */
function bring(pick: "file" | "photo", door: string, maxMb: number, thanks: string): ActionSpec {
  return {
    kind: "uploadFile", pick, path: `${LIBRARY}/${door}`, assignTo: "thing_sent", progressTo: "thing_up", maxBytes: maxMb * 1024 * 1024,
    onSuccess: seq({ kind: "clearState", path: "thing_up" }, said(thanks), refresh),
    onError: seq({ kind: "clearState", path: "thing_up" }, { kind: "toast", message: "$event", tone: "error" } as ActionSpec),
  } as ActionSpec;
}

/** The card, or null where there is no library on this server. */
export function thingsEntry(ctx: BotsCtx, d: ScenesData | undefined): Node | null {
  const t = d?.things;
  if (!t) return null;
  const can = canUpload(ctx);
  if (!can && !t.items.length) return null;
  const rows = t.items.slice(0, 40).map((x) => listRow({
    label: x.name,
    sub: x.detail,
    ...(x.picture ? { left: picture(abs(x.picture), 48, 48, { radius: 10, fit: x.kind === "image" ? "contain" : "cover", background: C.surface }) } : {}),
    right: button("Remove", call("DELETE", `${LIBRARY}/${x.id}`, undefined, { ok: seq(said("Removed."), refresh), fail: toast("Couldn't remove that. Try again.") }), { kind: "quiet", size: "md" }),
  }));
  return col([
    ...(rows.length ? [listCard(rows, { title: "Your things" })] : []),
    card([
      ...(rows.length ? [] : [meta("Your own models and images", { size: 14, lines: 1 })]),
      meta("Bring a model (a chair, a product, a set) or an image (a logo, a label, a texture). Then say its name in your idea, like “my chair on a concrete floor”.", { size: 13, lineHeight: 18, lines: 4 }),
      ...(can
        ? [
            row([
              primaryButton("Add a model", bring("file", "models", t.modelMb, "Taking it in. It shows here when it is ready."), { size: "md" }),
              button("Add an image", bring("photo", "images", t.imageMb, "Added."), { kind: "secondary", size: "md" }),
            ], { gap: 10, flexWrap: "wrap" }),
            meta(`Models: .glb, .gltf, .obj, .stl, .ply, .fbx, up to ${t.modelMb} MB. Images: PNG, JPEG or WebP, up to ${t.imageMb} MB.`, { size: 12, lines: 2 }),
          ]
        : [meta("This version of the app can't send files. Update it to add your own.", { size: 12, lines: 2 })]),
    ], { gap: 10, padding: 14 }),
  ], { gap: 10 });
}
