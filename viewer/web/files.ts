/**
 * THE MODELS A PAGE WAS GIVEN, in its own frame: kept as bytes, and the 3D half (web/model.ts, with three) fetched only when a page has one.
 *
 *   createFiles(models)   the page's models by name
 *     .bytes(name)        one model's bytes, for a page that opens it itself
 *     .model(name)        one model opened: { scene, animations }, to put in a three scene of the page's own
 *     .ready(ms)          <x0-model> is known to the page, and each one on it has been drawn or has said it cannot be (or `ms` is up)
 */
import type { PageAsset } from "../../tulmi/src/artifacts/protocol.js";
import { assetNameOf } from "../lib/assets.js";

export interface PageFiles {
  bytes(name: string): ArrayBuffer;
  model(name: string): Promise<{ scene: unknown; animations: unknown[] }>;
  ready(ms: number): Promise<void>;
}

function decode(base64: string): ArrayBuffer {
  const s = atob(base64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export function createFiles(models: readonly PageAsset[]): PageFiles {
  const by = new Map(models.map((m) => [m.name, m.data]));
  const open = new Map<string, ArrayBuffer>();
  const bytes = (src: string): ArrayBuffer => {
    const name = assetNameOf(String(src)), had = open.get(name);
    if (had) return had;
    const data = by.get(name);
    if (data === undefined) throw new Error(`This page has no file called "${name}".${by.size ? ` It has ${[...by.keys()].join(", ")}.` : ""}`);
    const got = decode(data);
    open.set(name, got);
    return got;
  };
  return {
    // A copy each: a page that changes its bytes does not change the model on the screen.
    bytes: (name) => bytes(name).slice(0),
    model: async (name) => (await import("@tz/model")).openModel(bytes(name)),
    async ready(ms) {
      if (!models.length && !document.querySelector("x0-model")) return;
      const m = await import("@tz/model");
      await m.defineModel(bytes, ms);
    },
  };
}
