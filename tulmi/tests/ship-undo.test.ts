/**
 * A deploy that goes wrong is taken back: deploy/ship.sh and deploy/undo.sh, the real scripts, with docker, curl and git stood in for by small
 * scripts that keep what is running in a folder.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `image`: what the compose file's name points at. `before`: the kept tag. `running`: the container's. `good`: images that answer. */
const DOCKER = `#!/usr/bin/env bash
S="$FAKE"; get() { cat "$S/$1" 2>/dev/null; }
echo "$*" >> "$S/calls"
id() { case "$1" in tailzu-backend:before) get before ;; tailzu-backend) get image ;; *) printf '%s' "$1" ;; esac; }
case "$*" in
  "compose ps -q backend") echo c1 ;;
  "inspect -f {{.Image}} c1") get running ;;
  "inspect -f {{.Config.Image}} c1") echo tailzu-backend ;;
  "compose up -d --build backend") [ -f "$S/build-fails" ] && exit 1; get next > "$S/image"; get next > "$S/running" ;;
  "compose up -d --no-build backend") get image > "$S/running" ;;
  "tag "*) v=$(id "$2"); case "$3" in tailzu-backend:before) printf '%s' "$v" > "$S/before" ;; *) printf '%s' "$v" > "$S/image" ;; esac ;;
  "image inspect -f {{.Id}} tailzu-backend:before") get before ;;
  "image inspect"*) [ -s "$S/before" ] ;;
  "compose exec -T backend wget"*) grep -qx "$(get running)" "$S/good" ;;
esac`;
const CURL = `#!/usr/bin/env bash
case "$*" in *healthz*) grep -qx "$(cat "$FAKE/running")" "$FAKE/good" && printf 200 || printf 502 ;; esac`;

let root = "", state = "";
const put = (name: string, v: string) => fs.writeFileSync(path.join(state, name), v);
const now = (name: string) => { try { return fs.readFileSync(path.join(state, name), "utf8").trim(); } catch { return ""; } };
const run = (script: string, args: string[] = [], env: Record<string, string> = {}) => {
  const r = spawnSync(path.join(root, "deploy", script), args, { env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, FAKE: state, API: "http://here", OLD_API: "http://here", ...env }, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ship-")); state = path.join(root, "state");
  for (const d of ["bin", "deploy", "state", "tulmi"]) fs.mkdirSync(path.join(root, d));
  for (const f of ["ship.sh", "undo.sh"]) fs.copyFileSync(path.join(process.cwd(), "..", "deploy", f), path.join(root, "deploy", f));
  for (const [name, body] of [["docker", DOCKER], ["curl", CURL], ["git", "#!/bin/sh"], ["sleep", "#!/bin/sh"]] as const) fs.writeFileSync(path.join(root, "bin", name), body + "\n", { mode: 0o755 });
  put("image", "sha256:one"); put("running", "sha256:one"); put("next", "sha256:two"); put("good", "sha256:one\nsha256:two\n");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("shipping", () => {
  it("keeps the image it replaces, and one step goes back to it; a second goes forward again", () => {
    expect(run("undo.sh", ["server"])).toMatchObject({ code: 1, out: expect.stringContaining("Nothing to go back to") });
    expect(run("ship.sh").out).toContain("healthz answers");
    expect([now("running"), now("before")]).toEqual(["sha256:two", "sha256:one"]);
    expect(run("undo.sh", ["server"])).toMatchObject({ code: 0, out: expect.stringContaining("back on the build before") });
    expect([now("running"), now("before")]).toEqual(["sha256:one", "sha256:two"]);
    expect(run("undo.sh", ["server"]).code).toBe(0);
    expect(now("running")).toBe("sha256:two");
  });

  it("takes back by itself a build that never answers, and says so", () => {
    put("good", "sha256:one\n");
    const r = run("ship.sh");
    expect(r.code).toBe(1);
    expect(r.out).toContain("The one before is serving");
    expect(now("running")).toBe("sha256:one");
  });

  it("leaves it up to be looked at when asked, and leaves alone a good build behind a name that does not answer", () => {
    put("good", "sha256:one\n");
    run("ship.sh", [], { NO_UNDO: "1" });
    expect(now("running")).toBe("sha256:two");
    put("running", "sha256:one"); put("image", "sha256:one"); put("good", "sha256:one\nsha256:two\n");
    fs.writeFileSync(path.join(root, "bin", "curl"), "#!/bin/sh\nprintf 502\n", { mode: 0o755 });
    run("ship.sh");
    expect(now("running")).toBe("sha256:two");
  });

  it("a build that fails changes nothing, and the same code shipped again does not lose the one before", () => {
    put("before", "sha256:zero"); put("build-fails", "");
    expect(run("ship.sh").code).toBe(1);
    expect([now("running"), now("before")]).toEqual(["sha256:one", "sha256:zero"]);
    fs.rmSync(path.join(state, "build-fails")); put("next", "sha256:one");
    run("ship.sh");
    expect(now("before")).toBe("sha256:zero");
  });
});
