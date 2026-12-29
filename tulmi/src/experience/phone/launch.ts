/**
 * The phone's launch motion (the bot pulls himself up over his bar, his hands come back and the bar is pulled in to
 * them): data the server sends, so a new launch, or a change to this one, reaches every phone without an app update.
 *
 * It is the file shared/launch/launch.json, or one pushed since (PUT /v1/admin/launch) with a higher v. Every phone's
 * bootstrap carries it whole as "app.launch"; the app keeps it with the rest of the bootstrap and plays it from the next
 * start. A launch the app cannot compile is not played: the copy the build carries is. docs/launch.md has the format.
 *
 * ONLY OLDER BUILDS PLAY IT. From the visor icon on, the app's launch is the glasses (below: "app.splash.look"), and
 * the app no longer reads "app.launch" or carries a compiler. It is still sent, for the builds in the field; leave it
 * as it is.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkLets, checkNumber } from "../bots/blip.js";
import { faceLookFor, resetFaceForTests } from "./launchFace.js";
import { sharedFile } from "./launchFiles.js";

/** The format this release's app plays (launchMotion.ts LAUNCH_FORMAT). */
const LAUNCH_FORMAT = 1;

export interface LaunchSpec {
  v: number;
  format?: number;
  note?: string;
  length: number;
  fade?: number;
  pinchAt: number;
  macros?: Record<string, [string[], string]>;
  let?: Array<[string, string | number]>;
  bar?: Record<string, unknown>;
  head?: Record<string, unknown>;
  gloves?: Record<string, unknown>;
  strip?: Record<string, unknown>;
}

// ---------------------------------------------------------------- what the app knows (launchMotion.ts, kept in step)

/** The names every formula reads, and each part's own. */
const NAMES = ["t", "Z", "U", "barTop", "barMid", "barBottom", "barLeft", "barRight", "mid"];
const PARTS: Record<string, { names: string[]; fields: string[] }> = {
  bar: { names: [], fields: ["dy"] },
  head: { names: [], fields: ["dy", "sway", "sq", "shut", "shown"] },
  gloves: { names: ["side", "cx", "half"], fields: ["grip", "dy", "edge", "lift", "flip", "gx", "turn", "size", "shown"] },
  strip: { names: ["i", "n", "x", "d"], fields: ["dx", "sx", "sy", "shown"] },
};
/** The app's motion language reads at most this many names in one formula. */
const MAX_NAMES = 32;
const TOP = ["v", "format", "note", "length", "fade", "pinchAt", "macros", "let", ...Object.keys(PARTS)];

/** Every way `spec` is not a launch the app would play; empty when it is. */
export function checkLaunch(spec: unknown): string[] {
  const errs: string[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return ["a launch: an object"];
  const c = spec as LaunchSpec;
  for (const k of Object.keys(c)) if (!TOP.includes(k)) errs.push(`${k}: not something a launch has`);
  if (!Number.isInteger(c.v) || c.v < 1) errs.push("v: a whole number, 1 or more");
  if ((c.format ?? LAUNCH_FORMAT) !== LAUNCH_FORMAT) errs.push(`format: ${LAUNCH_FORMAT}`);
  if (!(Number.isFinite(c.length) && c.length > 0 && c.length <= 10000)) errs.push("length: ms, up to 10000");
  if (!(Number.isFinite(c.pinchAt) && c.pinchAt > 0 && c.pinchAt < c.length)) errs.push("pinchAt: ms, inside the launch");
  if (c.fade !== undefined && !(Number.isFinite(c.fade) && c.fade >= 0 && c.fade <= 2000)) errs.push("fade: ms, up to 2000");
  const macros = (c.macros ?? {}) as Record<string, [string[], string]>;
  if (typeof macros !== "object" || Array.isArray(macros)) errs.push("macros: name: [[parameters], body]");
  // A launch's own lets are compiled AGAIN FOR EACH PART on the phone (launchCore.ts launchPart), with that part's own
  // names already in its slots — so a top-level `let side` or `let i` has nowhere to go there and the app refuses the
  // whole launch (launchCore.ts launchLets, "… is already a name here"). And because the bar and the head have no
  // names of their own, a top-level formula may READ only NAMES: `side * 2` compiles for the gloves and is an
  // unknown name for the bar. So the formulas are checked against NAMES, and the new names against every part's.
  const PART_OWN = Object.values(PARTS).flatMap((p) => p.names);
  const top = checkLets(c.let, NAMES.slice(), macros, errs, "launch").slice(NAMES.length);
  // The name is said, as the phone says it, so whoever pushed the launch can see which let has to be renamed.
  for (const n of top) if (PART_OWN.includes(n)) errs.push(`launch.let: a new name and an expression (${n} is already a name here)`);
  for (const [p, { names, fields }] of Object.entries(PARTS)) {
    const body = (c as unknown as Record<string, unknown>)[p];
    if (body === undefined) continue;
    if (!body || typeof body !== "object" || Array.isArray(body)) { errs.push(`${p}: an object`); continue; }
    const b = body as Record<string, unknown>;
    const base = [...NAMES, ...names, ...top];
    const all = checkLets(b.let, base, macros, errs, p);
    if (all.length > MAX_NAMES) errs.push(`${p}: at most ${MAX_NAMES} names (the launch's lets and its own, with ${[...NAMES, ...names].join(", ")})`);
    for (const [k, x] of Object.entries(b)) {
      if (k === "let") continue;
      if (!fields.includes(k)) { errs.push(`${p}.${k}: not something the ${p} has (${fields.join(", ")})`); continue; }
      checkNumber(x, all, macros, errs, `${p}.${k}`);
    }
  }
  return errs;
}

// ---------------------------------------------------------------- the file, and a pushed one

function launchFile(): string | null {
  let here = "";
  try { here = dirname(fileURLToPath(import.meta.url)); } catch { /* a bundle without a file address: no file */ }
  const candidates = [
    process.env.TULMI_SHARED_DIR && resolve(process.env.TULMI_SHARED_DIR, "launch", "launch.json"),
    here && resolve(here, "..", "..", "..", "..", "shared", "launch", "launch.json"),
    here && resolve(here, "..", "..", "..", "..", "..", "..", "shared", "launch", "launch.json"),
    resolve(process.cwd(), "..", "shared", "launch", "launch.json"),
    resolve(process.cwd(), "shared", "launch", "launch.json"),
  ].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/** Where a pushed launch is kept (the control volume, beside Blip's catalog). */
export function pushedLaunchFile(): string {
  return join(process.env.CONTROL_DIR || "/data/control", "launch.json");
}

let fileLaunch: LaunchSpec | null | undefined;
let pushed: LaunchSpec | null | undefined;

function fileSpec(): LaunchSpec | null {
  if (fileLaunch !== undefined) return fileLaunch;
  try { const p = launchFile(); fileLaunch = p ? (JSON.parse(readFileSync(p, "utf8")) as LaunchSpec) : null; } catch { fileLaunch = null; }
  return fileLaunch;
}

function pushedSpec(): LaunchSpec | null {
  if (pushed !== undefined) return pushed;
  try {
    const p = pushedLaunchFile();
    const c = existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as LaunchSpec) : null;
    pushed = c && !checkLaunch(c).length ? c : null;
  } catch { pushed = null; }
  return pushed;
}

/** The launch served now: one pushed since the deploy while its v is higher than the file's, else the file's. */
export function activeLaunch(): LaunchSpec | null {
  const f = fileSpec(), p = pushedSpec();
  if (p && (!f || p.v > f.v)) return p;
  return f;
}

/** Push a launch without a deploy (PUT /v1/admin/launch): checked as the app compiles it; its v above the one served. */
export function pushLaunch(spec: unknown, o: { dry?: boolean } = {}): { ok: true; v: number } | { ok: false; status: number; errors: string[] } {
  const errors = checkLaunch(spec);
  if (errors.length) return { ok: false, status: 400, errors };
  const c = spec as LaunchSpec, now = activeLaunch();
  if (now && c.v <= now.v) return { ok: false, status: 409, errors: [`v must be above ${now.v}, the one served now`] };
  if (o.dry) return { ok: true, v: c.v };
  const p = pushedLaunchFile();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, JSON.stringify(c));
  renameSync(`${p}.tmp`, p);
  pushed = c;
  return { ok: true, v: c.v };
}

/** Take a pushed launch back: the file's is served again. */
export function dropPushedLaunch(): void {
  rmSync(pushedLaunchFile(), { force: true });
  pushed = null;
}

// ---------------------------------------------------------------- the glasses: today's launch, on the same path

/**
 * TODAY'S LAUNCH (the visor builds: the bot's red visor alone on black, the light moving on its glass while the app
 * gets ready, then the opening). THE MOTION IS THE SERVER'S: the app is a player. Everything it draws and how it moves,
 * past the native splash (which is in the binary): the file shared/launch/glasses.json, or one pushed since
 * (PUT /v1/admin/launch/glasses) with a higher v, the same way as the motion above. Every phone's bootstrap carries it
 * as "app.splash.look" (a flag of its own: the builds that play "app.launch" turn away any field they do not know).
 *
 * Format 2: two phases, `wait` (a loop while the app gets ready) and `open` (the opening), each a set of fields that are
 * numbers or formulas in the bots' motion language (the same as "app.launch") of t, the ms into the phase, and L, its
 * length, with lets of their own. The app (launchCore compileMotion) samples each field into keys and plays them on the
 * native driver; a look that does not compile whole is not played, the build's own copy is. docs/launch.md has the
 * fields.
 *
 * Art is three PNG URLs: https, or a path on this server (/v1/launch/art/<name>.png, a file in shared/launch/art or one
 * pushed with PUT /v1/admin/launch/art/<name>.png). The app downloads them and draws them from the launch after the one
 * that fetched them; with none, it draws the build's own, which is the native splash exactly.
 */
export interface GlassesSpec {
  v: number;
  format?: 2;
  note?: string;
  enterMs?: number;
  wait: Record<string, unknown>;
  open: Record<string, unknown>;
  art?: { glass: string; light: string; frame: string };
  rig?: Record<string, unknown>;
  off?: boolean;
}

const GLASSES_FORMAT = 2;
const GLASSES_TOP = ["v", "format", "note", "enterMs", "wait", "open", "art", "rig", "off"];
/** Each phase: its timings, its lets, and the fields the app plays (launchCore compileMotion). */
const PHASES: Record<string, { times: Record<string, [number, number, boolean]>; fields: string[] }> = {
  wait: { times: { length: [120, 20000, true], hold: [0, 5000, false], first: [0, 10000, false] }, fields: ["light", "scale", "shown"] },
  open: { times: { length: [0, 5000, true], after: [0, 2000, false] }, fields: ["light", "scale", "shown", "curtain"] },
};
/** Names the formulas already mean something by (pi, tau, and e = 2.718…): a let may not take them. */
const RESERVED = ["pi", "tau", "e"];
/** An art URL the app will fetch (launchCore artUrl): https, or a path on this server; no spaces, at most 512. */
export const artUrlOk = (u: unknown): boolean =>
  typeof u === "string" && u.length > 0 && u.length <= 512 && !/\s/.test(u) && (/^https:\/\/[^/]+\//i.test(u) || /^\/[^/]/.test(u));
const num = (v: unknown, lo: number, hi: number): boolean => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Every way `spec` is not a glasses look the app would play as written; empty when it is. */
export function checkGlasses(spec: unknown): string[] {
  const errs: string[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return ["a glasses look is an object"];
  const c = spec as Record<string, unknown>;
  for (const k of Object.keys(c)) if (!GLASSES_TOP.includes(k)) errs.push(`${k}: not something the glasses have`);
  if (!Number.isInteger(c.v) || (c.v as number) < 1) errs.push("v: a whole number, 1 or more");
  if (c.format !== undefined && c.format !== GLASSES_FORMAT) errs.push(`format: ${GLASSES_FORMAT}`);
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
    if (Array.isArray(q.let)) for (const pair of q.let) if (Array.isArray(pair) && RESERVED.includes(pair[0])) errs.push(`${name}.let: ${String(pair[0])} is a constant (pi, tau, e)`);
    const names = checkLets(q.let, ["t", "L"], {}, errs, name);
    for (const f of ph.fields) if (q[f] !== undefined) checkNumber(q[f], names, {}, errs, `${name}.${f}`);
  }
  if (c.art !== undefined) {
    const a = c.art as Record<string, unknown>;
    if (!a || typeof a !== "object") errs.push("art: { glass, light, frame }");
    else {
      for (const k of ["glass", "light", "frame"]) if (!artUrlOk(a[k])) errs.push(`art.${k}: an https URL or a path on this server`);
      for (const k of Object.keys(a)) if (!["glass", "light", "frame"].includes(k)) errs.push(`art.${k}: not one of glass, light, frame`);
    }
    if (c.rig === undefined) errs.push("rig: art needs its own geometry (launchRig.ts's shape)");
  }
  if (c.rig !== undefined) errs.push(...checkRig(c.rig));
  return errs;
}

/** The art's geometry, as the app reads it (launchCore rigOf). */
function checkRig(v: unknown): string[] {
  if (!v || typeof v !== "object") return ["rig: { size, points, box, light, glass }"];
  const r = v as Record<string, unknown>, errs: string[] = [];
  if (!num(r.size, 16, 8192)) errs.push("rig.size: 16 to 8192 px");
  if (!num(r.points, 16, 2000)) errs.push("rig.points: 16 to 2000 pt (the native splash's imageWidth, for a seamless start)");
  const size = typeof r.size === "number" ? r.size : 8192;
  for (const k of ["box", "light", "glass"]) {
    const b = r[k] as Record<string, unknown> | undefined;
    if (!b || typeof b !== "object" || !num(b.x, -size, size) || !num(b.y, -size, size) || !num(b.w, 1, 2 * size) || !num(b.h, 1, 2 * size)) errs.push(`rig.${k}: { x, y, w, h } inside the picture`);
  }
  const g = r.glass as Record<string, unknown> | undefined;
  if (g && typeof g === "object" && (!num(g.rTop, 0, size) || !num(g.rBottom, 0, size))) errs.push("rig.glass: rTop and rBottom, px");
  return errs;
}

/** Where a pushed glasses look is kept (beside a pushed launch). */
export function pushedGlassesFile(): string {
  return join(process.env.CONTROL_DIR || "/data/control", "glasses.json");
}

let fileGlasses: GlassesSpec | null | undefined;
let pushedGlasses: GlassesSpec | null | undefined;

function glassesFileSpec(): GlassesSpec | null {
  if (fileGlasses !== undefined) return fileGlasses;
  try {
    const p = sharedFile("launch", "glasses.json");
    const c = p ? (JSON.parse(readFileSync(p, "utf8")) as GlassesSpec) : null;
    fileGlasses = c && !checkGlasses(c).length ? c : null;
  } catch { fileGlasses = null; }
  return fileGlasses;
}

function pushedGlassesSpec(): GlassesSpec | null {
  if (pushedGlasses !== undefined) return pushedGlasses;
  try {
    const p = pushedGlassesFile();
    const c = existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as GlassesSpec) : null;
    pushedGlasses = c && !checkGlasses(c).length ? c : null;
  } catch { pushedGlasses = null; }
  return pushedGlasses;
}

/** The glasses look served now: one pushed since the deploy while its v is higher than the file's, else the file's. */
export function activeGlasses(): GlassesSpec | null {
  const f = glassesFileSpec(), p = pushedGlassesSpec();
  if (p && (!f || p.v > f.v)) return p;
  return f;
}

/** Push a glasses look without a deploy (PUT /v1/admin/launch/glasses): checked as the app reads it; v above the one served. */
export function pushGlasses(spec: unknown, o: { dry?: boolean } = {}): { ok: true; v: number } | { ok: false; status: number; errors: string[] } {
  const errors = checkGlasses(spec);
  if (errors.length) return { ok: false, status: 400, errors };
  const c = spec as GlassesSpec, now = activeGlasses();
  if (now && c.v <= now.v) return { ok: false, status: 409, errors: [`v must be above ${now.v}, the one served now`] };
  if (o.dry) return { ok: true, v: c.v };
  const p = pushedGlassesFile();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(`${p}.tmp`, JSON.stringify(c));
  renameSync(`${p}.tmp`, p);
  pushedGlasses = c;
  return { ok: true, v: c.v };
}

/** Take a pushed glasses look back: the file's is served again. */
export function dropPushedGlasses(): void {
  rmSync(pushedGlassesFile(), { force: true });
  pushedGlasses = null;
}

// ---------------------------------------------------------------- the glasses' art, served from here

/** An art file's name: lowercase letters, digits and dashes, .png. Put a version in it: phones keep a file by its URL. */
export const ART_NAME = /^[a-z0-9][a-z0-9-]{0,63}\.png$/;
/** The largest art file this server keeps or the app downloads (launchCore ART_MAX_BYTES), bytes. */
export const ART_MAX_BYTES = 2 * 1024 * 1024;
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];
export const isPng = (b: Uint8Array): boolean => b.length > 8 && PNG.every((v, i) => b[i] === v);

const pushedArtDir = (): string => join(process.env.CONTROL_DIR || "/data/control", "launch-art");

/** An art file's bytes: one pushed, else one in shared/launch/art; null for a name that is not one. */
export function launchArt(name: string): Buffer | null {
  if (!ART_NAME.test(name)) return null;
  try {
    const pushedPath = join(pushedArtDir(), name);
    if (existsSync(pushedPath)) return readFileSync(pushedPath);
    const shipped = sharedFile("launch", "art", name);
    return shipped ? readFileSync(shipped) : null;
  } catch { return null; }
}

/** Keep an art file (PUT /v1/admin/launch/art/<name>.png): a PNG, not too big, under a name that is one. */
export function pushArt(name: string, body: unknown): { ok: true; bytes: number } | { ok: false; status: number; errors: string[] } {
  if (!ART_NAME.test(name)) return { ok: false, status: 400, errors: ["name: lowercase letters, digits and dashes, ending .png"] };
  if (!Buffer.isBuffer(body) || !isPng(body)) return { ok: false, status: 400, errors: ["body: a PNG (content-type image/png)"] };
  if (body.length > ART_MAX_BYTES) return { ok: false, status: 413, errors: [`body: at most ${ART_MAX_BYTES} bytes`] };
  const dir = pushedArtDir(), p = join(dir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${p}.tmp`, body);
  renameSync(`${p}.tmp`, p);
  return { ok: true, bytes: body.length };
}

/** Drop a pushed art file. */
export function dropArt(name: string): boolean {
  if (!ART_NAME.test(name)) return false;
  rmSync(join(pushedArtDir(), name), { force: true });
  return true;
}

// ---------------------------------------------------------------- the bootstrap

/**
 * A phone's bootstrap flags: the motion, whole, as "app.launch" (the builds before the visor play it), and the glasses
 * look as "app.splash.look" (the visor builds draw it). Each kept by the app and played from its next start.
 *
 * WHICH LOOK A BUILD GETS is decided here and nowhere else. A build that says "LaunchFace" (`face`: it has the head's art, and
 * Xobe's header draws the face for it, bots/screens/shell/modeHead.ts) is served the face look, format 3 (launchFace.ts), while
 * one is being served (a build that says BotFaces too: with the centre landing); every other build, including 8.9.2 and 8.9.3 as shipped, is served format 2 as it always was.
 */
export function launchFlags(face = false, botFaces = false, screenWidth?: number): Record<string, unknown> {
  // Every LaunchFace build lands at the top centre (faceLookFor): a BotFaces one from the screen's middle, the others from the
  // left of their own screen; one that cannot be told where the middle is gets the glasses look, which dissolves.
  const c = activeLaunch(), look = (face ? faceLookFor(botFaces, screenWidth) : null) ?? activeGlasses();
  return { ...(c ? { "app.launch": c } : {}), ...(look ? { "app.splash.look": look } : {}) };
}

export function resetLaunchForTests(): void {
  fileLaunch = undefined;
  pushed = undefined;
  fileGlasses = undefined;
  pushedGlasses = undefined;
  resetFaceForTests();
}
