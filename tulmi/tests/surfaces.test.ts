import { describe, expect, it } from "vitest";
import { answerSurface, registerSurface, unregisterSurface } from "../src/routes/surfaces.js";

const user = { id: "u1" };

describe("surfaces: the server's side of a new thing on the desktop", () => {
  it("answers a surface's request with its handler, as the person, with the path and body it sent", async () => {
    registerSurface("hello-test", ({ user: u, path, body }) => ({ who: u.id, path, body }));
    try {
      const r = await answerSurface("hello-test", "today/3", { n: 1 }, user);
      expect(r).toEqual({ status: 200, body: { who: "u1", path: "today/3", body: { n: 1 } } });
    } finally { unregisterSurface("hello-test"); }
  });

  it("a surface with no handler is a 404; a bad name or path a 400; a handler that throws a 500", async () => {
    expect((await answerSurface("nobody", "x", {}, user)).status).toBe(404);
    expect((await answerSurface("Bad", "x", {}, user)).status).toBe(400);
    expect((await answerSurface("ok", "../account", {}, user)).status).toBe(400);
    registerSurface("boom-test", () => { throw new Error("nope"); });
    try {
      const r = await answerSurface("boom-test", "", {}, user);
      expect(r.status).toBe(500);
    } finally { unregisterSurface("boom-test"); }
  });

  it("a name is registered once, and only a surface's name", () => {
    registerSurface("once-test", () => ({}));
    try {
      expect(() => registerSurface("once-test", () => ({}))).toThrow();
      expect(() => registerSurface("Not A Name", () => ({}))).toThrow();
    } finally { unregisterSurface("once-test"); }
  });
});
