/**
 * WHERE A FILE OF JAVASCRIPT RUNS (docs/code-safety.md): on a server under Node, or nobody can say.
 *
 * A key that is taken out of the code becomes a read of `process.env`. There is no such thing in a page, in an extension or in a Worker: the program would stop there, or a
 * build would write the key into what every visitor gets. So code writes that line only where it is proven to be read by Node, and gives the key to the person otherwise.
 *
 * PROVEN takes all of it: a package.json above the file; a way from something that serves under Node (it listens with a server's own package, it is a route of Next, or a
 * script of package.json gives it to node) through imports to the file; and nothing on any way to it that is a page, a component, or a Worker's, Deno's or an extension's.
 *
 *   const at = whereRuns(tree); at.take(path, text) for every file it asks for (wants); at.onNode(path)
 *
 * Pure.
 */
import { baseName, dirName, isTestPath, languageOf } from "../project/lang.js";
import { buildResolver, extractImports, resolveImport, type RawImport } from "../project/graph.js";
import { extractCore } from "../project/scan.js";
import type { CoreEntry } from "../project/types.js";
import { isPage } from "./keys.js";
import { viewsOf } from "./place.js";

const SCRIPT = /\.[cm]?[jt]sx?$/;
/** What is made into a page, or is one: what it names, or imports, goes to a visitor. */
const PAGES = /\.(?:html?|ejs|hbs|handlebars|mustache|njk|pug|liquid|twig|erb|php|vue|svelte|astro|mdx)$/i;
/** Files that say another program than Node runs what lies beside and below them. */
const FOREIGN = ["wrangler.toml", "wrangler.json", "wrangler.jsonc", "deno.json", "deno.jsonc"];
const FOREIGN_DIR = /(?:^|\/)(?:supabase\/functions|netlify\/edge-functions)\//;
const SERVES_WITH = /\b(?:from|require\s?\(|import)\s?\(?["'](?:(?:node:)?https?2?|express|fastify|koa|restify|polka|@hapi\/hapi|@nestjs\/core|@hono\/node-server|@apollo\/server(?:\/[\w-]+)?|apollo-server(?:-[\w]+)?|socket\.io|ws)["']/;
const LISTENS = /\.listen\s?\(|\bcreateServer\s?\(|\bserve\s?\(|\bstartStandaloneServer\s?\(/;
const NEXT_ROUTE = /(?:^|\/)app\/(?:[^\n]{1,400}\/)?route\.[jt]s$|(?:^|\/)pages\/api\/[^\n]{1,400}\.[jt]s$/;
/** So many files may lie between a file and what serves it before nobody goes on looking. */
const WAYS = 2_000;

interface Node { raw: RawImport[]; page: boolean; listens: boolean }

export interface Where {
  /** Whether a file has something to say here. */
  wants(path: string): boolean;
  take(path: string, text: string): void;
  onNode(path: string): boolean;
}

const jsonOf = (text: string): Record<string, unknown> => { try { const j: unknown = JSON.parse(text); return j && typeof j === "object" ? j as Record<string, unknown> : {}; } catch { return {}; } };
/** The folder of a file and every one above it, the nearest first; the last is the root. */
const above = (path: string): string[] => { const out: string[] = []; for (let d = dirName(path); ; d = dirName(d)) { out.push(d); if (!d) return out; } };
const inDir = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name);
/** `config` for src/config.ts, and `lib` for src/lib/index.ts: how an import that was not understood may end. */
const stemOf = (path: string): string => { const b = baseName(path).replace(SCRIPT, ""); return b === "index" ? baseName(dirName(path)) || b : b; };

export function whereRuns(paths: readonly string[]): Where {
  const all = new Set(paths);
  const nodes = new Map<string, Node>();
  const core: Record<string, CoreEntry> = {};
  const packages = new Map<string, Record<string, unknown>>();
  const extensions = new Set<string>();
  /** Scripts that a page names, as they are written there. */
  const named: Array<{ from: string; src: string }> = [];
  let into: Map<string, Set<string>> | undefined;

  const isCore = (path: string): "npm" | "tsconfig" | null => (baseName(path) === "package.json" ? "npm" : /^(?:tsconfig|jsconfig)[\w.-]{0,40}\.json$/.test(baseName(path)) ? "tsconfig" : null);

  const take = (path: string, text: string): void => {
    into = undefined;
    const kind = isCore(path);
    if (kind) {
      core[path] = { sha: "", kind, data: extractCore(path, kind, text) };
      if (kind === "npm") packages.set(dirName(path), jsonOf(text));
      return;
    }
    if (baseName(path) === "manifest.json") { if (/"manifest_version"/.test(text)) extensions.add(dirName(path)); return; }
    if (PAGES.test(path)) {
      nodes.set(path, { raw: [...text.matchAll(/\b(?:from|import)\s{0,9}\(?["']([^"'\n]{1,300})["']/g)].map((m) => ({ spec: m[1]! })), page: true, listens: false });
      for (const m of text.matchAll(/["'=]([^"'\s<>=]{1,300}?\.[cm]?[jt]sx?)(?:\?[^"'\s>]{0,100})?["'\s>]/g)) named.push({ from: path, src: m[1]! });
      return;
    }
    if (!SCRIPT.test(path)) return;
    const code = viewsOf(path, text).code.join("\n");
    nodes.set(path, { raw: extractImports(path, languageOf(path), text), page: isPage(path, text), listens: LISTENS.test(code) && SERVES_WITH.test(text) });
  };

  /** Who imports a file, by its path; and under "~name" who imports something of that name that nobody could follow. */
  const importers = (): Map<string, Set<string>> => {
    if (into) return into;
    const out = new Map<string, Set<string>>();
    const add = (to: string, from: string): void => { const had = out.get(to) ?? new Set<string>(); had.add(from); out.set(to, had); };
    const resolver = buildResolver(all, core);
    for (const [from, n] of nodes) {
      const lang = SCRIPT.test(from) ? languageOf(from) : "TypeScript";
      for (const i of n.raw) {
        const to = resolveImport(resolver, i, from, lang);
        for (const t of to) add(t, from);
        if (!to.length) add(`~${stemOf(i.spec)}`, from);
      }
    }
    for (const { from, src } of named) {
      const clean = src.replace(/^\.\//, "");
      const own = src.startsWith("/") ? src.slice(1) : inDir(dirName(from), clean).split("/").reduce<string[]>((p, s) => { if (s === "..") p.pop(); else if (s !== ".") p.push(s); return p; }, []).join("/");
      for (const p of nodes.keys()) if (p === own || (src.startsWith("/") && p.endsWith(src))) add(p, from);
    }
    return (into = out);
  };

  const foreign = (path: string): boolean => FOREIGN_DIR.test(path) || above(path).some((d) => extensions.has(d) || FOREIGN.some((n) => all.has(inDir(d, n))));

  const serves = (path: string): boolean => {
    if (nodes.get(path)?.listens) return true;
    const dir = above(path).find((d) => packages.has(d));
    if (dir === undefined) return false;
    const j = packages.get(dir)!;
    const deps = { ...(j.dependencies as object | undefined), ...(j.devDependencies as object | undefined) } as Record<string, unknown>;
    if (NEXT_ROUTE.test(path) && deps.next !== undefined) return true;
    const own = dir ? path.slice(dir.length + 1) : path;
    return Object.values((j.scripts ?? {}) as Record<string, unknown>).some((s) => typeof s === "string" && s.split(/&&|\|\||[;|]/).some((c) => /(?:^|\s)(?:node|tsx|ts-node|ts-node-dev|nodemon)\s/.test(c) && c.split(/\s+/).some((w) => w.replace(/^\.\//, "").replace(/^["']|["']$/g, "") === own)));
  };

  const onNode = (path: string): boolean => {
    if (!above(path).some((d) => packages.has(d))) return false;
    const by = importers();
    const seen = new Set([path]);
    const queue = [path];
    let served = false;
    while (queue.length) {
      const at = queue.pop()!;
      if (seen.size > WAYS || nodes.get(at)?.page || foreign(at)) return false;
      served ||= serves(at);
      for (const from of by.get(at) ?? []) if (!seen.has(from) && !isTestPath(from)) { seen.add(from); queue.push(from); }
      // An import that could not be followed proves nothing, and may still be the one of a page.
      for (const from of by.get(`~${stemOf(at)}`) ?? []) if (!isTestPath(from) && (nodes.get(from)?.page || foreign(from))) return false;
    }
    return served;
  };

  return { wants: (path) => PAGES.test(path) || SCRIPT.test(path) || baseName(path) === "manifest.json" || isCore(path) !== null, take, onNode };
}
