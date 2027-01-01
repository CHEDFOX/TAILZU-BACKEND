/**
 * WHAT THE PRIVACY PAGE SAYS OF THE WEBSITES PEOPLE SIGN IN TO (routes/site/policies/privacy.ts 13.6): there only where a person can sign in to
 * one, and true beside the rest of the page, which says X0 Bot reads none of their email and has no access to the apps it opens.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

const page = async (env: Record<string, string>): Promise<string> => {
  vi.resetModules();
  for (const [k, v] of Object.entries({ CLOUD_BROWSER: "", SITE_COD_PLACE: "", ...env })) vi.stubEnv(k, v);
  return (await import("../src/routes/site/policies/privacy.js")).PRIVACY_POLICY_HTML;
};
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("the websites people sign in to, on the privacy page", () => {
  it("off: nothing is said of them, and the page is as it was", async () => {
    const off = await page({});
    expect(off).not.toContain("13.6");
    expect(off).not.toContain("Your sites");
    expect(off).toContain("it reads none of your email.</p>");
    expect(off).toContain("and never sends or pays for you.</p>");
  });

  it("on: what it does, reads, keeps and deletes, and the two lines that would be untrue say where they stop", async () => {
    const on = await page({ CLOUD_BROWSER: "true" });
    expect(on).toContain('<h3 id="your-sites">13.6 Websites you sign in to (Your sites)</h3>');
    expect(on).toContain("it reads none of your email, unless you sign in there yourself in Your sites (see 13.6).</p>");
    expect(on).toContain("never sends or pays for you, unless you sign in there yourself in Your sites (see 13.6).</p>");
    for (const said of ["never stores your password", "opens your Gmail, your Drive and your Photos", "waits for your yes", "encrypted with AES-256-GCM", "never the street or the house", "Tap Disconnect"]) expect(on).toContain(said);
    expect(on).toContain("<strong>Websites you sign in to:</strong>");
  });

  it("an order placed for them is said only where one can be", async () => {
    expect(await page({ CLOUD_BROWSER: "true" })).not.toContain("Place order button for you");
    expect(await page({ CLOUD_BROWSER: "true", SITE_COD_PLACE: "true" })).toContain("Place order button for you");
    expect(await page({ SITE_COD_PLACE: "true" })).not.toContain("Place order button for you");
  });

  it("the number of orders it says are kept is the number that are", async () => {
    const on = await page({ CLOUD_BROWSER: "true" });
    const { ORDERS_KEPT } = await import("../src/sites/history/store.js");
    expect(on).toContain(`Up to ${ORDERS_KEPT} of your past orders`);
  });
});
