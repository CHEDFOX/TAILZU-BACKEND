import { describe, expect, it } from "vitest";
import type { ActionSpec, Node } from "../../shared/types/sdui.js";

// My servers' page (screens/you/serversPage.ts, bots.app-connect with id my-servers) and the approval of a server's code (screens/link.ts).
process.env.NODE_ENV = "test";
process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.BOTS_APP = "true";
process.env.DEV_SKIP_AUTH = "true";
process.env.SERVERS = "true";
process.env.CONNECTORS = "true";
process.env.CONNECTOR_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, FIXED_NOW } = await import("../src/experience/bots/fixtures.js");
const { lintTree, walk } = await import("../src/experience/bots/lint.js");
const { letIn } = await import("../src/experience/bots/screens/you/serversPage.js");
type Built = Awaited<ReturnType<typeof buildBotsScreen>>;

const DAY = 86_400_000;
const ID = (n: number) => `5f0c1a2b-0000-4000-8000-00000000000${n}`;
const COMMAND = "curl -fsSL https://api.x0bot.com/server.sh | sh";
const base = { lookOnly: false, lookOnlyThere: false, createdAt: FIXED_NOW - 3 * DAY, lastSeenAt: FIXED_NOW - 60_000 };
const SERVERS = {
  command: COMMAND,
  servers: [
    { ...base, id: ID(1), name: "web-1", how: "agent", online: true, os: "Ubuntu 24.04 LTS" },
    { ...base, id: ID(2), name: "db", how: "ssh", online: false, os: "", lastSeenAt: null, ssh: { address: "deploy@db.example.com", publicKey: "ssh-ed25519 AAAAC3Nz x0bot", ready: false } },
    { ...base, id: ID(3), name: "old", how: "agent", online: false, os: "Debian 12", lookOnly: true, lookOnlyThere: true },
  ],
};
const build = (screenId: string, client: "phone" | "desktop", params: Record<string, string>, api: Record<string, unknown>): Promise<Built> =>
  buildBotsScreen({
    screenId, client, params, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya", email: "aanya@example.in" },
    can: new Set(["BotsKit"]), desk: { pages: false, notes: false },
  }, fakeDeps({ api }));
const texts = (n: Node): string[] => walk(n).filter((x) => x.type === "Text").map((x) => String(x.props?.content));
function actions(v: unknown, out: ActionSpec[] = []): ActionSpec[] {
  if (Array.isArray(v)) v.forEach((x) => actions(x, out));
  else if (v && typeof v === "object") { if (typeof (v as { kind?: unknown }).kind === "string") out.push(v as ActionSpec); Object.values(v).forEach((x) => actions(x, out)); }
  return out;
}
const calls = (s: Built) => [...new Set((actions(s.root).filter((a) => a.kind === "callEndpoint") as Array<{ method: string; path: string }>).map((a) => `${a.method} ${a.path}`))];

describe("My servers", () => {
  for (const client of ["phone", "desktop"] as const) {
    it(`lists each, and shows both ways to connect another (${client})`, async () => {
      const s = await build("bots.app-connect", client, { id: "my-servers" }, { "GET /v1/servers": SERVERS });
      expect(lintTree(s.root!)).toEqual([]);
      const t = texts(s.root!).join("\n");
      for (const w of ["web-1", "Connected now · Ubuntu 24.04 LTS", "Hasn't let X0 in yet", "looking only", COMMAND, letIn("ssh-ed25519 AAAAC3Nz x0bot"), "Remove web-1?"]) expect(t).toContain(w);
      expect(calls(s)).toEqual(expect.arrayContaining([`DELETE /v1/servers/${ID(1)}`, `POST /v1/servers/${ID(1)}`, `POST /v1/servers/${ID(2)}/check`, "POST /v1/servers/ssh"]));
      expect(calls(s)).not.toContain(`POST /v1/servers/${ID(1)}/check`);
    });
  }

  it("with none, starts with the line to run", async () => {
    const s = await build("bots.app-connect", "phone", { id: "my-servers" }, { "GET /v1/servers": { servers: [], command: COMMAND } });
    expect(lintTree(s.root!)).toEqual([]);
    expect(texts(s.root!)).toEqual(expect.arrayContaining(["Connect a server", COMMAND]));
  });

  it("Settings opens it", async () => {
    const s = await build("bots.settings", "phone", {}, {});
    expect(actions(s.root).some((a) => a.kind === "navigate" && JSON.stringify(a).includes("my-servers"))).toBe(true);
  });
});

describe("a server's code", () => {
  const LINK = { kind: "server", deviceName: "web-1", platform: "linux", createdAt: FIXED_NOW - 5000, expiresAt: FIXED_NOW + 200_000, status: "pending", canApprove: true, account: "aanya@example.in" };
  for (const client of ["phone", "desktop"] as const) {
    it(`says what a yes lets X0 do, on both (${client})`, async () => {
      const s = await build("bots.link", client, { c: "ABCDEFGH" }, { "POST /v1/auth/link/view": LINK });
      expect(lintTree(s.root!)).toEqual([]);
      const t = texts(s.root!).join("\n");
      expect(t).toContain("Connect web-1?");
      expect(t).toContain("after your yes to each one");
      expect(t).not.toMatch(/xode login|Signs in as/);
    });
  }
});
