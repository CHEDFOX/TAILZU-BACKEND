/**
 * A TASK DONE QUIETLY ON THE COMPUTER (service.ts): which runs are one, and what the computer is sent of them.
 *
 * The app there runs a task as it runs any question put to Ask, so it is not the app that knows this one was asked on a phone: the
 * tasks page says so as it starts one (`quiet`), and the next Ask run there is it. Only in memory, for as long as a run can last: a
 * server that restarts in the middle of one sends the rest as it does any run's, and Ask's page there keeps it off the screen by itself.
 */
import type { AgentEvent, AgentSystemAct } from "../../../shared/types/api.js";
import { endsTheRun } from "../agent/system.js";
import { RUN_MS, START_MS } from "./tasks.js";

const RUNS_MAX = 5_000;

export class QuietRuns {
  /** The computer that has started one whose run has not come yet (who, and which of theirs), until when. */
  private readonly starting = new Map<string, number>();
  private readonly runs = new Map<string, number>();
  constructor(private readonly now: () => number = Date.now) {}

  starts(userId: string, pc = ""): void { this.starting.set(`${userId}:${pc}`, this.now() + START_MS); }
  didNot(userId: string, pc = ""): void { this.starting.delete(`${userId}:${pc}`); }

  /** Whether this step is of a quiet task's run. Asked at every step, before it is made. */
  is(userId: string, runId: string, step: number, pc = ""): boolean {
    const key = `${userId}:${runId}`, there = `${userId}:${pc}`, now = this.now();
    const until = this.starting.get(there);
    if (step === 0 && until !== undefined && !this.runs.has(key)) {
      this.starting.delete(there);
      if (until >= now) {
        // Oldest first out: a Map keeps the order things were put in.
        while (this.runs.size >= RUNS_MAX) this.runs.delete(this.runs.keys().next().value!);
        this.runs.set(key, now + RUN_MS);
      }
    }
    return (this.runs.get(key) ?? 0) > now;
  }
}

/**
 * What the computer is sent of an event: nothing that is only said or drawn, since the answer is for the chat. A question for them ends the
 * run there, and is asked in the chat. The computer going off by their word waits a second and no more, where a question's waits five for an
 * Esc: nobody is there to press it.
 */
export function quietly(e: AgentEvent): AgentEvent | null {
  switch (e.t) {
    case "say": case "point": case "draw": case "card": case "ui": return null;
    case "ask": case "done": return { t: "done" };
    case "action": return e.kind === "system" && e.act && e.risk === "free" && endsTheRun({ act: e.act as AgentSystemAct }) && !e.inS ? { ...e, inS: 1 } : e;
    default: return e;
  }
}
