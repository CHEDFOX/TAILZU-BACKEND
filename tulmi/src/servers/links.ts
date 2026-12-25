/**
 * SERVERS WITH XODE ON THEM: the sockets they hold open to X0 (WS /v1/servers/connect), and the jobs sent down them. The words on the
 * wire are listed in the agent's own file, TAILZU-DESKTOP cli/src/server/agent.js.
 *
 * A job is sent once and never again, whatever happens to the connection: a deploy that ran must not run twice because an answer was
 * lost. When a socket drops, its jobs are kept BACK_MS. The agent says on its return which it still runs, and says again how the
 * others ended; one it says nothing of is lost, and so is every one still open when BACK_MS is over.
 *
 * ONE PROCESS holds every socket, as live/bus.ts does: run the backend as several, and a server is reached only from the process it
 * dialled into.
 */
import type { Run, RunBook } from "./runs.js";

export const REMOVED_CLOSE = 4410;
export const REPLACED_CLOSE = 4409;
const BACK_MS = 2 * 60_000;
const PING_MS = 25_000;
const SILENT_MS = 90_000;
/** Most an agent may say in one message: a whole file's bytes for an edit. */
export const MESSAGE_MAX = 1024 * 1024;

/** The part of a ws socket used here. */
export interface Socket { readyState: number; send(data: string): void; close(code?: number, reason?: string): void; terminate?(): void }
export interface AgentInfo { os: string; version: string; lookOnly: boolean }

interface Link { socket: Socket; info: AgentInfo | null; heard: number; beat: ReturnType<typeof setInterval> }

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[^\x20-\x7e]/g, "").slice(0, max) : "");

export class AgentLinks {
  private readonly links = new Map<string, Link>();
  /** server id -> its open jobs. */
  private readonly jobs = new Map<string, Map<string, Run>>();
  private readonly gone = new Map<string, ReturnType<typeof setTimeout>>();
  constructor(private readonly o: {
    runs: RunBook;
    /** It said hello: what it is. */
    onHello?: (serverId: string, info: AgentInfo) => void;
    /** It came, or went. */
    onChange?: (serverId: string, online: boolean) => void;
    backMs?: number; pingMs?: number; silentMs?: number;
  }) {}

  online(serverId: string): boolean { return !!this.links.get(serverId)?.info; }
  info(serverId: string): AgentInfo | null { return this.links.get(serverId)?.info ?? null; }

  /** A signed-in socket. One a server: the newest wins, for it is the one that is known to work. */
  attach(serverId: string, name: string, socket: Socket): { message(raw: string): void; closed(): void } {
    const old = this.links.get(serverId);
    if (old) { clearInterval(old.beat); this.links.delete(serverId); old.socket.close(REPLACED_CLOSE, "replaced"); }
    clearTimeout(this.gone.get(serverId));
    this.gone.delete(serverId);
    const link: Link = { socket, info: null, heard: Date.now(), beat: setInterval(() => this.beat(serverId, link), this.o.pingMs ?? PING_MS) };
    link.beat.unref?.();
    this.links.set(serverId, link);
    this.send(link, { t: "ready", name });
    return {
      message: (raw) => { if (this.links.get(serverId) === link) this.message(serverId, link, raw); },
      closed: () => this.lostLink(serverId, link),
    };
  }

  /** Sends a job. False when the server is not connected: nothing was sent. */
  start(run: Run, args: Record<string, unknown>): boolean {
    const link = this.links.get(run.serverId);
    if (!link?.info) return false;
    const mine = this.jobs.get(run.serverId) ?? new Map<string, Run>();
    this.jobs.set(run.serverId, mine);
    mine.set(run.id, run);
    if (this.send(link, { t: "do", id: run.id, op: run.op, args })) return true;
    mine.delete(run.id);
    return false;
  }
  stop(run: Run): void { const l = this.links.get(run.serverId); if (l) this.send(l, { t: "stop", id: run.id }); }

  /** The person took it out: it is told, let go, and forgotten. */
  remove(serverId: string): void {
    const l = this.links.get(serverId);
    if (l) { clearInterval(l.beat); this.links.delete(serverId); this.send(l, { t: "removed" }); l.socket.close(REMOVED_CLOSE, "removed"); }
    this.loseAll(serverId);
  }
  /** X0 is stopping: the agents dial again by themselves. */
  closeAll(): void {
    for (const l of this.links.values()) { clearInterval(l.beat); l.socket.close(1001, "stopping"); }
    this.links.clear();
    for (const t of this.gone.values()) clearTimeout(t);
    this.gone.clear();
  }

  private send(l: Link, m: Record<string, unknown>): boolean {
    if (l.socket.readyState !== 1) return false;
    try { l.socket.send(JSON.stringify(m)); return true; } catch { return false; }
  }
  private beat(serverId: string, l: Link): void {
    if (Date.now() - l.heard <= (this.o.silentMs ?? SILENT_MS)) { this.send(l, { t: "ping" }); return; }
    if (l.socket.terminate) l.socket.terminate(); else l.socket.close(1001, "silent");
    this.lostLink(serverId, l);
  }
  private lostLink(serverId: string, l: Link): void {
    clearInterval(l.beat);
    if (this.links.get(serverId) !== l) return;
    this.links.delete(serverId);
    this.o.onChange?.(serverId, false);
    if (!this.jobs.get(serverId)?.size) return;
    const t = setTimeout(() => { this.gone.delete(serverId); this.loseAll(serverId); }, this.o.backMs ?? BACK_MS);
    t.unref?.();
    this.gone.set(serverId, t);
  }
  private loseAll(serverId: string): void {
    for (const r of this.jobs.get(serverId)?.values() ?? []) this.o.runs.close(r, { kind: "lost" });
    this.jobs.delete(serverId);
  }

  private message(serverId: string, l: Link, raw: string): void {
    l.heard = Date.now();
    let m: Record<string, unknown>;
    try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "ping") { this.send(l, { t: "pong" }); return; }
    const mine = this.jobs.get(serverId);
    if (m.t === "hello") {
      const first = !l.info;
      l.info = { os: line(m.os, 80), version: line(m.version, 20), lookOnly: m.lookOnly === true };
      const running = new Set(Array.isArray(m.jobs) ? m.jobs : []);
      // The ended ones are said right after the hello: only then is one it never mentioned known to be lost.
      const silent = [...(mine?.values() ?? [])].filter((r) => !running.has(r.id));
      if (silent.length) setTimeout(() => { for (const r of silent) this.finish(serverId, r.id, { kind: "lost" }); }, 5000).unref?.();
      this.o.onHello?.(serverId, l.info);
      if (first) this.o.onChange?.(serverId, true);
      return;
    }
    const id = typeof m.id === "string" ? m.id : "";
    const run = mine?.get(id);
    if (m.t === "out") { if (run && typeof m.text === "string") this.o.runs.print(run, m.text); return; }
    if (m.t === "refused") { this.finish(serverId, id, { kind: "refused", message: typeof m.message === "string" ? m.message.slice(0, 300) : "That server said no." }); return; }
    if (m.t === "done") {
      // Said to be heard even for one nobody waits for any more, or it is said again on every return.
      this.send(l, { t: "ack", id });
      this.finish(serverId, id, {
        kind: "done", code: Number.isInteger(m.code) ? (m.code as number) : 1, ms: Number(m.ms) || 0, timedOut: m.timedOut === true, stopped: m.stopped === true,
        text: typeof m.out === "string" ? m.out : "",
      });
    }
  }
  private finish(serverId: string, id: string, end: Parameters<RunBook["close"]>[1]): void {
    const mine = this.jobs.get(serverId);
    const run = mine?.get(id);
    if (!run) return;
    mine!.delete(id);
    this.o.runs.close(run, end);
  }
}
