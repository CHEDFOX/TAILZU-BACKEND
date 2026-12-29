/**
 * A SERVER X0 CONNECTS IN TO, for one where nothing can be installed (how "ssh").
 *
 *   newKey()        a key pair of this server's own: the private half is kept encrypted, the public one goes in its authorized_keys
 *   readKey(…)      a private key the person pasted, checked before it is kept
 *   checkHost(…)    the address is one people's servers can be at
 *   sshRun(…)       connect, run one script, let go. A connection is never kept between two jobs
 *
 * WHERE: the name is looked up here and every address it has must be a public one, then THAT address is dialled, so a name that
 * answers differently a moment later leads nowhere (connectors/egress.ts says why). X0's own network is never reached this way.
 *
 * WHO ANSWERS: the server's key is kept from the first check and is asked for by its kind from then on. Another key stops everything
 * before the private key is used. No password sign-in, no agent, no forwarding.
 */
import { createHash } from "node:crypto";
import dns from "node:dns";
import { isIP } from "node:net";
import ssh2, { type ConnectConfig, type ServerHostKeyAlgorithm } from "ssh2";
import { ConnectorError } from "../connectors/state.js";
import { isBlockedAddress } from "../connectors/egress.js";
import { serverOutput, type Built } from "./ops.js";
import type { RunEnd } from "./runs.js";

const { Client, utils } = ssh2;
const CONNECT_MS = 10_000;
const RAW_MAX = 512 * 1024;
const COMMENT = "x0bot";

export interface SshKey { key: string; passphrase?: string }
export interface SshTarget { host: string; port: number; username: string; secret: SshKey; hostKey: string | null }

/** Tests reach their own server on 127.0.0.1. Refused anywhere else, as egress.ts's hooks are. */
let allowed: ReadonlySet<string> = new Set();
export function allowSshForTests(ips: string[]): void {
  if (ips.length && !process.env.VITEST) throw new Error("allowSshForTests is for tests only");
  allowed = new Set(ips);
}

const no = (message: string) => new ConnectorError("rejected", message);

export function newKey(): { secret: SshKey; publicKey: string } {
  const k = utils.generateKeyPairSync("ed25519", { comment: COMMENT });
  return { secret: { key: k.private }, publicKey: k.public.trim() };
}

export function readKey(key: string, passphrase?: string): { secret: SshKey; publicKey: string } {
  const read = utils.parseKey(key.trim() + "\n", passphrase || undefined);
  if (read instanceof Error) {
    throw no(/passphrase|encrypted|decrypt|integrity/i.test(read.message) ? "That key is locked. Its passphrase is missing or wrong." : "That isn't a private key I can read. Paste all of it, from the BEGIN line to the END line.");
  }
  const one = Array.isArray(read) ? read[0]! : read;
  if (!one.isPrivateKey()) throw no("That's the public half of a key. I need the private one, or let me make a key instead.");
  return { secret: { key: key.trim() + "\n", ...(passphrase ? { passphrase } : {}) }, publicKey: `${one.type} ${one.getPublicSSH().toString("base64")} ${COMMENT}` };
}

export const fingerprint = (hostKey: string): string => `SHA256:${createHash("sha256").update(Buffer.from(hostKey, "base64")).digest("base64").replace(/=+$/, "")}`;

/** The address to dial for a host, or the sentence that says why not. */
export async function checkHost(host: string): Promise<string> {
  let ips: string[];
  try { ips = isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address); } catch { throw no(`I can't find ${host}. Check the address.`); }
  if (!ips.length) throw no(`I can't find ${host}. Check the address.`);
  if (ips.some((ip) => !allowed.has(ip) && isBlockedAddress(ip))) throw no("That address is inside a private network, and I can only reach servers on the internet. Connect it with the one-line command instead.");
  return ips[0]!;
}

/** The kinds of host key to ask for, given the one kept: a server with several must show the same one again. */
function kindOf(hostKey: string): ServerHostKeyAlgorithm[] {
  const b = Buffer.from(hostKey, "base64");
  const type = b.subarray(4, 4 + b.readUInt32BE(0)).toString("latin1");
  return (type === "ssh-rsa" ? ["rsa-sha2-512", "rsa-sha2-256"] : [type]) as ServerHostKeyAlgorithm[];
}

function words(err: Error & { level?: string; code?: string }, t: SshTarget, changed: boolean): string {
  if (changed) return `${t.host} shows a different key than before. That happens after a reinstall, and also when somebody is in between, so I stopped. If you reinstalled it, remove it here and add it again.`;
  if (err.level === "client-authentication") return `${t.host} didn't let me in as ${t.username}. Check that the key is in that account's authorized_keys.`;
  if (err.level === "client-timeout" || err.code === "ETIMEDOUT") return `${t.host} didn't answer. Check the address, the port, and its firewall.`;
  if (err.code === "ECONNREFUSED") return `Nothing takes SSH connections on ${t.host}, port ${t.port}.`;
  return `I couldn't connect to ${t.host}.`;
}

export interface SshJob { end: Promise<RunEnd>; stop(): void }

/**
 * Runs one built script. `end` never rejects: what went wrong before the script was handed over is "refused" (nothing ran there), and a
 * connection that went after that is "lost".
 */
export function sshRun(t: SshTarget, built: Built, o: { raw?: boolean; onText?: (s: string) => void; onHostKey?: (hostKey: string) => void } = {}): SshJob {
  const client = new Client();
  let stopIt = () => { client.end(); };
  const began = Date.now();
  const end = (async (): Promise<RunEnd> => {
    let ip: string;
    try { ip = await checkHost(t.host); } catch (e) { return { kind: "refused", message: (e as Error).message }; }
    return new Promise<RunEnd>((resolve) => {
      let handed = false;
      let changed = false;
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const settle = (r: RunEnd) => { if (settled) return; settled = true; clearTimeout(timer); client.end(); setTimeout(() => client.destroy(), 2000).unref(); resolve(r); };
      stopIt = () => { stopped = true; if (!handed) settle({ kind: "refused", message: "It was stopped before it began." }); };

      client.on("ready", () => {
        // `timeout` ends the script on the server itself, connection or no connection. The outer sh is for a login shell that isn't one.
        const secs = built.timeoutSec;
        const command = `sh -c 'if command -v timeout >/dev/null 2>&1; then exec timeout -k 5 ${secs} sh -s; else exec sh -s; fi'`;
        client.exec(command, (err, stream) => {
          if (err) { settle({ kind: "refused", message: `${t.host} let me in and wouldn't run anything for ${t.username}.` }); return; }
          handed = true;
          const out = o.raw ? null : serverOutput().collector({ onText: o.onText });
          let bytes = "";
          const take = (s: string) => { if (out) out.write(s); else if (bytes.length < RAW_MAX) bytes += s; };
          stream.setEncoding("utf8").on("data", take);
          stream.stderr.setEncoding("utf8").on("data", take);
          const finish = (code: number, timedOut = false) => { out?.end(); settle({ kind: "done", code, ms: Date.now() - began, timedOut, stopped, text: out ? out.text() : bytes }); };
          let code: number | null = null;
          stream.on("error", () => { /* "close" comes after it and says how it ended */ });
          stream.on("exit", (c: number | null) => { code = c ?? 143; setTimeout(() => finish(code!, !stopped && code === 124), 1500).unref(); });
          stream.on("close", () => { if (code === null) settle({ kind: "lost" }); else finish(code, !stopped && code === 124); });
          stopIt = () => { stopped = true; try { stream.signal("TERM"); } catch { /* gone */ } setTimeout(() => settle({ kind: "lost" }), 8000).unref(); };
          timer = setTimeout(() => settle({ kind: "lost" }), (secs + 15) * 1000);
          stream.end(built.script);
        });
      });
      client.on("error", (err) => settle(handed ? { kind: "lost" } : { kind: "refused", message: words(err, t, changed) }));
      client.on("close", () => settle(handed ? { kind: "lost" } : { kind: "refused", message: `${t.host} ended the connection.` }));
      const config: ConnectConfig = {
        host: ip, port: t.port, username: t.username, privateKey: t.secret.key, passphrase: t.secret.passphrase, readyTimeout: CONNECT_MS, keepaliveInterval: 15_000, keepaliveCountMax: 3,
        ...(t.hostKey ? { algorithms: { serverHostKey: kindOf(t.hostKey) } } : {}),
        hostVerifier: (key: Buffer) => {
          const shown = key.toString("base64");
          if (t.hostKey && shown !== t.hostKey) { changed = true; return false; }
          if (!t.hostKey) o.onHostKey?.(shown);
          return true;
        },
      };
      try { client.connect(config); } catch { settle({ kind: "refused", message: `I couldn't use the key for ${t.host}. Remove it here and add it again.` }); }
    });
  })();
  return { end, stop: () => stopIt() };
}
