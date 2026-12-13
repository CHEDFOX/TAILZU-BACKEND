/**
 * REHEARSAL ONLY: the vendor and the model, stood in for, so the recorder can be tried end to end on a computer that has no
 * vendor keys and no model key. Loaded into the backend with `node --import` by record.ts --rehearsal, never by the server
 * itself, and never in production: nothing in src/ knows it exists.
 *
 * What is real in a rehearsal: the desktop app's window, the backend (its routes, the connector code, the OAuth flow with its
 * PKCE and signed state, the token kept encrypted, the MCP client, the routing, the approval for a write). What is stood in for:
 *   - the vendor's sign-in page, token endpoint and MCP server (here: Google's, for Gmail), answered from REHEARSAL_FILE;
 *   - the model, which answers from the same file: the tool each request should call, and the words to answer with.
 * Every frame of a rehearsal video says so (compose.ts), and the stand-in sign-in page says it on the page itself.
 *
 * How: the backend's outgoing fetch to the stood-in hosts is sent here instead, to http://127.0.0.1:STANDIN_PORT/<host>/<path>.
 * The OpenAI SDK the model calls go through keeps its own HTTP stack, so it is switched to fetch (openai/shims/web) after the
 * patch, so that it goes through the patch too.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

const PORT = Number(process.env.STANDIN_PORT || 8790);
const FILE = process.env.REHEARSAL_FILE;
if (!FILE) throw new Error("standin.mjs: REHEARSAL_FILE is not set");
/** { vendors: { [host]: kind }, mcp: { [host + path]: { name, tools, results } }, asks: [{ say, app, tool, args, answer, asking }] } */
const R = JSON.parse(fs.readFileSync(FILE, "utf8"));
const HOSTS = new Set(["openrouter.ai", ...Object.keys(R.vendors)]);
const LOG = process.env.STANDIN_LOG;
const log = (o) => { if (LOG) fs.appendFileSync(LOG, JSON.stringify(o) + "\n"); };

// ------------------------------------------------------------------ the fetch, sent here for the stood-in hosts
const real = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
  if (!HOSTS.has(url.hostname)) return real(input, init);
  const { dispatcher: _d, ...rest } = init;
  const req = typeof input === "object" && !(input instanceof URL) ? input : null;
  return real(`http://127.0.0.1:${PORT}/${url.hostname}${url.pathname}${url.search}`, {
    method: req?.method, headers: req?.headers, body: req?.body, ...(req?.body || rest.body ? { duplex: "half" } : {}), ...rest,
  });
};

// ------------------------------------------------------------------ Google: sign-in, token, Gmail's MCP server
const codes = new Map();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function googleMeta() {
  return {
    issuer: "https://accounts.google.com",
    authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    token_endpoint: "https://oauth2.googleapis.com/token",
    revocation_endpoint: "https://oauth2.googleapis.com/revoke",
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
  };
}

/** The stand-in consent page: a vendor's layout in outline, plainly marked as a rehearsal stand-in. */
function consentPage(q, brand = "Google") {
  const scopes = String(q.get("scope") || "").split(/[\s,]+/).filter(Boolean);
  const said = { "gmail.readonly": "Read your email messages and settings", "gmail.compose": "Manage drafts and send emails" };
  const rows = scopes.map((s) => { const k = s.replace("https://www.googleapis.com/auth/", ""); return `<li><b>${esc(said[k] || k)}</b><small>${esc(s)}</small></li>`; }).join("");
  const back = new URL(String(q.get("redirect_uri")));
  const code = randomBytes(12).toString("hex");
  codes.set(code, { scope: scopes.join(" "), challenge: q.get("code_challenge") });
  back.searchParams.set("code", code);
  back.searchParams.set("state", String(q.get("state") || ""));
  if (brand === "Google") back.searchParams.set("iss", "https://accounts.google.com");
  return `<!doctype html><meta charset="utf-8"><title>Sign in - ${esc(brand)}</title>
<style>body{margin:0;font:15px/1.45 system-ui,sans-serif;background:#f0f4f9;color:#1f1f1f;display:grid;place-items:center;min-height:100vh}
.card{background:#fff;border-radius:28px;padding:36px 40px;width:760px;box-sizing:border-box}
.tag{display:inline-block;background:#b3261e;color:#fff;border-radius:6px;padding:3px 8px;font-size:12px;letter-spacing:.04em;margin-bottom:18px}
h1{font-weight:400;font-size:30px;margin:6px 0 4px}.who{border:1px solid #c4c7c5;border-radius:99px;padding:4px 12px 4px 6px;display:inline-flex;gap:8px;align-items:center;margin:8px 0 18px}
.dot{width:24px;height:24px;border-radius:50%;background:#7b61ff;color:#fff;display:grid;place-items:center;font-size:12px}
ul{list-style:none;padding:0;margin:8px 0 18px}li{padding:12px 0;border-bottom:1px solid #e3e3e3}li small{display:block;color:#5f6368;font-size:12px}
.row{display:flex;justify-content:flex-end;gap:12px;margin-top:22px}a.btn{border-radius:99px;padding:10px 24px;text-decoration:none;font-weight:500}
.no{color:#0b57d0}.yes{background:#0b57d0;color:#fff}</style>
<div class="card"><div class="tag">REHEARSAL · STAND-IN FOR ${esc(brand.toUpperCase())}'S PAGE</div>
<div>Sign in with ${esc(brand)}</div><h1>X0 Bot wants access to your ${esc(brand)} account</h1>
<div class="who"><span class="dot">D</span>demo.user@example.com</div>
<div>This will allow X0 Bot to:</div><ul>${rows}</ul>
<div style="color:#5f6368;font-size:13px">Client ID: ${esc(q.get("client_id") || q.get("client_key"))}</div>
<div class="row"><a class="btn no" href="#">Cancel</a><a class="btn yes" id="allow" href="${esc(back.toString())}">Continue</a></div></div>`;
}

function token(body, sep = " ") {
  const p = new URLSearchParams(body.trim().startsWith("{") ? JSON.parse(body) : body);
  if (p.get("grant_type") === "refresh_token") return { access_token: "ya29.rehearsal-" + randomBytes(6).toString("hex"), expires_in: 3599, token_type: "Bearer", scope: "" };
  const got = codes.get(p.get("code") || "");
  if (!got) return null;
  codes.delete(p.get("code"));
  return { access_token: "ya29.rehearsal-" + randomBytes(6).toString("hex"), refresh_token: "1//rehearsal", expires_in: 3599, token_type: "Bearer", scope: got.scope.split(" ").join(sep) };
}

/** An MCP server over Streamable HTTP, stateless, answering JSON: initialize, tools/list, tools/call from the file. */
function mcp(server, msg) {
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  if (msg.method === "initialize") return reply({ protocolVersion: msg.params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: server.name, version: "rehearsal" } });
  if (msg.method === "tools/list") return reply({ tools: server.tools });
  if (msg.method === "tools/call") {
    const out = server.results[msg.params?.name];
    log({ mcpCall: msg.params?.name, args: msg.params?.arguments });
    return reply(out ? { content: [{ type: "text", text: JSON.stringify(out) }] } : { isError: true, content: [{ type: "text", text: "no such tool" }] });
  }
  if (msg.method === "ping") return reply({});
  return msg.id === undefined ? null : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "not here" } };
}

// ------------------------------------------------------------------ the model
const lastUser = (msgs) => { for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "user") return text(msgs[i].content); return ""; };
const text = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p.text || "").join("") : "";
const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** What the model says to one request: a tool call, the answer after the tool, or the short JSON a routing step wants. */
function think(j) {
  const sys = text(j.messages?.find((m) => m.role === "system")?.content);
  const msgs = j.messages || [];
  const said = lastUser(msgs);
  // The request this call is about: the one said last. Earlier ones stay in the history, so it is the latest place one appears.
  const where = (s, a) => norm(s).lastIndexOf(norm(a.say));
  const pick = (s) => R.asks.map((a) => [a, where(s, a)]).filter(([, i]) => i >= 0).sort((x, y) => y[1] - x[1])[0]?.[0];
  const ask = pick(said) ?? pick(msgs.filter((m) => m.role === "user").map((m) => text(m.content)).join("\n"));
  if (/choose which of a person's bots/.test(sys)) return { content: JSON.stringify({ bot: "talk", confidence: 0.96 }) };
  if (j.tools?.length && ask) {
    const last = msgs[msgs.length - 1];
    // A write the backend held for the person's yes comes back to the model as waiting: it says so, and asks.
    if (last?.role === "tool") return { content: ask.asking && /approv|waiting|their ok|confirm|yes/i.test(text(last.content)) ? ask.asking : ask.answer };
    const tool = j.tools.find((t) => t.function?.name === ask.tool || t.function?.name?.endsWith("__" + ask.tool));
    if (tool) return { tool_calls: [{ id: "call_" + randomBytes(5).toString("hex"), type: "function", function: { name: tool.function.name, arguments: JSON.stringify(ask.args || {}) } }] };
  }
  if (j.response_format?.type === "json_object") return { content: "{}" };
  return { content: ask?.answer || "I'm here." };
}

function answerModel(j, res) {
  const out = think(j);
  const last = (j.messages || []).at(-1);
  log({ model: j.model, tools: (j.tools || []).map((t) => t.function?.name), said: lastUser(j.messages || []).slice(-160), ...(last?.role === "tool" ? { toolSaid: text(last.content).slice(0, 400) } : {}), out });
  const usage = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 };
  const finish = out.tool_calls ? "tool_calls" : "stop";
  if (j.stream) {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const chunk = (delta, fin = null) => res.write(`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 0, model: j.model, choices: [{ index: 0, delta, finish_reason: fin }] })}\n\n`);
    if (out.tool_calls) chunk({ role: "assistant", tool_calls: out.tool_calls.map((c, index) => ({ index, ...c })) });
    else for (const piece of out.content.match(/.{1,24}/gs) || [""]) chunk({ role: "assistant", content: piece });
    chunk({}, finish);
    res.write(`data: ${JSON.stringify({ id: "r", object: "chat.completion.chunk", created: 0, model: j.model, choices: [], usage })}\n\n`);
    res.end("data: [DONE]\n\n");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ id: "r", object: "chat.completion", created: 0, model: j.model, choices: [{ index: 0, message: { role: "assistant", content: out.content ?? null, ...(out.tool_calls ? { tool_calls: out.tool_calls } : {}) }, finish_reason: finish }], usage }));
}

// ------------------------------------------------------------------ the server
http.createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const u = new URL(req.url, "http://x");
  const [, host, ...rest] = u.pathname.split("/");
  const p = "/" + rest.join("/");
  const json = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  try {
    if (host === "openrouter.ai") return answerModel(JSON.parse(body || "{}"), res);
    const kind = R.vendors[host];
    // A plain OAuth 2 vendor with a REST API: { brand, signIn?: true, token?: path, sep?, api?: { "GET /path": json } }.
    if (kind && typeof kind === "object") {
      if (kind.signIn && req.method === "GET") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(consentPage(u.searchParams, kind.brand)); }
      if (kind.token && p === kind.token) { const t = token(body, kind.sep || " "); return t ? json(200, t) : json(400, { error: "invalid_grant" }); }
      if (!/^Bearer ya29\.rehearsal-/.test(String(req.headers.authorization || ""))) return json(401, { error: "unauthorized" });
      const key = `${req.method} ${p}`;
      const hit = Object.entries(kind.api || {}).find(([k]) => new RegExp("^" + k.replace(/\{[^}]+\}/g, "[^/]+") + "$").test(key));
      log({ apiCall: key, body: body.slice(0, 300) });
      return hit ? json(200, hit[1]) : json(404, { error: "not stood in for", key });
    }
    if (kind === "google-accounts") {
      if (p.startsWith("/.well-known/")) return json(200, googleMeta());
      if (p === "/o/oauth2/v2/auth") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end(consentPage(u.searchParams)); }
    }
    if (kind === "google-token") {
      if (p === "/token") { const t = token(body); return t ? json(200, t) : json(400, { error: "invalid_grant" }); }
      if (p === "/revoke") return json(200, {});
    }
    if (kind === "mcp") {
      if (p.startsWith("/.well-known/oauth-protected-resource")) {
        const at = p.replace("/.well-known/oauth-protected-resource", "") || "/";
        return json(200, { resource: `https://${host}${at}`, authorization_servers: ["https://accounts.google.com/"], bearer_methods_supported: ["header"] });
      }
      const server = R.mcp[host + p];
      if (server) {
        if (!/^Bearer ya29\.rehearsal-/.test(String(req.headers.authorization || ""))) {
          res.writeHead(401, { "www-authenticate": `Bearer resource_metadata="https://${host}/.well-known/oauth-protected-resource${p}"` });
          return res.end();
        }
        if (req.method !== "POST") { res.writeHead(405); return res.end(); }
        const msg = JSON.parse(body);
        const out = Array.isArray(msg) ? msg.map((m) => mcp(server, m)).filter(Boolean) : mcp(server, msg);
        if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
        return json(200, out);
      }
    }
    json(404, { error: "not stood in for", host, path: p });
  } catch (err) {
    json(500, { error: String(err?.message || err) });
  }
}).listen(PORT, "127.0.0.1");

// After the patch, so the SDK's fetch is the patched one.
const tulmi = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..", "..");
await import(path.join(tulmi, "node_modules", "openai", "shims", "web.mjs"));
