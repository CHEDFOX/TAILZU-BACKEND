/**
 * THE CINEMA BOT'S 3D, AS THE SCREENS READ IT (routes/bots/cinema.ts sceneView, docs/cinema-3d.md §2a): a person's creations and
 * whether this server can render at all. Every link in it is one of ours, signed; what came back is held to the shape drawn.
 */
type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const SCENES = "/v1/cinema/scenes";
/** Their own models and images for a scene (routes/bots/cinema.ts, docs/cinema-3d.md 4f). */
export const LIBRARY = "/v1/cinema/library";

export interface SceneView {
  id: string;
  creation: string;
  version: number;
  ask: string;
  status: "working" | "done" | "failed";
  rounds: number;
  error: string | null;
  at: number;
  /** What is being built right now, in plain words, while it builds. */
  stage?: string;
  /** The latest preview while it builds, the last one after. */
  preview?: string;
  /** The real render. */
  picture?: string;
  /** The other angles round it. */
  views?: string[];
  /** The picture of the idea it was built from, and that picture's id. */
  reference?: string;
  from?: string;
  /** The Blender script that makes it again, and the .blend when it was kept. */
  script?: string;
  blend?: string;
  /** The model to take away: one binary glTF, for any 3D program. */
  glb?: string;
  /** The passes for compositing: one multilayer EXR, when it was kept. */
  exr?: string;
  /** How it was read before it was made (the treatment, in plain words), and what of it the last look said may not show. */
  read?: { title: string; lines: Array<{ label: string; text: string }> };
  missed?: string[];
}

/** One of their own things, as the library door reads it: a picture of it as a signed link, and the line that says what it is. */
export interface ThingView {
  id: string;
  name: string;
  kind: "model" | "image";
  /** "0.52 x 0.55 x 0.91 m" for a model, "image 512 x 256 px, transparent" for an image. */
  detail: string;
  picture?: string;
}

export interface ScenesData {
  render: { ok: boolean; version: string | null };
  scenes: SceneView[];
  /** Their library, when the server has one: what they may name in a scene, and the biggest file of each kind. */
  things?: { items: ThingView[]; modelMb: number; imageMb: number };
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const link = (v: unknown): string | undefined => (typeof v === "string" && /^\/v1\/cinema\/media\//.test(v) ? v : undefined);

export function cleanScene(raw: unknown): SceneView | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r.id, 64);
  if (!id) return null;
  const status = r.status === "done" || r.status === "failed" ? r.status : "working";
  const views = Array.isArray(r.views) ? r.views.map(link).filter((x): x is string => !!x).slice(0, 4) : [];
  const out: SceneView = {
    id, creation: str(r.creation, 60), version: Number(r.version) || 1, ask: str(r.ask, 400), status,
    rounds: Math.max(0, Math.round(Number(r.rounds) || 0)), error: r.error ? str(r.error, 200) : null, at: Number(r.at) || 0,
  };
  if (status === "working" && typeof r.stage === "string" && r.stage.trim()) out.stage = str(r.stage, 80);
  for (const k of ["preview", "picture", "reference", "script", "blend", "glb", "exr"] as const) { const l = link(r[k]); if (l) out[k] = l; }
  if (views.length) out.views = views;
  if (/^[A-Za-z0-9_-]{1,64}$/.test(str(r.from, 64))) out.from = str(r.from, 64);
  // Only words come through, each cut: whatever else a row held never reaches the page.
  const read = (r.read ?? null) as { title?: unknown; lines?: unknown } | null;
  const lines = (Array.isArray(read?.lines) ? read!.lines : [])
    .map((l) => ({ label: str((l as { label?: unknown })?.label, 40), text: str((l as { text?: unknown })?.text, 700) }))
    .filter((l) => l.label && l.text).slice(0, 8);
  if (lines.length) out.read = { title: str(read?.title, 40) || "How I read it", lines };
  const missed = (Array.isArray(r.missed) ? r.missed : []).map((m) => str(m, 220)).filter(Boolean).slice(0, 4);
  if (status !== "working" && missed.length) out.missed = missed;
  return out;
}

export function cleanThing(raw: unknown): ThingView | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = str(r.id, 64);
  const name = str(r.name, 40);
  if (!id || !name) return null;
  const out: ThingView = { id, name, kind: r.kind === "image" ? "image" : "model", detail: str(r.detail, 120) };
  const pic = link(r.picture);
  if (pic) out.picture = pic;
  return out;
}

export async function loadScenes(deps: Api): Promise<ScenesData | undefined> {
  const [raw, lib] = await Promise.all([
    deps.api<{ render?: { ok?: unknown; version?: unknown }; scenes?: unknown[] }>("GET", SCENES).catch(() => undefined),
    deps.api<{ limits?: { modelMb?: unknown; imageMb?: unknown }; things?: unknown[] }>("GET", LIBRARY).catch(() => undefined),
  ]);
  if (!raw) return undefined;
  return {
    render: { ok: raw.render?.ok === true, version: typeof raw.render?.version === "string" ? raw.render.version : null },
    scenes: (Array.isArray(raw.scenes) ? raw.scenes : []).map(cleanScene).filter((s): s is SceneView => !!s),
    ...(lib ? {
      things: {
        items: (Array.isArray(lib.things) ? lib.things : []).map(cleanThing).filter((t): t is ThingView => !!t).slice(0, 200),
        modelMb: Math.max(1, Math.round(Number(lib.limits?.modelMb) || 60)),
        imageMb: Math.max(1, Math.round(Number(lib.limits?.imageMb) || 20)),
      },
    } : {}),
  };
}

export async function loadScene(deps: Api, id: string): Promise<SceneView | undefined> {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return undefined;
  return deps.api<unknown>("GET", `${SCENES}/${id}`).then((r) => cleanScene(r) ?? undefined).catch(() => undefined);
}

/** Where a creation stands, in words: never a spinner without a sentence. */
export function sceneLine(s: Pick<SceneView, "status" | "rounds" | "error"> & { stage?: string }, rounds = 3): string {
  if (s.status === "done") return "Ready in 3D";
  if (s.status === "failed") return "Couldn't finish building it";
  if (s.stage) return s.stage;
  return s.rounds ? `Building in 3D: round ${Math.min(s.rounds, rounds)} of ${rounds}` : "Reading your idea…";
}
