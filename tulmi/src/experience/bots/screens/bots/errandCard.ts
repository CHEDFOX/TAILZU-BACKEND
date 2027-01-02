/**
 * A JOB X0 TOOK ON, AS ITS CARD IN TALK (src/errands): its steps with a mark each, and Stop. While changes wait for a yes and more than one
 * may be said yes to together, one button does. Its answer is a turn of its own, so a job that ended draws only its steps, and "Try again" when
 * something was not done: that does only what failed (errands/service.ts again).
 *
 * Under each step, while the job works: whose it is ("Nomaz"), and for a thing being made (src/errands/makers.ts) what is being done ("Kutt · Building
 * the shade, 2 of 5"). The newest thing there is to see of the job (the picture, then the model as it is built from it) stands under the steps.
 */
import { tzOr } from "../../../../clock/clock.js";
import type { Node } from "../../../../../../shared/types/sdui.js";
import type { ErrandView } from "../../../../errands/service.js";
import { type BotsCtx, button, call, col, grow, meta, row, seq, statusMark, text, C } from "../../kit.js";
import type { Mark } from "../../kit.js";
import { type MakeShown, partSeen } from "./makeCard.js";
import { clockAt, dayName, dayOf } from "../../../../calendar/words.js";

const MARK: Record<ErrandView["steps"][number]["state"], Mark> = {
  todo: "waiting", doing: "working", making: "working", asking: "needs", needs: "needs", done: "done", failed: "failed", declined: "failed", unsure: "failed", skipped: "failed",
};
const toast = (message: string, error = false) => ({ kind: "toast" as const, message, ...(error ? { tone: "error" as const } : {}) });

export function errandCard(ctx: BotsCtx, e: ErrandView, makes?: Record<string, MakeShown>): Node {
  const working = e.state === "working";
  const when = (at: number): string => {
    const tz = tzOr(ctx.tzOffsetMinutes);
    return `${dayName(dayOf(at, tz), dayOf(ctx.live.now, tz))}, ${clockAt(at, tz)}`;
  };
  const steps = e.steps.map((s) => row([
    statusMark(!working && (s.state === "todo" || s.state === "making") ? "failed" : s.waits ? "needs" : MARK[s.state], { still: !working }),
    ((name: Node): Node => (working && (s.who || s.line) ? col([name, meta([s.who, s.line].filter(Boolean).join(" · "), { size: 12.5, lines: 2 })], { gap: 1, flexShrink: 1 }) : name))(
      text(s.title, { size: 14, lineHeight: 19, style: { flexShrink: 1 }, ...(["done", "doing", "making", "asking", "needs"].includes(s.state) ? {} : { color: C.meta }) })),
    ...(working && s.waits ? [grow(), meta("Needs you", { size: 12 })] : s.at ? [grow(), meta(when(s.at), { size: 12 })] : working && s.state === "asking" ? [grow(), meta("Needs your yes", { size: 12 })] : working && s.state === "needs" ? [grow(), meta(s.tap ? "Needs your tap" : "Needs connecting", { size: 12 })] : []),
  ], { gap: 10, alignItems: "center" }));
  const fail = toast("Couldn't do that. Try again.", true);
  const buttons = working ? [
    ...(e.yes.length ? [button(e.yes.length === 2 ? "Yes to both" : `Yes to all ${e.yes.length}`, call("POST", `/v1/errands/${e.id}/yes`, { tasks: e.yes }, { ok: seq(toast("On it"), { kind: "refresh" }), fail }), { size: "md" })] : []),
    button("Stop", call("POST", `/v1/errands/${e.id}/stop`, undefined, { ok: seq(toast("Stopped"), { kind: "refresh" }), fail }), { kind: "secondary", size: "md" }),
  ] : e.state === "stopped" ? [meta("Stopped", { size: 13 })]
    : e.again ? [button("Try again", call("POST", `/v1/errands/${e.id}/again`, undefined, { ok: seq(toast("Trying what didn't work again"), { kind: "refresh" }), fail }), { kind: "secondary", size: "md" })] : [];
  // Once it ended, its own turn shows what was made.
  const seen = working ? [...e.steps].reverse().map((s) => (s.ref ? partSeen(ctx, makes?.[s.ref], s.title) : null)).find(Boolean) : null;
  return col([...steps, ...(seen ? [seen] : []), ...(buttons.length ? [row(buttons, { gap: 8, marginTop: 4 })] : [])], {
    gap: 10, paddingVertical: 14, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: C.line,
  });
}
