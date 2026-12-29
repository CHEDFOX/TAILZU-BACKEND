/** A break on somebody's computer (routes/app/problem.ts): what is taken, what is trimmed, and when the owner is told. */
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

const kept: { err: Error; ctx: Record<string, unknown> }[] = [];
vi.mock("../src/observability.js", async (real) => ({ ...(await real<object>()), captureException: (err: Error, ctx: Record<string, unknown>) => { kept.push({ err, ctx }); } }));
const { registerProblemRoutes } = await import("../src/routes/app/problem.js");

const GOOD = { what: "error", name: "TypeError", said: "x is not a function", stack: ["src/main/main.js:247:3 send"], version: "1.0.80", platform: "darwin", arch: "arm64", os: "25.1.0", at: 5 };
let at = Date.UTC(2026, 11, 1);
function server() {
  const told: { title: string; body: string }[] = [], app = Fastify();
  registerProblemRoutes(app, { rateLimit: {}, now: () => at, alert: async (m) => { told.push(m); } });
  return { told, send: (payload: unknown) => app.inject({ method: "POST", url: "/v1/app/problem", payload: payload as object }) };
}
afterEach(() => { kept.length = 0; });

describe("an app that broke", () => {
  it("is kept with the server's own errors, and the owner is told once for a new kind in a version", async () => {
    const s = server();
    expect((await s.send(GOOD)).statusCode).toBe(204);
    expect((await s.send(GOOD)).statusCode).toBe(204);
    expect(kept).toHaveLength(2);
    expect(kept[0]!.err).toMatchObject({ name: "TypeError", message: "x is not a function" });
    expect(kept[0]!.err.stack).toContain("at src/main/main.js:247:3 send");
    expect(s.told).toEqual([expect.objectContaining({ title: "Mac app 1.0.80 broke", body: expect.stringContaining("at src/main/main.js:247") })]);
    await s.send({ ...GOOD, version: "1.0.81" });
    expect(s.told).toHaveLength(2);
  });

  it("tells them three a day at most, and again the next day", async () => {
    const s = server();
    for (let i = 0; i < 6; i++) await s.send({ ...GOOD, name: `Kind${i}` });
    expect(s.told).toHaveLength(3);
    at += 86_400_000;
    await s.send({ ...GOOD, name: "Tomorrow" });
    expect(s.told).toHaveLength(4);
  });

  it("puts nothing somebody wrote on the owner's phone, and keeps no address or email", async () => {
    const s = server();
    await s.send({ ...GOOD, name: "Call https://bad.example now", said: "see https://bad.example/x?t=1 or a@b.example", stack: ["Win money at bad.example"], what: "page", where: "<b>click</b>" });
    expect(JSON.stringify(s.told)).not.toMatch(/bad|click|money/);
    expect(kept[0]!.err.message).toBe("see <address> or <email>");
  });

  it.each([{}, { ...GOOD, version: "latest; rm" }, { ...GOOD, platform: "ios" }, { ...GOOD, what: "note" }, { ...GOOD, stack: Array(13).fill("a") }, "text"])("does not take what is no report: %j", async (b) => {
    const r = await server().send(b);
    expect([400, 415]).toContain(r.statusCode);
    expect(kept).toHaveLength(0);
  });
  it("does not take a big one", async () => { expect((await server().send({ ...GOOD, more: "x".repeat(9000) })).statusCode).toBe(413); });
});
