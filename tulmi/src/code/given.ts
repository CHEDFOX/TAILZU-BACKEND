/**
 * FILES ANOTHER BOT MADE, PUT INTO A PROJECT FOR XODE: a 3D model, a picture, a sound (docs/errands.md section 8, docs/artifacts.md section 12).
 *
 * Xode reads and writes text, so a model of a lamp could only ever be told to it in words, and it would draw a stand-in. The file is committed to
 * the job's own work branch BEFORE the job begins, where this kind of project keeps such things, and the task says where it is, what it shows and
 * at which address the app serves it. When the job is done the branch is read once more: a file nothing names was not used, whatever the report says.
 *
 *   placesFor(paths, files)            where each goes, from the project's own folders
 *   giveFiles(ws, files)               committed, in one commit, to a branch the bot made
 *   givenWords(placed)                 what the task says of them
 *   unusedGiven(placed, changed, read) the files no changed file names
 */
import { GIVEN_FILE_MAX_BYTES } from "./github.js";
import { isNeedsApproval } from "./policy.js";
import type { Workspace } from "./projects.js";

export interface GivenFile { name: string; mime: string; bytes: Buffer; about: string; /** It may be left unused. */ spare?: true }
export interface PlacedFile { path: string; /** The address the running app has it at; absent where that is the project's own affair. */ url?: string; name: string; mime: string; size: number; about: string; spare?: true }

const FOLDER = (mime: string): string => (mime.startsWith("model/") ? "models" : mime.startsWith("image/") ? "images" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : "files");
const dirOf = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const join = (...parts: string[]): string => parts.filter(Boolean).join("/");
const SKIP = /(?:^|\/)(?:node_modules|vendor|dist|build|\.next|out|Pods|example|examples|test|tests|docs)(?:\/|$)/;

/** The folder a project serves or bundles such files from, and the address of that folder when it has one. */
export function homeOf(paths: readonly string[]): { dir: string; url?: string } {
  const mine = paths.filter((p) => !SKIP.test(p));
  const near = (ps: string[]): string | undefined => ps.sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
  const has = (re: RegExp): string | undefined => near(mine.filter((p) => re.test(p)));
  const flutter = has(/(?:^|\/)pubspec\.yaml$/);
  if (flutter) return { dir: join(dirOf(flutter), "assets") };
  const android = has(/(?:^|\/)src\/main\/AndroidManifest\.xml$/), phone = has(/(?:^|\/)(?:app\.json|app\.config\.[jt]s|metro\.config\.js)$/);
  if (phone) return { dir: join(dirOf(phone), "assets") };
  // A folder that is served as it is: Next, Vite, Create React App, Astro, Nuxt ("public"); SvelteKit, Hugo, Gatsby ("static").
  const served = has(/(?:^|\/)(?:public|static)\/[^/]+$/) ?? has(/(?:^|\/)(?:public|static)\//);
  if (served) { const dir = /^(.*?(?:^|\/)?(?:public|static))\//.exec(served)![1]!; return { dir, url: "" }; }
  const pkg = has(/(?:^|\/)(?:next|vite|astro|nuxt)\.config\.[cm]?[jt]s$/);
  if (pkg) return { dir: join(dirOf(pkg), "public"), url: "" };
  const page = has(/(?:^|\/)index\.html$/);
  if (page) return { dir: join(dirOf(page), "assets"), url: "assets" };
  if (android) return { dir: join(dirOf(android), "assets") };
  return { dir: "assets" };
}

export function placesFor(paths: readonly string[], files: readonly GivenFile[]): PlacedFile[] {
  const home = homeOf(paths), taken = new Set(paths);
  return files.map((f) => {
    const dot = f.name.lastIndexOf("."), stem = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? f.name.slice(dot) : "";
    let name = f.name;
    for (let n = 2; taken.has(join(home.dir, FOLDER(f.mime), name)); n++) name = `${stem}-${n}${ext}`;
    const path = join(home.dir, FOLDER(f.mime), name);
    taken.add(path);
    return {
      path, name, mime: f.mime, size: f.bytes.length, about: f.about, ...(f.spare ? { spare: true as const } : {}),
      ...(home.url !== undefined ? { url: home.url ? join(home.url, FOLDER(f.mime), name) : `/${join(FOLDER(f.mime), name)}` } : {}),
    };
  });
}

/** What one commit can carry of one file: a heavier one is said so before a job is made. */
export const tooHeavy = (files: readonly GivenFile[]): GivenFile[] => files.filter((f) => f.bytes.length > GIVEN_FILE_MAX_BYTES);

export async function giveFiles(ws: Pick<Workspace, "tree" | "commit">, files: readonly GivenFile[]): Promise<PlacedFile[]> {
  if (!files.length) return [];
  const { entries } = await ws.tree();
  const placed = placesFor(entries.map((e) => e.path), files);
  const done = await ws.commit(
    placed.map((p, i) => ({ path: p.path, content: files[i]!.bytes.toString("base64"), encoding: "base64" as const, large: true })),
    `Add ${placed.length === 1 ? placed[0]!.name : `${placed.length} files`} made for this`,
  );
  if (isNeedsApproval(done)) throw Object.assign(new Error("Putting the files into the project needs your yes. Open the project in Xode and ask again there."), { status: 409 });
  return placed;
}

const KIND = (mime: string): string => (mime === "model/gltf-binary" ? "a 3D model, binary glTF" : mime.startsWith("image/") ? "a picture" : mime.startsWith("audio/") ? "a sound" : mime.startsWith("video/") ? "a video" : mime);
const weight = (n: number): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function givenWords(placed: readonly PlacedFile[]): string {
  if (!placed.length) return "";
  const model = placed.find((p) => p.mime.startsWith("model/")), poster = placed.find((p) => p.spare && p.mime.startsWith("image/"));
  return [
    "These files were made for this and are already committed on this branch. Use these very files: never a stand-in, a placeholder shape, a download or a file of the same name you write yourself.",
    ...placed.map((p) => `- ${p.path} (${KIND(p.mime)}, ${weight(p.size)}${p.url ? `, at ${p.url} in the running app` : ""})${p.spare ? " [optional]" : ""}: ${p.about.replace(/\s+/g, " ").slice(0, 300)}`),
    ...(model ? [
      `Show the 3D model with the 3D library the project already has (three, react-three-fiber, model-viewer, model_viewer_plus, expo-gl); with none, add the lightest one that fits its framework. Load it only on the screen that shows it, light it, fit the whole of it in view whatever its size in the file, let a drag turn it without trapping the page's scroll, and handle it failing to load${poster ? `: ${poster.name} is its picture, to show until it is there and where 3D is not` : ""}.`,
    ] : []),
  ].join("\n");
}

/** Text files a change may have named it in. */
const TEXT = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|css|scss|less|dart|kt|java|swift|m|py|rb|php|json|ya?ml|toml|md|mdx|xml|plist|gradle|ejs|hbs|erb|twig|liquid|templ|go|rs|cs|razor)$/i;

export async function unusedGiven(placed: readonly PlacedFile[], changed: readonly string[], read: (path: string) => Promise<string | null>): Promise<PlacedFile[]> {
  const must = placed.filter((p) => !p.spare);
  const left = new Set(must);
  for (const path of changed.filter((p) => TEXT.test(p) && !placed.some((x) => x.path === p)).slice(0, 80)) {
    if (!left.size) break;
    const text = await read(path).catch(() => null);
    // "lamp" alone is too little to go by: its whole name, or its folder and its name where the ending is put on by the app, is not.
    if (text) for (const p of left) if (text.includes(p.name) || text.includes(p.path.split("/").slice(-2).join("/").replace(/\.[^.]+$/, ""))) left.delete(p);
  }
  return [...left];
}
