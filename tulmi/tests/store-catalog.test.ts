import { describe, expect, it } from "vitest";
import { storeUpdateFor } from "../src/experience/desktopRelease.js";
import { createStoreCatalog, publishedVersionIn } from "../src/experience/storeCatalog.js";

// What displaycatalog.mp.microsoft.com answers for X0 Bot (trimmed): an Appx and an Msix of each published build.
const ANSWER = {
  Products: [{
    LocalizedProperties: [{ ProductTitle: "X0 Bot" }],
    DisplaySkuAvailabilities: [{ Sku: { Properties: { Packages: [
      { PackageFullName: "XOOTEQLAB.Tailzu_0.4.1427.0_x64__rg9cx7es1w4p4" },
      { PackageFullName: "XOOTEQLAB.Tailzu_0.4.1432.0_x64__rg9cx7es1w4p4" },
      { PackageFullName: "Someone.Else_9.9.9.0_x64__abc" },
    ] } } }],
  }],
};
const STORE = new Set(["DeskStore", "DeskStoreUpdate"]);

describe("the Microsoft Store's published version, and the update card a Store install is offered", () => {
  it("reads the highest version of our own packages, nobody else's", () => {
    expect(publishedVersionIn(ANSWER)).toBe("0.4.1432");
    expect(publishedVersionIn({})).toBe("");
    expect(publishedVersionIn(null)).toBe("");
  });

  it("a Store install that says nothing waiting is offered what the Store has published, when its build is older", () => {
    const published = () => "0.4.1432";
    expect(storeUpdateFor("0.4.1415", "", STORE, published)).toBe("0.4.1432");
    expect(storeUpdateFor("0.4.1432", "", STORE, published)).toBeNull();
    expect(storeUpdateFor("0.4.1440", "", STORE, published)).toBeNull();
    // What the install says itself comes first.
    expect(storeUpdateFor("0.4.1415", "0.4.1427", STORE, published)).toBe("0.4.1427");
    // Not a Store install, or one whose window cannot show the card: nothing, and the catalog is not even read.
    let read = 0;
    const counted = () => { read++; return "0.4.1432"; };
    expect(storeUpdateFor("0.4.1415", "", new Set(["DeskStore"]), counted)).toBeNull();
    expect(storeUpdateFor("0.4.1415", "", undefined, counted)).toBeNull();
    expect(read).toBe(0);
  });

  it("is read in the background at most every half hour, and a failed read keeps the last good one", async () => {
    let t = 0, calls = 0, fail = false;
    const fetch = (async () => { calls++; if (fail) throw new Error("offline"); return new Response(JSON.stringify(ANSWER), { status: 200 }); }) as unknown as typeof globalThis.fetch;
    const c = createStoreCatalog({ fetch, now: () => t, ttlMs: 1000 });
    expect(c.version()).toBe("");
    await c.refresh();
    expect(c.version()).toBe("0.4.1432");
    expect(calls).toBe(1);
    t = 500; c.version();
    expect(calls).toBe(1);
    fail = true; t = 2000;
    expect(c.version()).toBe("0.4.1432");
    await c.refresh();
    expect(c.version()).toBe("0.4.1432");
  });
});
