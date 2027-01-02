/**
 * THE FILES THAT GO WITH A PAGE (protocol.ts PageAsset). A page names one as `asset:<name>`; nothing is fetched, because there is no network.
 *
 *   readAssets(value)        what the app sent, checked: names, kinds and sizes we take, and nothing else
 *   withAssets(html, files)  every picture, sound and film put where it is named, as a data: address. Done after the element ids are in
 *                            (lib/markup.ts), so the place an element has in the page's own source does not move. A heavy one is not written in:
 *                            a film of 30 MB is 40 MB of text for the browser to read before anything shows. Its place is held
 *   placed(text, urls)       those places filled, in the page's own frame, once their bytes are there (web/files.ts)
 *   handedIn(files)          what goes to the frame as bytes: the heavy ones, and the 3D models, which <x0-model> opens (web/model.ts)
 */
import { ASSET_MIMES, ASSET_NAME, LIMITS, MODEL_MIME, type PageAsset } from "../../tulmi/src/artifacts/protocol.js";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** A file over this is handed over as bytes; under it, being there at once is worth more. */
const HEAVY_BYTES = 1024 * 1024;
/** An address that is allowed and shows nothing, ended by what no name has in it. */
const HELD = "data:x0/held,";
const HELD_RE = /data:x0\/held,([A-Za-z0-9._-]+)~/g;

const bytesOf = (base64: string): number => Math.floor((base64.length * 3) / 4);

export function readAssets(v: unknown): PageAsset[] {
  if (!Array.isArray(v)) return [];
  const out: PageAsset[] = [];
  let bytes = 0;
  for (const a of v.slice(0, LIMITS.assets) as Array<Partial<PageAsset> | null>) {
    if (!a || typeof a.name !== "string" || !ASSET_NAME.test(a.name) || typeof a.data !== "string" || !(ASSET_MIMES as readonly string[]).includes(a.mime ?? "")) continue;
    if (out.some((x) => x.name === a.name) || !BASE64.test(a.data)) continue;
    bytes += bytesOf(a.data);
    if (bytes > LIMITS.assetBytes) break;
    out.push({ name: a.name, mime: a.mime!, data: a.data });
  }
  return out;
}

export function withAssets(html: string, files: readonly PageAsset[]): string {
  if (!files.length || !html.includes("asset:")) return html;
  const by = new Map(files.filter((f) => f.mime !== MODEL_MIME).map((f) => [f.name, f]));
  return html.replace(/\basset:([A-Za-z0-9][A-Za-z0-9._-]{0,79})/g, (whole, name: string) => {
    // "asset:lamp.png." at the end of a sentence in a script's string names lamp.png.
    const f = by.get(name) ?? by.get(name.replace(/[.-]+$/, ""));
    return f ? `${isHeavy(f) ? `${HELD}${f.name}~` : `data:${f.mime};base64,${f.data}`}${name.slice(f.name.length)}` : whole;
  });
}

export const placed = (text: string, urls: ReadonlyMap<string, string>): string => (text.includes(HELD) ? text.replace(HELD_RE, (whole, name: string) => urls.get(name) ?? whole) : text);

const isHeavy = (f: PageAsset): boolean => bytesOf(f.data) > HEAVY_BYTES;
export const isModel = (f: Pick<PageAsset, "mime">): boolean => f.mime === MODEL_MIME;
export const handedIn = (files: readonly PageAsset[]): PageAsset[] => files.filter((f) => isModel(f) || isHeavy(f));

/** "asset:lamp.glb", or the bare name, as the name. */
export const assetNameOf = (src: string): string => src.trim().replace(/^asset:/, "");
