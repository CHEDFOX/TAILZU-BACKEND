/**
 * A CHANGE IN ONE OF THEIR APPS, WAITING FOR A YES (bots.approve with a `task`). Reached from Activities when its words are too long to answer on the row, and
 * from Home's card, the widget and a notification.
 *   approveTask   what was asked, the exact words the app would be sent, Yes and No, and what a yes covers
 *   closed        what is said when nothing is left to answer: answered already, out of time, or gone
 *
 * WHAT IT MUST GET RIGHT, because a person says yes to it. An app can refuse a change after the yes ({ ok: false }, with a 200): that is not "Done". A yes to a
 * change or a message stands for every one of that kind in that app from then on (connectors/tasks.ts), so that is said before the first one, not that it holds
 * for this one alone. And after an hour nothing is sent whatever is pressed, so there is nothing to press. The row in Activities goes by the same rules
 * (botsBots/activityWork.ts), and names the app the same way.
 */
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { changeWords, onceOnly, ranOut, up, waitsIn, wantsBy, yesUntil } from "../../../../botsBots/activityWork.js";
import { saying, v, w } from "../../../say.js";
import { verbatim } from "../../../verbatim.js";
import {
  type BotsCtx, atText, page, blip, C, call, col, meta, primaryButton, row, secondaryButton, sectionLabel, seq, text, title, toTab, when,
} from "../../kit.js";
import { leave } from "../../leave.js";
import { asItIs, emptyCard } from "../bots/activityParts.js";
import { enc, setState } from "../bots/parts.js";
import { approveTop } from "./approvePay.js";
import { couldNot, nameOf, toast } from "./parts.js";

/** One of GET /v1/tasks (connectors/tasks.ts TaskView), as far as this page reads it. */
export interface WaitingTask {
  id: string;
  state: string;
  title: string;
  steps: Array<{ at: number; text: string }>;
  approval: { id: string; connector: string; tool: string; risk?: string; preview: string; whole?: string; until?: number } | null;
  updatedAt: number;
}

/** Whose change it is: the calendar's are Nudj's, a trip's Nomaz's; the rest are X0's own. */
const BOT_OF: Readonly<Record<string, string>> = { "google-calendar": "plan", "google-tasks": "plan", maps: "travel", booking: "travel" };

const iff = (cond: Condition, then: ActionRef, other?: ActionRef): ActionSpec => ({ kind: "condition", if: cond, then, ...(other ? { else: other } : {}) });

function closed(ctx: BotsCtx, t: WaitingTask | null): Node {
  const more = { label: "Open Activities", onPress: toTab("activity") };
  if (!t) return emptyCard({ pose: "done", title: "Nothing waiting here", body: "It isn't here any more. Anything that needs you is in Activities.", action: more });
  if (ranOut(t, ctx.live.now)) return emptyCard({ pose: "think", title: "That ran out of time", body: t.approval?.until ? "If you still want it, ask X0 again." : "A yes is good for an hour. If you still want it, ask X0 again.", action: more });
  return emptyCard({ pose: "done", title: "Nothing waiting here", body: "This one was already answered.", action: more });
}

export function approveTask(ctx: BotsCtx, d: { task?: WaitingTask | null } | undefined) {
  const t = d?.task ?? null;
  const a = t && t.state === "waiting" && !ranOut(t, ctx.live.now) ? t.approval : null;
  if (!t || !a) return page(ctx, { back: true, title: "Approve", nav: "activity", body: [d ? closed(ctx, t) : couldNot("this request")] });

  const desk = ctx.client === "desktop";
  const slug = BOT_OF[a.connector] ?? "tailzu";
  // Its id stands in only for a task from before the step that names it.
  const app = waitsIn(t.steps) ?? a.connector.replace(/^google-/, "Google ").replace(/(^|\s)\w/g, (m) => m.toUpperCase());

  const said = (words: string, tone?: "error"): ActionRef => seq(toast(words, tone), leave(ctx));
  const send = (yes: boolean): ActionRef => iff({ falsy: "ap_sent" }, seq(
    setState("ap_sent", true),
    call("POST", `/v1/tasks/${enc(t.id)}/${yes ? "approve" : "deny"}`, { approvalId: a.id }, {
      ok: yes ? iff({ truthy: "ans.ok" }, said("Done"), said("It didn't go through. Ask X0 again.", "error")) : said("Left it"), fail: "missed",
      ...(yes ? { assignTo: "ans" } : {}), ...asItIs(ctx),
    }),
  ));
  // Somebody or the clock got there first: there is nothing left to press here. Only what did not arrive brings the buttons back.
  const missed = iff({ in: ["lastError.code", ["not_waiting", "not_found"]] }, said("That was already answered"),
    iff({ eq: ["lastError.code", "expired"] }, said("That ran out of time. Ask X0 again."), seq(setState("ap_sent", false), toast("Couldn't do that. Try again.", "error"))));

  const all = a.whole || a.preview;
  const { name, rest } = changeWords(all);
  const apart = !!rest && rest !== all;
  const words = col([
    saying(sectionLabel(""), [w("The exact change"), v(app)]),
    verbatim(text(atText(apart ? name : all), { size: 15, lineHeight: 21, ...(apart ? { weight: 600 } : {}) })),
    ...(apart ? [verbatim(text(atText(rest), { size: 15, lineHeight: 21, color: C.grey70 }))] : []),
    // A yes is not for part of it, unsaid.
    ...(/…$/.test(all.trim()) ? [meta("It is longer than fits here, so this isn't all of it.", { size: 13, lineHeight: 18 })] : []),
  ], { gap: 8, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line });

  const until = saying(meta("", { size: 14, lineHeight: 19 }), [v(app), ...wantsBy(yesUntil(t), ctx.live.now, ctx.tzOffsetMinutes)]);
  const what = atText(up(t.title));
  const asked = verbatim(desk ? title(what) : text(what, { size: 22, weight: 600, tracking: -0.3, lineHeight: 28 }));
  const question = desk
    ? row([blip("needs", 84), col([asked, until], { gap: 6, flexShrink: 1 })], { gap: 18 })
    // No drawing on a phone: on a small one it leaves a yes in sight and what it is a yes to below the edge.
    : col([sectionLabel("Needs you"), asked, until], { gap: 6 });

  const fine = saying(meta("", { size: 13, lineHeight: 18, ...(desk ? {} : { align: "center" as const }) }), [
    onceOnly(a) ? w("After a yes, X0 won't ask again for this kind of change in {app}.", { app }) : w("{bot} does only this, once.", { bot: nameOf(ctx, slug) }),
  ]);
  const wait = when({ truthy: "ap_sent" }, row([meta("One moment…", { size: 14, lineHeight: 19 })], { minHeight: 44, ...(desk ? {} : { justifyContent: "center" as const }) }));
  const yes = primaryButton("Yes, do it", send(true), desk ? { size: "md" } : { wide: true });
  const no = secondaryButton("No", send(false), desk ? { size: "md" } : { wide: true });
  const ready: Condition = { falsy: "ap_sent" };

  return page(ctx, {
    title: "Approve", gap: desk ? 18 : 14, state: { ap_sent: false }, actions: { missed },
    body: [approveTop(ctx, slug, "needs"), question, words, ...(desk ? [when(ready, row([yes, no], { gap: 10 })), wait, fine] : [])],
    ...(desk ? {} : { footer: [when(ready, yes), when(ready, no), wait, fine] }),
  });
}
