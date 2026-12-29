/**
 * The test server's set-up (deploy/test-up.sh, the real script): it copies no secret and no live address, and will not start on what is live. Docker
 * and git are stood in for.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

let base = "", root = "", calls = "";
const LIVE = [
  "# comment", "SUPABASE_URL=https://liveproject.supabase.co", "SUPABASE_SERVICE_KEY=live-service", 'SUPABASE_DB_URL="postgres://postgres.liveproject:pw@pooler/postgres"',
  "OPENROUTER_API_KEY=or-shared", "STATIC_BEARER_TOKENS=demo:abc", "R2_BUCKET=live-media", "CONNECTOR_TOKEN_KEY=live-key", "RAZORPAY_KEY_ID=rzp_live_1", "PLIVO_FROM_NUMBER=+91",
  "PUBLIC_ORIGIN=https://x0.example", "WEB_SEARXNG_URL=http://searx:8080", "CINEMA=1", "KEYBOARD_SKINS=1", "AGENT_MODEL=some/model", "MEET=1",
].join("\n") + "\n";
const envFile = () => path.join(`${root}-test`, "tulmi", ".env");
const run = (...args: string[]) => {
  const r = spawnSync(path.join(root, "deploy", "test-up.sh"), args, { env: { ...process.env, PATH: `${base}/bin:${process.env.PATH}`, CALLS: calls }, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
const fill = (more: Record<string, string>) => {
  let s = fs.readFileSync(envFile(), "utf8");
  for (const [k, v] of Object.entries(more)) s = new RegExp(`^${k}=.*$`, "m").test(s) ? s.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : `${s}\n${k}=${v}\n`;
  fs.writeFileSync(envFile(), s);
};
const MINE = { SUPABASE_URL: "https://testproject.supabase.co", SUPABASE_SERVICE_KEY: "test-service", SUPABASE_DB_URL: "postgres://postgres.testproject:pw@pooler/postgres" };

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "testup-")); root = path.join(base, "tulmi"); calls = path.join(base, "calls");
  for (const d of ["bin", "tulmi/deploy", "tulmi/tulmi"]) fs.mkdirSync(path.join(base, d), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "..", "deploy", "test-up.sh"), path.join(root, "deploy", "test-up.sh"));
  fs.writeFileSync(path.join(root, "tulmi", ".env"), LIVE);
  // `git worktree add` makes the folder, as the real one does; the rest of git has nothing to say.
  fs.writeFileSync(path.join(base, "bin", "git"), `#!/usr/bin/env bash\ncase "$*" in "worktree add"*) mkdir -p "$5/tulmi/supabase" ;; *log*) echo "abc123 a change" ;; esac\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(base, "bin", "docker"), `#!/usr/bin/env bash\necho "$COMPOSE_PROJECT_NAME $FLOW_BIND:$FLOW_PORT $PWD $*" >> "$CALLS"\n`, { mode: 0o755 });
  for (const n of ["curl", "sleep"]) fs.writeFileSync(path.join(base, "bin", n), "#!/bin/sh\n", { mode: 0o755 });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

describe("the test server", () => {
  it("writes its settings first, with the plain ones copied and every secret and live address left out", () => {
    expect(run("claude/some-branch")).toMatchObject({ code: 0, out: expect.stringContaining("run this again") });
    const s = fs.readFileSync(envFile(), "utf8");
    for (const plain of ["CINEMA=1", "KEYBOARD_SKINS=1", "AGENT_MODEL=some/model", "MEET=1"]) expect(s.split("\n")).toContain(plain);
    for (const live of ["liveproject", "live-service", "or-shared", "demo:abc", "live-media", "live-key", "rzp_live", "+91", "x0.example", "searx:8080"]) expect(s).not.toContain(live);
    for (const name of ["# CONNECTOR_TOKEN_KEY", "# STATIC_BEARER_TOKENS", "# R2_BUCKET"]) expect(s).toContain(name);
    expect(fs.statSync(envFile()).mode & 0o077).toBe(0);
    expect(fs.existsSync(calls)).toBe(false);
  });

  it("starts beside the live one: its own project, port and folder, and every migration on its empty database", () => {
    run(); expect(run()).toMatchObject({ code: 1, out: expect.stringContaining("SUPABASE_URL SUPABASE_SERVICE_KEY SUPABASE_DB_URL") });
    fill({ ...MINE, OPENROUTER_API_KEY: "or-shared" });
    expect(run()).toMatchObject({ code: 0, out: expect.stringContaining("up on port 8771") });
    expect(fs.readFileSync(calls, "utf8").trim()).toBe(`tulmi-test 127.0.0.1:8771 ${root}-test compose up -d --build backend`);
    expect(fs.readFileSync(path.join(`${root}-test`, "tulmi", "supabase", "LIVE_MIGRATION"), "utf8").trim()).toBe("0000");
    expect(fs.readFileSync(path.join(root, "tulmi", ".env"), "utf8")).toBe(LIVE);
  });

  it.each([
    [{ SUPABASE_DB_URL: "postgres://postgres.liveproject:other@pooler/postgres" }, "LIVE database's project"],
    [{ SUPABASE_SERVICE_KEY: "live-service" }, "SUPABASE_SERVICE_KEY is the live server's"],
    [{ CONNECTOR_TOKEN_KEY: "live-key" }, "CONNECTOR_TOKEN_KEY is the live server's"],
    [{ STATIC_BEARER_TOKENS: "demo:abc" }, "STATIC_BEARER_TOKENS is the live server's"],
    [{ RAZORPAY_KEY_ID: "rzp_live_2" }, "a live key"],
  ])("does not start on what is live: %j", (wrong, said) => {
    run(); fill({ ...MINE, ...wrong });
    const r = run();
    expect(r.code).toBe(1); expect(r.out).toContain(said);
    for (const v of Object.values(wrong)) expect(r.out.includes(v)).toBe(false);
    expect(fs.existsSync(calls)).toBe(false);
  });

  it("puts nothing but a branch's name to git", () => {
    expect(run("--upload-pack=x")).toMatchObject({ code: 1, out: expect.stringContaining("not a branch name") });
  });
});
