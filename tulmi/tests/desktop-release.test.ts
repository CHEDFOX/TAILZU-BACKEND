/**
 * The desktop's installers from publishing to undoing: the two shell scripts the server runs (deploy/receive-download.sh, deploy/undo.sh),
 * run for real in a folder of their own, and what the server then offers each computer.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installerUrl, publishedRelease, resetPublishedVersions, updateFor } from "../src/experience/desktopRelease.js";
import { registerStaticFileRoutes } from "../src/routes/app/staticFiles.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "desktop-release-"));
const downloads = path.join(root, "downloads");
const was = process.env.DOWNLOADS_DIR;
const build = (letter: string) => Buffer.alloc(5_000_100, letter);
const sha = (letter: string) => crypto.createHash("sha512").update(build(letter)).digest("hex");
const run = (script: string, args: string[] = [], env: Record<string, string> = {}, input?: Buffer) => {
  const r = spawnSync(path.join(root, "deploy", script), args, { env: { ...process.env, ...env }, input });
  resetPublishedVersions();
  return { code: r.status, out: String(r.stdout) + String(r.stderr) };
};
const publish = (words: string, letter: string) => run("receive-download.sh", [], { SSH_ORIGINAL_COMMAND: words }, build(letter));
const undo = (...args: string[]) => run("undo.sh", args);
const mac = (version: string, osVersion?: string) => updateFor(version, "darwin", "", osVersion);

beforeAll(() => {
  fs.mkdirSync(path.join(root, "deploy"));
  for (const f of ["receive-download.sh", "undo.sh"]) fs.copyFileSync(path.join(process.cwd(), "..", "deploy", f), path.join(root, "deploy", f));
  process.env.DOWNLOADS_DIR = downloads;
});
beforeEach(() => { fs.rmSync(downloads, { recursive: true, force: true }); resetPublishedVersions(); });
afterAll(() => {
  if (was === undefined) delete process.env.DOWNLOADS_DIR; else process.env.DOWNLOADS_DIR = was;
  fs.rmSync(root, { recursive: true, force: true });
});

describe("one release, two Macs", () => {
  beforeEach(() => {
    expect(publish("older/Tailzu.dmg 0.4.1500", "o").code).toBe(0);
    expect(publish("Tailzu.dmg 0.4.1500 13.0", "n").code).toBe(0);
  });

  it("gives a Mac that says it can open the main build that one, and every other Mac the one for older systems", () => {
    const main = { version: "0.4.1500", url: "https://x0bot.com/downloads/Tailzu.dmg", sha512: sha("n") };
    const older = { version: "0.4.1500", url: "https://x0bot.com/downloads/Tailzu.dmg?older=1", sha512: sha("o") };
    for (const v of ["13.0", "13", "14.7.1", "26.1"]) expect(mac("0.4.1490", v)).toEqual(main);
    for (const v of ["12.7.6", "10.15.7", "", undefined, "newest", "99999", "13.0; rm"]) expect(mac("0.4.1490", v)).toEqual(older);
    expect(mac("0.4.1500", "14.0")).toBeNull();
    expect(installerUrl("mac", "12.7")).toBe(older.url);
    expect(installerUrl("mac", "15.0")).toBe(main.url);
  });

  it("offers a Mac nothing when nothing that was published opens there", () => {
    fs.rmSync(path.join(downloads, "older"), { recursive: true });
    resetPublishedVersions();
    expect(mac("0.4.1490", "12.7.6")).toBeNull();
    expect(mac("0.4.1490")).toBeNull();
    expect(mac("0.4.1490", "14.0")?.version).toBe("0.4.1500");
  });

  it("asks nothing of the other systems, nor of a Mac build that names no macOS", () => {
    publish("Tailzu-Setup.exe 0.4.1500", "w");
    expect(updateFor("0.4.100", "win32", "", "")).toMatchObject({ version: "0.4.1500", url: "https://x0bot.com/downloads/Tailzu-Setup.exe" });
    publish("Tailzu.dmg 0.4.1501", "p");
    expect(publishedRelease("mac", "")).toMatchObject({ version: "0.4.1501", needs: "", at: "Tailzu.dmg" });
  });

  it("serves both under the one name the website passes on", async () => {
    const app: FastifyInstance = Fastify();
    await registerStaticFileRoutes(app, { downloadsDir: downloads });
    try {
      const get = async (url: string) => { const r = await app.inject({ url }); return [r.statusCode, r.rawPayload.subarray(0, 1).toString(), r.headers["content-disposition"]]; };
      expect(await get("/downloads/Tailzu.dmg")).toEqual([200, "n", 'attachment; filename="Tailzu.dmg"']);
      expect(await get("/downloads/Tailzu.dmg?older=1")).toEqual([200, "o", 'attachment; filename="Tailzu.dmg"']);
      expect((await app.inject({ url: "/downloads/Tailzu.dmg?older=1", headers: { range: "bytes=0-9" } })).statusCode).toBe(206);
      // Asked only how big it is, each says its real size.
      for (const url of ["/downloads/Tailzu.dmg", "/downloads/Tailzu.dmg?older=1"]) {
        const [head, whole] = [await app.inject({ method: "HEAD", url }), await app.inject({ url })];
        expect([head.statusCode, head.headers["content-length"]]).toEqual([200, String(whole.rawPayload.length)]);
      }
      expect((await app.inject({ url: "/downloads/Tailzu-Setup.exe" })).statusCode).toBe(404);
      expect((await app.inject({ url: "/downloads/../deploy/undo.sh" })).statusCode).not.toBe(200);
    } finally { await app.close(); }
  });
});

describe("a bad build is taken back", () => {
  it("puts back the release before, on every system it reached and no other", () => {
    publish("Tailzu-Setup.exe 0.4.9", "w");
    publish("older/Tailzu.dmg 0.4.9", "a"); publish("Tailzu.dmg 0.4.9 13.0", "b");
    publish("older/Tailzu.dmg 0.4.10", "c"); publish("Tailzu.dmg 0.4.10 14.0", "d");
    expect(mac("0.4.8", "13.5")?.sha512).toBe(sha("c"));
    const r = undo("desktop");
    expect(r.code, r.out).toBe(0);
    expect(mac("0.4.8", "13.5")).toEqual({ version: "0.4.9", url: "https://x0bot.com/downloads/Tailzu.dmg", sha512: sha("b") });
    expect(mac("0.4.8")?.sha512).toBe(sha("a"));
    expect(fs.readFileSync(path.join(downloads, "Tailzu.dmg")).subarray(0, 1).toString()).toBe("b");
    expect(updateFor("0.4.8", "win32")?.version).toBe("0.4.9");
    // A copy on the bad build is not sent back to a lower number: the good code goes out under a higher one (docs/undo.md).
    expect(mac("0.4.10", "14.0")).toBeNull();
  });

  it("goes back to a kept build by name, says so when there is none, and keeps the last three", () => {
    for (const [v, c] of [["0.4.1", "a"], ["0.4.2", "b"], ["0.4.9", "c"], ["0.4.10", "d"]]) publish(`Tailzu.AppImage ${v}`, c!);
    expect(undo("list").out).toContain("Tailzu.AppImage: now 0.4.10, kept 0.4.10 0.4.9 0.4.2");
    expect(undo("desktop", "0.4.2").code).toBe(0);
    expect(updateFor("0.4.0", "linux")).toMatchObject({ version: "0.4.2", sha512: sha("b") });
    expect(undo("desktop", "0.4.1").code).toBe(1);
    expect(undo("desktop", "../..").code).toBe(1);
    expect(undo("desktop").code).toBe(1);
    expect(updateFor("0.4.0", "linux")?.version).toBe("0.4.2");
    // The next release goes out as any other.
    publish("Tailzu.AppImage 0.4.11", "e");
    expect(updateFor("0.4.10", "linux")).toMatchObject({ version: "0.4.11", sha512: sha("e") });
  });

  it("does not put back a file that is not the one that was published", () => {
    publish("Tailzu.AppImage 0.4.1", "a"); publish("Tailzu.AppImage 0.4.2", "b");
    fs.writeFileSync(path.join(downloads, "kept/0.4.1/Tailzu.AppImage"), build("x"));
    expect(undo("desktop").code).toBe(1);
    expect(updateFor("0.4.0", "linux")).toMatchObject({ version: "0.4.2", sha512: sha("b") });
  });
});

it("the build's key publishes the named installers and nothing else", () => {
  for (const words of ["", "Tailzu.dmg 0.4.2 13.0 x", "Tailzu-Setup.exe 0.4.2 13.0", "older/Tailzu.dmg 0.4.2 13.0", "Tailzu.dmg 0.4.2 ../13", "older/../x 0.4.2", "kept/0.4.1/Tailzu.dmg 0.4.1", "../Tailzu.dmg 1.1.1", "Tailzu.dmg 1.1"])
    expect(publish(words, "z").code, words).toBe(2);
  expect(fs.existsSync(path.join(downloads, "Tailzu.dmg"))).toBe(false);
});
