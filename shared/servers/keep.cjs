// What this server knows about its connection: ~/.config/x0/server.json, only its owner's (600).
//   { server, id, name, token, lookOnly }

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { addSecret } = require("./client.cjs");

function fileOf(env = process.env) {
  const base = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(os.homedir(), ".config");
  return path.join(base, "x0", "server.json");
}

function read(env) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(fileOf(env), "utf8")); } catch { return null; }
  if (!j || typeof j.token !== "string" || typeof j.server !== "string") return null;
  addSecret(j.token);
  return j;
}
/** In one step: written beside it, then renamed over it, so a crash never leaves half a key. */
function write(env, o) {
  const file = fileOf(env), tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + "\n", { mode: 0o600, flush: true });
  fs.renameSync(tmp, file);
}
function forget(env) { try { fs.unlinkSync(fileOf(env)); return true; } catch { return false; } }

/** "Ubuntu 24.04.1 LTS", from /etc/os-release; else the kernel's name. */
function osName() {
  try {
    const m = /^PRETTY_NAME="?([^"\n]*)"?$/m.exec(fs.readFileSync("/etc/os-release", "utf8"));
    if (m && m[1]) return m[1].slice(0, 80);
  } catch { /* not a Linux that says */ }
  return `${os.type()} ${os.release()}`.slice(0, 80);
}

module.exports = { read, write, forget, fileOf, osName };
