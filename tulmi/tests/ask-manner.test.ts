// How Ask speaks (agent/openers.ts, voiceTags.ts withFeeling, theirLanguage.ts): the answer is the first thing said, a feeling holds
// for every sentence in every language, the server's own lines are in the language they spoke, and it knows its own app.
import { describe, expect, it } from "vitest";
import type { AgentEvent, AgentStepRequest } from "../../shared/types/api.js";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { withoutOpener, beganLately } = await import("../src/agent/openers.js");
const { shownText, spokenText, hasTags, withFeeling, PLAIN_MOOD } = await import("../src/agent/voiceTags.js");
const { spokenCode, languageNow, fixedLine, readyLines, READY_AGAIN_MS, FIXED_LINES } = await import("../src/agent/theirLanguage.js");
const { EventSink } = await import("../src/agent/protocol.js");
const { splitSay } = await import("../src/agent/lines.js");
const { agentUserMessage, agentPictureMessage, agentVideoMessage } = await import("../src/agent/prompt.js");
const { aboutX0, X0_NOTE } = await import("../src/agent/x0Guide.js");

const step = (over: Partial<AgentStepRequest> = {}): AgentStepRequest =>
  ({ runId: "run_m1", step: 0, platform: "win", app: "Chrome", utterance: "hi", screen: { elements: [] }, ...over }) as AgentStepRequest;

describe("the answer is the first thing said", () => {
  it.each([
    ["Hmm… it's under File.", "It's under File."],
    ["Okay so the export is up top.", "The export is up top."],
    ["Okay boss, let's see… the file is in Downloads.", "The file is in Downloads."],
    ["Great question! The sky scatters blue light.", "The sky scatters blue light."],
    ["[thoughtful] Hmm, [curious] interesting… it's a loop.", "[thoughtful] [curious] It's a loop."],
    ["Sure, I'll open it now.", "I'll open it now."],
    ["Right, here's the button.", "Here's the button."],
    ["अच्छा, ये फ़ाइल में है।", "ये फ़ाइल में है।"],
    ["Theek hai, main isko khol raha hoon.", "Main isko khol raha hoon."],
    ["Bueno, está en Archivo.", "Está en Archivo."],
    ["Alors… c'est dans le menu.", "C'est dans le menu."],
    ["嗯，它在文件菜单里。", "它在文件菜单里。"],
  ])("%s", (said, left) => { expect(withoutOpener(said)).toBe(left); });

  it.each([
    "Yes, it's safe to delete.", "No, that one is a copy.", "Right click the file.", "Right, next to Share.", "So far so good.", "Well done, that's fixed!",
    "Oh no, it's gone.", "Sure, it's safe.", "Interesting articles are on the left.", "Let me know when it's open.", "Okay.", "Got it.", "हाँ, हो गया।", "Look at the top right.",
  ])("leaves what may be the answer: %s", (said) => { expect(withoutOpener(said)).toBe(said); });

  it("drops a sentence that is only a thinking sound, and only at the start of a step", () => {
    const sent: AgentEvent[] = [];
    const sink = new EventSink((l) => sent.push(JSON.parse(l)));
    for (const text of ["Hmm…", "Okay, it's under File.", "Okay, then press Export."]) sink.emit({ t: "say", text });
    expect(sent.map((e) => (e as { text: string }).text)).toEqual(["It's under File.", "Okay, then press Export."]);
  });

  it("the model is shown how its last answers began, and told to begin another way", () => {
    expect(beganLately(["It's under File.", undefined, "It's under Edit.", "Two of them are"])).toEqual(["Two of them", "It's under Edit.", "It's under File."]);
    const msg = agentUserMessage(step({ thread: [{ asked: "where", answered: "Up top, on the left." }] } as never), "and then", "show", 8);
    expect(msg).toContain('Your last answers began "Up top, on": begin this one some other way.');
  });
});

describe("the feeling holds, in every language", () => {
  it("every sentence of an answer goes with it, and changes where the model changes it", () => {
    const sent: Array<{ text: string; spoken?: string }> = [];
    const sink = new EventSink((l) => sent.push(JSON.parse(l)), { feelings: true });
    sink.emit({ t: "say", text: "ये रहा तुम्हारा जवाब।" });
    sink.emit({ t: "say", text: "[excited] ये तो कमाल है! [laughs]" });
    sink.emit({ t: "say", text: "अब इसे खोलो।" });
    sink.emit({ t: "say", text: "[whispers] किसी को मत बताना।" });
    expect(sent.map((e) => e.spoken)).toEqual([
      `[${PLAIN_MOOD}] ये रहा तुम्हारा जवाब।`, "[excited] ये तो कमाल है! [laughs]", "[excited] अब इसे खोलो।", "[whispers] किसी को मत बताना।",
    ]);
    expect(sent.some((e) => e.text.includes("["))).toBe(false);
  });

  it("a feeling named in their own language is the voice's own; one it does not know is neither shown nor read out", () => {
    expect(spokenText("[हँसते हुए] क्या बात है!")).toBe("[laughs] क्या बात है!");
    expect(spokenText("[calmement] C'est là.")).toBe("[calm] C'est là.");
    expect(spokenText("[นุ่มนวล] อยู่ตรงนี้")).toBe("อยู่ตรงนี้");
    expect(shownText("[हँसते हुए] क्या बात है!")).toBe("क्या बात है!");
    expect(hasTags("[嬉しい] できた")).toBe(true);
    expect(hasTags("See [1] and [x, y].")).toBe(false);
    expect(withFeeling("Hola.", "sad")).toEqual({ spoken: "[sad] Hola.", mood: "sad" });
  });

  it("a question is shown without its feeling and heard with it", () => {
    const sent: AgentEvent[] = [];
    const heard: string[] = [];
    const sink = new EventSink((l) => sent.push(JSON.parse(l)), { feelings: true, asked: (_s, spoken) => heard.push(spoken) });
    sink.emit({ t: "ask", text: "[curious] कौन सी वाली?" });
    expect(sent).toEqual([{ t: "ask", text: "कौन सी वाली?" }]);
    expect(heard).toEqual(["[curious] कौन सी वाली?"]);
  });

  it("a long answer is cut at its own language's full stops, never in the middle of a sentence", () => {
    const hi = "यह एक लंबा वाक्य है जो आगे बढ़ता रहता है और रुकता नहीं है।";
    const zh = "这是一个很长的句子，它一直在继续，直到最后才停下来。";
    for (const s of [Array(8).fill(hi).join(" "), Array(16).fill(zh).join("")]) {
      const cut = splitSay(`SAY ${s}`);
      expect(cut.length).toBeGreaterThan(1);
      for (const line of cut) expect(line.trim()).toMatch(/[।。]$/);
    }
  });
});

describe("the language they are speaking", () => {
  it("is read from the words, whatever the setting", () => {
    expect(spokenCode("यह क्या है", "en")).toBe("hi");
    expect(spokenCode("हे काय आहे", "mr")).toBe("mr");
    expect(spokenCode("yeh kya hai bhai", "en")).toBe("hinglish");
    expect(spokenCode("இது என்ன")).toBe("ta");
    expect(spokenCode("これは何ですか")).toBe("ja");
    expect(spokenCode("¿dónde está el botón?", "es")).toBe("es");
    expect(spokenCode("where is the export button", "es")).toBeNull();
    expect(spokenCode("where is the export button")).toBeNull();
    expect(languageNow("यह क्या है", "en")).toBe("hi");
    expect(languageNow("where is the export button", "hi")).toBe("en");
    expect(languageNow("where is the export button", "en")).toBe("en");
    expect(languageNow("where is the export button", "auto")).toBe("");
    expect(languageNow("", "hi")).toBe("hi");
    expect(agentUserMessage(step({ utterance: "यह क्या है", language: "en" }), "यह क्या है", "show", 8)).toContain("Their language: hi.");
  });

  it("the server's own lines are said in it once they are ready, with their number and name, and in English until then", () => {
    const hi: Record<string, string> = { "Volume at {n}.": "आवाज़ {n} पर है।", "Here's {x}.": "यह रहा।", "I couldn't find that here.": "यह यहाँ नहीं मिला।" };
    const now = (_c: string, s: string) => hi[s] ?? null;
    expect(fixedLine("Volume at 40.", "hi", now)).toBe("आवाज़ 40 पर है।");
    // A translation that lost the name is not used; one not ready is English; a sentence of the model's is not one of ours.
    expect(fixedLine("Here's Notepad.", "hi", now)).toBe("Here's Notepad.");
    expect(fixedLine("Muted.", "hi", now)).toBe("Muted.");
    expect(fixedLine("I couldn't find that here.", "hi", now)).toBe("[apologetic] यह यहाँ नहीं मिला।");
    expect(fixedLine("It's under File.", "hi", now)).toBeNull();
    expect(new Set(FIXED_LINES).size).toBe(FIXED_LINES.length);
  });
});

describe("readying the server's own lines", () => {
  it("asks the translator once for a language, and again only after a while when it failed", () => {
    const asked: string[] = [];
    const down = async (code: string) => { asked.push(code); throw new Error("down"); };
    for (const at of [0, 1000, READY_AGAIN_MS - 1]) readyLines("ta", down, at);
    readyLines(null, down, 0);
    expect(asked).toEqual(["ta"]);
    readyLines("ta", down, READY_AGAIN_MS);
    expect(asked).toEqual(["ta", "ta"]);
  });
});

describe("it knows its own app", () => {
  it("the whole guide goes with a step that is about X0 Bot, with a picture or a clip too, and with no other", () => {
    expect(agentUserMessage(step(), "export this", "do", 8)).not.toContain("<x0bot>");
    for (const msg of [agentPictureMessage(step(), "why don't you hear me"), agentVideoMessage(step(), "why don't you hear me")]) {
      expect(msg).toContain("<x0bot>");
      expect(msg).toContain(X0_NOTE);
    }
    expect(agentVideoMessage(step(), "what happened", "You:\n- Name: Riya")).toMatch(/<context>\nYou:/);
  });

  it("knows when it is asked about itself, in the ways people ask", () => {
    for (const said of ["why did you stop listening", "can you hear me", "what do you know about me", "tumhari awaaz kaisi hai", "ब्लिप कैसे चालू करूँ", "how do I change your voice", "how do I wake you"]) {
      expect(aboutX0({ app: "Chrome" }, said), said).toBe(true);
    }
    for (const said of ["why is the sky blue", "change my account password", "tum kal kya kar rahe ho", "listen to this song", "write to your manager"]) {
      expect(aboutX0({ app: "Chrome" }, said), said).toBe(false);
    }
  });
});
