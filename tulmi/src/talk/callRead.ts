/**
 * A VIDEO CALL WRITTEN UP (docs/talk-door.md "After the call"): what it was about, what came of it and what is left to do, from what was said and shown
 * (botsBots/callKeep.ts keeps it, and asks for this once the call is over).
 *
 *   writeUpCall(userId, call)    role call_read, the cheap tier; as the person, on their meter. Null when there is none to be had
 *   callText(beats, pics)        the call in words, as the model reads it
 */
import { z } from "zod";
import { neutral } from "../bots/prompt.js";
import type { CallBeat, CallNotes, CallPic, CallRow } from "../botsBots/callKeep.js";
import { askJson, oneLine } from "../code/work/model.js";
import { asPerson } from "../privacy/aiGate.js";
import { chargedTo } from "../usage/cost.js";

/** The words the write-up reads, at most. Past it the middle is left out. */
const READ_MAX = 24_000;
const READ_CAP_PAISE = 200;

export const CallNotesReply = z.object({ headline: z.string().max(120), summary: z.string().max(700), next: z.array(z.string().max(160)).max(5) }).strict();

/** The call in words, for the write-up: "[m:ss] Them: …", "[m:ss] (they showed a picture)". */
export function callText(beats: readonly CallBeat[], pics: ReadonlyArray<Pick<CallPic, "shown" | "asked">>): string {
  const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const all = beats.map((b) => {
    const at = `[${clock(b.at)}]`;
    if ("text" in b) return `${at} ${b.who === "me" ? "Them" : "X0"}: ${neutral(b.text)}`;
    if ("guide" in b) return `${at} (X0 put steps on the screen: ${neutral([b.guide.title, ...b.guide.steps].join(" / "))})`;
    const p = pics[b.pic];
    return `${at} (${p?.shown === false ? "X0 looked through the camera" : "they showed X0 a picture"}${p?.asked ? `: ${neutral(p.asked)}` : ""})`;
  }).join("\n");
  return all.length <= READ_MAX ? all : `${all.slice(0, Math.floor(READ_MAX * 0.55))}\n[… the middle of the call, left out …]\n${all.slice(-Math.floor(READ_MAX * 0.42))}`;
}

/** The write-up, or null: no AI permission, no model, or an answer that is not one. */
export async function writeUpCall(userId: string, r: Pick<CallRow, "beats" | "pics" | "seconds">): Promise<CallNotes | null> {
  const got = await asPerson(userId, () => chargedTo(userId, "talk", () => askJson({ userId, budget: { maxPaise: READ_CAP_PAISE } }, {
    tier: "cheap", purpose: "talk.call", role: "call_read", schema: CallNotesReply, maxTokens: 600, timeoutMs: 60_000,
    user: `The call, ${Math.max(1, Math.round(r.seconds / 60))} min:\n<<<\n${callText(r.beats, r.pics)}\n>>>`,
  })));
  if (!got.ok) return null;
  const v = got.value;
  return { headline: oneLine(v.headline, 120), summary: v.summary.trim(), next: v.next.map((x) => oneLine(x, 160)).filter(Boolean) };
}
