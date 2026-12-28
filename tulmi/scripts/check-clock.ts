/**
 * THE PERSON'S CLOCK IS THE ONLY CLOCK (docs/clock.md): fails on code that brings one of its own, so no feature has to be looked at for it.
 *
 *   npm run check:clock        CI runs it on every push
 *
 * src/clock keeps everybody's clock and is the only place with a default. Anywhere else a line may not:
 *   default   fall back to India's or Greenwich's offset               use myTz(), or tzOr(v) for one that came with something
 *   limits    work out what an offset may be                           offsetOf(v)
 *   memory    keep people's offsets in a map of its own                theirTz(userId)
 *   server    read the server's own clock (getHours, toLocaleString)   the UTC getters on a time moved by the person's offset
 *   today     take Greenwich's day for today                           myDay(), or calendar/words.ts dayOf(ms, tz)
 *
 * A line that means it (a cap that must turn over at one moment for everybody) says why, on itself or on the line above:
 * `// clock: <why>`.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const OURS = "clock/";
/** Pages sent whole: their scripts run in the person's own browser, which has their clock. */
const PAGES = new Set(["ads/meta.ts", "control/console.ts", "routes/billing/pay.ts", "routes/site/policies/deleteAccount.ts"]);
const TZ = String.raw`\b\w*(?:tz|Tz|TZ|[oO]ffsetMin)\w*`;

const RULES: ReadonlyArray<{ is: string; say: string; at: (line: string) => boolean }> = [
  { is: "default", say: "use myTz() or tzOr(v)", at: any(
    new RegExp(`${TZ}\\)*\\s*(?:\\?\\?|\\|\\||=)\\s*(?:330|0)\\b(?!\\.)`),
    /(?:\?\?|\|\|)\s*330\b/, new RegExp(`(?:Number\\.isFinite|isFinite)\\([^;]*${TZ}[^;]*:\\s*(?:330|0)\\b`), /\?\s*[a-zA-Z_][\w.]*!?\s*:\s*330\b/, /["'`]Asia\/(?:Kolkata|Calcutta)["'`]/) },
  { is: "limits", say: "use offsetOf(v)", at: (l) => new RegExp(TZ).test(l) && /[-(<>=,\s](?:720|840)\b|\b14 \* 60\b/.test(l) },
  { is: "memory", say: "use theirTz(userId)", at: any(/\b(?:tz|tzs|clocks|offsets|timezones)\w*\s*(?::[^=]*)?=\s*new Map/i) },
  { is: "server", say: "read the person's time, with the UTC getters", at: (l) =>
    /\.(?:get|set)(?:Hours|Minutes|Day|Date|Month|FullYear)\(|getTimezoneOffset\(|resolvedOptions\(\)\.timeZone/.test(l)
    || (/new Date\([^)]*\)\.toLocale(?:Date|Time)?String\(|\.toLocale(?:Date|Time)String\(/.test(l) && !/timeZone/.test(l)) },
  { is: "today", say: "use myDay()", at: any(/new Date\((?:|now|now\(\)|at|Date\.now\(\)|(?:this|o|d|deps)\.now\(\))\)\.toISOString\(\)\.slice\(0, ?(?:7|10|13)\)/) },
];

function any(...res: RegExp[]): (line: string) => boolean { return (l) => res.some((r) => r.test(l)); }

/** The file with its comments blanked, line for line: what is said about a clock is not one. */
function codeOf(text: string): string[] {
  let inside = false;
  return text.split("\n").map((line) => {
    let l = line;
    if (inside) { const end = l.indexOf("*/"); if (end < 0) return ""; l = l.slice(end + 2); inside = false; }
    l = l.replace(/\/\*.*?\*\//g, " ");
    const open = /^\s*\/\*/.exec(l);
    if (open) { inside = true; return ""; }
    return l.replace(/(^|\s)\/\/.*$/, "$1");
  });
}

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  return e.isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
});

const found: string[] = [];
for (const file of files(SRC)) {
  const name = relative(SRC, file);
  if (name.startsWith(OURS) || PAGES.has(name)) continue;
  const text = readFileSync(file, "utf8"), lines = text.split("\n");
  codeOf(text).forEach((code, i) => {
    if (!code.trim() || /clock: \S/.test(lines[i]!) || /^\s*(?:\/\/|\*|\/\*\*?) ?.*clock: \S/.test(lines[i - 1] ?? "")) return;
    for (const r of RULES) if (r.at(code)) found.push(`src/${name}:${i + 1}  ${r.is}: ${r.say}\n    ${code.trim().slice(0, 160)}`);
  });
}

if (found.length) {
  console.error(`${found.join("\n")}\n\n${found.length} ${found.length === 1 ? "line brings its" : "lines bring their"} own clock. The person's is in src/clock (docs/clock.md).`);
  process.exit(1);
}
console.log("Every day and hour is on the person's clock.");
