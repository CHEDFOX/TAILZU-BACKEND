/**
 * ONE SYSTEM, BY NAME: "/vedic will I move this year?" IN CHAMEN'S CHAT (docs/oracle.md "One system, by name").
 *
 *   systemOf(message)    { system, rest } for a leading /name Chamen knows; { unknown, rest } for a /name it does not; null for no /name
 *   menuText(unknown?)   the reply to a /name it does not know: what it does know, no charge
 *   PICKER               the commands the chat bar offers as you type "/" (MentionField's commands), the ones people reach for most
 *
 * THE NAME IS FORGIVING. People type these from memory: "/kalabbah", "/numerlogy", "/human-design", "/chinese". A name matches its own spelling, one
 * of its other names, the same letters in another order (same first letter), or a spelling at most two edits away (one, for a short name). Only a
 * single nearest match is taken; a name that is as near to two is not guessed at.
 *
 * WHAT IT DOES. The question goes to the worker with `system` (the worker's id: "bphs", "kabbalah", "tarot", "shells", ...), which reads it through
 * that one system alone (oracle-worker/server/systems.py). The names chat keeps for itself (/help, /new, ...) are never a system.
 */

export interface OracleSystem {
  /** What they type after the slash. */
  name: string;
  /** The worker's id for it. */
  id: string;
  /** What it is, in a few words: the picker's line, and the menu's. */
  line: string;
  /** Other names that reach it. */
  also?: readonly string[];
  /** Offered in the chat bar's picker. Every one can be typed. */
  picker?: boolean;
}

export const ORACLE_SYSTEMS: readonly OracleSystem[] = [
  { name: "vedic", id: "bphs", line: "Vedic astrology, your birth chart", also: ["jyotish", "bphs", "parashari", "indian", "kundli", "kundali"], picker: true },
  { name: "bazi", id: "chinese", line: "BaZi, the four pillars", also: ["chinese", "fourpillars", "pillars"], picker: true },
  { name: "western", id: "western", line: "Western astrology", also: ["tropical", "zodiac", "horoscope"], picker: true },
  { name: "kp", id: "kp", line: "KP astrology, the exact yes or no", also: ["krishnamurti"], picker: true },
  { name: "kabbalah", id: "kabbalah", line: "Kabbalah, the tree of life", also: ["qabalah", "cabala", "kabala", "treeoflife"], picker: true },
  { name: "numerology", id: "numerology", line: "Numerology, your numbers", also: ["numbers", "lifepath"], picker: true },
  { name: "tarot", id: "tarot", line: "Pull tarot cards", also: ["cards"], picker: true },
  { name: "iching", id: "iching", line: "Throw the I Ching", also: ["yijing", "hexagram"], picker: true },
  { name: "runes", id: "runes", line: "Cast the runes", also: ["rune", "futhark"], picker: true },
  { name: "shells", id: "shells", line: "Throw sixteen cowries", also: ["cowries", "cowrie", "kauri", "merindinlogun"], picker: true },
  { name: "humandesign", id: "humandesign", line: "Human Design, your type", also: ["hd", "bodygraph"], picker: true },
  { name: "mayan", id: "mayan", line: "Mayan day sign", also: ["maya", "tzolkin"], picker: true },
  { name: "places", id: "mandala", line: "Astrocartography, where on earth suits you", also: ["astrocartography", "map", "mandala", "relocation"], picker: true },
  { name: "lenormand", id: "lenormand", line: "Lenormand cards" },
  { name: "ogham", id: "ogham", line: "The Ogham staves" },
  { name: "geomancy", id: "geomancy", line: "Geomancy, the sixteen figures" },
  { name: "tibetan", id: "tibetan", line: "Tibetan astrology" },
  { name: "saju", id: "saju", line: "Saju, the Korean four pillars", also: ["korean"] },
  { name: "ziwei", id: "tuvi", line: "Zi Wei Dou Shu (Tử Vi)", also: ["tuvi", "purplestar"] },
  { name: "ninestar", id: "ninestar", line: "Nine Star Ki", also: ["ki"] },
  { name: "celtic", id: "celtic", line: "Celtic tree signs" },
  { name: "egyptian", id: "egyptian", line: "Egyptian decans" },
  { name: "aztec", id: "aztec", line: "Aztec day signs" },
  { name: "mansions", id: "mansions", line: "The lunar mansions", also: ["manazil", "lunarmansions"] },
  { name: "qimen", id: "qimen", line: "Qi Men Dun Jia, this moment", also: ["qimendunjia"] },
  { name: "plumblossom", id: "meihua", line: "Plum Blossom, this moment", also: ["meihua"] },
  { name: "loshu", id: "loshu", line: "The Lo Shu grid" },
  { name: "angel", id: "angel", line: "Angel numbers", also: ["angelnumbers"] },
  { name: "weton", id: "weton", line: "Weton, the Javanese day" },
  { name: "mahabote", id: "mahabote", line: "Mahabote, the Burmese week" },
  { name: "tamil", id: "tamil", line: "Tamil numerology" },
];

/** Names chat keeps for itself (bots/commands.ts): never a system. */
const KEPT = new Set(["help", "new", "clear", "forget", "memory", "test", "commands", "stop"]);

const key = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const letters = (s: string): string => [...s].sort().join("");

/** Edits (insert, delete, change, swap two next to each other) from a to b. */
function edits(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

/** The one system a typed name means, or null. */
export function findSystem(typed: string): OracleSystem | null {
  const t = key(typed);
  if (!t || KEPT.has(t)) return null;
  const exact = ORACLE_SYSTEMS.find((s) => s.name === t || (s.also ?? []).includes(t));
  if (exact) return exact;
  if (t.length < 3) return null;
  let best: OracleSystem | null = null;
  let bestD = Infinity;
  let tie = false;
  for (const s of ORACLE_SYSTEMS) {
    for (const n of [s.name, ...(s.also ?? [])]) {
      if (n.length < 3) continue;
      const room = Math.min(n.length, t.length) <= 4 ? 1 : 2;
      const shuffled = n[0] === t[0] && n.length === t.length && letters(n) === letters(t);
      const dist = shuffled ? 1 : edits(t, n);
      if (dist > room) continue;
      if (dist < bestD) { best = s; bestD = dist; tie = false; }
      else if (dist === bestD && best && best.id !== s.id) tie = true;
    }
  }
  return tie ? null : best;
}

export type SystemAsked =
  | { system: OracleSystem; rest: string }
  | { unknown: string; rest: string };

/** A leading /name: the system it names, or what was typed when it names none. Null when the message has no /name (or a name chat keeps). */
export function systemOf(message: string): SystemAsked | null {
  const m = /^\s*\/([\p{L}][\p{L}\p{N}_-]{0,31})(?:\s+([\s\S]*))?$/u.exec(message);
  if (!m) return null;
  const typed = m[1]!;
  if (KEPT.has(typed.toLowerCase())) return null;
  const rest = (m[2] ?? "").trim();
  const system = findSystem(typed);
  return system ? { system, rest } : { unknown: typed, rest };
}

const DRAWN = new Set(["tarot", "iching", "runes", "lenormand", "ogham", "geomancy", "shells"]);

/** A draw or a throw (it has its own note, of what fell), not a system that reads the chart. */
export const isDrawn = (s: OracleSystem): boolean => DRAWN.has(s.id);

/** Its name in a sentence: "Vedic astrology", "BaZi", "Kabbalah". */
export const labelOf = (s: OracleSystem): string => s.line.split(",")[0]!;

/** What they asked, for a /name with nothing after it. */
export function bareAsk(s: OracleSystem): string {
  return isDrawn(s) ? "What do I most need to hear right now?" : "What do you see for me right now?";
}

/** The commands the chat bar offers as you type "/". */
export const PICKER: ReadonlyArray<{ name: string; line: string }> = ORACLE_SYSTEMS.filter((s) => s.picker).map((s) => ({ name: s.name, line: s.line }));

/** The reply to a /name Chamen does not know. */
export function menuText(unknown?: string): string {
  const head = unknown ? `I don't read by /${unknown}.` : "I can read through one system at a time.";
  return `${head} Start your question with one of these: ${PICKER.map((p) => `/${p.name}`).join(", ")}. A few more work too, like /saju, /tibetan, /ziwei and /lenormand. For example: /vedic will I move this year?`;
}
