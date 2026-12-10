/**
 * A FIX IS A PATCH (docs/cinema-3d.md §2): the second round answers with ONLY what changes.
 *
 *   readPatch(raw)             whatever the model answered → a patch we can apply, with the lists held to a size
 *   applyPatch(scene, patch)   pure and total: a scene in, a scene out, and a note for every id that was not there
 *   fixCall(ctx, o)            the model call itself (role cinema_scene_fix): what it built, what the eye said → a patch
 *
 * WHY. Rewriting a whole scene to move one chair costs the most the loop ever spends and breaks what was right. A patch to move
 * that chair is a few lines. The patch names things by their ids, which is why every object has one. Its result is NOT trusted: it
 * goes back through the checker like any answer, so a patch that sets a size to "banana" costs one note, not a render.
 *
 * Nothing here reads the environment, a store or a clock. The call is the only part that asks a model, and an answer that cannot
 * be read, or changes nothing, is `empty`: the caller then asks for the whole scene once, as it always could.
 */
import { z } from "zod";
import { askJson, cut, fence, type ModelCtx } from "../../code/work/model.js";
import { nameOf } from "./check.js";
import type { Verdict } from "./eye.js";
import { CAPS, type Scene } from "./types.js";

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Loose on purpose, as the scene's reply is: readPatch holds every field to what it can be. */
export const PatchReply = z.object({
  set: z.unknown().optional(),
  add: z.unknown().optional(),
  remove: z.unknown().optional(),
  materials: z.unknown().optional(),
  camera: z.unknown().optional(),
  look: z.unknown().optional(),
  lights: z.unknown().optional(),
  move: z.unknown().optional(),
});

export interface Patch {
  /** Objects (parts too) by id, each with the fields to replace. A field set to null is taken away. */
  set: Array<{ id: string } & Record<string, unknown>>;
  /** Objects to add. One may say `in: "<id>"` to be added as a part of that object instead of standing alone. */
  add: Record<string, unknown>[];
  remove: string[];
  /** A material by name: its whole new self, or null to take it away. */
  materials: Record<string, unknown>;
  camera?: Record<string, unknown>;
  look?: Record<string, unknown>;
  /** The whole list, when it changes. */
  lights?: unknown[];
  /** `null` takes the move away; an object is laid over the one there is. */
  move?: Record<string, unknown> | null;
}

/** How much one patch may name: a patch is for a few things, and one that names everything is a rewrite. */
const LIST = 60;

/** The model's answer as a patch. Anything that is not a thing a patch can hold is left out, never an error. */
export function readPatch(raw: unknown): Patch {
  const r = isObj(raw) ? raw : {};
  const set: Patch["set"] = [];
  for (const s of Array.isArray(r.set) ? r.set.slice(0, LIST) : []) {
    if (!isObj(s)) continue;
    const id = nameOf(s.id);
    if (!id) continue;
    set.push({ ...s, id });
  }
  const add = (Array.isArray(r.add) ? r.add : []).filter(isObj).slice(0, CAPS.objects);
  const remove = (Array.isArray(r.remove) ? r.remove : []).map(nameOf).filter(Boolean).slice(0, LIST);
  const materials: Patch["materials"] = {};
  if (isObj(r.materials)) {
    for (const [k, v] of Object.entries(r.materials).slice(0, CAPS.materials)) {
      const key = nameOf(k);
      if (key && (v === null || isObj(v))) materials[key] = v;
    }
  }
  const out: Patch = { set, add, remove, materials };
  if (isObj(r.camera)) out.camera = r.camera;
  if (isObj(r.look)) out.look = r.look;
  if (Array.isArray(r.lights)) out.lights = r.lights.slice(0, CAPS.lights);
  if (r.move === null) out.move = null;
  else if (isObj(r.move)) out.move = r.move;
  return out;
}

/** A patch that asks for nothing. */
export function isEmpty(p: Patch): boolean {
  return !p.set.length && !p.add.length && !p.remove.length && !Object.keys(p.materials).length
    && !p.camera && !p.look && !p.lights && p.move === undefined;
}

interface Found { list: Record<string, unknown>[]; index: number; obj: Record<string, unknown> }

/** An object by its id, anywhere in the tree: parts are reachable. */
function find(list: Record<string, unknown>[], id: string): Found | null {
  for (let i = 0; i < list.length; i++) {
    const o = list[i]!;
    if (o.id === id) return { list, index: i, obj: o };
    if (Array.isArray(o.parts)) {
      const deeper = find(o.parts as Record<string, unknown>[], id);
      if (deeper) return deeper;
    }
  }
  return null;
}

/**
 * The scene with the patch laid over it. Pure and total: the scene given is never touched, an id that is not there is a note and
 * not a throw, and what comes back is for the checker to read again, not yet a scene to render. `changed` is how many things
 * were really changed, so a patch that only named things that are not there counts as empty.
 */
export function applyPatch(scene: Scene, patch: Patch): { scene: Scene; notes: string[]; changed: number } {
  const next = JSON.parse(JSON.stringify(scene)) as Record<string, unknown>;
  const notes: string[] = [];
  let changed = 0;

  const objects = (Array.isArray(next.objects) ? next.objects : (next.objects = [])) as Record<string, unknown>[];

  for (const { id, ...fields } of patch.set) {
    const at = find(objects, id);
    if (!at) { notes.push(`set: there is no object called ${id}`); continue; }
    for (const [k, v] of Object.entries(fields)) {
      if (k === "id") continue;
      if (v === null) delete at.obj[k]; else at.obj[k] = v;
    }
    changed++;
  }

  for (const id of patch.remove) {
    const at = find(objects, id);
    if (!at) { notes.push(`remove: there is no object called ${id}`); continue; }
    at.list.splice(at.index, 1);
    changed++;
  }

  for (const raw of patch.add) {
    const { in: into, ...obj } = raw;
    const parent = typeof into === "string" && into ? find(objects, nameOf(into)) : null;
    if (typeof into === "string" && into && !parent) notes.push(`add: there is no object called ${into} to add it to; it stands alone`);
    if (parent) {
      const parts = Array.isArray(parent.obj.parts) ? (parent.obj.parts as Record<string, unknown>[]) : (parent.obj.parts = []) as Record<string, unknown>[];
      parts.push(obj);
    } else objects.push(obj);
    changed++;
  }

  if (Object.keys(patch.materials).length) {
    const mats = (isObj(next.materials) ? next.materials : (next.materials = {})) as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch.materials)) {
      if (v === null) { if (k in mats) { delete mats[k]; changed++; } else notes.push(`materials: there is no material called ${k}`); } else { mats[k] = v; changed++; }
    }
  }

  const lay = (key: "camera" | "look" | "move", over: Record<string, unknown>): void => {
    const was = isObj(next[key]) ? (next[key] as Record<string, unknown>) : {};
    const merged: Record<string, unknown> = { ...was };
    for (const [k, v] of Object.entries(over)) { if (v === null) delete merged[k]; else merged[k] = v; }
    next[key] = merged;
    changed++;
  };
  if (patch.camera) lay("camera", patch.camera);
  if (patch.look) lay("look", patch.look);
  if (patch.lights) { next.lights = patch.lights; changed++; }
  if (patch.move === null) { if (next.move) { delete next.move; changed++; } } else if (patch.move) lay("move", patch.move);

  return { scene: next as unknown as Scene, notes, changed };
}

// ------------------------------------------------------------------ the call

/** What a patch may write. Far less than a whole scene: a patch is a few lines. */
export const PATCH_TOKENS = 1_800;

const NOTE_CHARS = 90;

/**
 * What the model reads for a fix: what it built, what the checker changed, what the eye saw, and only then the instruction to answer
 * with what changes. `what` is a scene (the layout) or a prop. The whole of what it built is shown so that it can name things in it.
 */
export function fixUser(o: {
  ask: string;
  /** The cinematographer's note and, for a prop, which thing it is (words, already fenced or plain). */
  lines?: string[];
  built: unknown;
  notes?: string[];
  verdict?: Verdict | null;
  renderError?: string;
  /** What the eye said the render did not show (treatment/ tellRetry): the instruction the fix starts from. */
  retry?: string;
}): string {
  const out: string[] = ["<request>", fence(cut(o.ask, 1_400)), "</request>"];
  for (const l of o.lines ?? []) out.push(l);
  out.push("", "This is what you built:", "<data>", fence(JSON.stringify(o.built)), "</data>");
  if (o.notes?.length) out.push("", `What had to be changed to render it: ${o.notes.slice(0, 8).map((s) => cut(s, NOTE_CHARS)).join("; ")}`);
  if (o.renderError) out.push("", `It did not render: ${cut(o.renderError, 240)}`);
  if (o.verdict) {
    if (o.verdict.issues.length) out.push("", `Looking at the render: ${o.verdict.issues.join("; ")}`);
    if (o.verdict.fix) out.push(`The one change to make: ${o.verdict.fix}`);
  }
  if (o.retry) out.push("", o.retry);
  out.push("", "Answer with ONLY what changes, by id. Leave out everything that is right.");
  return out.join("\n");
}

export type Fixed =
  | { ok: true; patch: Patch; paise: number }
  | { ok: false; reason: "budget" | "down" | "empty"; paise: number };

/**
 * Ask for the patch. `empty` is an answer that could not be read or changes nothing; the caller falls back, once, to the whole
 * scene. `budget` and `down` are as everywhere in the loop: the money, and no model to ask.
 */
export async function fixCall(ctx: ModelCtx, o: { user: string; step?: number; purpose?: string; maxTokens?: number }): Promise<Fixed> {
  const asked = await askJson<z.infer<typeof PatchReply>>(ctx, {
    tier: "code",
    purpose: o.purpose ?? "cinema.fix",
    role: "cinema_scene_fix",
    user: o.user,
    schema: PatchReply,
    maxTokens: o.maxTokens ?? PATCH_TOKENS,
    ...(o.step !== undefined ? { step: o.step } : {}),
  });
  if (!asked.ok) return { ok: false, reason: asked.reason === "budget" ? "budget" : "down", paise: 0 };
  const patch = readPatch(asked.value);
  if (isEmpty(patch)) return { ok: false, reason: "empty", paise: asked.paise };
  return { ok: true, patch, paise: asked.paise };
}
