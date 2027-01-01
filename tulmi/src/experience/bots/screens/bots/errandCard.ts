/**
 * A JOB X0 TOOK ON, AS ITS CARD IN TALK (src/errands): its steps with a mark each, and Stop. While changes wait for a yes and more than one
 * may be said yes to together, one button does. Its answer is a turn of its own, so a job that ended draws only its steps.
 */
import { tzOr } from "../../../../clock/clock.js";
import type { Node } from "../../../../../../shared/types/sdui.js";
import type { ErrandView } from "../../../../errands/service.js";
import { type BotsCtx, button, call, col, grow, meta, row, seq, statusMark, text, C } from "../../kit.js";
import type { Mark } from "../../kit.js";
import { clockAt, dayName, dayOf } from "../../../../calendar/words.js";

const MARK: Record<ErrandView["steps"][number]["state"], Mark> = {
  todo: "waiting", doing: "working", asking: "needs", needs: "needs", done: "done", failed: "failed", declined: "failed", unsure: "failed", skipped: "failed",
};
const toast = (message: string, error = false) => ({ kind: "toast" as const, message, ...(error ? { tone: "error" as const } : {}) });

export function errandCard(ctx: BotsCtx, e: ErrandView): Node {
  const working = e.state === "working";
  const when = (at: number): string => {
    const tz = tzOr(ctx.tzOffsetMinutes);
    return `${dayName(dayOf(at, tz), dayOf(ctx.live.now, tz))}, ${clockAt(at, tz)}`;
  };
  const steps = e.steps.map((s) => row([
    statusMark(s.state === "todo" && !working ? "failed" : MARK[s.state], { still: !working }),
    text(s.title, { size: 14, lineHeight: 19, style: { flexShrink: 1 }, ...(s.state === "done" || s.state === "doing" || s.state === "asking" || s.state === "needs" ? {} : { color: C.meta }) }),
    ...(s.at ? [grow(), meta(when(s.at), { size: 12 })] : working && s.state === "asking" ? [grow(), meta("Needs your yes", { size: 12 })] : working && s.state === "needs" ? [grow(), meta(s.tap ? "Needs your tap" : "Needs connecting", { size: 12 })] : []),
  ], { gap: 10, alignItems: "center" }));
  const fail = toast("Couldn't do that. Try again.", true);
  const buttons = working ? [
    ...(e.yes.length ? [button(e.yes.length === 2 ? "Yes to both" : `Yes to all ${e.yes.length}`, call("POST", `/v1/errands/${e.id}/yes`, { tasks: e.yes }, { ok: seq(toast("On it"), { kind: "refresh" }), fail }), { size: "md" })] : []),
    button("Stop", call("POST", `/v1/errands/${e.id}/stop`, undefined, { ok: seq(toast("Stopped"), { kind: "refresh" }), fail }), { kind: "secondary", size: "md" }),
  ] : e.state === "stopped" ? [meta("Stopped", { size: 13 })] : [];
  return col([...steps, ...(buttons.length ? [row(buttons, { gap: 8, marginTop: 4 })] : [])], {
    gap: 10, paddingVertical: 14, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: C.line,
  });
}
