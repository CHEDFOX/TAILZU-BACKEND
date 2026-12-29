/**
 * THE LAUNCH THAT ENDS ON THE BOT'S FACE (look format 3), for the builds that say "LaunchFace" (LAUNCH_FACE_CAPABILITY).
 *
 * The red glasses on black, the light swaying while the app gets ready; then, once it is, they shrink and fly to the top left
 * of Xobe's header (a build that also says BotFaces: the top centre, `land.from: "center"`, and the face opens the bot picker), the black lifts off the app, the bot's head grows out round them with a small overshoot, one glint
 * crosses the glass, and the launch is gone: the header shows that same face, in the same place and size, where the dotted
 * mark was (experience/bots/screens/shell/modeHead.ts centreFace; a build without BotFaces draws no face, and its phone plays
 * `calm` instead of the flight). docs/launch.md "Format 3".
 *
 * It is a look in the spirit of format 2 (launch.ts): phases whose fields are numbers or formulas in the bots' motion language
 * of t and L (and, in `open`, `end`), checked here as the app compiles them (TAILZU-FRONTEND app/src/launch/launchCore.ts).
 * What is new:
 *   open   fly (how far along the way to the landing, 0 to 1), size (the glasses and head together, 1 to `end`), ground (the
 *          black's opacity), face and faceScale (the head's), handAt (the ms at which the app's own face is let show, under
 *          the launch's identical one)
 *   calm   the dissolve of format 2's `open`, played when Reduce Motion is on or the screen under the launch has no face
 *          (signed out, a deep link, onboarding)
 *   land   WHERE IT ENDS, in points from the screen's left edge and from the safe area's top (the notch, the Dynamic Island or the
 *          status bar is not in it): x and y are the glasses' middle, width is the glass's. The header is laid out in exactly that
 *          frame (a page's SafeArea pads the top only, its head 20 in from the side), and its face is drawn from the same three
 *          numbers (faceBox below, through modeHead.ts centreFace), so the launch and the app cannot disagree; the phone adds its own
 *          safe-area top to y, so one number is right on every phone and no screen size is in the look.
 * There is no `art` and no `rig` here: the head is the build's own picture, drawn round the build's own glasses
 * (app/assets/launch/head.png, face.png), so the glasses cannot come from the server.
 *
 * Served as "app.splash.look" only to a build that says LaunchFace; every other build keeps getting format 2 (launch.ts
 * launchFlags). The file is shared/launch/face.json, or one pushed since the deploy (PUT /v1/admin/launch/face) with a higher v.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { checkLets, checkNumber } from "../bots/blip.js";
import { sharedFile } from "./launchFiles.js";

export const FACE_FORMAT = 3;

/** Where the glasses end: x, y the glasses' middle, width the glass's. `from` "center": x is from the screen's MIDDLE (0 is the middle); else from its left. */
export interface Land { x: number; y: number; width: number; from?: "left" | "center" }

export interface FaceSpec {
  v: number;
  format: 3;
  note?: string;
  enterMs?: number;
  wait: Record<string, unknown>;
  open: Record<string, unknown>;
  calm: Record<string, unknown>;
  land: Land;
  /** The landing of a build that says BotFaces: the middle of the top, from the screen's middle. Never served as a key (faceLookFor). */
  center?: Land;
  off?: boolean;
}

const FACE_TOP = ["v", "format", "note", "enterMs", "wait", "open", "calm", "land", "center", "off"];
/** Each phase: its timings (lo, hi, required), the names its formulas read besides its own lets, and the fields the app plays. */
const PHASES: Record<string, { times: Record<string, [number, number, boolean]>; names: string[]; fields: string[] }> = {
  wait: { times: { length: [120, 20000, true], hold: [0, 5000, false], first: [0, 10000, false] }, names: ["t", "L"], fields: ["light", "scale", "shown"] },
  // `end` is the size the glasses and head end at, as a multiple of the size they were drawn at (the landing's width over the
  // drawn glass's), so a formula can say "lerp(1, end, go)" and arrive exactly where the header's face is whatever `land` says.
  open: {
    times: { length: [200, 8000, true], after: [0, 2000, false], handAt: [0, 8000, false] }, names: ["t", "L", "end"],
    fields: ["light", "scale", "shown", "curtain", "fly", "size", "ground", "face", "faceScale"],
  },
  calm: { times: { length: [0, 5000, true], after: [0, 2000, false] }, names: ["t", "L"], fields: ["light", "scale", "shown", "curtain"] },
};
/** Names the formulas already mean something by (pi, tau, and e = 2.718…): a let may not take them. */
const RESERVED = ["pi", "tau", "e"];
const num = (v: unknown, lo: number, hi: number): boolean => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Every way `spec` is not a face look the app would play as written; empty when it is. */
export function checkFace(spec: unknown): string[] {
  const errs: string[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return ["a face look is an object"];
  const c = spec as Record<string, unknown>;
  for (const k of Object.keys(c)) if (!FACE_TOP.includes(k)) errs.push(`${k}: not something the face look has`);
  if (!Number.isInteger(c.v) || (c.v as number) < 1) errs.push("v: a whole number, 1 or more");
  if (c.format !== FACE_FORMAT) errs.push(`format: ${FACE_FORMAT}`);
  if (c.note !== undefined && typeof c.note !== "string") errs.push("note: words");
  if (c.enterMs !== undefined && !num(c.enterMs, 0, 2000)) errs.push("enterMs: 0 to 2000");
  if (c.off !== undefined && typeof c.off !== "boolean") errs.push("off: true or false");
  for (const [name, ph] of Object.entries(PHASES)) {
    const p = c[name];
    if (!p || typeof p !== "object" || Array.isArray(p)) { errs.push(`${name}: { ${[...Object.keys(ph.times), "let", ...ph.fields].join(", ")} }`); continue; }
    const q = p as Record<string, unknown>;
    for (const k of Object.keys(q)) if (!(k in ph.times) && k !== "let" && !ph.fields.includes(k)) errs.push(`${name}.${k}: not something ${name} has`);
    for (const [k, [lo, hi, must]] of Object.entries(ph.times)) {
      if (q[k] === undefined ? must : !num(q[k], lo, hi)) errs.push(`${name}.${k}: ${lo} to ${hi} ms`);
    }
    if (typeof q.handAt === "number" && typeof q.length === "number" && q.handAt > q.length) errs.push(`${name}.handAt: inside the phase (at most its length)`);
    if (Array.isArray(q.let)) for (const pair of q.let) if (Array.isArray(pair) && RESERVED.includes(pair[0])) errs.push(`${name}.let: ${String(pair[0])} is a constant (pi, tau, e)`);
    const names = checkLets(q.let, ph.names.slice(), {}, errs, name);
    for (const f of ph.fields) if (q[f] !== undefined) checkNumber(q[f], names, {}, errs, `${name}.${f}`);
  }
  for (const key of ["land", "center"] as const) {
    if (key === "center" && c.center === undefined) continue;
    const l = c[key] as Record<string, unknown> | undefined;
    if (!l || typeof l !== "object" || Array.isArray(l)) { errs.push(key === "land" ? "land: { x, y, width }, points from the screen's left and the safe area's top" : "center: { x, y, width, from }, as land, from the screen's middle"); continue; }
    if (l.from !== undefined && l.from !== "left" && l.from !== "center") errs.push(`${key}.from: "left" or "center"`);
    if (key === "center" && l.from !== "center") errs.push('center.from: "center"');
    if (!(l.from === "center" ? num(l.x, -200, 200) : num(l.x, 0, 400))) errs.push(l.from === "center" ? `${key}.x: -200 to 200 pt from the middle` : `${key}.x: 0 to 400 pt`);
    if (!num(l.y, 0, 400)) errs.push(`${key}.y: 0 to 400 pt`);
    if (!num(l.width, 8, 120)) errs.push(`${key}.width: 8 to 120 pt`);
    for (const k of Object.keys(l)) if (!["x", "y", "width", "from"].includes(k)) errs.push(`${key}.${k}: not one of x, y, width, from`);
  }
  return errs;
}

// ---------------------------------------------------------------- the file, and a pushed one

/** Where a pushed face look is kept (beside a pushed glasses look). */
export function pushedFaceFile(): string {
  return join(process.env.CONTROL_DIR || "/data/control", "face.json");
}

let fileFace: FaceSpec | null | undefined;
let pushedFace: FaceSpec | null | undefined;

function faceFileSpec(): FaceSpec | null {
  if (fileFace !== undefined) return fileFace;
  try {
    const p = sharedFile("launch", "face.json");
    const c = p ? (JSON.parse(readFileSync(p, "utf8")) as FaceSpec) : null;
    fileFace = c && !checkFace(c).length ? c : null;
  } catch { fileFace = null; }
  return fileFace;
}

function pushedFaceSpec(): FaceSpec | null {
  if (pushedFace !== undefined) return pushedFace;
  try {
    const p = pushedFaceFile();
    const c = existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as FaceSpec) : null;
    pushedFace = c && !checkFace(c).length ? c : null;
  } catch { pushedFace = null; }
  return pushedFace;
}

/** The face look served now: one pushed since the deploy while its v is higher than the file's, else the file's. Null: none, and no build gets the face. */
export function activeFace(): FaceSpec | null {
  const f = faceFileSpec(), p = pushedFaceSpec();
  if (p && (!f || p.v > f.v)) return p;
  return f;
}

/** Push a face look without a deploy (PUT /v1/admin/launch/face): checked as the app reads it; v above the one served. */
export function pushFace(spec: unknown, o: { dry?: boolean } = {}): { ok: true; v: number } | { ok: false; status: number; errors: string[] } {
  const errors = checkFace(spec);
  if (errors.length) return { ok: false, status: 400, errors };
  const c = spec as FaceSpec, now = activeFace();
  if (now && c.v <= now.v) return { ok: false, status: 409, errors: [`v must be above ${now.v}, the one served now`] };
  if (o.dry) return { ok: true, v: c.v };
  const p = pushedFaceFile();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, JSON.stringify(c));
  renameSync(`${p}.tmp`, p);
  pushedFace = c;
  return { ok: true, v: c.v };
}

/** Take a pushed face look back: the file's is served again. */
export function dropPushedFace(): void {
  rmSync(pushedFaceFile(), { force: true });
  pushedFace = null;
}

export function resetFaceForTests(): void {
  fileFace = undefined;
  pushedFace = undefined;
  rigCache = undefined;
}

// ---------------------------------------------------------------- the art's geometry, and the header's face drawn to it

/** A box in the art's picture, px. */
interface Box { x: number; y: number; w: number; h: number }
/** The art's geometry (shared/launch/face-rig.json, written by TAILZU-FRONTEND's gen.mjs --server): the picture, the glass, the head's square. */
export interface FaceRig { size: number; points: number; glass: Box; head: Box }

let rigCache: FaceRig | null | undefined;
/** The art's geometry; null when the file is missing or not whole (then the header keeps the dotted mark). */
export function faceRig(): FaceRig | null {
  if (rigCache !== undefined) return rigCache;
  try {
    const p = sharedFile("launch", "face-rig.json");
    const r = p ? (JSON.parse(readFileSync(p, "utf8")) as FaceRig) : null;
    const box = (b: unknown): boolean => !!b && ["x", "y", "w", "h"].every((k) => Number.isFinite((b as Record<string, unknown>)[k])) && (b as Box).w > 0 && (b as Box).h > 0;
    rigCache = r && Number.isFinite(r.size) && Number.isFinite(r.points) && box(r.glass) && box(r.head) ? r : null;
  } catch { rigCache = null; }
  return rigCache;
}

/**
 * THE HEADER'S FACE, drawn so the glasses' middle is at `land` and the glass is `land.width` wide: where its picture (the
 * head's square, with the glasses in it) goes relative to the glasses' middle, and how big it is, in points. The caller puts
 * the middle at `land` (modeHead.ts centreFace: where the face sits in the header, and where that is on the screen).
 */
export function faceBox(land: Land, rig: FaceRig): { w: number; h: number; left: number; top: number } {
  const s = land.width / rig.glass.w;   // points for each picture px
  const gx = rig.glass.x + rig.glass.w / 2, gy = rig.glass.y + rig.glass.h / 2;
  return { w: rig.head.w * s, h: rig.head.h * s, left: (rig.head.x - gx) * s, top: (rig.head.y - gy) * s };
}

/**
 * The face look as a build is served it, never with a `center` key (so the app's parser never meets one):
 *   - a build that says BotFaces reads `from: "center"`, so it gets the centre landing as it is;
 *   - a build without it reads `land.x` only from the screen's LEFT, so it gets the same centre landing turned into points from
 *     the left of ITS screen (`screenWidth`, which the phone states in its capabilities: half of it, plus the centre's x). That is
 *     where the head draws its face on that phone, in the middle of the row (shell/modeHead.ts centreFace);
 *   - a build without it that did not say how wide it is, or is too wide for the app's 0..400 range, gets null: the glasses look
 *     (format 2) instead, which dissolves, rather than a flight to a place the face is not.
 * Null when no face look is served.
 */
export function faceLookFor(botFaces: boolean, screenWidth?: number): FaceSpec | null {
  const f = activeFace();
  if (!f) return null;
  const { center, ...rest } = f;
  if (!center) return rest;
  if (botFaces) return { ...rest, land: center };
  if (!(typeof screenWidth === "number" && Number.isFinite(screenWidth) && screenWidth > 0)) return null;
  const x = Math.round((screenWidth / 2 + center.x) * 100) / 100;
  if (x < 0 || x > 400) return null;
  return { ...rest, land: { x, y: center.y, width: center.width } };
}

/** Whether a build that says BotFaces gets the new head: a face look with the centre landing is served, and the art's geometry is here. */
export const botFacesServed = (): boolean => !!activeFace()?.center && !!faceRig();

/** What the header needs to draw the face, or null while there is no face look or no art geometry (then: the dotted mark). `botFaces`: the centre landing. */
export function faceLanding(botFaces = false): { land: Land; rig: FaceRig } | null {
  const f = faceLookFor(botFaces), rig = faceRig();
  return f && rig ? { land: f.land, rig } : null;
}
