/**
 * THE RECORDING, MADE INTO THE VIDEO A REVIEWER WATCHES: 1920×1080, the window in the middle, an address bar above it showing
 * the page's real address (a vendor's sign-in page with our client_id), and the caption below. Parts marked cut-start/cut-end
 * (X0 Bot's own sign-in, in a real recording) are taken out. A rehearsal says REHEARSAL on every frame.
 *
 * ffmpeg does it all: one filter graph (written to a file), each text from a file of its own, so nothing needs escaping.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export interface Mark {
  /** Seconds from the recording's start. */
  t: number;
  kind: "caption" | "url" | "cut-start" | "cut-end";
  text?: string;
}

const W = 1920, H = 1080;
/** The window, scaled from 1280×800, and where it sits. */
const VW = 1472, VH = 920, VX = 224, VY = 64;

/** A long address, shortened for the bar, with client_id (or TikTok's client_key) kept where it can be read. */
export function shownUrl(raw: string, max = 118): string {
  if (!raw) return "";
  let u: URL;
  try { u = new URL(raw); } catch { return raw.slice(0, max); }
  if (u.protocol !== "https:" && u.protocol !== "http:") return raw.slice(0, max);
  const id = u.searchParams.get("client_id") ?? u.searchParams.get("client_key");
  const head = `${u.origin}${u.pathname}`;
  if (!id) return (head + u.search).length > max ? `${(head + u.search).slice(0, max - 1)}…` : head + u.search;
  const rest = [...u.searchParams].filter(([k]) => k !== "client_id" && k !== "client_key").map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const s = `${head}?${u.searchParams.has("client_id") ? "client_id" : "client_key"}=${id}&${rest}`;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** A caption in lines of at most `n` characters, at most three. */
export function wrap(s: string, n = 92): string {
  const lines: string[] = [];
  let line = "";
  for (const w of s.split(/\s+/)) {
    if (line && (line + " " + w).length > n) { lines.push(line); line = w; } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3).join("\n");
}

/** The parts kept, and a time in the recording moved to where it lands in the video. */
export function cutsOf(marks: Mark[], end: number): { kept: Array<[number, number]>; at: (t: number) => number } {
  const cuts: Array<[number, number]> = [];
  let open: number | null = null;
  for (const m of marks) {
    if (m.kind === "cut-start" && open === null) open = m.t;
    if (m.kind === "cut-end" && open !== null) { cuts.push([open, m.t]); open = null; }
  }
  if (open !== null) cuts.push([open, end]);
  const kept: Array<[number, number]> = [];
  let from = 0;
  for (const [a, b] of cuts) { if (a > from) kept.push([from, a]); from = b; }
  if (from < end) kept.push([from, end]);
  const at = (t: number) => {
    let out = 0;
    for (const [a, b] of kept) { if (t >= b) out += b - a; else { if (t > a) out += t - a; break; } }
    return out;
  };
  return { kept, at };
}

/** Each text's time on screen: from its mark to the next mark of its kind (or the end). */
export function spans(marks: Mark[], kind: Mark["kind"], end: number): Array<{ from: number; to: number; text: string }> {
  const ms = marks.filter((m) => m.kind === kind);
  return ms.map((m, i) => ({ from: m.t, to: ms[i + 1]?.t ?? end, text: m.text ?? "" })).filter((s) => s.text && s.to > s.from);
}

export function compose(o: { input: string; marks: Mark[]; out: string; rehearsal: boolean; fonts: string }): void {
  const dir = path.join(path.dirname(o.out), "text");
  fs.mkdirSync(dir, { recursive: true });
  const end = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", o.input]).toString().trim()) || 0;
  const { kept, at } = cutsOf(o.marks, end);
  const sans = path.join(o.fonts, "geist-medium.ttf"), mono = path.join(o.fonts, "geist-mono.ttf");
  let n = 0;
  const file = (s: string) => { const f = path.join(dir, `${String(n++).padStart(3, "0")}.txt`); fs.writeFileSync(f, s); return f; };
  const when = (a: number, b: number) => `enable='between(t\\,${at(a).toFixed(2)}\\,${at(b).toFixed(2)})'`;

  const keep = kept.map(([a, b]) => `between(t\\,${a.toFixed(2)}\\,${b.toFixed(2)})`).join("+") || "1";
  const draw: string[] = [];
  for (const s of spans(o.marks, "url", end)) {
    draw.push(`drawbox=x=${VX}:y=12:w=${o.rehearsal ? VW - 600 : VW}:h=40:color=0x26272b:t=fill:${when(s.from, s.to)}`);
    draw.push(`drawtext=fontfile=${mono}:textfile=${file(shownUrl(s.text, o.rehearsal ? 78 : 118))}:expansion=none:fontsize=17:fontcolor=0xe4e4e7:x=${VX + 16}:y=24:${when(s.from, s.to)}`);
  }
  for (const s of spans(o.marks, "caption", end)) {
    draw.push(`drawtext=fontfile=${sans}:textfile=${file(wrap(s.text))}:expansion=none:fontsize=26:line_spacing=8:fontcolor=white:x=(w-text_w)/2:y=${VY + VH + 14}:${when(s.from, s.to)}`);
  }
  if (o.rehearsal) {
    draw.push(`drawbox=x=0:y=0:w=${W}:h=8:color=0xdc2626:t=fill`, `drawbox=x=0:y=${H - 8}:w=${W}:h=8:color=0xdc2626:t=fill`);
    draw.push(`drawtext=fontfile=${sans}:textfile=${file("REHEARSAL · vendor pages and model are stand-ins · not for submission")}:expansion=none:fontsize=18:fontcolor=0xf87171:x=${VX + VW}-text_w:y=24`);
  }
  const graph = [
    `[0:v]fps=25,select='${keep}',setpts=N/25/TB,scale=${VW}:${VH}:flags=lanczos[win]`,
    `color=c=0x0e0f12:s=${W}x${H}:r=25[bg]`,
    `[bg][win]overlay=${VX}:${VY}:shortest=1${draw.length ? "," + draw.join(",") : ""}[v]`,
  ].join(";\n");
  const script = path.join(dir, "graph.txt");
  fs.writeFileSync(script, graph);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-i", o.input, "-filter_complex_script", script, "-map", "[v]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", o.out], { stdio: "inherit" });
}

// Run on its own: re-compose a recording from its folder (after editing a caption in timeline.json, say).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const folder = path.resolve(process.argv[2] ?? ".");
  const t = JSON.parse(fs.readFileSync(path.join(folder, "timeline.json"), "utf8")) as { board: string; rehearsal: boolean; marks: Mark[] };
  const input = fs.readdirSync(folder).find((f) => f.endsWith(".webm"));
  if (!input) throw new Error(`No .webm in ${folder}`);
  const out = path.join(folder, `${t.board}${t.rehearsal ? "-REHEARSAL" : ""}.mp4`);
  compose({ input: path.join(folder, input), marks: t.marks, out, rehearsal: t.rehearsal, fonts: path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..", "fonts") });
  console.log(out);
}
