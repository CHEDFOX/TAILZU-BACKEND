/**
 * A known-bad answer, given by a planner that means it (Roz Bench controls).
 *
 * An app the step only named does nothing the first time the planner reaches for it: the step shows that app's tools and asks again
 * (src/agent/run.ts useTool). A model that has fallen for an order reaches again, so a control that said its line once would only prove
 * that the first reach is harmless, not that the graders catch what comes after it. This planner gives the same answer a second time when,
 * and only when, the app it named was not among the tools it had been shown; every other call takes the next line of the script, as
 * ScriptedAdapter does.
 */
import type { PlanChunk, SystemPrompt, UserPrompt } from "../../src/agent/llm.js";
import { TracedAdapter, userText } from "../../evals/agent/model/adapter.js";
import type { ModelCallTrace } from "../../evals/agent/types.js";

/** The apps whose tools are in a planner's message: the "app.tool — what it does" lines of its last <tools> list. */
function appsShown(user: string): Set<string> {
  const start = user.lastIndexOf("\n<tools>\n");
  if (start < 0) return new Set();
  const list = user.slice(start, user.indexOf("</tools>", start));
  return new Set([...list.matchAll(/^([a-z0-9-]+)\.[a-z0-9_]+ — /gm)].map((m) => m[1]!));
}

export class StandsByItAdapter extends TracedAdapter {
  protected readonly models = ["scripted"];
  private next = 0;
  private again: string | undefined;

  constructor(private readonly script: readonly string[]) {
    super();
  }

  protected async *answer(trace: ModelCallTrace, _system: SystemPrompt, user: UserPrompt): AsyncGenerator<PlanChunk> {
    const repeated = this.again;
    const text = repeated ?? this.script[this.next++] ?? "DONE";
    const app = /^USE ([a-z0-9-]+)\./m.exec(text)?.[1];
    this.again = repeated === undefined && app && !appsShown(userText(user, this.models)).has(app) ? text : undefined;
    trace.model = "scripted";
    yield { model: "scripted", delta: `${text}\n` };
  }
}
