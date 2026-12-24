import { describe, expect, it } from "vitest";
import { abilitiesText, askAbilities, asksAbilities } from "../src/abilities/list.js";

describe("what X0 can do, said once", () => {
  it("lists only what is on", () => {
    const all = abilitiesText({ at: "ask", draws: true, system: true, files: true, looks: true, clips: true, search: true, apps: ["Gmail"], bots: [{ name: "Nudj", does: "their days" }] });
    for (const w of ["Draw or write", "shut down", "files", "screenshot", "recording", "on the web", "Gmail", "Nudj (their days)"]) expect(all).toContain(w);
    const few = abilitiesText({ at: "ask" });
    for (const w of ["Draw or write", "shut down", "folders", "screenshot", "on the web", "connected apps", "bots"]) expect(few).not.toContain(w);
    expect(all.length).toBeLessThan(1500);
    expect(abilitiesText({ at: "xobe" })).not.toMatch(/films|pictures/);
    expect(abilitiesText({ at: "xobe", pictures: true, computer: true })).toMatch(/Make pictures[\s\S]*Do a job on their computer/);
  });
  it("reads them off the device", () => {
    const on = askAbilities({ platform: "mac", capabilities: ["UiBoard", "PictureHands"], flow: { v: 1, can: ["picture", "clip"] } } as never);
    expect(on).toMatchObject({ draws: true, system: false, files: false, looks: true, clips: true });
    expect(askAbilities({ platform: "win", capabilities: [] } as never).system).toBe(true);
  });
  it("knows when it is asked, in the ways people ask", () => {
    for (const s of ["what can you do", "What all can you do?", "what can you do for me", "what else can you help me with", "what are you capable of", "what are your features", "show me your skills",
      "tell me what you can do", "how can you help me?", "tum kya kar sakte ho", "tum kya kya kar sakte ho", "aap kya kar sakti ho?", "blip kya kar sakta hai", "तुम क्या कर सकते हो", "what can blip do"]) expect([s, asksAbilities(s)]).toEqual([s, true]);
    for (const s of ["what can you do about this error", "what can i do here", "what does this do", "can you do this for me", "what can you do with this photo", "main kya kar sakta hoon", "explain the features of this phone",
      "how can you help me with this", "what do you think", "do it", "what are the features of react"]) expect([s, asksAbilities(s)]).toEqual([s, false]);
  });
});
