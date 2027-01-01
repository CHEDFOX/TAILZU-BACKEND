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
      "tell me what you can do", "who are you and what can you do?", "who are you? what can you do", "how can you help me?", "tum kya kar sakte ho", "tum kya kya kar sakte ho", "aap kya kar sakti ho?", "blip kya kar sakta hai", "तुम क्या कर सकते हो", "what can blip do"]) expect([s, asksAbilities(s)]).toEqual([s, true]);
    for (const s of ["what can you do about this error", "what can i do here", "what does this do", "can you do this for me", "what can you do with this photo", "main kya kar sakta hoon", "explain the features of this phone",
      "how can you help me with this", "who are you", "who are you and what can you do about my refund", "what do you think", "do it", "what are the features of react"]) expect([s, asksAbilities(s)]).toEqual([s, false]);
  });
  it("in Hinglish and Hindi, only when that is the whole of what they said", () => {
    for (const s of ["kya kya kar sakte ho", "acha batao tum kya kya kar sakte ho", "suno blip tum kya kya kar lete ho", "aur kya kar sakte ho", "aap kya kya kar sakte hain", "tum mere liye kya kar sakte ho", "kya kar sakte ho tum", "aap meri kya madad kar sakte ho", "tum meri help kaise kar sakte ho",
      "तुम क्या क्या कर सकते हो", "आप क्या कर सकते हैं?", "अच्छा बताओ तुम क्या कर सकते हो", "तुम मेरी क्या मदद कर सकते हो", "hey blip what can you do", "I'm new here. What can you do?", "so what all can you do on my computer"]) expect([s, asksAbilities(s)]).toEqual([s, true]);
    for (const s of ["laptop bahut slow hai kya kar sakte hain", "ghutne me dard hai kya kar sakte hain", "goa me 3 din me kya kya kar sakte hain", "is error ka kya kar sakte hain", "kya kar sakte hai agar visa reject ho jaye", "is bimari mein kya kar sakte ho", "kya kar sakte hain", "hum kya kar sakte hain",
      "tum kya kar rahe ho", "aap kya karte ho office me", "kya tum mail bhej sakte ho", "Rahul bola tum kya kar sakte ho akele", "translate \"tum kya kar rahe ho\" to English", "सिर दर्द में क्या कर सकते हैं", "तुम क्या कर रहे हो", "हम क्या कर सकते हैं", "क्या तुम मेल भेज सकते हो",
      "what can you do with python", "what can you do with an mba degree", "what can you do with 500 rupees in Goa", "what can you do about my refund", "my laptop is slow what can you do", "tell me what you can do about this bill"]) expect([s, asksAbilities(s)]).toEqual([s, false]);
  });
});
