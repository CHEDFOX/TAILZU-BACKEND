/**
 * THE FILES THAT GO WITH A PAGE (protocol.ts PageAsset). A page names one as `asset:<name>`; nothing is fetched, because there is no network.
 *
 *   readAssets(value)        what the app sent, checked: names, kinds and sizes we take, and nothing else
 *   withAssets(html, files)  every picture, sound and film put where it is named, as a data: address. Done after the element ids are in
 *                            (lib/markup.ts), so the place an element has in the page's own source does not move
 *   modelsIn(files)          the 3D models, which are not addresses but bytes: <x0-model> opens them (web/model.ts)
 */
import { ASSET_MIMES, ASSET_NAME, LIMITS, MODEL_MIME, type PageAsset } from "../../tulmi/src/artifacts/protocol.js";

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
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
    return f ? `data:${f.mime};base64,${f.data}${name.slice(f.name.length)}` : whole;
  });
}

export const modelsIn = (files: readonly PageAsset[]): PageAsset[] => files.filter((f) => f.mime === MODEL_MIME);

/** "asset:lamp.glb", or the bare name, as the name. */
export const assetNameOf = (src: string): string => src.trim().replace(/^asset:/, "");
