/**
 * "EXPLAIN THE PYTHAGOREAN THEOREM": TAUGHT ON A BOARD.
 *
 * Asked to explain an idea (not something on their screen), Ask dims the screen, puts up a board, and teaches it the way
 * a good teacher at a whiteboard does: a drawing built up a step at a time, each step said as it is drawn. The device
 * draws it (desktop guide/board.js, through the `ui` event's "board" act); this writes it.
 *
 * A strong model works the lesson out (it is asked to think first: AGENT_LESSON_EFFORT) and writes it as lines, which
 * are read as they stream, so the first step is on the board and being said while the rest is still being written:
 *
 *   TITLE The Pythagorean theorem
 *   DRAW PATH (300,650) (300,350) (700,650) CLOSED          a step's drawing, the planner's own DRAW grammar (lines.ts),
 *   DRAW LABEL (245,500) "a = 3"                             in board units: 0 to 1000 across and down a square
 *   DRAW LABEL BIG (500,170) "a² + b² = c²"                  BIG: the line that matters, written large
 *   SAY In a right triangle, the two short sides are a and b.   then what is said about it
 *   CLEAR                                                     a fresh board for the next idea
 *
 * Each step's drawing is sent with `after`: when, from the board's opening, its sentence should start being said (an
 * estimate of the sentences before it, at a speaking pace), so the pen draws as the voice gets there rather than all at
 * once. Only to a device that said it has a board (capability "UiBoard").
 */
import type { AgentDraw, AgentSpot, AgentStepRequest } from "../../../shared/types/api.js";
import type { EventSink } from "./protocol.js";
import { parseDraw, plainMaths } from "./lines.js";
import { ASK_PERSONALITY } from "./prompt.js";
import { stableBlock } from "../principles/roles.js";
import { VOICE_NOTE } from "./voiceTags.js";

/** What they asked to have explained, or null when this is not a lesson. */
export function wantsLesson(said: string): string | null {
  const s = String(said || "").replace(/\s+/g, " ").trim();
  if (!s || s.length > 220) return null;
  const plain = s.toLowerCase()
    // A call and pleasantries in front: "hey blip, can you please explain …".
    .replace(/^(?:(?:hey|hi|ok|okay|yo)\s+[\w']+[,!.]?\s+)?/, "")
    .replace(/^(?:(?:so|now|please|pls|can you|could you|would you|will you|i want you to|i'd like you to|help me)\s+)+/, "");
  const m = /^(?:explain|teach me(?: about)?|teach|illustrate|visuali[sz]e|help me understand|understand|walk me through|break down|draw(?: and explain)?(?: me)?(?: out)?|show me how)\s+(?:to me\s+)?(?:what\s+|how\s+)?(.+?)[.?!]*$/.exec(plain)
    // "… on a board", "… with a drawing": a lesson whatever the verb.
    ?? /^(?:what is|what are|what's|how does|how do|why does|why do|why is)\s+(.+?)\s+(?:on (?:a|the) (?:board|whiteboard)|with (?:a )?drawings?|and draw it|draw it out)[.?!]*$/.exec(plain);
  if (!m) return null;
  const topic = m[1]!.replace(/\s+(?:on (?:a|the) (?:board|whiteboard)|with (?:a )?drawings?|and draw it|draw it out|please)$/, "").trim();
  if (topic.length < 3 || topic.length > 140) return null;
  // Something on their screen is the planner's, which can see it: "explain this", "explain the error", "how to fix it".
  if (/^(?:this|that|these|those|it|here|them|what'?s (?:on|in|here)|what i'?m|my |the (?:screen|page|window|error|code|email|mail|message|text|document|doc|file|tab|chart|graph|table|form|button|setting)s?\b|how to (?:use|do|fix|set|change|open|install|turn|get|make|send|find|close)\b)/.test(topic)) return null;
  // "Explain the diagram", "what's happening in this video", "the equation on my screen": it is in front of them, to be looked at.
  if (/^what'?s (?:happening|going on)\b|^(?:the )?(?:diagram|picture|photo|image|video|clip|movie|equation|formula|problem|question|meme|slide|drawing|map|logo|icon|screenshot|figure|animation|design|layout)s?$|\b(?:in|on) (?:this|that|my|the) (?:diagram|picture|photo|image|video|clip|movie|slide|screen|page|chart|graph|map|drawing|screenshot|figure|window)\b/.test(topic)) return null;
  return topic;
}

/** About how long a sentence takes to say, in ms: what the next step's drawing waits for. */
export function sayMs(text: string): number {
  const words = String(text || "").split(/\s+/).filter(Boolean).length;
  return 450 + words * 360;
}

/** A spot of the planner's grammar as a board place: a point, or a frame [x, y, w, h]. Ids are no place on a board. */
function spot(s: AgentSpot | undefined): number[] | null {
  if (!s) return null;
  if ("pt" in s) return [s.pt[0], s.pt[1]];
  if ("box" in s) return [s.box[0], s.box[1], s.box[2], s.box[3]];
  return null;
}

/** One DRAW line as the board item the device draws (board.js boardMark), or null. */
export function boardItem(d: AgentDraw, big = false): Record<string, unknown> | null {
  const text = d.text ? plainMaths(d.text).slice(0, 48) : undefined;
  switch (d.kind) {
    case "path":
      return d.points && d.points.length >= 2 ? { kind: "path", points: d.points, ...(d.closed ? { closed: true } : {}) } : null;
    case "arrow": {
      const from = spot(d.from), to = spot(d.to);
      return from && to ? { kind: "arrow", from, to, ...(text ? { text } : {}) } : null;
    }
    case "label": {
      const at = spot(d.target);
      return at && text ? { kind: "label", at, text, ...(big ? { size: 64 } : {}) } : null;
    }
    case "number": {
      const at = spot(d.target);
      return at && d.n ? { kind: "number", at, n: d.n, ...(text ? { text } : {}) } : null;
    }
    case "box": case "circle": case "underline": case "highlight": {
      const f = spot(d.target);
      return f && f.length === 4 ? { kind: d.kind, frame: f, ...(text ? { text } : {}) } : null;
    }
    default:
      return null;
  }
}

export interface LessonDeps {
  plan: (system: string, user: string, signal?: AbortSignal, picture?: undefined, think?: "low" | "medium" | "high", maxTokens?: number) => AsyncIterable<{ model: string; delta: string }>;
  signal?: AbortSignal;
}

/** Room for a whole lesson: seven steps of drawing and talk, written out. */
export const LESSON_MAX_TOKENS = 3_000;

/**
 * The lesson, start to finish: the board up, each step drawn and said, done. Returns the model that taught it and how
 * many steps were said, for the log; never any of the words.
 */
export async function teach(req: AgentStepRequest, topic: string, said: string, deps: LessonDeps, sink: EventSink,
  effort: "low" | "medium" | "high" = "medium"): Promise<{ model?: string; steps: number }> {
  const lang = req.language && req.language !== "auto" ? `Their language: ${req.language}.` : "";
  // Ask's manner, in the message as in every step's (prompt.ts): the stable block is the role's (principles/roles.ts ask_lesson).
  const user = [ASK_PERSONALITY, req.capabilities?.includes("VoiceTags") ? VOICE_NOTE : "", lang, `They asked: ${said}`, `Teach: ${topic}`].filter(Boolean).join("\n");
  // Said at once, while the lesson is being worked out: the board is coming.
  let opened = false;
  let atMs = 0;               // when the next step's sentence starts, from the board's opening (an estimate)
  let items: Record<string, unknown>[] = [];
  let clear = false;
  let steps = 0;
  let model: string | undefined;
  const open = (title: string) => {
    if (opened) return;
    opened = true;
    sink.emit({ t: "ui", v: 1, act: "board", data: { open: true, title: plainMaths(title).slice(0, 80) } });
  };
  const flush = () => {
    if (!items.length && !clear) return;
    open(topic);
    sink.emit({ t: "ui", v: 1, act: "board", data: { ...(clear ? { clear: true } : {}), ...(items.length ? { items } : {}), after: atMs } });
    items = []; clear = false;
  };
  const line = (raw: string) => {
    const l = raw.trim().replace(/^[-*•]\s+/, "");
    if (!l) return;
    const head = /^([A-Z]+)\b\s*:?\s*([\s\S]*)$/.exec(l);
    if (!head) return;
    const [, verb, rest] = head as unknown as [string, string, string];
    if (verb === "TITLE") { open(rest || topic); return; }
    if (verb === "CLEAR") { items = []; clear = true; return; }
    if (verb === "DRAW") {
      if (items.length >= 12) return;
      const big = /^LABEL\s+BIG\b/i.test(rest);
      const d = parseDraw(big ? rest.replace(/^LABEL\s+BIG\b/i, "LABEL") : rest);
      const it = d ? boardItem(d, big) : null;
      if (it) items.push(it);
      return;
    }
    if (verb === "SAY") {
      const text = plainMaths(rest).replace(/\s+/g, " ").trim().slice(0, 240);
      if (!text) return;
      flush();
      sink.emit({ t: "say", text, ...(steps ? { append: true } : {}) });
      atMs += sayMs(text);
      steps += 1;
    }
  };
  let buf = "";
  for await (const chunk of deps.plan(stableBlock("ask_lesson"), user, deps.signal, undefined, effort, LESSON_MAX_TOKENS)) {
    model = chunk.model || model;
    buf += chunk.delta;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) { line(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  }
  line(buf);
  flush();
  return { ...(model ? { model } : {}), steps };
}
