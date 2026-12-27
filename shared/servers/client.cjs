// Talks to X0: JSON in and out, this server's key as a Bearer header, errors in words a person can act on, and secrets taken out of
// anything that is shown.

"use strict";

/** Said to X0 with every request. Goes up when what is sent over the socket changes. */
const VERSION = "1.0.0";

const known = new Set();
/** Remembers a secret, so any text shown later has it taken out. */
function addSecret(s) { if (typeof s === "string" && s.length >= 8) known.add(s); }
function redact(text) {
  let s = String(text == null ? "" : text);
  for (const k of known) s = s.split(k).join("[hidden]");
  return s.replace(/xsv_[A-Za-z0-9._~+/=-]+/g, "xsv_[hidden]").replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[hidden]");
}

/** A request the server refused, or one that never got there. `code` is the server's own (or "unreachable", "timeout", "cancelled"). */
class ApiError extends Error {
  constructor(message, { status = 0, code = "error", body = null } = {}) {
    super(redact(message));
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/**
 * A client for one server. `token` is this server's key (or null before it has one).
 * request(method, path, body?, { signal, timeoutMs }) resolves the JSON answer, or rejects an ApiError.
 */
function createClient({ server, token = null, fetchImpl = globalThis.fetch, timeoutMs = 60_000 } = {}) {
  if (token) addSecret(token);
  const host = new URL(server).host;

  async function request(method, path, body, o = {}) {
    const ctl = new AbortController();
    const outer = o.signal;
    const onAbort = () => ctl.abort();
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener("abort", onAbort, { once: true }); }
    const timer = setTimeout(() => ctl.abort(new Error("timeout")), o.timeoutMs || timeoutMs);
    const headers = { Accept: "application/json", "User-Agent": `x0-server/${VERSION} (${process.platform})` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetchImpl(server + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    } catch (err) {
      if (outer && outer.aborted) throw new ApiError("Cancelled.", { code: "cancelled" });
      if (ctl.signal.aborted) throw new ApiError(`${host} took too long to answer.`, { code: "timeout" });
      throw new ApiError(`Couldn't reach ${host}. Check your connection and try again.`, { code: "unreachable" });
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener("abort", onAbort);
    }
    let text = "";
    try { text = await res.text(); } catch { /* an empty answer */ }
    let json = null;
    try { json = text ? JSON.parse(text) : {}; } catch { json = null; }
    if (res.ok) {
      if (json === null) throw new ApiError(`${host} sent an answer this can't read.`, { status: res.status, code: "bad_answer" });
      return json;
    }
    throw errorOf(res.status, json || {}, { host });
  }

  return {
    server,
    host,
    request,
    get: (path, o) => request("GET", path, undefined, o),
    post: (path, body = {}, o) => request("POST", path, body, o),
  };
}

/** A refusal in words. */
function errorOf(status, body, { host }) {
  const code = typeof body.code === "string" ? body.code : "";
  const said = typeof body.message === "string" ? body.message : "";
  if (status === 429) return new ApiError(said || "Too many requests just now. Wait a moment and try again.", { status, code: code || "rate_limited", body });
  if (status >= 500 && !said) return new ApiError(`${host} had a problem (${status}). Try again in a moment.`, { status, code: code || "server_error", body });
  return new ApiError(said || `${host} said no (${status}).`, { status, code: code || "error", body });
}

module.exports = { createClient, addSecret, redact, VERSION };
