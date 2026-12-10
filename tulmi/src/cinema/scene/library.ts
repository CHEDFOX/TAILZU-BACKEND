/**
 * WHAT A SCENE NAMES OF THE PERSON'S OWN (ports.ts Library): which names a scene uses, and the files for them.
 *
 * A scene never holds a path or a file, only a name; this is where a name becomes the bytes a renderer is handed. Pure but for the
 * library's own `fetch`.
 */
import type { Library, RenderJob } from "./ports.js";
import type { Obj, Scene } from "./types.js";

/** Every name of the person's own a scene uses: the models it places and the images its materials wear, each once, in the order met. */
export function namesIn(scene: Scene): string[] {
  const out = new Set<string>();
  const walk = (o: Obj): void => {
    if (o.shape === "asset" && o.asset) out.add(o.asset);
    for (const p of o.parts ?? []) walk(p);
  };
  for (const o of scene.objects) walk(o);
  // An image as a surface is a name of theirs too (Material.image).
  for (const m of Object.values(scene.materials)) if (m.image?.name) out.add(m.image.name);
  return [...out];
}

/** The files a render of this scene needs, for RenderJob.files: only what it names, and only what is still there. */
export async function filesFor(scene: Scene, library?: Library | null): Promise<NonNullable<RenderJob["files"]>> {
  const files: NonNullable<RenderJob["files"]> = {};
  if (!library) return files;
  const known = new Set(library.list.map((l) => l.name));
  for (const name of namesIn(scene)) {
    if (!known.has(name)) continue;
    const got = await library.fetch(name).catch(() => null);
    if (got) files[name] = got;
  }
  return files;
}
