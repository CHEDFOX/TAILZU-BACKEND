/**
 * THE FILES A PAGE WAS GIVEN: a 3D model, a picture, a sound that another bot made for it (docs/artifacts.md section 12).
 *
 * A page is text and runs with no network, so a file it shows travels with it: the page names it `asset:<name>` and the viewer is sent the bytes
 * beside the text (protocol.ts PageAsset). Here is where they wait: the bytes in the bucket, under the owner and the page, and one list of them in
 * the page's saved data, in a scope no route serves (as shots.ts keeps its pictures). They are COPIES: the film or the model they came from may be
 * deleted and the page still stands.
 *
 *   new PageFiles(data, blobs)     `blobs` null: no bucket, and a page is then given no files (`can()` says so before anything is made)
 *     keep(page, files)            put beside a page; all of them or none
 *     of(page)                     what it has, without the bytes
 *     links(page)                  each with a signed link, for a page an app or a browser opens: the apps take a page of 2 MB at most, and a
 *                                  model weighs more, so the page is drawn round them and fetches them itself (livehost.ts)
 *     one(page, file)              what such a link opens, while the page still has it
 *     open(page)                   their bytes, for a picture taken of the page here (shothost.ts), where they travel inside the page: so only as
 *                                  many as `SHOT_BYTES` holds. One too heavy, or whose bytes are gone, is left out: the page shows its picture or
 *                                  its words there
 *     drop(page)                   they go with the page
 *
 *   checkFiles(files)              names, kinds and sizes, before a model is asked to write anything round them
 *   filesBlock(files)              what the one who writes the page is told of them
 *   unusedIn(content, files)       those the page never shows
 */
import { createHash } from "node:crypto";
import type { BlobStore } from "../media/blob.js";
import { pageFileUrl } from "../media/link.js";
import { ASSET_MIMES, ASSET_NAME, LIMITS, MODEL_MIME, type PageAsset, type PageLink } from "./protocol.js";
import { ArtifactError } from "./types.js";

export interface PageFile {
  name: string;
  mime: string;
  bytes: Buffer;
  /** What it shows, in a few words: for who writes the page, and for a person who cannot see it. */
  about: string;
  /** Nice to have (a picture to stand in until the model is there): the page may leave it out. */
  spare?: true;
}
export interface KeptFile { name: string; mime: string; size: number; key: string; about: string }

/** The part of the artifact store this needs (store.ts ArtifactStore). */
export interface FileData {
  dataGet(id: string, scope: string, key: string): Promise<{ value: unknown } | null>;
  dataPut(id: string, scope: string, key: string, value: unknown): Promise<"ok" | "too_many">;
}
interface Page { id: string; userId: string }

const KEY = "_tz/files";
/** What a page opened here for a picture of it may carry inside it. */
const SHOT_BYTES = 12 * 1024 * 1024;
const fileOf = (key: string): string => key.slice(key.lastIndexOf("/") + 1);

/** A scope of its own beside the shots' (shots.ts shotScope): nobody's user id, so no route that serves a page's saved data reaches it. */
function fileScope(userId: string): string {
  const h = createHash("sha256").update(`tailzu-files-v1:${userId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function checkFiles(files: readonly PageFile[]): void {
  if (files.length > LIMITS.assets) throw new ArtifactError("bad_request", `A page can have ${LIMITS.assets} files at most.`);
  const names = new Set<string>();
  for (const f of files) {
    if (!ASSET_NAME.test(f.name) || names.has(f.name)) throw new ArtifactError("bad_request", "A file's name is letters, digits, dots, dashes and underscores, each used once.");
    names.add(f.name);
    if (!(ASSET_MIMES as readonly string[]).includes(f.mime) || !f.bytes.length) throw new ArtifactError("bad_request", `A page can't hold ${f.name}.`);
  }
  const all = files.reduce((n, f) => n + f.bytes.length, 0);
  if (all > LIMITS.assetBytes) throw new ArtifactError("too_large", `Its files weigh ${Math.ceil(all / 1048576)} MB together, and a page can carry ${LIMITS.assetBytes / 1048576}.`);
}

export class PageFiles {
  constructor(private readonly data: FileData, private readonly blobs: BlobStore | null) {}

  can(): boolean { return !!this.blobs; }

  async keep(page: Page, files: readonly PageFile[]): Promise<KeptFile[]> {
    if (!files.length) return [];
    if (!this.blobs) throw new ArtifactError("not_configured", "There is nowhere to keep a page's files on this server yet.");
    checkFiles(files);
    const had = (await this.of(page)).filter((k) => !files.some((f) => f.name === k.name));
    const kept = files.map((f): KeptFile => ({
      name: f.name, mime: f.mime, size: f.bytes.length, about: f.about.slice(0, 200),
      key: `u/${page.userId}/pages/${page.id}/${createHash("sha256").update(f.bytes).digest("hex").slice(0, 16)}-${f.name}`,
    }));
    await Promise.all(files.map((f, i) => this.blobs!.put(kept[i]!.key, f.bytes, f.mime)));
    const put = await this.data.dataPut(page.id, fileScope(page.userId), KEY, [...had, ...kept]);
    if (put !== "ok") { await this.forget(kept); throw new ArtifactError("too_many", "There is no room for files in that page."); }
    return [...had, ...kept];
  }

  async of(page: Page): Promise<KeptFile[]> {
    const v = (await this.data.dataGet(page.id, fileScope(page.userId), KEY))?.value;
    // Only what is under this page's own place: a row is data too.
    return Array.isArray(v) ? v.filter((k): k is KeptFile => !!k && typeof k.name === "string" && typeof k.key === "string" && typeof k.mime === "string" && k.key.startsWith(`u/${page.userId}/pages/${page.id}/`)) : [];
  }

  /** Their bytes too, for whoever builds the page somewhere else (code/given.ts). */
  async read(page: Page): Promise<PageFile[]> {
    return this.bytesOf(this.blobs ? await this.of(page) : []);
  }
  private async bytesOf(all: readonly KeptFile[]): Promise<PageFile[]> {
    const got = await Promise.all(all.map(async (k) => ({ k, bytes: await this.blobs!.get(k.key).catch(() => null) })));
    return got.flatMap(({ k, bytes }) => (bytes?.length ? [{ name: k.name, mime: k.mime, bytes, about: k.about ?? "" }] : []));
  }

  async links(page: Page): Promise<PageLink[]> {
    return this.blobs ? (await this.of(page)).map((k) => ({ name: k.name, mime: k.mime, url: pageFileUrl(`${page.id}/${fileOf(k.key)}`) })) : [];
  }

  async one(page: Page, file: string): Promise<{ bytes: Buffer; mime: string } | null> {
    const k = this.blobs ? (await this.of(page)).find((x) => fileOf(x.key) === file) : undefined;
    const bytes = k ? await this.blobs!.get(k.key) : null;
    return bytes?.length ? { bytes, mime: k!.mime } : null;
  }

  async open(page: Page): Promise<PageAsset[]> {
    let left = SHOT_BYTES;
    const light = this.blobs ? (await this.of(page)).filter((k) => k.size <= left && (left -= k.size, true)) : [];
    return (await this.bytesOf(light)).map((f) => ({ name: f.name, mime: f.mime, data: f.bytes.toString("base64") }));
  }

  async drop(page: Page): Promise<void> { await this.forget(await this.of(page).catch(() => [])); }
  private async forget(kept: readonly KeptFile[]): Promise<void> { await Promise.all(kept.map((k) => this.blobs?.delete(k.key).catch(() => undefined))); }
}

const quoted = (s: string): string => s.replace(/[<>"\n\r]+/g, " ").trim().slice(0, 200);

/** Each file with the one way to show it: written once, so a page never has to work out how a 3D model is put on a screen. */
export function filesBlock(files: readonly Pick<PageFile, "name" | "mime" | "about" | "spare">[]): string {
  if (!files.length) return "";
  const line = (f: (typeof files)[number]): string => {
    const about = quoted(f.about) || "no words came with it";
    if (f.mime === MODEL_MIME) {
      const poster = files.find((x) => x.spare && x.mime.startsWith("image/"));
      return `- asset:${f.name} (a real 3D model: ${about}). Show it with <x0-model src="asset:${f.name}" alt="what it is"${poster ? ` poster="asset:${poster.name}"` : ""} spin></x0-model>, sized with CSS width and height. That one tag lights it, fits it and lets a drag turn it, on no background: write no 3D code and no controls for it.`;
    }
    const how = f.mime.startsWith("image/") ? `<img src="asset:${f.name}"> or url(asset:${f.name})` : f.mime.startsWith("video/") ? `<video src="asset:${f.name}" controls playsinline>` : `<audio src="asset:${f.name}" controls>`;
    return `- asset:${f.name} (${f.mime.split("/")[0]}: ${about}). ${how}${f.spare ? " Optional." : ""}`;
  };
  return ["<files>", "Made for this page already. Show each one where it matters most, named exactly so; never a stand-in, a drawing of it or another address.", ...files.map(line), "</files>"].join("\n");
}

export const unusedIn = (content: string, files: readonly Pick<PageFile, "name" | "spare">[]): string[] =>
  files.filter((f) => !f.spare && !content.includes(f.name)).map((f) => f.name);

/** Files a page names that it was not given: a model that made one up. */
export const unknownIn = (content: string, files: readonly Pick<PageFile, "name">[]): string[] =>
  [...new Set([...content.matchAll(/\basset:([A-Za-z0-9][A-Za-z0-9._-]{0,79})/g)].map((m) => m[1]!.replace(/[.-]+$/, "")))].filter((n) => !files.some((f) => f.name === n));
