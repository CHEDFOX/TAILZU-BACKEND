/**
 * A PERSON'S SERVERS (docs/servers.md): connected with one line on the server (how "agent": x0-server dials out and stays) or over SSH (how
 * "ssh": X0 dials in for each job), and then the same thing to everybody above this file.
 *
 *   pair           a code approved in the app (auth/deviceLink.ts kind "server") becomes a server and its key, said once
 *   addSsh, check  the other way in: a key made or pasted, then the first connection
 *   list, rename, setLookOnly, remove
 *   run            one job on one of them; the tools (connector.ts) are its only caller
 *
 * LOOKING ONLY is held in three places: the connector says no before the person is asked, run() says no here, and an agent told
 * --look-only on its own machine says no there.
 *
 * With their first server the person's app list gets "My servers" (a connection like any app's, so the bots' tools, the approvals and
 * the audit are the ones every app has); with the last one gone it goes.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { getConfig } from "../config.js";
import { decrypt, encrypt } from "../connectors/crypto.js";
import { ConnectorError } from "../connectors/state.js";
import { connectorStore, type ConnectorStore } from "../connectors/store.js";
import { AgentLinks, type Socket } from "./links.js";
import { serverOps, serverOutput, type OpName } from "./ops.js";
import { RunBook, type Run, type RunEnd } from "./runs.js";
import { fingerprint, newKey, readKey, checkHost, sshRun, type SshKey, type SshTarget } from "./ssh.js";
import { NameTaken, serverStore, type How, type ServerRow, type ServerStore } from "./store.js";

/** The app these are, in the catalog (connectors/catalog.ts SERVERS_DEF). */
export const SERVERS_ID = "my-servers";
export const SERVER_KEY_RE = /^xsv_[A-Za-z0-9_-]{43}$/;
export const SERVERS_MAX = 20;
const NAME_MAX = 48;
/** Jobs open on one server at once. */
const OPEN_MAX = 6;
/** last_seen_at is written no more often than this. */
const SEEN_MS = 5 * 60_000;

export interface ServerView {
  id: string;
  name: string;
  how: How;
  /** agent: connected right now. ssh: it let X0 in the last time it was tried. */
  online: boolean;
  lookOnly: boolean;
  /** Looking only was chosen on the server itself, so it is changed only there. */
  lookOnlyThere: boolean;
  os: string;
  createdAt: number;
  lastSeenAt: number | null;
  /** ssh only. `publicKey` is what goes into authorized_keys; `fingerprint` the server's own key, once seen. */
  ssh?: { address: string; publicKey: string; ready: boolean; fingerprint?: string };
}

export interface ServersDeps {
  store: ServerStore;
  connections: Pick<ConnectorStore, "getConnection" | "upsertConnection" | "deleteConnection">;
  /** Their first server was connected: something may have been waiting for one (botsBots/needs.ts). */
  onFirst?: (userId: string) => void;
  /** Something about their servers changed: an open screen shows it. */
  onChange?: (userId: string) => void;
  now?: () => number;
  backMs?: number;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const no = (code: string, message: string) => new ConnectorError(code, message);

/** A name as it is shown and said: one line, nothing invisible. Empty when nothing is left. */
export function cleanName(raw: unknown): string {
  return serverOutput().clean(String(raw ?? "").slice(0, 400)).replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}
const HOST_RE = /^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+\.?$/;
const USER_RE = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/;

export function createServers(d: ServersDeps) {
  const now = d.now ?? Date.now;
  const runs = new RunBook(now);
  /** Who owns a connected server, for the changes its socket brings. */
  const owner = new Map<string, string>();
  const seen = new Map<string, number>();
  const sshStop = new Map<string, () => void>();
  const open = new Map<string, number>();
  const changed = (id: string) => { const u = owner.get(id); if (u) d.onChange?.(u); };
  const links = new AgentLinks({
    runs, backMs: d.backMs,
    onHello: (id, info) => { void d.store.patch(id, { os: info.os, ready: true, lastSeenAt: now() }).catch(() => {}); seen.set(id, now()); },
    onChange: (id, online) => { if (!online) void d.store.patch(id, { lastSeenAt: now() }).catch(() => {}); changed(id); },
  });

  const lookOnly = (r: ServerRow) => r.lookOnly || links.info(r.id)?.lookOnly === true;
  const view = (r: ServerRow): ServerView => ({
    id: r.id, name: r.name, how: r.how, online: r.how === "agent" ? links.online(r.id) : r.ready, lookOnly: lookOnly(r), lookOnlyThere: links.info(r.id)?.lookOnly === true,
    os: r.os ?? "", createdAt: r.createdAt, lastSeenAt: r.lastSeenAt,
    ...(r.how === "ssh" ? { ssh: { address: `${r.username}@${r.host}${r.port === 22 ? "" : `:${r.port}`}`, publicKey: r.publicKey ?? "", ready: r.ready, ...(r.hostKey ? { fingerprint: fingerprint(r.hostKey) } : {}) } } : {}),
  });
  const mine = async (userId: string, id: string): Promise<ServerRow> => {
    const r = /^[0-9a-f-]{36}$/i.test(id) ? await d.store.get(userId, id) : null;
    if (!r) throw no("not_found", "That server isn't there any more.");
    return r;
  };

  /** The name asked for, or the next free one ("web-1 2"). */
  async function freeName(userId: string, want: string): Promise<string> {
    const had = await d.store.list(userId);
    if (had.length >= SERVERS_MAX) throw no("too_many", `You can have ${SERVERS_MAX} servers. Remove one first.`);
    const taken = new Set(had.map((r) => r.name.toLowerCase()));
    const base = want || "Server";
    for (let i = 1; i <= SERVERS_MAX + 1; i++) {
      const name = i === 1 ? base : `${base.slice(0, NAME_MAX - 3)} ${i}`;
      if (!taken.has(name.toLowerCase())) return name;
    }
    return `Server ${randomBytes(3).toString("hex")}`;
  }
  async function added(userId: string): Promise<void> {
    const c = await d.connections.getConnection(userId, SERVERS_ID);
    if (!c?.tokensEnc) {
      // "send": an app that may act. Every change here is a "destructive" one, which asks each time whatever the level is.
      await d.connections.upsertConnection(userId, SERVERS_ID, { level: "send", tokensEnc: encrypt(JSON.stringify({ servers: true })) });
      d.onFirst?.(userId);
    }
    d.onChange?.(userId);
  }
  const blank = (userId: string): Omit<ServerRow, "name" | "how"> => ({
    id: randomUUID(), userId, tokenHash: null, host: null, port: null, username: null, secretEnc: null, publicKey: null, hostKey: null, lookOnly: false, os: null, ready: false,
    createdAt: now(), lastSeenAt: null, removedAt: null,
  });

  const target = (r: ServerRow): SshTarget => {
    let secret: SshKey;
    try { secret = JSON.parse(decrypt(r.secretEnc ?? "")) as SshKey; } catch { throw no("rejected", `The key for ${r.name} can't be read any more. Remove it and add it again.`); }
    return { host: r.host!, port: r.port!, username: r.username!, secret, hostKey: r.hostKey };
  };

  return {
    runs,

    async list(userId: string): Promise<ServerView[]> {
      const rows = await d.store.list(userId);
      for (const r of rows) owner.set(r.id, userId);
      return rows.map(view);
    },

    // --- connecting -------------------------------------------------------------------------------------------------------

    /** The approved `x0-server connect`: its server and its key. The key is in this answer only; the table keeps its hash. */
    async pair(userId: string, name: string): Promise<{ token: string; id: string }> {
      const token = `xsv_${randomBytes(32).toString("base64url")}`;
      const row: ServerRow = { ...blank(userId), name: await freeName(userId, cleanName(name)), how: "agent", tokenHash: sha256(token) };
      await d.store.insert(row);
      await added(userId);
      return { token, id: row.id };
    },

    /** Whose key this is. "removed": it was good once, and its agent should stop. */
    async byKey(authorization: string | undefined): Promise<ServerRow | "removed" | null> {
      const token = authorization?.replace(/^Bearer\s+/i, "").trim() ?? "";
      if (!SERVER_KEY_RE.test(token)) return null;
      const r = await d.store.byToken(sha256(token));
      return r && r.removedAt !== null ? "removed" : r;
    },
    attach(row: ServerRow, socket: Socket) { owner.set(row.id, row.userId); return links.attach(row.id, row.name, socket); },
    viewOf: view,
    /** Lets go of a socket whose server was taken out while it was dialling. */
    dropLink(id: string): void { links.remove(id); owner.delete(id); },

    async addSsh(userId: string, o: { name?: unknown; host?: unknown; port?: unknown; username?: unknown; key?: unknown; passphrase?: unknown }): Promise<ServerView> {
      const host = String(o.host ?? "").trim().replace(/^\[|\]$/g, "").toLowerCase();
      if (!isIP(host) && !HOST_RE.test(host)) throw no("rejected", "Type the server's address: a name like web.example.com, or its IP.");
      const port = o.port === undefined || o.port === "" ? 22 : Number(o.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw no("rejected", "The port is a number. SSH is usually on 22.");
      const username = String(o.username ?? "").trim();
      if (!USER_RE.test(username)) throw no("rejected", "Type the account to sign in as, like root or deploy.");
      await checkHost(host);
      const pasted = typeof o.key === "string" && o.key.trim() ? o.key : "";
      if (pasted.length > 20_000) throw no("rejected", "That's too long for a key.");
      const k = pasted ? readKey(pasted, typeof o.passphrase === "string" ? o.passphrase : undefined) : newKey();
      const row: ServerRow = { ...blank(userId), name: await freeName(userId, cleanName(o.name) || host), how: "ssh", host, port, username, secretEnc: encrypt(JSON.stringify(k.secret)), publicKey: k.publicKey };
      await d.store.insert(row);
      d.onChange?.(userId);
      return view(row);
    },

    /** The first connection to an SSH server, and any later "try it": keeps its key, and what it runs. */
    async check(userId: string, id: string): Promise<ServerView> {
      const r = await mine(userId, id);
      if (r.how !== "ssh") return view(r);
      let shown: string | null = null;
      const script = '[ -r /etc/os-release ] && . /etc/os-release; echo "x0:${PRETTY_NAME:-$(uname -sr)}"\n';
      const end = await sshRun(target(r), { script, change: false, timeoutSec: 10 }, { onHostKey: (k) => { shown = k; } }).end;
      const os = end.kind === "done" ? /^x0:(.*)$/m.exec(end.text)?.[1] : undefined;
      if (os === undefined) throw no("rejected", end.kind === "refused" ? end.message : `${r.name} let me in, but nothing I ran there answered.`);
      const patch = { ready: true, os: os.slice(0, 80), lastSeenAt: now(), ...(shown && !r.hostKey ? { hostKey: shown } : {}) };
      await d.store.patch(r.id, patch);
      await added(userId);
      return view({ ...r, ...patch });
    },

    // --- looking after them -----------------------------------------------------------------------------------------------

    async rename(userId: string, id: string, raw: unknown): Promise<ServerView> {
      const r = await mine(userId, id);
      const name = cleanName(raw);
      if (!name) throw no("rejected", "Give it a name.");
      try { await d.store.patch(r.id, { name }); } catch (e) { if (e instanceof NameTaken) throw no("rejected", e.message); throw e; }
      d.onChange?.(userId);
      return view({ ...r, name });
    },
    async setLookOnly(userId: string, id: string, on: boolean): Promise<ServerView> {
      const r = await mine(userId, id);
      await d.store.patch(r.id, { lookOnly: on });
      d.onChange?.(userId);
      return view({ ...r, lookOnly: on });
    },
    async remove(userId: string, id: string): Promise<void> {
      const r = await mine(userId, id);
      await d.store.patch(r.id, { removedAt: now(), secretEnc: null });
      links.remove(r.id);
      for (const [runId, stop] of [...sshStop]) if (runId.startsWith(`${r.id}/`)) stop();
      runs.dropServer(r.id);
      owner.delete(r.id);
      if (!(await d.store.list(userId)).length) await d.connections.deleteConnection(userId, SERVERS_ID);
      d.onChange?.(userId);
    },

    // --- working on one ---------------------------------------------------------------------------------------------------

    /** The server they mean: by name, or the only one there is. */
    async pick(userId: string, name: unknown): Promise<ServerRow> {
      const rows = await d.store.list(userId);
      if (!rows.length) throw no("rejected", "You haven't connected a server yet.");
      const all = rows.map((r) => r.name).join(", ");
      if (name === undefined || name === null || name === "") {
        if (rows.length === 1) return rows[0]!;
        throw no("rejected", `Which server? You have ${all}.`);
      }
      const want = String(name).trim().toLowerCase();
      const hit = rows.find((r) => r.name.toLowerCase() === want);
      if (!hit) throw no("rejected", `You don't have a server called ${cleanName(name) || "that"}. You have ${all}.`);
      return hit;
    },
    lookOnly,
    /** Throws the sentence for why a job can't be started on it now. */
    ready(r: ServerRow, change: boolean): void {
      if (change && lookOnly(r)) throw no("rejected", `${r.name} is set to looking only, so I can't change anything there.`);
      if (r.how === "agent" && !links.online(r.id)) throw no("rejected", `${r.name} isn't connected right now. On the server, run x0-server status.`);
      if (r.how === "ssh" && !r.ready) throw no("rejected", `${r.name} hasn't let me in yet. Finish connecting it in Connected apps, My servers.`);
    },

    /** Starts one job. The run ends by itself, however long that takes; runs.wait() is how long the caller stays. */
    run(r: ServerRow, op: OpName, args: Record<string, unknown>): Run {
      let built;
      // Built here for an agent too, though the agent builds its own: what can't be done is said before anything is sent.
      try { built = serverOps().build(op, args); } catch (e) { if (e instanceof serverOps().OpError) throw no("rejected", e.message); throw e; }
      this.ready(r, built.change);
      const n = open.get(r.id) ?? 0;
      if (n >= OPEN_MAX) throw no("rejected", `${r.name} is busy with ${n} things I started. Wait for one to end.`);
      open.set(r.id, n + 1);
      const run = runs.open(r.userId, r.id, op);
      const t = now();
      if (t - (seen.get(r.id) ?? 0) > SEEN_MS) { seen.set(r.id, t); void d.store.patch(r.id, { lastSeenAt: t }).catch(() => {}); }
      if (r.how === "agent") {
        if (!links.start(run, args)) runs.close(run, { kind: "refused", message: `${r.name} isn't connected right now.` });
      } else {
        try {
          const job = sshRun(target(r), built, { raw: op === "raw", onText: (s) => runs.print(run, s) });
          sshStop.set(`${r.id}/${run.id}`, job.stop);
          void job.end.then((end) => runs.close(run, end));
        } catch (e) { runs.close(run, { kind: "refused", message: (e as Error).message }); }
      }
      void run.ended.then(() => { sshStop.delete(`${r.id}/${run.id}`); open.set(r.id, Math.max(0, (open.get(r.id) ?? 1) - 1)); });
      return run;
    },
    stop(run: Run): void { links.stop(run); sshStop.get(`${run.serverId}/${run.id}`)?.(); },
    wait: (run: Run, ms: number): Promise<RunEnd | null> => runs.wait(run, ms),
    close(): void { links.closeAll(); for (const stop of sshStop.values()) stop(); },
  };
}
export type Servers = ReturnType<typeof createServers>;

let one: Servers | null = null;
let hooks: Pick<ServersDeps, "onFirst" | "onChange"> = {};
/** What the rest of the server wants to hear (server.ts sets it once; kept apart so this file needs neither the bots nor the live bus). */
export function setServerHooks(h: Pick<ServersDeps, "onFirst" | "onChange">): void { hooks = h; }
/** On when SERVERS and CONNECTORS are, and there is a key to keep secrets with. */
export function serversOn(): boolean {
  const cfg = getConfig();
  return cfg.SERVERS && cfg.CONNECTORS && Buffer.from(cfg.CONNECTOR_TOKEN_KEY ?? "", "base64").length === 32;
}
/** The real service, or null while the feature is off. */
export function servers(): Servers | null {
  if (!serversOn()) return null;
  return (one ??= createServers({ store: serverStore(), connections: connectorStore(), onFirst: (u) => hooks.onFirst?.(u), onChange: (u) => hooks.onChange?.(u) }));
}
export function setServersForTests(s: Servers | null): void { one = s; }
