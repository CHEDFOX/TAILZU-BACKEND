/**
 * WHAT RUNS ON A PERSON'S SERVER, HANDED OUT BY THIS ONE (GET /x0-server.js, docs/servers.md).
 *
 *   serverTool() -> { js, sha256 }
 *
 * The files are shared/servers/*.cjs, the same this server runs over SSH. They go out as one file, put together here: each in a function
 * of its own and a `require` that knows them. Nothing to publish and nothing to build: a deploy is a new version. server.sh carries the
 * checksum, so what is run is what this server sent.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { sharedServers } from "../../servers/ops.js";

const FIRST = "main.cjs";

let made: { js: string; sha256: string } | null = null;

export function serverTool(): { js: string; sha256: string } {
  if (made) return made;
  const files = new Map<string, string>();
  const take = (name: string): void => {
    if (files.has(name)) return;
    const code = readFileSync(sharedServers(name), "utf8");
    files.set(name, code);
    for (const m of code.matchAll(/require\("\.\/([\w-]+\.cjs)"\)/g)) take(m[1]!);
  };
  take(FIRST);
  const js = [
    "#!/usr/bin/env node", "// X0 Bot on this server: https://x0bot.com", "\"use strict\";",
    "const files = {", ...[...files].map(([name, code]) => `${JSON.stringify(name)}: function (module, exports, require) {\n${code}\n},`), "};",
    "const had = {};",
    "const from = (id) => {",
    "  const name = id.replace(/^\\.\\//, \"\");",
    "  if (!Object.hasOwn(files, name)) return require(id);",
    "  if (!had[name]) { had[name] = { exports: {} }; files[name](had[name], had[name].exports, from); }",
    "  return had[name].exports;",
    "};",
    // Ends once what was said has gone out, whatever is still open.
    `from("./${FIRST}").main().then((code) => process.stdout.write("", () => process.exit(code)));`, "",
  ].join("\n");
  made = { js, sha256: createHash("sha256").update(js).digest("hex") };
  return made;
}
