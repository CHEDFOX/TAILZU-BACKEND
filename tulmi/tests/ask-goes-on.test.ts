// What makes one ask go on from the last: the second reading of the words, the names on the screen, a "yes" to an offer, and the last few answers.
import { beforeEach, describe, expect, it } from "vitest";
import { offerIn, offerTaken, saysYes } from "../src/agent/offer.js";
import { RECENT_MS, RECENT_TURNS, forgetRecent, goesOn, keepGoing, keepTurnOf, recentThread, resetRecentForTests } from "../src/agent/recent.js";
import { decideUser } from "../src/askDecide/index.js";
import { depthOf } from "../src/askDecide/depth.js";
import { youStore } from "../src/you/store.js";
import { DEFAULT_SETTINGS } from "../src/you/settings.js";
import { nearWords } from "../src/pipeline/stt/near.js";
import { keepReading, otherReading, resetReadingsForTests } from "../src/pipeline/stt/otherReading.js";
import { sttPrompt } from "../src/pipeline/stt/prompt.js";

process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test";

beforeEach(() => { resetRecentForTests(); resetReadingsForTests(); });

describe("the names in front of them", () => {
  it("are the ones that look like names, and never a button's word or the start of a sentence", () => {
    expect(nearWords("powerlookofficial\nSponsored\nShop Now\nBaggy Cargo Pants\nPowerlook\nPowerlook\nLike\nReply")).toEqual(["Baggy Cargo Pants", "Powerlook"]);
    expect(nearWords("Home\nSearch\nReply\nForward\nThe meeting is at five. We are late. Then nothing.")).toEqual([]);
    expect(nearWords("Galaxy S24 Ultra vs iPhone 16\n₹24,999\nhttps://Example.com/Some/Page")).toEqual(["Galaxy S24 Ultra", "iPhone"]);
    expect(nearWords(undefined)).toEqual([]);
    // A password, a key, a code or a number of theirs is never one: this goes to the company that turns speech into words.
    expect(nearWords("Your new password is Hunter2x9\nAccess key AKIAIOSFODNN7EXAMPLE\nPassword: HunterGreen Two\nPassword\nBlueHorse Nine\nABCDE1234F\nABCDE1234F\nMH12AB1234\nPowerlook\nBaggy Cargo Pants")).toEqual(["Baggy Cargo Pants"]);
    expect(nearWords("what is the wifi password on this card?\nThe password is Hunter2x9.")).toEqual([]);
    expect(nearWords(Array.from({ length: 40 }, (_, i) => `Brand${String.fromCharCode(65 + (i % 26))}x Thing${String.fromCharCode(65 + (i % 26))}y`).join("\n"))).toHaveLength(6);
  });

  it("go last in the recogniser's run-up, and only when nothing before them says so already", () => {
    expect(sttPrompt("Powerlook", undefined, [], undefined, undefined, ["Powerlook", "Baggy Cargo Pants"])).toBe("Powerlook Baggy Cargo Pants");
    expect(sttPrompt(undefined, undefined, [], undefined, undefined, [])).toBeUndefined();
  });
});

describe("the second reading", () => {
  const HEARD = "Do a quality check for this pen.", OTHER = "Do a quality check for these pants.";
  it("is found by the words, whole or as one stretch of several, by that person, for a minute", () => {
    keepReading("u1", HEARD, OTHER, 0);
    keepReading("u1", "Should I buy it?", "Should I buy these?", 0);
    expect(otherReading("u1", HEARD, 1_000)).toBe(OTHER);
    expect(otherReading("u1", `${HEARD} Should I buy it?`, 1_000)).toBe(`${OTHER} Should I buy these?`);
    expect(otherReading("u1", "something else", 1_000)).toBeNull();
    expect(otherReading("u2", HEARD, 1_000)).toBeNull();
    expect(otherReading("u1", HEARD, 61_000)).toBeNull();
  });
  it("is of the clip they came from, and never put into other words that share a piece of it", () => {
    for (const [heard, other, asked] of [["Call Riya", "Call Priya", "Call Riya back tomorrow and say no"], ["no", "know", "is it a good notebook or not"], ["Send it", "Spend it", "Send it to Rahul on WhatsApp"], ["हा", "ना", "वहाँ से हाथ की घड़ी लेनी चाहिए क्या"]]) {
      resetReadingsForTests();
      keepReading("u1", heard!, other, 0);
      expect(otherReading("u1", asked!, 1_000), asked).toBeNull();
      keepReading("u1", asked!, undefined, 500);
      expect(otherReading("u1", asked!, 1_000), asked).toBeNull();
    }
    // The name they call it by is cut off before the words are asked.
    keepReading("u1", "Blip, check this pen", "Blip, check these pants", 600);
    expect(otherReading("u1", "check this pen", 1_000)).toBe("Blip, check these pants");
  });
  it("is nothing where the two agreed", () => {
    keepReading("u1", HEARD, undefined, 0);
    keepReading("u1", HEARD, HEARD, 0);
    expect(otherReading("u1", HEARD, 1)).toBeNull();
  });
  it("is shown to the brain beside what was said", () => {
    const told = decideUser({ words: HEARD, other: OTHER });
    expect(told).toContain(HEARD);
    expect(told).toContain(OTHER);
    expect(decideUser({ words: HEARD })).not.toContain("second recogniser");
  });
});

describe("a yes to an offer", () => {
  const answered = "Skip them at full price. Want me to find them cheaper on Myntra?";
  it("is the offer, in English, Hinglish and Hindi", () => {
    for (const s of ["yes", "Yes please.", "haan karo", "go ahead", "हाँ कर दो", "sure, do it"]) expect(offerTaken(s, [{ answered }]), s).toBe("Want me to find them cheaper on Myntra?");
  });
  it("is nothing when the words say something of their own, or nothing was offered", () => {
    for (const s of ["yes, the blue one", "no", "what about shoes", "okay so what is a verb"]) expect(offerTaken(s, [{ answered }]), s).toBeNull();
    expect(offerTaken("yes", [{ answered: "It's a chart." }])).toBeNull();
    expect(offerTaken("yes", undefined)).toBeNull();
    expect(offerIn("")).toBeNull();
    expect(saysYes("yes ".repeat(40))).toBe(false);
  });
});

describe("the last few answers", () => {
  it("are kept for a while, newest last, for that person and device", () => {
    for (let i = 0; i < RECENT_TURNS + 2; i++) keepTurnOf("desk:u1", { asked: `q${i}`, answered: `a${i}` }, i);
    const had = recentThread("desk:u1", 100);
    expect(had).toHaveLength(RECENT_TURNS);
    expect(had.at(-1)).toEqual({ asked: "q5", answered: "a5" });
    expect(recentThread("phone:u1", 100)).toEqual([]);
    expect(recentThread("desk:u1", 5 + RECENT_MS)).toEqual([]);
  });
  it("need both a question and an answer", () => {
    keepTurnOf("k", { asked: "q", answered: " " });
    keepTurnOf("k", { asked: "", answered: "a" });
    expect(recentThread("k")).toEqual([]);
  });
});

describe("what a route goes on from", () => {
  const turn = { asked: "what is this letter about", answered: "Your appointment is on 4 January." };
  const personalise = (on: boolean) => youStore().putSettings("u7", { ...DEFAULT_SETTINGS, privacy: { personalise: on } }, 0);
  it("is nothing while they have \"use what you've told your bots\" off, whichever side of the answer it was turned off", async () => {
    await personalise(false);
    await keepGoing("desk", "u7", turn);
    expect(recentThread("desk:u7")).toEqual([]);
    await personalise(true);
    await keepGoing("desk", "u7", turn);
    expect(await goesOn("desk", "u7")).toEqual([turn]);
    await personalise(false);
    expect(await goesOn("desk", "u7")).toEqual([]);
    await personalise(true);
  });
  it("is nobody's for a sign-in that several people share, and never an answer that holds a password", async () => {
    await keepGoing("desk", "static-abc123", turn);
    expect(await goesOn("desk", "static-abc123")).toEqual([]);
    await keepGoing("desk", "u8", { asked: "what is the wifi password on this card", answered: "The password is Hunter2x9." });
    expect(await goesOn("desk", "u8")).toEqual([]);
  });
  it("is the same to the end of a run, and gone at once when they clear it", async () => {
    await keepGoing("desk", "u9", turn, 0);
    expect(await goesOn("desk", "u9", { id: "r1", step: 0 }, RECENT_MS - 1_000)).toEqual([turn]);
    expect(await goesOn("desk", "u9", { id: "r1", step: 1 }, RECENT_MS + 20_000)).toEqual([turn]);
    expect(await goesOn("desk", "u9", { id: "r2", step: 1 }, RECENT_MS - 1_000)).toEqual([]);
    forgetRecent("u9");
    expect(await goesOn("desk", "u9", { id: "r1", step: 2 }, RECENT_MS + 21_000)).toEqual([]);
    expect(await goesOn("desk", "u9", { id: "r3", step: 0 }, 1_000)).toEqual([]);
  });
});

describe("a judgement is worth thinking about", () => {
  it("whether to buy, sign or trust it, which is best, and the best of something", () => {
    for (const s of ["should I buy these or not", "is this legit", "do a quality check and audit for these pants", "which phone is best under 20000", "best phones under 20000",
      "best restaurant in Delhi", "ye pant kaisi hai", "lena chahiye kya", "is this a good deal", "should I sign this"]) expect(depthOf(s).depth, s).toBe("think");
    for (const s of ["what time is it", "where is export", "the best way to boil eggs", "best regards from me", "mausam kaisa rahega", "open spotify"]) expect(depthOf(s).depth, s).toBe("quick");
  });
});
