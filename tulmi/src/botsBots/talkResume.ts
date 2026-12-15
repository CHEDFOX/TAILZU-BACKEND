/**
 * GITHUB CONNECTED: TALK PICKS UP WHAT IT WAS ASKED (docs/talk-door.md 6f).
 *
 * A change to their code asked in Talk before GitHub was connected is answered with a Connect GitHub button, and that answer's
 * turn is marked (`did.connect`, routes/bots/botsTalk.ts). When GitHub's own page sends them back connected (the App's install,
 * or "Sign in with GitHub": routes/code/code.ts), the ask is run again here, as theirs, through the same front door, and its
 * answer — the job started, or "which project?" — is put in Talk's thread as Xode's turn, pushed, and the open screen reloads.
 * Nothing has to be said twice.
 *
 * Only while the marked answer is still the newest turn, and within a day: anything said after it means they moved on. Once
 * picked up, the new turn is the newest, so it is never picked up twice; and one at a time per person.
 */
import { botTopic } from "../live/topics.js";
import type { Front, FrontCtx, Plan } from "../front/index.js";
import { tapsOf } from "../front/taps.js";
import { botLook } from "../experience/bots/palette.js";
import type { BotChat } from "./chat.js";

/** Talk's thread (routes/bots/botsTalk.ts TALK_SLUG). */
const TALK = "talk";
/** How long an ask waits for GitHub to be connected. */
export const RESUME_WITHIN_MS = 24 * 60 * 60_000;
/** The first words of the answer picked up: where it came from. */
export const RESUMED_LINE = "GitHub's connected. Picking up where we left off.";

export interface TalkResumeDeps {
  front: Pick<Front, "ask" | "forget">;
  chat: Pick<BotChat, "recent" | "note">;
  /** The person's plan, as an ask of theirs is told it (http/guarded.ts planOf). */
  plan(userId: string): Promise<Plan>;
  /** What it cost, on their meters, as an ask of theirs is (the day's front-door allowance, usage). */
  used?(userId: string, paise: number): void;
  publish(userId: string, topics: string[]): void;
  now?: () => number;
  log?: { warn(o: object, msg: string): void };
}

export interface TalkResume {
  /** An ask in Talk is waiting for GitHub (said before the GitHub page opened): what that page says when it is done. */
  pending(userId: string): Promise<boolean>;
  /** GitHub is connected now: pick up the ask waiting for it. True when one was. Never throws. */
  connected(userId: string): Promise<boolean>;
}

export function talkResume(d: TalkResumeDeps): TalkResume {
  const now = d.now ?? Date.now;
  const running = new Set<string>();

  /** The words of the ask waiting for GitHub, or null. */
  const waiting = async (userId: string): Promise<string | null> => {
    const turns = await d.chat.recent(userId, TALK, 6);
    const last = turns[turns.length - 1];
    if (!last || last.role !== "bot" || last.did?.connect !== "github" || now() - last.at > RESUME_WITHIN_MS) return null;
    const asked = [...turns].reverse().find((t) => t.role === "me" && t.at <= last.at);
    return asked?.text.trim() || null;
  };

  return {
    async pending(userId) {
      return (await waiting(userId).catch(() => null)) !== null;
    },
    async connected(userId) {
      if (running.has(userId)) return false;
      running.add(userId);
      try {
        const said = await waiting(userId);
        if (!said) return false;
        // What was kept about their projects said "no GitHub": read them afresh, the repos just given included.
        d.front.forget(userId);
        const ctx: FrontCtx = {
          userId, plan: await d.plan(userId), device: "phone", mode: "text", visuals: "auto", recent: [], attachments: [], xode: true,
        };
        const r = await d.front.ask(said, ctx);
        d.used?.(userId, r.result.paise ?? 0);
        const left = tapsOf(r.decision, r.result, true);
        const job = typeof r.result.job?.id === "string" ? r.result.job.id : "";
        const text = [RESUMED_LINE, left.result.text?.trim() ?? ""].filter(Boolean).join("\n\n");
        await d.chat.note(userId, TALK, text, {
          extra: {
            by: { slug: "code", name: "Xode", color: botLook("code").color },
            ...(job ? { did: { job } } : {}),
            ...(left.answer?.show ? { show: left.answer.show } : {}),
            ...(left.answer?.opens?.length ? { opens: left.answer.opens } : {}),
            paise: r.result.paise ?? 0,
          },
        });
        d.publish(userId, [botTopic(TALK), "home"]);
        return true;
      } catch (err) {
        d.log?.warn({ err: (err as Error)?.name, code: (err as { code?: string })?.code }, "talk: could not pick up the ask after GitHub");
        // Said in the thread, so they are not left waiting for a job that never started.
        await d.chat.note(userId, TALK, "GitHub's connected, but I couldn't pick that up just now. Say it again and I'll get on it.").catch(() => undefined);
        d.publish(userId, [botTopic(TALK)]);
        return false;
      } finally {
        running.delete(userId);
      }
    },
  };
}
