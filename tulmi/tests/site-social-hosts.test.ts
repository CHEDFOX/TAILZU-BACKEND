/** Facebook's sign-in opens inside an app that says it can go there, and no other app is sent its name (kit.ts canSiteSocial). */
import { describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.CLOUD_BROWSER = "true"; process.env.CONNECTOR_TOKEN_KEY ||= Buffer.alloc(32, 7).toString("base64"); });
import { buildBotsScreen } from "../src/experience/bots/index.js";
import { fakeDeps } from "../src/experience/bots/fixtures.js";
import { PAGE_SHAPE, pageShape } from "../src/sites/phone.js";
import { walk } from "../src/experience/bots/lint.js";

const siteView = async (client: "phone" | "desktop", can: string[]): Promise<{ hosts: string[] }> => {
  const s = await buildBotsScreen({
    screenId: "bots.site.signin", client, params: { url: "https://www.swiggy.com/auth" }, tzOffsetMinutes: -330, user: { id: "u1", name: "Rahul" },
    can: new Set(["SiteView", ...can]), desk: { pages: client === "desktop", notes: false },
  }, fakeDeps({ api: {} }));
  return walk(s.root!).find((n) => n.type === "SiteView")!.props as never;
};

describe("where a sign-in may hand off to", () => {
  it("a phone in people's hands: Google and Apple only, since it draws nothing for a host it does not know", async () => {
    const p = await siteView("phone", []);
    expect(p.hosts.join()).not.toContain("facebook");
  });
  it("a phone that says SiteViewSocial, and the window: Facebook too", async () => {
    for (const p of [await siteView("phone", ["SiteViewSocial"]), await siteView("desktop", [])]) {
      expect(p.hosts).toEqual(expect.arrayContaining(["www.facebook.com", "m.facebook.com"]));
    }
  });
});

describe("somewhere else in the middle of a sign-in", () => {
  /** PAGE_SHAPE on a page with nothing on it, such as an account chooser. */
  const at = (host: string, shape = PAGE_SHAPE, path = "/x"): boolean => {
    const document = { title: "Choose an account", querySelectorAll: () => [] };
    return (new Function("location", "document", `return ${shape}`)({ href: `https://${host}/x`, hostname: host, pathname: path }, document) as { signIn: boolean }).signIn;
  };
  it("Google's, Apple's or Facebook's page is never the site with them signed in", () => {
    for (const h of ["accounts.google.com", "appleid.apple.com", "www.facebook.com", "m.facebook.com"]) expect(at(h), h).toBe(true);
    for (const h of ["www.swiggy.com", "notfacebook.com", "accounts.google.com.evil.net"]) expect(at(h), h).toBe(false);
  });
  it("Facebook, when Facebook is the site being connected, can be where they are signed in", () => {
    expect([at("www.facebook.com", pageShape("facebook.com")), at("www.facebook.com", pageShape("swiggy.com"))]).toEqual([false, true]);
    expect([at("www.facebook.com", pageShape("facebook.com"), "/two_step_verification/x"), at("accounts.google.com", pageShape("facebook.com"))]).toEqual([true, true]);
  });
});
