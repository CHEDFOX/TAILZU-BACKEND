/**
 * The instruction never reaches the field, and the writer says which words it was.
 *
 * "How are you? Write this in Japanese" came back as
 * "How are you?日本語で書いてください" — the message left as it was and the
 * instruction translated into it. A pattern used to cut the tail off before
 * the writer saw it, and "Talk to the client tomorrow. Keep it professional"
 * lost its second sentence with it. So the writer reads every word and names
 * the ones that were for it (<asked>); the pattern stands in only when there
 * is no answer to go by (docs/word-rules.md).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ system: string; user: string }> = [];
let reply = "";
vi.mock("openai", () => ({
  default: class {
    chat = {
      completions: {
        create: async (req: { messages: Array<{ role: string; content: string }> }) => {
          calls.push({ system: req.messages[0]!.content, user: req.messages[1]!.content });
          return { choices: [{ message: { content: reply } }] };
        },
      },
    };
  },
}));

process.env.OPENROUTER_API_KEY = "k";
process.env.OPENAI_API_KEY = "k";
process.env.STT_PROVIDER = "openai";
process.env.DEV_SKIP_AUTH = "true";

const { splitInstruction, heardAs } = await import("../src/pipeline/commands.js");
const { assist } = await import("../src/pipeline/cleanup.js");
const { WRITER } = await import("./writer-prompt.js");
/** What they said: the last fence of the user message. */
const said = (user: string) => user.slice(user.lastIndexOf("<said>"));

/** All of it is their message: nothing in it was for the writer. */
const whole = (message: string) => ({ message, asked: "", language: false, piece: false });

describe("what counts as an instruction, when there is no answer to go by", () => {
  it("cuts a request that follows a finished sentence", () => {
    expect(splitInstruction("How are you? Write this in Japanese"))
      .toEqual({ message: "How are you?", asked: "Write this in Japanese", language: true, piece: false });
    expect(splitInstruction("Hi Priya, the deck is done. Translate it to Hindi."))
      .toEqual({ message: "Hi Priya, the deck is done.", asked: "Translate it to Hindi", language: true, piece: false });
  });

  it("cuts a request set off by a break or a connector", () => {
    expect(splitInstruction("kal milte hain paanch baje, make it formal"))
      .toEqual({ message: "kal milte hain paanch baje", asked: "make it formal", language: false, piece: false });
    expect(splitInstruction("the meeting moved to three and make it shorter"))
      .toEqual({ message: "the meeting moved to three", asked: "and make it shorter", language: false, piece: false });
  });

  it("takes the whole connector, and counts a line break as a boundary", () => {
    // "and then" used to leave its "and" behind, at the end of the message.
    expect(splitInstruction("ok so, and then make it shorter"))
      .toEqual({ message: "ok so", asked: "and then make it shorter", language: false, piece: false });
    expect(splitInstruction("the plan is ready\nmake it shorter"))
      .toEqual({ message: "the plan is ready", asked: "make it shorter", language: false, piece: false });
  });

  it("leaves a sentence that only ends like a request", () => {
    // No boundary: the words run straight on from the message.
    for (const s of ["tell him I will reply in Spanish", "Can you write this in Japanese"]) expect(splitInstruction(s)).toEqual(whole(s));
  });

  it("leaves a 'language' that is not one", () => {
    expect(splitInstruction("Here are the notes. Write it in bold")).toEqual(whole("Here are the notes. Write it in bold"));
  });

  it("leaves a request with nothing else in it to the writer", () => {
    expect(splitInstruction("make it shorter")).toEqual(whole("make it shorter"));
  });
});

describe("which words were for the writer, by its own answer", () => {
  const answer = (text: string, asked = "", piece = false) => ({ text, asked, piece });

  it("the words it named come off, wherever they stand and however it copied them", () => {
    expect(heardAs("How are you? Write this in Japanese", answer("お元気ですか？", "write this in japanese.")))
      .toEqual({ message: "How are you?", asked: "write this in japanese.", language: true, piece: false });
    expect(heardAs("Make it formal, I can't come today", answer("I am unable to attend today.", "Make it formal")))
      .toEqual({ message: "I can't come today", asked: "Make it formal", language: false, piece: false });
  });

  it("it named none, so every word is the message, a tail that looks like an instruction included", () => {
    const s = "Talk to the client tomorrow. Keep it professional";
    expect(heardAs(s, answer("Talk to the client tomorrow. Keep it professional."))).toEqual(whole(s));
  });

  it("it carried a plain instruction out and forgot to name it: the instruction is still not the message", () => {
    expect(heardAs("How are you? Write this in Japanese", answer("お元気ですか？")))
      .toEqual({ message: "How are you?", asked: "Write this in Japanese", language: true, piece: false });
  });

  it("nothing but an ask is a piece, whether it said so or not", () => {
    const s = "Write a birthday wish for my sister";
    expect(heardAs(s, answer("Happy birthday, sis!", s))).toEqual({ message: s, asked: s, language: false, piece: true });
    expect(heardAs(s, answer("Happy birthday, sis!", "", true))).toEqual({ message: s, asked: "", language: false, piece: true });
  });
});

describe("the writer reads every word, and the request never reaches the field", () => {
  beforeEach(() => { calls.length = 0; });

  it("gets all they said, with no rule of ours about it, and what it names is left out", async () => {
    reply = "<intent>a friend, in Japanese</intent><asked>Write this in Japanese</asked><send>お元気ですか？</send>";
    const out = await assist("How are you? Write this in Japanese", {});
    expect(out).toBe("お元気ですか？");
    expect(calls).toHaveLength(1);
    expect(said(calls[0]!.user)).toBe("<said>\nHow are you? Write this in Japanese\n</said>");
    expect(calls[0]!.user).not.toContain("Write in Japanese.");
    expect(calls[0]!.system).toBe(WRITER);
    expect(calls[0]!.system).not.toMatch(/Japanese/);
  });

  it("a request it named and typed all the same comes off what goes out", async () => {
    reply = "<intent>the team</intent><asked>Make it formal</asked><send>We will meet at five. Make it formal.</send>";
    expect(await assist("We will meet at five. Make it formal", {})).toBe("We will meet at five.");
    expect(calls[0]!.user).not.toMatch(/For this message they asked you/);
  });

  it("a last sentence it read as theirs is kept", async () => {
    reply = "<intent>a colleague, how to talk to the client</intent><send>Talk to the client tomorrow. Keep it professional.</send>";
    expect(await assist("Talk to the client tomorrow. Keep it professional", {})).toBe("Talk to the client tomorrow. Keep it professional.");
    expect(calls).toHaveLength(1);
  });

  it("the words a tapped button wrote are said to be for it: a tap is exact, never read", async () => {
    reply = "<send>Running late.</send>";
    await assist("I am going to be running a little late today…make it shorter", {});
    expect(calls[0]!.user).toContain("“…make it shorter” at the end of <said> is a button they tapped: it is for you.");
    await assist("I am going to be running a little late today, make it shorter", {});
    expect(calls[1]!.user).not.toMatch(/a button they tapped/);
  });

  it("falls back to the message without the request, never the raw sentence", async () => {
    // A runaway completion is discarded; what goes out is what they meant to
    // send, not their instruction to the keyboard.
    reply = Array.from({ length: 400 }, () => "word").join(" ");
    const out = await assist("Running late. Make it shorter", {});
    expect(out).toBe("Running late.");
  });

  it("does not treat a requested script as a transliteration to undo", async () => {
    reply = "कल मिलते हैं, पांच बजे।";
    const out = await assist("kal milte hain paanch baje. Write it in Hindi", {});
    expect(out).toBe("कल मिलते हैं, पांच बजे।");
  });

  it("puts the reading in their script first, whichever engine typed first", async () => {
    reply = "ok";
    await assist("mujhe kal jaldi uthna hai", { alternative: "मुझे कल जल्दी उठना है" });
    const u = calls[0]!.user;
    expect(u.indexOf("मुझे")).toBeLessThan(u.indexOf("mujhe"));
  });
});

describe("the principle, stated once", () => {
  it("says the request is done, never written, in any language", () => {
    const t = WRITER;
    expect(t).toMatch(/Words about how this text should read are for you: do that to the whole of it, and leave those words out/);
    // Among what speech adds and the writer leaves out, by its cause.
    expect(t).toMatch(/drop what is there only from speaking/);
    expect(t).toMatch(/recognise every word as theirs, typed to say this, and change none/);
  });
});
