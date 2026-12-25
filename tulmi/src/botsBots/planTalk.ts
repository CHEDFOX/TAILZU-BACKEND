/**
 * NUDJ'S BOX, IN XOBE (docs/plan-ease.md "The one box"). Its page's one box reads a wait, a bill, the notes, the work calendar's link, a
 * pasted notice and a day by rules, and does the right thing with each; asked for in Xobe the same words reached a model that has only
 * events and to-dos. So once a message is Nudj's, the box reads it first (bots/run.ts): what it understands is done as on the page, at
 * once and for nothing, with its Undo. Anything else goes to Nudj's chat.
 *
 *   planTalk(ease).answer(userId, words, tz) -> { text, opens } | null
 *
 * A plain item ("Dentist Fri 5 pm") is not taken: the chat adds it with the talk in mind ("no, make it 6"), and can answer more than one
 * thing at once. A day is only when the whole message asks for it.
 */
import { cardLink, goLink } from "../bots/cards.js";
import type { BoxReply } from "./planBox.js";

export interface PlanTalk { answer(userId: string, words: string, tz: number): Promise<{ text: string; opens: Array<{ label: string; url: string }> } | null> }
interface Ease { slotOf(userId: string, words: string, tz: unknown): string; box(userId: string, words: unknown, tz: unknown): Promise<BoxReply> }

const TAKEN = new Set(["notes", "ask", "capture", "link", "day", "wait", "due"]);
/** "What's on Saturday?" is a day asked for; "what should I move on Saturday so I can rest" is a question about it. */
const DAY_WORDS = 6;

const undoLink = (r: BoxReply) => (r.undo?.action === "undo" ? [cardLink({ k: "act", item: r.undo.item, action: "undo", label: "Undo" }, "Undo")] : []);

export function planTalk(ease: () => Ease): PlanTalk {
  return {
    async answer(userId, words, tz) {
      const slot = ease().slotOf(userId, words, tz);
      if (!TAKEN.has(slot) || (slot === "day" && words.trim().split(/\s+/).length > DAY_WORDS)) return null;
      const r = await ease().box(userId, words, tz);
      if (r.kind === "chat" || !r.line) return null;
      const plan = goLink("plan", "Open your Plan");
      if (r.kind === "day") {
        const rows = r.rows ?? [];
        return { text: rows.length ? `${r.line.split(":")[0]}:\n${rows.map((x) => `- ${x.time ? `${x.time}: ` : ""}${x.title}`).join("\n")}` : r.line, opens: [plan] };
      }
      if (r.kind === "capture") return r.capture ? { text: `${r.line}. Check what I found, and it goes on your days.`, opens: [goLink("capture", "Check and add", { ref: r.capture })] } : null;
      if (r.slot === "link") return { text: r.line, opens: [goLink("worklink", "Link your calendar")] };
      if (r.act) return { text: r.line, opens: r.act.action === "ask" ? [cardLink({ k: "act", item: r.act.item, action: "ask", label: r.act.label }, r.act.label)] : [] };
      return { text: `${r.line}.`.replace(/([.!?])\.$/, "$1"), opens: [...undoLink(r), ...(r.kind === "added" ? [plan] : [])] };
    },
  };
}
