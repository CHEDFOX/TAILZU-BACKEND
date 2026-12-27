// Connecting with the phone: ask X0 for a code, then wait while the person approves it in X0 Bot.
//
//   POST /v1/auth/link       { kind: "server", deviceName, platform } -> { token, secret, code, url, expiresAt, ttlMs, pollMs, deviceUrl, deviceUrlWithCode }
//   POST /v1/auth/link/poll  { token, secret, wait }                 -> { status } or { status: "approved", serverToken, serverId }

"use strict";

const os = require("os");
const { addSecret } = require("./client.cjs");

const WAIT_MS = 25_000;

/** Resolves after `ms`, or at once when `signal` aborts. */
function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); if (signal) signal.removeEventListener("abort", done); resolve(); }
    if (signal) signal.addEventListener("abort", done, { once: true });
  });
}

/** Asks for a code. */
async function startLink(client, o = {}) {
  const r = await client.post("/v1/auth/link", {
    kind: "server",
    deviceName: (o.deviceName || os.hostname() || "This server").slice(0, 80),
    platform: process.platform,
  }, { signal: o.signal });
  if (typeof r.token !== "string" || typeof r.secret !== "string" || typeof r.code !== "string") {
    throw new Error("X0's answer was not what was expected.");
  }
  addSecret(r.token);
  addSecret(r.secret);
  return r;
}

/** When the code runs out, in milliseconds since 1970. */
function deadlineOf(link, now = Date.now()) {
  const at = typeof link.expiresAt === "number" ? link.expiresAt : Date.parse(link.expiresAt || "");
  if (Number.isFinite(at) && at > 0) return at;
  return now + (Number(link.ttlMs) > 0 ? Number(link.ttlMs) : 10 * 60_000);
}

/**
 * Waits for the person's answer. Resolves { status: "approved", serverToken, serverId } or { status: "denied" | "expired" | "used" | "failed" }.
 * Rejects only when the server can't be reached for a while, or `signal` aborts.
 */
async function waitForApproval(client, link, o = {}) {
  const deadline = deadlineOf(link);
  const pause = Math.max(50, Number(link.pollMs) || 1500);
  let misses = 0;
  for (;;) {
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("Cancelled."), { code: "cancelled" });
    if (Date.now() > deadline + 5000) return { status: "expired" };
    let r;
    try {
      r = await client.post("/v1/auth/link/poll", { token: link.token, secret: link.secret, wait: WAIT_MS }, { signal: o.signal, timeoutMs: WAIT_MS + 15_000 });
      misses = 0;
    } catch (err) {
      if (err.code === "cancelled") throw err;
      // A dropped connection or a slow answer: try again a few times before giving up.
      if (++misses > 5 || err.status === 400 || err.status === 404) throw err;
      await sleep(Math.min(8000, pause * 2 ** misses), o.signal);
      continue;
    }
    const status = r && typeof r.status === "string" ? r.status : "failed";
    if (status === "approved" && typeof r.serverToken === "string" && r.serverToken) {
      addSecret(r.serverToken);
      return { status, serverToken: r.serverToken, serverId: r.serverId || null };
    }
    if (status !== "pending") return { status: ["denied", "expired", "used", "failed"].includes(status) ? status : "failed" };
    await sleep(pause, o.signal);
  }
}

module.exports = { startLink, waitForApproval };
