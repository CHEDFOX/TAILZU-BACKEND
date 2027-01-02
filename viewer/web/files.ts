/**
 * THE FILES A PAGE WAS GIVEN AS BYTES, in its own frame: its 3D models, and whatever else is heavy (lib/assets.ts handedIn). The 3D half (web/model.ts,
 * with three) is fetched only when a page has a model.
 *
 *   createFiles(names)     the page's models by name
 *     .take(files)         the bytes, handed over by the shell before anything of the page runs (render/html.ts). Not written into the page's own
 *                          markup: a model of 30 MB there was 40 MB of text for the browser to read first, and the page opened seconds late
 *     .bytes(name)         one model's bytes, for a page that opens it itself
 *     .model(name)         one model opened: { scene, animations }, to put in a three scene of the page's own
 *     .ready(ms)           <x0-model> is known to the page, and each one on it has been drawn or has said it cannot be (or `ms` is up)
 *   fillPlaces(doc, code, files)  the heavy pictures, sounds and films put where the page names them: in its markup, its styles and its scripts
 */
import { assetNameOf, isModel, placed } from "../lib/assets.js";

export interface Handed { name: string; mime: string; bytes: ArrayBuffer }
export interface PageFiles {
  take(files: readonly Handed[]): void;
  bytes(name: string): ArrayBuffer;
  model(name: string): Promise<{ scene: unknown; animations: unknown[] }>;
  ready(ms: number): Promise<void>;
}

/** A file's bytes out of the base64 it came to the viewer in. */
export function decode(base64: string): ArrayBuffer {
  const s = atob(base64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

export function createFiles(names: readonly string[]): PageFiles {
  const by = new Map<string, ArrayBuffer>();
  const bytes = (src: string): ArrayBuffer => {
    const name = assetNameOf(String(src)), got = by.get(name);
    if (!got) throw new Error(`This page has no file called "${name}".${names.length ? ` It has ${names.join(", ")}.` : ""}`);
    return got;
  };
  return {
    take: (given) => { for (const m of given) if (names.includes(m.name) && m.bytes instanceof ArrayBuffer) by.set(m.name, m.bytes); },
    // A copy each: a page that changes its bytes does not change the model on the screen.
    bytes: (name) => bytes(name).slice(0),
    model: async (name) => (await import("@tz/model")).openModel(bytes(name)),
    async ready(ms) {
      if (!names.length && !document.querySelector("x0-model")) return;
      const m = await import("@tz/model");
      await m.defineModel(bytes, ms);
    },
  };
}

const NAMED_IN = ["src", "srcset", "poster", "href", "style"] as const;

export function fillPlaces(doc: Document, code: ReadonlyArray<{ code: string }>, files: readonly Handed[]): void {
  const urls = new Map(files.filter((f) => !isModel(f)).map((f) => [f.name, URL.createObjectURL(new Blob([f.bytes], { type: f.mime }))]));
  if (!urls.size) return;
  const again = new Set<HTMLMediaElement>();
  for (const el of doc.querySelectorAll(NAMED_IN.map((a) => `[${a}*="data:x0/held,"]`).join())) {
    for (const a of NAMED_IN) {
      const was = el.getAttribute(a);
      if (was) el.setAttribute(a, placed(was, urls));
    }
    // A player that was told its film by a <source> does not look at it a second time by itself.
    if (el.localName === "source" && el.parentElement instanceof HTMLMediaElement) again.add(el.parentElement);
  }
  for (const el of doc.querySelectorAll("style")) { const now = placed(el.textContent ?? "", urls); if (now !== el.textContent) el.textContent = now; }
  for (const s of code) s.code = placed(s.code, urls);
  for (const m of again) m.load();
}
