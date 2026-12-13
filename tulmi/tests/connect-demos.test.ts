/**
 * The review videos (scripts/connect-demos): a reviewer rejects a video that does not show a permission in use, so every
 * scope an app asks for must be shown by some shot of its board, and every app that asks Google for a scope must be on
 * Google's board (one Google project, one verification, one video). Plus the composer's own arithmetic.
 */
import { describe, expect, it } from "vitest";
import { CATALOG } from "../src/connectors/catalog.js";
import { BOARDS } from "../scripts/connect-demos/storyboards.js";
import { cutsOf, shownUrl, spans, wrap, type Mark } from "../scripts/connect-demos/compose.js";

const def = (id: string) => CATALOG.find((c) => c.id === id);

describe("review video storyboards", () => {
  it("names only apps in the catalog, once per board", () => {
    for (const b of BOARDS) {
      const ids = b.apps.map((a) => a.app);
      expect(new Set(ids).size, b.id).toBe(ids.length);
      for (const id of ids) expect(def(id), `${b.id}: ${id}`).toBeTruthy();
    }
    expect(new Set(BOARDS.map((b) => b.id)).size).toBe(BOARDS.length);
  });

  it("shows every scope each app asks for", () => {
    for (const b of BOARDS) {
      for (const a of b.apps) {
        const shown = new Set(a.shots.flatMap((s) => s.uses));
        const missing = (def(a.app)!.scopes ?? []).filter((s) => !shown.has(s));
        expect(missing, `${b.id}/${a.app}`).toEqual([]);
      }
    }
  });

  it("puts every app that asks Google for a scope on Google's board", () => {
    const google = new Set(BOARDS.find((b) => b.id === "google")!.apps.map((a) => a.app));
    const asking = CATALOG.filter((c) => (c.scopes ?? []).some((s) => s.startsWith("https://www.googleapis.com/auth/"))).map((c) => c.id);
    expect(asking.filter((id) => !google.has(id))).toEqual([]);
  });

  it("has a caption, words to type and the permission shown in every shot; a write presses the window's own yes", () => {
    for (const b of BOARDS) {
      expect(b.apps.length, b.id).toBeGreaterThan(0);
      for (const a of b.apps) {
        expect(a.shots.length, a.app).toBeGreaterThan(0);
        for (const s of a.shots) {
          expect(s.say.trim().length, a.app).toBeGreaterThan(5);
          expect(s.shows.trim().length, a.app).toBeGreaterThan(10);
          expect(s.uses.length, `${a.app}: ${s.say}`).toBeGreaterThan(0);
          if (s.approve) expect(s.approve).toBe("Yes, do it");
        }
      }
    }
  });

  it("rehearses an app only with an answer for each shot, and a stand-in for each MCP server it reaches", () => {
    for (const b of BOARDS) {
      for (const a of b.apps.filter((x) => x.shots.some((s) => s.rehearsal))) {
        for (const s of a.shots) {
          expect(s.rehearsal, `${a.app}: ${s.say}`).toBeTruthy();
          if (s.approve) expect(s.rehearsal!.asking, `${a.app}: ${s.say}`).toBeTruthy();
        }
        const d = def(a.app)!;
        if ((d.kind ?? "mcp") === "mcp") {
          const u = new URL(d.url!);
          const server = b.rehearsal?.mcp[u.host + u.pathname];
          expect(server, a.app).toBeTruthy();
          for (const s of a.shots) expect(server!.tools.map((t) => t.name), s.say).toContain(s.rehearsal!.tool);
        }
      }
    }
  });
});

describe("review video composer", () => {
  it("keeps the client ID readable in a long sign-in address", () => {
    const u = "https://accounts.google.com/o/oauth2/v2/auth?response_type=code&code_challenge=" + "x".repeat(80) + "&client_id=123-abc.apps.googleusercontent.com&scope=a";
    const s = shownUrl(u, 118);
    expect(s.startsWith("https://accounts.google.com/o/oauth2/v2/auth?client_id=123-abc.apps.googleusercontent.com&")).toBe(true);
    expect(s.length).toBeLessThanOrEqual(118);
    expect(shownUrl("https://www.tiktok.com/v2/auth/authorize/?client_key=aw1&scope=user.info.basic")).toContain("client_key=aw1&");
    expect(shownUrl("")).toBe("");
  });

  it("wraps a caption to at most three lines", () => {
    const w = wrap("word ".repeat(80), 40);
    expect(w.split("\n").length).toBe(3);
    for (const line of w.split("\n")) expect(line.length).toBeLessThanOrEqual(40);
  });

  it("takes the cut parts out and moves later times back", () => {
    const marks: Mark[] = [
      { t: 1, kind: "caption", text: "a" }, { t: 2, kind: "cut-start" }, { t: 12, kind: "cut-end" }, { t: 13, kind: "caption", text: "b" },
    ];
    const { kept, at } = cutsOf(marks, 20);
    expect(kept).toEqual([[0, 2], [12, 20]]);
    expect(at(1)).toBe(1);
    expect(at(13)).toBe(3);
    expect(at(20)).toBe(10);
    expect(spans(marks, "caption", 20)).toEqual([{ from: 1, to: 13, text: "a" }, { from: 13, to: 20, text: "b" }]);
    // A sign-in never finished is cut to the end.
    expect(cutsOf([{ t: 5, kind: "cut-start" }], 9).kept).toEqual([[0, 5]]);
  });
});
