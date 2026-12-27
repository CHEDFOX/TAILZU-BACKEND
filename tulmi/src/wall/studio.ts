/**
 * WHERE THE WALL'S BOTS ARE PHOTOGRAPHED, on this machine: portrait.ts given its folders, this server's Blender and ffmpeg.
 *
 *   openPortraits(o)   starts it in the background (a boot never waits for it) and returns the stop
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../cinema/ffmpeg.js";
import { renderHere } from "../cinema/scene/blender.js";
import { getConfig } from "../config.js";
import { readScript, startPortraits, type PortraitOptions, type Studio } from "./portrait.js";

/** bot.py, wherever this is run from: the image says where shared/ is, a checkout has it beside tulmi/. */
async function script(): Promise<string> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const dir of [process.env.TULMI_SHARED_DIR, path.resolve(here, "../../../shared"), path.resolve(here, "../../../../../shared")]) {
    if (!dir) continue;
    const s = await readScript(dir).catch(() => null);
    if (s) return s;
  }
  throw new Error("shared/bots/wall3d/bot.py is not here");
}

export function openPortraits(o: Pick<PortraitOptions, "publish" | "topic" | "log">): () => void {
  const cfg = getConfig();
  if (!cfg.WALL_3D) return () => undefined;
  const studio = async (): Promise<Studio | null> => {
    const here = renderHere({ ...(cfg.CINEMA_BLENDER ? { bin: cfg.CINEMA_BLENDER } : {}), ...(cfg.CINEMA_WORK ? { workDir: cfg.CINEMA_WORK } : {}) });
    return (await here.ready()).ok ? { render: here.render, run, script: await script() } : null;
  };
  let stop: (() => void) | null = null, closed = false;
  void startPortraits({
    ...o, studio,
    shippedDir: path.join(process.env.FACES_DIR || path.join(process.cwd(), "faces"), "wall"),
    madeDir: path.join(process.env.MEDIA_DIR || "/data/media", "wall3d"),
  }).then((s) => { stop = s; if (closed) s(); }, (err) => { o.log?.warn({ err: (err as Error)?.message?.slice(0, 200) }, "wall3d: could not start"); });
  return () => { closed = true; stop?.(); };
}
