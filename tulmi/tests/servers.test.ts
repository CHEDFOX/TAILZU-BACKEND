import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import WebSocket from "ws";
import ssh2 from "ssh2";

// A person's own servers (src/servers, docs/servers.md): the ways in, the tools, the routes. The "server" is this machine, in a folder of its own.
process.env.NODE_ENV = "test";
process.env.OPENROUTER_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.OPENAI_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.SERVERS = "true";
process.env.CONNECTORS = "true";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.PUBLIC_ORIGIN = "https://api.example.com";

const { createServers, serversOn, SERVERS_ID, setServersForTests } = await import("../src/servers/service.js");
const { memoryServerStore } = await import("../src/servers/store.js");
const { serverOps, serverOutput } = await import("../src/servers/ops.js");
const { serversConnector } = await import("../src/servers/connector.js");
const { allowSshForTests, newKey, readKey, checkHost } = await import("../src/servers/ssh.js");
const { MemoryConnectorStore } = await import("../src/connectors/store.js");
const { createConnectors } = await import("../src/connectors/index.js");
const { readIntent, nameServers } = await import("../src/connectors/intent.js");
const { WHOLE_MAX } = await import("../src/connectors/tasks.js");
const { approvalCard } = await import("../src/connectors/card.js");
const { liveFrom } = await import("../src/experience/bots/live.js");
const { createDeviceLinks, memoryLinkStore } = await import("../src/auth/deviceLink.js");
const { registerServerRoutes, connectCommand } = await import("../src/routes/servers/servers.js");
const { installScript } = await import("../src/routes/servers/installScript.js");

const U = "11111111-1111-4111-8111-111111111111";
const V = "22222222-2222-4222-8222-222222222222";
let dir: string;
beforeAll(() => { dir = mkdtempSync(path.join(tmpdir(), "servers-")); });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

type Svc = ReturnType<typeof createServers>;
function make(o: { backMs?: number } = {}) {
  const connections = new MemoryConnectorStore();
  const store = memoryServerStore();
  const first: string[] = [];
  const changes: string[] = [];
  const s = createServers({ store, connections, onFirst: (u) => first.push(u), onChange: (u) => changes.push(u), ...o });
  return { s, store, connections, first, changes };
}

const sh = (script: string): Promise<{ code: number; out: string }> => new Promise((resolve) => {
  const c = spawn("/bin/sh", ["-s"], { env: { ...process.env, HOME: dir }, cwd: dir });
  let out = "";
  c.stdout.on("data", (d) => { out += d; });
  c.stderr.on("data", (d) => { out += d; });
  c.on("close", (code) => resolve({ code: code ?? 1, out }));
  c.stdin.end(script);
});

/** x0-server's part, in short: says hello, runs what it is asked, says how it went. */
function agent(s: Svc, row: Parameters<Svc["attach"]>[0], o: { lookOnly?: boolean; mute?: boolean } = {}) {
  const sent: Array<Record<string, unknown>> = [];
  const state = { closed: 0 };
  let say: (m: Record<string, unknown>) => void = () => {};
  const socket = {
    readyState: 1,
    send(data: string) {
      const m = JSON.parse(data) as Record<string, unknown>;
      sent.push(m);
      if (m.t !== "do" || o.mute) return;
      const b = serverOps().build(m.op as never, m.args as Record<string, unknown>);
      void sh(b.script).then((r) => say({ t: "done", id: m.id, code: r.code, ms: 5, out: m.op === "raw" ? r.out : serverOutput().clean(r.out) }));
    },
    close(code = 1000) { state.closed = code; socket.readyState = 3; },
  };
  const link = s.attach(row, socket);
  say = (m) => link.message(JSON.stringify(m));
  say({ t: "hello", v: 1, version: "0.2.0", os: "Test Linux 1", lookOnly: !!o.lookOnly, jobs: [] });
  return { sent, state, say, link, socket };
}
async function paired(m = make(), name = "web-1", o: Parameters<typeof agent>[2] = {}) {
  const made = await m.s.pair(U, name);
  const row = await m.s.byKey(`Bearer ${made.token}`);
  if (!row || row === "removed") throw new Error("no row");
  return { ...m, made, row, a: agent(m.s, row, o) };
}

describe("connecting a server", () => {
  it("a pair makes a server, says its key once and keeps only the hash", async () => {
    const m = make();
    const { token, id } = await m.s.pair(U, "web-1\u202e\n");
    expect(token).toMatch(/^xsv_/);
    const kept = (await m.store.list(U))[0]!;
    expect(kept).toMatchObject({ id, name: "web-1", how: "agent" });
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(m.first).toEqual([U]);
    expect((await m.connections.getConnection(U, SERVERS_ID))?.tokensEnc).toBeTruthy();
    // A second of the same name gets its own.
    await m.s.pair(U, "WEB-1");
    expect((await m.s.list(U)).map((v) => v.name)).toEqual(["web-1", "WEB-1 2"]);
    expect(m.first).toEqual([U]);
  });

  it("is online while its agent is there, and nobody else's", async () => {
    const { s, a, made } = await paired();
    expect((await s.list(U))[0]).toMatchObject({ online: true, os: "Test Linux 1", lookOnly: false });
    expect(await s.list(V)).toEqual([]);
    await expect(s.remove(V, made.id)).rejects.toMatchObject({ code: "not_found" });
    a.link.closed();
    expect((await s.list(U))[0]!.online).toBe(false);
  });

  it("removing it cuts it off, forgets its secrets, and takes the app away with the last one", async () => {
    const { s, a, made, connections, store } = await paired();
    await s.remove(U, made.id);
    expect(a.state.closed).toBe(4410);
    expect(a.sent.at(-1)).toEqual({ t: "removed" });
    expect(await s.byKey(`Bearer ${made.token}`)).toBe("removed");
    expect(await s.byKey(`Bearer xsv_${"a".repeat(43)}`)).toBeNull();
    expect(await connections.getConnection(U, SERVERS_ID)).toBeFalsy();
    expect(await store.list(U)).toEqual([]);
  });

  it("a second connection takes the first one's place", async () => {
    const { s, a, row } = await paired();
    agent(s, row);
    expect(a.state.closed).toBe(4409);
    a.link.closed();
    expect((await s.list(U))[0]!.online).toBe(true);
  });

  it("a code of kind server gives a server's key and signs nobody in", async () => {
    const m = make();
    const minted: string[] = [];
    const links = createDeviceLinks({
      store: memoryLinkStore(), pair: (u, n) => m.s.pair(u, n),
      mint: async (u) => { minted.push(u); return { tokenHash: "h", type: "magiclink" }; },
      issue: async () => { throw new Error("no terminal here"); },
    } as Parameters<typeof createDeviceLinks>[0]);
    const r = await links.create({ kind: "server", deviceName: "web-1", platform: "linux" });
    expect(await links.view({ code: r.code })).toMatchObject({ kind: "server", deviceName: "web-1" });
    await links.decide({ code: r.code }, { id: U }, true);
    const got = await links.poll(r.token, r.secret, 0) as { status: string; serverToken: string; serverId: string };
    expect(got).toMatchObject({ status: "approved" });
    expect(await m.s.byKey(`Bearer ${got.serverToken}`)).toMatchObject({ id: got.serverId, userId: U });
    expect(minted).toEqual([]);
  });
});

describe("a job", () => {
  it("whose connection drops is lost when the server doesn't come back, and sent once only", async () => {
    const m = await paired(make({ backMs: 30 }), "web-1", { mute: true });
    const run = m.s.run(m.row, "run", { command: "echo hi" });
    m.a.link.closed();
    expect(await m.s.wait(run, 2000)).toEqual({ kind: "lost" });
    const again = agent(m.s, m.row, { mute: true });
    expect(again.sent.filter((x) => x.t === "do")).toEqual([]);
  });

  it("goes on when the server comes back still running it", async () => {
    const m = await paired(make({ backMs: 5000 }), "web-1", { mute: true });
    const run = m.s.run(m.row, "run", { command: "echo hi" });
    m.a.link.closed();
    const back = agent(m.s, m.row, { mute: true });
    back.say({ t: "hello", os: "x", jobs: [run.id] });
    back.say({ t: "done", id: run.id, code: 0, ms: 9, out: "hi\n" });
    expect(await m.s.wait(run, 500)).toMatchObject({ kind: "done", code: 0, text: "hi\n" });
    expect(back.sent.at(-1)).toEqual({ t: "ack", id: run.id });
  });

  it("is not started past six at once, or when it isn't connected", async () => {
    const m = await paired(make(), "web-1", { mute: true });
    for (let i = 0; i < 6; i++) m.s.run(m.row, "health", {});
    expect(() => m.s.run(m.row, "health", {})).toThrow(/busy/);
    const n = await paired();
    n.a.link.closed();
    expect(() => n.s.run(n.row, "health", {})).toThrow(/isn't connected/);
  });
});

describe("the tools", () => {
  const tool = (s: Svc) => serversConnector(() => s);
  const call = async (s: Svc, name: string, args: Record<string, unknown>) => ((await tool(s).call(U, name, args)) as { text: string }).text;

  it("every change is one that asks each time; every look is not", () => {
    const risks = Object.fromEntries(serversConnector(() => null).tools().map((t) => [t.name, t.risk]));
    expect(risks).toEqual({
      list_servers: "read", server_health: "read", list_services: "read", read_logs: "read", list_folder: "read", read_file: "read", find_text: "read", command_output: "read",
      run_command: "destructive", edit_file: "destructive", write_file: "destructive", control_service: "destructive",
    });
  });

  it("looks, with passwords hidden and secret files shut", async () => {
    const { s } = await paired();
    writeFileSync(path.join(dir, "app.conf"), "port=80\npassword=hunter2hunter2\n");
    writeFileSync(path.join(dir, ".env"), "KEY=abc\n");
    const t = await call(s, "read_file", { path: path.join(dir, "app.conf") });
    expect(t).toContain("port=80");
    expect(t).toContain("[hidden]");
    expect(t).not.toContain("hunter2");
    await expect(call(s, "read_file", { path: path.join(dir, ".env") })).rejects.toMatchObject({ code: "rejected" });
    expect(await call(s, "list_folder", { path: dir })).toContain("app.conf");
    expect(await call(s, "find_text", { path: dir, text: "port=80" })).toContain("app.conf");
    expect(await call(s, "server_health", {})).toMatch(/load|memory/i);
    expect(await call(s, "list_servers", {})).toContain("web-1");
  });

  it("the card shows the whole command, and what can't be shown is not asked", async () => {
    const { s } = await paired();
    const p = (args: Record<string, unknown>) => tool(s).preview!(U, "run_command", args);
    expect(await p({ server: "web-1", command: "echo a\nrm -rf /srv/x", folder: "/srv" })).toBe("On web-1, in /srv, run: echo a ⏎ rm -rf /srv/x");
    await expect(p({ server: "web-1", command: "echo a \u202e b" })).rejects.toMatchObject({ code: "rejected" });
    await expect(p({ server: "web-1", command: `echo ${"a".repeat(WHOLE_MAX)}` })).rejects.toMatchObject({ code: "rejected" });
    await expect(p({ command: "ls" })).rejects.toThrow(/which server/i);
    await expect(p({ server: "db", command: "ls" })).rejects.toThrow(/You have web-1/);
  });

  it("runs a command, says what it printed, and says when it failed", async () => {
    const { s } = await paired();
    expect(await call(s, "run_command", { server: "web-1", command: "echo built; pwd", folder: dir })).toContain("built");
    await expect(call(s, "run_command", { server: "web-1", command: "echo oh; exit 3" })).rejects.toThrow(/exit code 3[\s\S]*oh/);
    expect(await call(s, "command_output", {})).toMatch(/exit code 3 \(it failed\)[\s\S]*oh/);
  });

  it("edits the one place, keeps the file as it was, and won't write over a change it hasn't seen", async () => {
    const { s } = await paired();
    const f = path.join(dir, "site.conf");
    writeFileSync(f, "listen 80;\nroot /srv;\n");
    const args = { server: "web-1", path: f, old_text: "listen 80;", new_text: "listen 8080;" };
    expect(await tool(s).preview!(U, "edit_file", args)).toBe(`On web-1, in ${f}, change: listen 80; → to: listen 8080;`);
    await call(s, "edit_file", args);
    expect(readFileSync(f, "utf8")).toBe("listen 8080;\nroot /srv;\n");
    await expect(tool(s).preview!(U, "edit_file", args)).rejects.toThrow(/isn't in the file/);
    await expect(call(s, "write_file", { server: "web-1", path: f, content: "x" })).rejects.toThrow(/there already/);
    await expect(tool(s).preview!(U, "edit_file", { ...args, old_text: "root /srv;", new_text: "password=[hidden]" })).rejects.toThrow(/hidden/);
    await call(s, "write_file", { server: "web-1", path: path.join(dir, "new file.txt"), content: "it's $HOME `x`\n" });
    expect(readFileSync(path.join(dir, "new file.txt"), "utf8")).toBe("it's $HOME `x`\n");
  });

  it("looking only: no change is asked for or made, set here or on the server", async () => {
    const here = await paired();
    await here.s.setLookOnly(U, here.made.id, true);
    const there = await paired(make(), "web-1", { lookOnly: true });
    for (const s of [here.s, there.s]) {
      await expect(tool(s).preview!(U, "run_command", { server: "web-1", command: "ls" })).rejects.toThrow(/looking only/);
      await expect(call(s, "run_command", { server: "web-1", command: "ls" })).rejects.toThrow(/looking only/);
      expect(await call(s, "server_health", {})).toBeTruthy();
    }
  });
});

describe("in the app list", () => {
  it("is there where servers are on, and through the hub a change is destructive", async () => {
    expect(serversOn()).toBe(true);
    const c = createConnectors({ store: new MemoryConnectorStore(), redirectUrl: "https://api.example.com/cb" });
    const def = await c.hub.resolve(U, SERVERS_ID);
    expect(def).toMatchObject({ name: "My servers" });
    const info = (await c.hub.tools(U, SERVERS_ID).catch(() => [])).find((t) => t.name === "run_command") ?? { name: "run_command", inputSchema: {} };
    expect(await c.hub.riskFor(U, def!, info as never, { server: "a", command: "ls" })).toBe("destructive");
  });

  it("the card holds the whole command, and a long one is read before a yes", async () => {
    const m = await paired();
    const c = createConnectors({ store: m.connections, redirectUrl: "https://api.example.com/cb" });
    setServersForTests(m.s);
    const command = `echo ${"a".repeat(600)}; touch ${dir}/asked`;
    const r = await c.tasks.use(U, "r1", "Tidy the server", { connector: "my-servers", tool: "run_command", args: { server: "web-1", command } }, { allowWrite: true, told: true });
    if (r.kind !== "approval") throw new Error(JSON.stringify(r));
    expect(r.approval).toMatchObject({ risk: "destructive", preview: `On web-1, run: ${command}` });
    expect(approvalCard(r.taskId, r.approval, "My servers")).toMatchObject({ title: "Ready to make this change?", preview: `On web-1, run: ${command}` });
    expect(existsSync(path.join(dir, "asked"))).toBe(false);
    expect(await c.tasks.approve(U, r.taskId, r.approval.id)).toMatchObject({ status: "ok" });
    expect(existsSync(path.join(dir, "asked"))).toBe(true);
    // One yes is for one command: the next asks again.
    expect((await c.tasks.use(U, "r2", "Tidy the server", { connector: "my-servers", tool: "run_command", args: { server: "web-1", command: "ls" } }, { allowWrite: true, told: true })).kind).toBe("approval");
    const lite = (preview: string) => liveFrom({ bots: [], jobs: [], now: 0, tasks: [{ id: "t", state: "waiting", title: "Tidy", createdAt: 0, updatedAt: 0, approval: { id: "a", connector: SERVERS_ID, preview } }] } as never).needs[0]!.choices.map((x) => x.label);
    expect(lite("On web-1, run: ls")).toEqual(["Yes, do it", "No"]);
    expect(lite(command)).toEqual(["Read it first", "No"]);
    setServersForTests(null);
  });

  it("their words name it, and other servers' don't", () => {
    const named = (t: string) => readIntent(t).named.some((n) => n.ids.includes(SERVERS_ID));
    nameServers(true);
    for (const t of ["check my server", "why is nginx down", "my server is slow", "restart the app on the server", "look at my production server's logs", "ssh into the box and see"]) expect(named(t), t).toBe(true);
    for (const t of ["the server at the cafe was rude", "invite Ravi to my server on discord", "what is a server"]) expect(named(t), t).toBe(false);
    nameServers(false);
    expect(named("check my server")).toBe(false);
    nameServers(true);
  });
});

describe("over SSH", () => {
  let srv: InstanceType<typeof ssh2.Server>;
  let port = 0;
  let trusted = "";
  const host = () => ssh2.utils.generateKeyPairSync("ed25519").private;
  const listen = async (key: string, at = 0) => {
    const server = new ssh2.Server({ hostKeys: [key] }, (c) => {
      c.on("error", () => {});
      c.on("authentication", (ctx) => {
        if (ctx.method !== "publickey" || `${ctx.key.algo} ${ctx.key.data.toString("base64")}` !== trusted) { ctx.reject(["publickey"]); return; }
        const k = ssh2.utils.parseKey(trusted) as ssh2.ParsedKey;
        if (ctx.signature && !k.verify(ctx.blob!, ctx.signature, ctx.hashAlgo)) { ctx.reject(); return; }
        ctx.accept();
      });
      c.on("ready", () => c.on("session", (ok) => ok().on("exec", (accept, _r, info) => {
        const ch = accept();
        const p = spawn("/bin/sh", ["-c", info.command], { env: { ...process.env, HOME: dir }, cwd: dir });
        ch.pipe(p.stdin);
        p.stdout.on("data", (d) => ch.write(d));
        p.stderr.on("data", (d) => ch.stderr.write(d));
        p.on("close", (code) => { ch.exit(code ?? 1); ch.end(); });
      })));
    });
    await new Promise<void>((r) => server.listen(at, "127.0.0.1", () => r()));
    return server;
  };
  beforeEach(async () => { allowSshForTests(["127.0.0.1"]); srv = await listen(host()); port = (srv.address() as { port: number }).port; });
  afterEach(async () => { allowSshForTests([]); await new Promise<void>((r) => srv.close(() => r())); });

  it("shows a key, says so when it isn't in yet, then works, and stops at another machine", async () => {
    const { s, store, connections } = make();
    const v = await s.addSsh(U, { host: "127.0.0.1", port, username: "deploy", name: "db" });
    expect(v).toMatchObject({ name: "db", how: "ssh", online: false, ssh: { ready: false, address: `deploy@127.0.0.1:${port}` } });
    expect(v.ssh!.publicKey).toMatch(/^ssh-ed25519 \S+ x0bot$/);
    expect(JSON.stringify(await store.list(U))).not.toContain("PRIVATE KEY");
    expect(await connections.getConnection(U, SERVERS_ID)).toBeFalsy();
    await expect(s.check(U, v.id)).rejects.toThrow(/didn't let me in as deploy/);

    trusted = v.ssh!.publicKey.split(" ").slice(0, 2).join(" ");
    expect(await s.check(U, v.id)).toMatchObject({ online: true, ssh: { ready: true, fingerprint: expect.stringMatching(/^SHA256:/) } });
    const tool = serversConnector(() => s);
    expect(((await tool.call(U, "run_command", { server: "db", command: "echo over ssh" })) as { text: string }).text).toContain("over ssh");
    const f = path.join(dir, "over.txt");
    await tool.call(U, "write_file", { server: "db", path: f, content: "héllo\n" });
    expect(readFileSync(f, "utf8")).toBe("héllo\n");

    await new Promise<void>((r) => srv.close(() => r()));
    srv = await listen(host(), port);
    await expect(tool.call(U, "server_health", { server: "db" })).rejects.toThrow(/different key/);
  });

  it("reads a pasted key, and refuses half of one and private addresses", async () => {
    const mine = newKey();
    expect(readKey(mine.secret.key).publicKey).toBe(mine.publicKey);
    expect(() => readKey(mine.publicKey)).toThrow(/public half/);
    expect(() => readKey("hello")).toThrow(/isn't a private key/);
    const locked = ssh2.utils.generateKeyPairSync("ed25519", { passphrase: "p", cipher: "aes256-ctr", rounds: 4 }).private;
    expect(() => readKey(locked)).toThrow(/locked/);
    expect(readKey(locked, "p").publicKey).toMatch(/^ssh-ed25519/);
    allowSshForTests([]);
    for (const h of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "localhost"]) await expect(checkHost(h), h).rejects.toMatchObject({ code: "rejected" });
    const { s } = make();
    for (const bad of [{ host: "a b" }, { host: "8.8.8.8", port: 99999 }, { host: "8.8.8.8", username: "-oProxy" }]) await expect(s.addSsh(U, { username: "root", ...bad })).rejects.toMatchObject({ code: "rejected" });
  });
});

describe("the routes", () => {
  let app: FastifyInstance;
  let base = "";
  let m: ReturnType<typeof make>;
  let on = true;
  const as = (u: string) => ({ authorization: `Bearer ${u}` });
  beforeAll(async () => {
    m = make();
    app = Fastify();
    await app.register(websocket);
    registerServerRoutes(app, { rateLimit: { rateLimit: { max: 100, timeWindow: 1000 } }, servers: () => (on ? m.s : null), resolve: async (a) => (a === `Bearer ${U}` ? { id: U } : a === `Bearer ${V}` ? { id: V } : null) });
    base = await app.listen({ port: 0, host: "127.0.0.1" });
  });
  afterAll(async () => { await app.close(); setServersForTests(null); });

  it("needs a signed-in person, and says so when it is off", async () => {
    expect((await app.inject({ url: "/v1/servers" })).statusCode).toBe(401);
    on = false;
    for (const url of ["/v1/servers", "/v1/servers/self", "/server.sh", "/x0-server.js"]) expect((await app.inject({ url, headers: as(U) })).statusCode).toBe(404);
    on = true;
    expect((await app.inject({ url: "/v1/servers", headers: as(U) })).json()).toEqual({ servers: [], command: "curl -fsSL https://api.example.com/server.sh | sh" });
  });

  it("the server's own key opens its own doors; the person renames, limits and removes it", async () => {
    const { token, id } = await m.s.pair(U, "web-1");
    const key = { authorization: `Bearer ${token}` };
    expect((await app.inject({ url: "/v1/servers", headers: key })).statusCode).toBe(401);
    expect((await app.inject({ url: "/v1/servers/self", headers: key })).json()).toEqual({ id, name: "web-1", online: false, lookOnly: false });

    const ws = new WebSocket(`${base.replace("http", "ws")}/v1/servers/connect`, { headers: key });
    const heard: Array<Record<string, unknown>> = [];
    ws.on("message", (d) => heard.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on("open", r));
    ws.send(JSON.stringify({ t: "hello", os: "Test", jobs: [] }));
    await vi.waitFor(() => expect(heard[0]).toEqual({ t: "ready", name: "web-1" }));
    await vi.waitFor(async () => expect((await app.inject({ url: "/v1/servers/self", headers: key })).json().online).toBe(true));

    const post = (u: string, payload: object) => app.inject({ method: "POST", url: `/v1/servers/${id}`, headers: as(u), payload });
    expect((await post(U, { name: "shop" })).json()).toMatchObject({ ok: true, server: { name: "shop" } });
    expect((await post(U, { name: " " })).json()).toMatchObject({ ok: false, message: "Give it a name." });
    expect((await post(U, { lookOnly: true })).json()).toMatchObject({ ok: true, server: { lookOnly: true } });
    expect((await post(V, { name: "mine" })).statusCode).toBe(404);

    const closed = new Promise<number>((r) => ws.on("close", r));
    expect((await app.inject({ method: "DELETE", url: `/v1/servers/${id}`, headers: as(U) })).json()).toEqual({ ok: true });
    expect(await closed).toBe(4410);
    expect((await app.inject({ url: "/v1/servers/self", headers: key })).statusCode).toBe(410);
    const status = await new Promise((r) => { const w = new WebSocket(`${base.replace("http", "ws")}/v1/servers/connect`, { headers: key }); w.on("unexpected-response", (_q, res) => r(res.statusCode)); w.on("error", () => {}); });
    expect(status).toBe(410);
  });

  it("the one line's script is whole, and ends with the call that starts it", async () => {
    const r = await app.inject({ url: "/server.sh" });
    expect(r.headers["content-type"]).toContain("shellscript");
    expect(r.body).toBe(installScript("https://api.example.com"));
    // What it puts there comes from this server too, and is the file the script's checksum is of.
    const tool = await app.inject({ url: "/x0-server.js" });
    expect(r.body).toContain(createHash("sha256").update(tool.body).digest("hex"));
    expect(r.body).not.toContain("npm");
    expect(r.body.trimEnd().endsWith('main "$@"')).toBe(true);
    expect(connectCommand()).toContain("https://api.example.com/server.sh");
    const bad = await new Promise<string>((resolve) => { const c = spawn("sh", ["-n"]); let e = ""; c.stderr.on("data", (d) => { e += d; }); c.on("close", () => resolve(e)); c.stdin.end(r.body); });
    expect(bad).toBe("");
  });
});
