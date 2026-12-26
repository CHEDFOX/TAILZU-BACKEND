// x0-server: this machine, connected to X0 Bot as one of the person's servers. The one line in the app (GET /server.sh) puts it here.
//
//   x0-server connect    a code to approve in X0 Bot, then the service that keeps the connection up.
//                        --name <name>   --look-only (X0 may look and never change anything)   --no-service
//   x0-server run        the connection itself, in the foreground (what the service runs)
//   x0-server status     is it connected, as what, may X0 change things
//   x0-server remove     takes this server out of X0 and the service off this machine
//
// X0's own server hands these files out as one (tulmi/src/routes/servers/serverTool.ts). Nothing here needs anything but Node 20.

"use strict";

const os = require("os");
const path = require("path");
const { createClient, redact } = require("./client.cjs");
const { startLink, waitForApproval } = require("./link.cjs");
const keep = require("./keep.cjs");
const { createService, REMOVED } = require("./service.cjs");
const { createAgent } = require("./agent.cjs");

const USAGE = "x0-server connect [--name <name>] [--look-only] [--no-service] | run | status | remove";
const WHY = {
  denied: "It was turned down in X0 Bot. Nothing was connected.",
  expired: "The code ran out before it was approved. Run this again for a new one.",
  used: "That code was already used. Run this again for a new one.",
  failed: "It didn't go through. Run this again to try once more.",
};
const SCRIPT = path.resolve(process.argv[1] || __filename);

/** What X0 has for the key kept here, or null when it no longer takes it. Rejects when X0 can't be asked. */
async function self(kept) {
  try { return await createClient({ server: kept.server, token: kept.token }).get("/v1/servers/self", { timeoutMs: 15_000 }); } catch (err) {
    if (err.status === 401 || err.status === 410) return null;
    throw err;
  }
}

function startService({ out, service, args }) {
  if (args.noService) { out.line("Connected. Keep this running for X0 to reach this server:"); out.line("  x0-server run"); return 0; }
  if (!service.available()) {
    out.line("This server has no systemd to keep the connection up. Have whatever starts your programs run this:");
    out.line(`  ${process.execPath} ${SCRIPT} run`);
    return 0;
  }
  const r = service.install({ node: process.execPath, script: SCRIPT });
  if (!r.ok) { out.error(`The service couldn't be started: ${r.message}. Until it is, run: x0-server run`); return 1; }
  out.good("X0 Bot can reach this server now. It stays connected after a restart.");
  if (r.message) out.note(r.message);
  out.line("To take it out: remove it in X0 Bot, or run x0-server remove.");
  return 0;
}

async function connect({ server, out, env, args, service }) {
  const had = keep.read(env);
  if (had) {
    let mine;
    try { mine = await self(had); } catch (err) { out.error(err.message); return 1; }
    if (mine) {
      out.line(`This server is already in X0 Bot as ${mine.name}.`);
      if (args.lookOnly && !had.lookOnly) { keep.write(env, { ...had, lookOnly: true }); out.line("X0 may now only look."); }
      return startService({ out, service, args });
    }
    keep.forget(env);
  }
  const client = createClient({ server });
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  process.once("SIGINT", stop);
  try {
    const link = await startLink(client, { kind: "server", deviceName: args.name || os.hostname(), signal: ctl.signal });
    const where = String(link.deviceUrl || "https://x0bot.com/device").replace(/^https?:\/\//, "").replace(/\/+$/, "");
    out.line(`To connect this server, open ${where} and enter the code`);
    out.code(link.code);
    if (link.deviceUrlWithCode) out.line(`(or open ${link.deviceUrlWithCode})`);
    // Said before the yes, on the machine it is about: what this account may do is what X0 will be able to do.
    const who = os.userInfo().username;
    out.line(args.lookOnly ? "X0 will be able to look around this server, and to change nothing." : `X0 will be able to do what ${who} can do here. It asks you before every change.`);
    out.line("Waiting for you to approve it in X0 Bot…");
    const r = await waitForApproval(client, link, { signal: ctl.signal });
    if (r.status !== "approved") { out.error(WHY[r.status] || WHY.failed); return 1; }
    keep.write(env, { server, id: r.serverId, token: r.serverToken, lookOnly: !!args.lookOnly });
  } catch (err) {
    if (err.code === "cancelled") { out.line("Cancelled. Nothing was connected."); return 0; }
    out.error(err.message);
    return 1;
  } finally { process.removeListener("SIGINT", stop); }
  return startService({ out, service, args });
}

async function run({ out, env }) {
  const kept = keep.read(env);
  if (!kept) { out.error("This server isn't connected to X0 Bot. Run: x0-server connect"); return REMOVED; }
  const agent = createAgent({ server: kept.server, token: kept.token, lookOnly: kept.lookOnly === true, osName: keep.osName(), env, log: (l) => out.line(l) });
  const stop = () => agent.stop();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const why = await agent.run();
  if (why !== "removed") return 0;
  keep.forget(env);
  out.line("This server was taken out of X0 Bot. Run x0-server connect to put it back.");
  return REMOVED;
}

async function status({ out, env, service }) {
  const kept = keep.read(env);
  if (!kept) { out.line("This server isn't connected to X0 Bot. Run: x0-server connect"); return 1; }
  let mine;
  try { mine = await self(kept); } catch (err) { out.error(err.message); return 1; }
  if (!mine) { out.line("This server was taken out of X0 Bot. Run x0-server connect to put it back."); return 1; }
  out.line(`In X0 Bot as ${mine.name}`);
  out.line(mine.online ? "Connected now" : "Not connected now");
  out.line(kept.lookOnly || mine.lookOnly ? "X0 may only look" : "X0 may make changes, and asks you before each one");
  if (service.installed()) out.line(`Service ${service.name}: ${service.state()} (its log: ${service.logs()})`);
  return mine.online ? 0 : 1;
}

async function remove({ out, env, service }) {
  const kept = keep.read(env);
  if (kept) {
    try { await createClient({ server: kept.server, token: kept.token }).request("DELETE", "/v1/servers/self", undefined, { timeoutMs: 15_000 }); } catch (err) {
      // Gone already is what was wanted. Otherwise it stays on the person's list, so they are told: the key here goes all the same.
      if (err.status !== 401 && err.status !== 410) out.note(`X0 couldn't be told (${err.message}) Remove it in X0 Bot as well.`);
    }
  }
  const off = service.remove();
  const gone = keep.forget(env);
  out.line(off || gone ? `This server is no longer connected to X0 Bot. ${keep.fileOf(env)} is deleted.` : "This server wasn't connected to X0 Bot.");
  return 0;
}

const WAYS = { connect, run, status, remove };

/** The words after x0-server, or null for a line that can't be used. */
function parse(argv) {
  const [sub, ...rest] = argv;
  if (!Object.hasOwn(WAYS, sub || "")) return null;
  const args = { sub, name: "", lookOnly: false, noService: false };
  for (let i = 0; i < rest.length; i++) {
    if (sub !== "connect") return null;
    if (rest[i] === "--look-only") args.lookOnly = true;
    else if (rest[i] === "--no-service") args.noService = true;
    else if (rest[i] === "--name" && rest[i + 1]) args.name = rest[++i];
    else return null;
  }
  return args;
}

/** Where X0 is: X0_SERVER (server.sh sets it), over https, or plain http on this machine alone. */
function serverUrl(env) {
  const raw = String(env.X0_SERVER || "https://api.x0bot.com").trim().replace(/\/+$/, "");
  let u = null;
  try { u = new URL(raw); } catch { /* said below */ }
  if (!u || (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)))) throw new Error("X0_SERVER must be an https:// address.");
  return raw;
}

function printer(env) {
  const colour = process.stdout.isTTY && !env.NO_COLOR && env.TERM !== "dumb";
  const paint = (n) => (s) => (colour ? `\u001b[${n}m${s}\u001b[0m` : s);
  const say = (s) => process.stdout.write(`${redact(s)}\n`);
  return { line: say, note: (s) => say(paint(2)(s)), good: (s) => say(paint(32)(s)), error: (s) => process.stderr.write(`${redact(s)}\n`), code: (s) => process.stdout.write(`  ${paint("1;36")(s)}\n`) };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const out = printer(env);
  const args = parse(argv);
  if (!args) { out.error(`Use: ${USAGE}`); return 2; }
  if (process.platform !== "linux" && args.sub !== "status") { out.error("Only a Linux server can be connected for now."); return 1; }
  try { return await WAYS[args.sub]({ server: serverUrl(env), out, env, args, service: createService({ env }) }); } catch (err) { out.error(err && err.message ? err.message : String(err)); return 1; }
}

module.exports = { main, parse };
