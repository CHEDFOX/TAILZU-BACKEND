/**
 * WHAT IS RUNNING ON PEOPLE'S SERVERS, AND WHAT IT PRINTED, in memory only: output is the inside of somebody's machine, so it is never
 * written to a table and goes with the process.
 *
 * A run ends once, one of these ways:
 *   done      it ran to its end (code), or was stopped or ran out of time
 *   refused   the server would not start it, so nothing happened there
 *   lost      the connection went and did not come back in time: it may have finished, and nobody here knows
 */
import { randomUUID } from "node:crypto";
import type { OpName } from "./ops.js";

export type RunEnd =
  | { kind: "done"; code: number; ms: number; timedOut: boolean; stopped: boolean; text: string }
  | { kind: "refused"; message: string }
  | { kind: "lost" };

export interface Run {
  readonly id: string;
  readonly userId: string;
  readonly serverId: string;
  readonly op: OpName;
  readonly startedAt: number;
  /** What it has printed so far, the newest part. After the end, `end.text` is the whole of what was kept. */
  soFar: string;
  end: RunEnd | null;
  /** Settles with `end`. Never rejects. */
  readonly ended: Promise<RunEnd>;
}

const KEEP_MS = 60 * 60_000;
const KEEP_EACH = 10;
const SO_FAR_MAX = 32 * 1024;

export class RunBook {
  private readonly runs = new Map<string, Run>();
  private readonly settle = new WeakMap<Run, (end: RunEnd) => void>();
  constructor(private readonly now: () => number = Date.now) {}

  open(userId: string, serverId: string, op: OpName): Run {
    let settle!: (end: RunEnd) => void;
    const ended = new Promise<RunEnd>((r) => { settle = r; });
    const run: Run = { id: randomUUID(), userId, serverId, op, startedAt: this.now(), soFar: "", end: null, ended };
    this.settle.set(run, settle);
    this.runs.set(run.id, run);
    this.tidy(userId);
    return run;
  }
  print(run: Run, text: string): void { if (!run.end) run.soFar = (run.soFar + text).slice(-SO_FAR_MAX); }
  close(run: Run, end: RunEnd): void {
    if (run.end) return;
    run.end = end;
    this.settle.get(run)?.(end);
  }
  /** The end, or null when `ms` went by first. */
  async wait(run: Run, ms: number): Promise<RunEnd | null> {
    if (run.end || ms <= 0) return run.end;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), ms); });
    try { return await Promise.race([run.ended, late]); } finally { clearTimeout(timer); }
  }
  /** The person's newest command on a server. */
  lastCommand(userId: string, serverId: string): Run | null {
    return [...this.runs.values()].filter((r) => r.userId === userId && r.serverId === serverId && (r.op === "run" || r.op === "control")).pop() ?? null;
  }
  /** Reads are dropped as soon as they are answered; commands are kept a while, to be asked about. */
  drop(run: Run): void { this.runs.delete(run.id); }
  /** The server was taken out: what it printed goes too. */
  dropServer(serverId: string): void { for (const r of this.runs.values()) if (r.serverId === serverId) this.runs.delete(r.id); }

  private tidy(userId: string): void {
    const old = this.now() - KEEP_MS;
    for (const r of this.runs.values()) if (r.end && r.startedAt < old) this.runs.delete(r.id);
    const ended = [...this.runs.values()].filter((r) => r.userId === userId && r.end);
    for (const r of ended.slice(0, Math.max(0, ended.length - KEEP_EACH))) this.runs.delete(r.id);
  }
}
