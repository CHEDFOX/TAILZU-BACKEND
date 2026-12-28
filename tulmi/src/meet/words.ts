/**
 * THE MEETING BOT'S WORDS (docs/meet.md): which links are meetings, when someone in the call says its name, and the two things it does
 * at once when told (stop talking, leave). Pure functions, so each is tested on its own.
 *
 *   meetingOf(text)          the first meeting link in a text (an invite's location or description, or what was pasted): Google Meet,
 *                            Zoom, Microsoft Teams or Webex, with its platform; null for anything else
 *   wakeNames(name)          what it answers to: "X0" as people say it and speech-to-text writes it ("x zero", "ex oh"…), and the first
 *                            word of the name it was given in the call
 *   addressed(text, names)   whether a line someone said has its name in it, and what to ask its brain, which decides whether the line was
 *                            to it or about it
 *   commandOf(asked)         "stop" (stop talking), "leave" (leave the call), or null (a question)
 */

export type Platform = "google_meet" | "zoom" | "teams" | "webex";

export interface MeetingLink { url: string; platform: Platform }

const HOSTS: Array<[RegExp, Platform]> = [
  [/^meet\.google\.com$/i, "google_meet"],
  [/^([a-z0-9-]+\.)?zoom\.us$/i, "zoom"],
  [/^([a-z0-9-]+\.)?zoomgov\.com$/i, "zoom"],
  [/^teams\.(microsoft|live)\.com$/i, "teams"],
  [/^([a-z0-9-]+\.)?webex\.com$/i, "webex"],
];

/** A meeting's own path, so a link to a platform's home page or help is not taken for a meeting. */
const PATHS: Record<Platform, RegExp> = {
  google_meet: /^\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}\/?$|^\/lookup\/[a-z0-9]+/i,
  zoom: /^\/(j|my|w|s)\/[^/\s]+/i,
  teams: /^\/(l\/meetup-join|meet)\//i,
  webex: /^\/(meet|join|[a-z0-9.]+\/j\.php|wbxmjs)/i,
};

/** The first meeting link in the text, cleaned of what an invite puts around it. */
export function meetingOf(text: string | null | undefined): MeetingLink | null {
  const s = String(text ?? "");
  for (const m of s.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) {
    let raw = m[0].replace(/[.,;:!?]+$/, "");
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if (u.protocol !== "https:" && u.protocol !== "http:") continue;
    const hit = HOSTS.find(([re]) => re.test(u.hostname));
    if (!hit) continue;
    const platform = hit[1];
    if (!PATHS[platform].test(u.pathname)) continue;
    u.protocol = "https:";
    u.hash = "";
    raw = u.toString();
    return { url: raw, platform };
  }
  // A bare Google Meet code, as some invites write it ("meet.google.com/abc-defg-hij").
  const bare = /(?:^|\s)meet\.google\.com\/([a-z]{3,4}-[a-z]{4}-[a-z]{3,4})\b/i.exec(s);
  return bare ? { url: `https://meet.google.com/${bare[1]!.toLowerCase()}`, platform: "google_meet" } : null;
}

/** "X0" as people say it and as speech-to-text writes it. */
const X0 = ["x0", "x 0", "x-0", "x zero", "x-zero", "ex zero", "ex-zero", "x o", "ex oh", "x oh", "xo", "exo"];

/** What the bot answers to: X0, its whole name as the intro tells people to say it ("X0 Bot"), and that name's first word of its own ("Nova"
 *  for "Nova from Leaf & Co"). */
export function wakeNames(botName: string): string[] {
  const full = norm(botName);
  const own = full.split(" ").find((w) => w.length >= 2 && !["the", "a", "an", "bot", "x0", "ai", "assistant", "notes", "notetaker"].includes(w));
  return [...new Set([...X0, ...(full.length >= 2 ? [full] : []), ...(own ? [own] : [])])];
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9\u0900-\u097f]+/g, " ").replace(/\s+/g, " ").trim();
}

/** A line that has the bot's name in it, or does not. */
export interface Named {
  /** Its name is in the line: to it or about it, which the bot's brain reads (brain.ts, intent "none"). */
  named: boolean;
  /** The line itself says it is being called: the name alone, greeted ("hey X0"), set off by a comma at either end, or in a question. */
  called: boolean;
  /** The line without the name that starts it, "" when there was nothing else; the whole line when its name is further in. What
   *  commandOf reads: "X0, bye" sends it away, and "Bye, X0" from someone going home is for its brain. */
  rest: string;
  /** What to ask the brain: without the name when it was called, the whole line when it may only be talked about. */
  asked: string;
}

/**
 * IS ITS NAME IN WHAT SOMEONE SAID? That is all code can tell. Whether "X0 write that down" is to it and "X0 is slow on Android"
 * is about it is a matter of meaning, and lists of first words got it wrong ("X0 start a poll" was not on them, so it was
 * ignored). So a line with its name goes to its brain, which answers or says it was not asked anything. `called` only decides what
 * is shown meanwhile: "Thinking…", and an apology when the brain cannot be reached.
 */
export function addressed(text: string, names: readonly string[]): Named {
  const said = norm(text);
  const plain = text.toLowerCase().replace(/[’']/g, "");
  for (const name of [...names].map(norm).filter(Boolean).sort((a, b) => b.length - a.length)) {
    const n = esc(name);
    if (!new RegExp(`(?<!\\S)${n}(?!\\S)`).test(said)) continue;
    const loose = n.replace(/\\s\+/g, "[\\s-]*");
    const start = new RegExp(`^((?:hey|hi|ok|okay|so|and|um|uh)\\s+)?${n}(?!\\S)\\s*(.*)$`).exec(said);
    const rest = start ? start[2]! : said;
    const called = !rest || /[?？]\s*$/.test(text) || (!!start && /^(?:hey|hi|ok|okay)\s/.test(start[1] ?? ""))
      || new RegExp(start ? `${loose}\\s*[,?!:]` : `,\\s*${loose}[\\s.!]*$`).test(plain);
    return { named: true, called, rest, asked: called && start ? tidy(text, rest) : rest ? text.trim() : "" };
  }
  return { named: false, called: false, rest: said, asked: "" };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");

/** What they asked, as they said it where possible (the normalised words otherwise). */
function tidy(original: string, rest: string): string {
  const r = rest.trim();
  if (!r) return "";
  const i = original.toLowerCase().replace(/[’']/g, "").indexOf(r.split(" ")[0]!);
  const kept = i >= 0 ? original.slice(i).trim() : r;
  return kept.replace(/^[,.:;\s-]+/, "");
}

/** Stop talking, leave the call, or a question. */
export function commandOf(asked: string): "stop" | "leave" | null {
  const s = norm(asked);
  if (!s) return null;
  if (/^(please\s+)?(stop|stop talking|be quiet|quiet|shush|hush|thats enough|enough|pause|hold on|wait)( please)?$/.test(s)) return "stop";
  if (/^(please\s+)?(leave|leave the (call|meeting)|you can (leave|go)|go away|get out|bye|goodbye|drop off|hang up)( now| please)?$/.test(s)) return "leave";
  return null;
}
