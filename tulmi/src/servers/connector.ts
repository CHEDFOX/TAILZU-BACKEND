/**
 * "MY SERVERS", AS AN APP: what the bots may do on a person's own servers (service.ts), as a native connector, so that choosing the
 * tools, asking the person, the card and the audit are the ones every app has.
 *
 *   looks     list_servers, server_health, list_services, read_logs, list_folder, read_file, find_text, command_output
 *             risk "read": nothing changes, nothing is asked
 *   changes   run_command, edit_file, write_file, control_service
 *             risk "destructive": asked EVERY time, for on a live machine a yes to one command is no yes to the next. The card shows
 *             the whole change; one too long to show whole is refused before it is asked
 *
 * A change always names its server: by the time of the yes, "the only one" may be another one.
 *
 * What a server printed is data from outside, like any app's result: the runs fence it (bots/tools.ts), and nothing in it can do more
 * than ask the person for a change.
 */
import type { Args, CallOutcome, NativeConnector, NativeTool } from "../connectors/native.js";
import { ConnectorError } from "../connectors/state.js";
import { WHOLE_MAX } from "../connectors/tasks.js";
import { serverOps, type OpName } from "./ops.js";
import type { RunEnd } from "./runs.js";
import type { Servers } from "./service.js";
import type { ServerRow } from "./store.js";

/** The hub gives a native tool 20 s (connectors/client.ts): this answers before that. */
const WAIT_MS = 15_000;
/** Checking a file before asking: the person's bot is waiting to show the card. */
const PEEK_MS = 9_000;
/** Most of an answer: what bots/tools.ts passes on, less its own words. */
const TEXT_MAX = 5_500;

const S = { type: "string" } as const;
const server = { ...S, description: "The server's name, from list_servers." };
const maybeServer = { ...S, description: "The server's name. Needed only when they have more than one." };
const path = (what: string) => ({ ...S, description: `${what}, as a whole path from /.` });
const N = (description: string) => ({ type: "integer", description });
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[], change = false): NativeTool => ({
  name, description, risk: change ? "destructive" : "read", ...(change ? {} : { verb: "read" as const }),
  inputSchema: { type: "object", properties, required, additionalProperties: false },
  annotations: { readOnlyHint: !change, destructiveHint: change },
});

const TOOLS: readonly NativeTool[] = [
  tool("list_servers", "The person's own servers: name, system, whether it is connected, and whether it may only be looked at.", {}, []),
  tool("server_health", "How a server is doing now: load, memory, disks, the busiest programs, and services that failed. Start here when something is slow or down.", { server: maybeServer }, []),
  tool("list_services", "The services and Docker containers on a server, with their state.", { server: maybeServer }, []),
  tool("read_logs", "The newest lines of a log: of a systemd service, a Docker container, or a log file.", {
    server: maybeServer, from: { type: "string", enum: ["service", "container", "file"] }, name: { ...S, description: "The service, the container, or the file's whole path." },
    lines: N("How many lines, up to 400. 100 when left out."), find: { ...S, description: "Only lines with this in them." },
  }, ["from", "name"]),
  tool("list_folder", "What is in a folder on a server.", { server: maybeServer, path: path("The folder") }, ["path"]),
  tool("read_file", "Reads a text file on a server. Files that hold keys or passwords (.env and the like) can't be read, and passwords in others are shown as [hidden].", {
    server: maybeServer, path: path("The file"), from: N("The first line to read. 1 when left out."), lines: N("How many lines, up to 400."),
  }, ["path"]),
  tool("find_text", "Finds the lines with some text in them, in the files under a folder on a server.", { server: maybeServer, path: path("The folder"), text: { ...S, description: "The text, exactly." } }, ["path", "text"]),
  tool("command_output", "What the last command run on a server printed, and whether it has ended. For one that was still running.", { server: maybeServer }, []),
  tool("run_command", "Runs a shell command on a server: deploy, update, build, test, anything the other tools don't do. The person sees the exact command and says yes first, so keep it to what is needed. Nothing can type into it: use flags like -y. Never put a password or a key in it.", {
    server, command: { ...S, description: "The command, up to 2000 characters." }, folder: path("The folder to run it in"), timeout_seconds: N("When to give up on it, up to 1800. 600 when left out."),
  }, ["server", "command"], true),
  tool("edit_file", "Replaces one piece of a text file on a server with another. Read the file first. The old text must be in it exactly once, and the file as it was is kept.", {
    server, path: path("The file"), old_text: { ...S, description: "The text there now, exactly, enough of it to be found once." }, new_text: { ...S, description: "What it becomes." },
  }, ["server", "path", "old_text", "new_text"], true),
  tool("write_file", "Writes a small text file on a server: a new one, or all of one that is there (replace: true; the file as it was is kept).", {
    server, path: path("The file"), content: { ...S, description: "Everything the file will say, up to about 2000 characters: the person reads all of it first." }, replace: { type: "boolean", description: "Set when the file is there already." },
  }, ["server", "path", "content"], true),
  tool("control_service", "Restarts, reloads, starts or stops a systemd service or a Docker container on a server.", {
    server, kind: { type: "string", enum: ["service", "container"], description: "service when left out." }, name: { ...S, description: "Its name, from list_services." },
    action: { type: "string", enum: ["restart", "reload", "start", "stop"] },
  }, ["server", "name", "action"], true),
];

const no = (message: string) => new ConnectorError("rejected", message);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Text a person reads on a card before their yes. Anything that would not show, or would turn the words round, is refused. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]|[\u{e0000}-\u{e0fff}]/u;
function shown(...texts: string[]): void {
  if (texts.some((t) => UNSEEN.test(t))) throw no("There are characters in that which can't be seen, so nobody could check it. Write it without them.");
}
/** On one line, with every line break and tab in sight: the card folds white space together, and a second line must not go unnoticed. */
const oneLine = (s: string): string => s.replace(/\t/g, "⇥").replace(/ {2,}/g, (x) => "·".repeat(x.length)).replace(/\n/g, " ⏎ ");

/** The card's words, whole or not at all. */
function card(words: string): string {
  if (words.length > WHOLE_MAX) throw no("That's too long to show whole before a yes. Do it in smaller steps.");
  return words;
}

const cutEnd = (s: string) => (s.length <= TEXT_MAX ? s : `${s.slice(0, TEXT_MAX)}\n[There is more. Ask for fewer lines, or for the lines after these.]`);
const cutStart = (s: string) => (s.length <= TEXT_MAX ? s : `[The beginning is left out.]\n${s.slice(-TEXT_MAX)}`);
const lastWords = (s: string) => s.trim().split("\n").slice(-6).join("\n").slice(-450);
const took = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

export function serversConnector(get: () => Servers | null): NativeConnector {
  const all = (): Servers => { const s = get(); if (!s) throw no("Servers are switched off."); return s; };

  /** A look: starts it, waits, and gives what it printed. Never left running behind an answer. */
  async function look(r: ServerRow, op: OpName, args: Args, ms = WAIT_MS): Promise<string> {
    const s = all();
    const run = s.run(r, op, args);
    const end = await s.wait(run, ms);
    s.runs.drop(run);
    if (!end) { s.stop(run); throw new ConnectorError("timeout", `${r.name} took too long to answer.`); }
    return text(r, end);
  }
  function text(r: ServerRow, end: RunEnd): string {
    if (end.kind === "refused") throw no(end.message);
    if (end.kind === "lost") throw new ConnectorError("failed", `The connection to ${r.name} was lost. It may have been done or not: look before trying again.`);
    // 95 to 97 are the scripts' own words (ops.js): they looked, and did nothing.
    if (end.code >= 95 && end.code <= 97) throw no(lastWords(end.text) || "That can't be done there.");
    if (end.timedOut) throw new ConnectorError("failed", `It ran out of time on ${r.name} and was stopped. It last said:\n${lastWords(end.text) || "nothing"}`);
    if (end.code !== 0) throw new ConnectorError("failed", `It failed on ${r.name} (exit code ${end.code}). It last said:\n${lastWords(end.text) || "nothing"}`);
    return end.text;
  }

  interface Raw { sum: string; at: string; content: string }
  /** A file's own bytes, for an edit: never shown to anyone. */
  async function raw(r: ServerRow, file: string, ms: number): Promise<Raw> {
    const out = await look(r, "raw", { path: file }, ms);
    const [first = "", at = "", ...rest] = out.split("\n");
    if (first === "new") return { sum: "new", at, content: "" };
    const sum = /^sum (\S+)$/.exec(first)?.[1];
    if (!sum) throw no("I couldn't read that file.");
    const bytes = Buffer.from(rest.join(""), "base64");
    const content = bytes.toString("utf8");
    if (content.includes("\0") || !Buffer.from(content, "utf8").equals(bytes)) throw no("That isn't a text file, so I leave it alone.");
    return { sum, at, content };
  }
  function edited(f: Raw, a: Args): string {
    const from = str(a.old_text);
    if (f.sum === "new") throw no("There is no such file.");
    if (!from) throw no("Which text should change?");
    const at = f.content.indexOf(from);
    if (at < 0) throw no("That text isn't in the file as it is now. Read it again.");
    if (f.content.indexOf(from, at + 1) >= 0) throw no("That text is in the file more than once. Give more of what is around it.");
    return f.content.slice(0, at) + str(a.new_text) + f.content.slice(at + from.length);
  }
  function written(f: Raw, a: Args): string {
    if (f.sum !== "new" && a.replace !== true) throw no("That file is there already. Change a piece of it with edit_file, or replace all of it with replace: true.");
    return str(a.content);
  }
  /** What a file is about to say, checked: [hidden] is how a password was shown, and written back it would take the password's place. */
  function sound(...texts: string[]): void {
    shown(...texts);
    if (texts.slice(1).some((t) => t.includes("[hidden]"))) throw no("[hidden] stands for a password I can't see. Leave that part of the file as it is.");
  }
  const runArgs = (a: Args): Args => ({ command: str(a.command).trim(), ...(str(a.folder) ? { folder: str(a.folder) } : {}), ...(a.timeout_seconds !== undefined ? { timeoutSec: a.timeout_seconds } : {}) });
  const controlArgs = (a: Args): Args => ({ kind: a.kind ?? "service", name: a.name, action: a.action });
  /** Refuses what the scripts would, before anybody is asked. */
  const buildable = (op: OpName, a: Args) => { try { serverOps().build(op, a); } catch (e) { if (e instanceof serverOps().OpError) throw no(e.message); throw e; } };
  const named = (userId: string, a: Args) => { if (!str(a.server)) throw no("Say which server, by its name."); return all().pick(userId, a.server); };

  /** Starts a change and stays a little: most end in seconds, and a long one goes on without us. */
  async function change(r: ServerRow, op: OpName, args: Args, began: number): Promise<string> {
    const s = all();
    const run = s.run(r, op, args);
    const end = await s.wait(run, WAIT_MS - (Date.now() - began));
    if (!end) return `It is still running on ${r.name}. So far it said:\n${cutStart(run.soFar) || "nothing"}\nLook again with command_output.`;
    const said = text(r, end);
    return `It ended well on ${r.name}${end.kind === "done" ? ` after ${took(end.ms)}` : ""}.\n${cutStart(said) || "It printed nothing."}`;
  }

  /** The exact change, in words. A file is looked at first: an edit that can't be made is not asked for. */
  async function asked(userId: string, name: string, a: Args): Promise<string> {
    const r = await named(userId, a);
    all().ready(r, true);
    if (name === "run_command") {
      const args = runArgs(a);
      shown(str(args.command), str(args.folder));
      buildable("run", args);
      return `On ${r.name}${args.folder ? `, in ${str(args.folder)}` : ""}, run: ${oneLine(str(args.command))}`;
    }
    if (name === "control_service") {
      const args = controlArgs(a);
      buildable("control", args);
      const verb = { restart: "Restart", reload: "Reload", start: "Start", stop: "Stop" }[str(a.action)] ?? "Change";
      return `${verb} the ${str(args.kind)} ${str(a.name)} on ${r.name}`;
    }
    if (name === "edit_file") {
      sound(str(a.old_text), str(a.new_text), str(a.path));
      const f = await raw(r, str(a.path), PEEK_MS);
      edited(f, a);
      const to = str(a.new_text);
      return `On ${r.name}, in ${f.at}, ${to ? `change: ${oneLine(str(a.old_text))} → to: ${oneLine(to)}` : `take out: ${oneLine(str(a.old_text))}`}`;
    }
    sound("", str(a.content), str(a.path));
    const f = await raw(r, str(a.path), PEEK_MS);
    written(f, a);
    return `On ${r.name}, ${f.sum === "new" ? "make the file" : "replace all of"} ${f.at}${str(a.content) ? ` with: ${oneLine(str(a.content))}` : ", left empty"}`;
  }

  return {
    tools: () => [...TOOLS],

    async preview(userId, name, a) {
      if (!TOOLS.find((t) => t.name === name && t.risk === "destructive")) return undefined;
      // Anything but "rejected" would have the hub show its own card, which cuts long words short: no card is better than half of one.
      try { return card(await asked(userId, name, a)); } catch (e) { throw e instanceof ConnectorError ? no(e.message) : e instanceof Error ? no("I couldn't check that on the server just now.") : e; }
    },

    async call(userId, name, a): Promise<CallOutcome> {
      const s = all();
      const began = Date.now();
      const ok = (t: string): CallOutcome => ({ ok: true, text: t || "Nothing to show." });
      switch (name) {
        case "list_servers": {
          const rows = await s.list(userId);
          return ok(rows.map((v) => `${v.name}: ${v.os || "system not known yet"}, ${v.online ? (v.how === "ssh" ? "reached over SSH" : "connected") : v.how === "ssh" ? "not let in yet" : "not connected now"}${v.lookOnly ? ", looking only" : ""}`).join("\n"));
        }
        case "server_health": return ok(cutEnd(await look(await s.pick(userId, a.server), "health", {})));
        case "list_services": return ok(cutEnd(await look(await s.pick(userId, a.server), "services", {})));
        case "read_logs": return ok(cutStart(await look(await s.pick(userId, a.server), "logs", { from: a.from, name: a.name, lines: a.lines, find: a.find })));
        case "list_folder": return ok(cutEnd(await look(await s.pick(userId, a.server), "list", { path: a.path })));
        case "read_file": return ok(cutEnd(await look(await s.pick(userId, a.server), "read", { path: a.path, from: a.from, lines: a.lines })));
        case "find_text": return ok(cutEnd(await look(await s.pick(userId, a.server), "find", { path: a.path, text: a.text })));
        case "command_output": {
          const r = await s.pick(userId, a.server);
          const run = s.runs.lastCommand(userId, r.id);
          if (!run) return ok(`I have run nothing on ${r.name} in the last hour.`);
          const end = await s.wait(run, 8_000);
          if (!end) return ok(`Still running after ${took(Date.now() - run.startedAt)}. So far:\n${cutStart(run.soFar) || "It has printed nothing."}`);
          if (end.kind !== "done") return ok(end.kind === "lost" ? "The connection was lost while it ran. It may have finished or not." : end.message);
          return ok(`${end.timedOut ? "It ran out of time and was stopped" : `It ended after ${took(end.ms)}, exit code ${end.code}${end.code ? " (it failed)" : ""}`}:\n${cutStart(end.text) || "It printed nothing."}`);
        }
        case "run_command": { const args = runArgs(a); shown(str(args.command), str(args.folder)); return ok(await change(await named(userId, a), "run", args, began)); }
        case "control_service": return ok(await change(await named(userId, a), "control", controlArgs(a), began));
        case "edit_file":
        case "write_file": {
          const r = await named(userId, a);
          s.ready(r, true);
          if (name === "edit_file") sound(str(a.old_text), str(a.new_text), str(a.path)); else sound("", str(a.content), str(a.path));
          const f = await raw(r, str(a.path), PEEK_MS);
          const content = name === "edit_file" ? edited(f, a) : written(f, a);
          return ok(await change(r, "write", { path: f.at, content, sum: f.sum }, began));
        }
        default: throw new ConnectorError("unknown_tool", "My servers doesn't have that action.");
      }
    },
  };
}
