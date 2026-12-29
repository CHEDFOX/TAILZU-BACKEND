/**
 * A FREE SHORTCUT FIRES ONLY WHEN IT IS CERTAIN (agent/grammar.ts, lesson.ts, sketch.ts, look.ts). Each of these reads the words alone,
 * before any model, and used to take asks it only half understood: "open youtube and play lofi" opened an app of that name, "zoom in"
 * resized Ask's own card, "explain Rahul's email" was a lesson on a board. Everything uncertain is the planner's, which sees the screen.
 * One table per shortcut, what is its and what is not, in English, Hinglish and Hindi.
 */
import { describe, expect, it } from "vitest";
import type { AgentElement, AgentStepRequest } from "../../shared/types/api.js";
import { aboutTheText, cardAnswered, commandText, grammar, onlyUiCommands, uiCommands, wantsWords } from "../src/agent/grammar.js";
import { wantsLesson } from "../src/agent/lesson.js";
import { mightBeLook } from "../src/agent/look.js";
import { wantsSketch } from "../src/agent/sketch.js";

const NAMES = ["X0 Bot", "X0", "Blip"];
const g = (said: string, app = "", els: AgentElement[] = [], platform: "win" | "mac" = "win") => grammar(commandText(said, NAMES), platform, els, app);
const each = (list: string[], f: (s: string) => void) => { for (const s of list) f(s); };

describe("open", () => {
  it("a name, and nothing but a name, opens at once", () => {
    const yes: Array<[string, string]> = [["open word", "Word"], ["open chrome", "Chrome"], ["Hey Blip, open spotify please", "Spotify"], ["open my Spotify", "Spotify"], ["open figma", "Figma"],
      ["open obsidian", "Obsidian"], ["open sublime text", "Sublime Text"], ["open google maps", "Google Maps"], ["switch to notion", "Notion"], ["launch visual studio code", "Visual Studio Code"],
      ["open youtube", "Youtube"], ["go to youtube", "Youtube"], ["open 1password", "1password"], ["notepad kholo", "Notepad"], ["spotify khol do", "Spotify"], ["chrome open karo", "Chrome"], ["क्रोम खोलो", "Chrome"], ["यूट्यूब खोल दो", "Youtube"]];
    for (const [s, app] of yes) expect.soft(g(s), s).toEqual({ kind: "open", app });
  });
  it("more than a name, or a thing of theirs, is the planner's", () => {
    each(["open youtube and play lofi", "open gmail and find the invoice", "open the pdf priya sent", "open youtube lofi", "launch chrome and search flights", "switch to the billing tab", "switch to dark mode",
      "switch to hindi", "open the budget", "open priya's email", "open second tab", "open my assignment", "open downloads", "open it", "open spotify for me to pick a song", "open report from yesterday",
      "youtube kholo aur gaana chalao", "darwaza kholo", "ye file kholo", "meri file kholo", "यह फ़ाइल खोलो", "यूट्यूब खोलो और गाना चलाओ"], (s) => expect.soft(g(s), s).toBeNull());
    expect(g("switch to billing", "", [{ id: "e1", role: "tab", label: "Billing" }])).toBeNull();
  });
});

describe("zoom", () => {
  it("is the app's zoom keys, spelled as the device takes them, where those keys only zoom", () => {
    each(["zoom in", "zoom in a bit", "zoom in on this page", "zoom in karo", "ज़ूम इन करो"], (s) => expect.soft(g(s, "Google Chrome"), s).toEqual({ kind: "key", keys: "ctrl+=" }));
    each(["zoom out", "zoom out again", "zoom out kar do", "ज़ूम आउट करो"], (s) => expect.soft(g(s, "Google Chrome"), s).toEqual({ kind: "key", keys: "ctrl+-" }));
    expect(g("zoom in", "Safari", [], "mac")?.keys).toBe("cmd+plus");
    expect(g("zoom out", "Safari", [], "mac")?.keys).toBe("cmd+-");
    expect(g("reset the zoom", "Microsoft Edge")?.keys).toBe("ctrl+0");
  });
  it("elsewhere it is the planner's: Ctrl and minus deletes cells in Excel, and a map has a zoom of its own", () => {
    for (const app of ["Excel", "Word", "PowerPoint", ""]) for (const s of ["zoom in", "zoom out"]) expect.soft(g(s, app), `${s} in ${app}`).toBeNull();
    expect(g("zoom in", "Chrome", [{ id: "e1", role: "button", label: "Zoom in" }])).toBeNull();
    expect(g("zoom in on the chart", "Chrome")).toBeNull();
    each(["zoom in", "zoom out"], (s) => { expect(uiCommands(s, NAMES), s).toEqual([]); expect(uiCommands(s, NAMES, { answered: true }), s).toEqual([]); });
  });
});

describe("bigger and smaller", () => {
  const up = [{ act: "text", step: 1 }], down = [{ act: "text", step: -1 }];
  it("are Ask's own when they name its part", () => {
    each(["make your text bigger", "make the card bigger", "make the answer bigger", "increase your font size", "bigger card", "zoom in on the card", "make the text on the card bigger", "card bada karo", "card ka text bada karo", "कार्ड बड़ा करो"], (s) => {
      expect.soft(uiCommands(s, NAMES), s).toEqual(up);
      expect.soft(onlyUiCommands(s, NAMES), s).toBe(true);
    });
    each(["make your text smaller", "shrink the card", "jawab chhota karo", "कार्ड छोटा करो"], (s) => expect.soft(uiCommands(s, NAMES), s).toEqual(down));
  });
  it("are the app's when they do not, and the name it is called by is no part of it", () => {
    each(["make it bigger", "bigger", "smaller please", "Blip, make it bigger", "make the text bigger", "increase the font size", "bigger text", "make the logo bigger", "make the card bigger in figma", "make the business card bigger", "isko bada karo", "इसे बड़ा करो", "bada karo"], (s) => {
      expect.soft(uiCommands(s, NAMES), s).toEqual([]);
      expect.soft(onlyUiCommands(s, NAMES), s).toBe(false);
      expect.soft(mightBeLook(s, NAMES), s).toBe(false);
    });
  });
  it("just after an answer on the card, the bare word is the card again", () => {
    each(["bigger", "make it bigger", "make the text bigger", "bada karo", "बड़ा करो"], (s) => expect.soft(uiCommands(s, NAMES, { answered: true }), s).toEqual(up));
    expect(uiCommands("smaller please", NAMES, { answered: true })).toEqual(down);
    expect(uiCommands("make the logo bigger", NAMES, { answered: true })).toEqual([]);
  });
  it("cardAnswered: the last turn was a question it answered, and nothing is selected", () => {
    const req = (asked: string, answered?: string, selection?: string) => ({ thread: [{ asked, ...(answered ? { answered } : {}) }], screen: { elements: [], ...(selection ? { selection } : {}) } }) as Pick<AgentStepRequest, "thread" | "screen">;
    expect(cardAnswered(req("what is a quasar", "A very bright galaxy core."))).toBe(true);
    expect(cardAnswered(req("write a poem about rain", "Rain falls."))).toBe(true);
    expect(cardAnswered(req("make the logo bigger", "Made it bigger."))).toBe(false);
    expect(cardAnswered(req("what is a quasar", "A bright core.", "some words"))).toBe(false);
    expect(cardAnswered(req("what is a quasar"))).toBe(false);
    expect(cardAnswered({ screen: { elements: [] } })).toBe(false);
  });
  it("its voice is turned off by an order to it, not by the words in another sentence", () => {
    each(["don't speak", "stop talking to me", "please be quiet", "I want you to be quiet", "mat bolo"], (s) => expect.soft(uiCommands(s, NAMES)[0], s).toEqual({ act: "voice", off: true }));
    each(["I don't speak French, translate it", "don't talk to him", "tell Rahul to be quiet", "stop talking about work in this email"], (s) => expect.soft(uiCommands(s, NAMES), s).toEqual([]));
  });
});

describe("may be about Ask's look", () => {
  it("its own part named, or a mode said alone", () => {
    each(["make the card wider", "make the bot small", "put the card on the left", "I want you on the left", "make him smaller", "hide yourself", "too bright, go dark", "less cluttered", "just show me the text", "card thoda chauda karo", "sirf text me batao", "कार्ड चौड़ा करो"], (s) => expect.soft(mightBeLook(s, NAMES), s).toBe(true));
  });
  it("not the app's window, table or colours", () => {
    each(["move this window to the left", "put this in a table", "just open word", "what did you just do", "put it on the left side", "make this text white", "open settings and turn on dark mode", "delete everything on this screen", "chrome dikhao", "mera bill dikhao", "is photo ko bada karo", "इस फ़ोटो को बड़ा करो"], (s) => expect.soft(mightBeLook(s, NAMES), s).toBe(false));
    expect(mightBeLook("put it on the left side", NAMES, { answered: true })).toBe(true);
  });
});

describe("a rewrite of the selected text", () => {
  it("is for its wording", () => {
    each(["make this shorter", "make it more formal", "make it sound friendlier", "fix the grammar", "translate to hindi", "write this in english", "in hindi", "rephrase this", "bullet points", "turn this into a list", "less wordy", "improve the writing", "fix the grammar and send it",
      "isko hindi me likho", "grammar theek karo", "thoda formal bana do", "इसे हिंदी में लिखो", "व्याकरण ठीक करो", "इसका अनुवाद करो"], (s) => expect.soft(aboutTheText(commandText(s)), s).toBe(true));
  });
  it("never for how it looks, nor for something done with it", () => {
    each(["make this bold", "make it italic", "underline this", "make this red", "make it bigger", "make the font larger", "make this a heading", "turn this into a table", "turn this into a link", "make it centered", "align it to the left", "delete this", "copy this and translate it", "reply in hindi", "translate this page",
      "search this in english", "no longer needed, archive it", "make them equal", "isko bold karo", "isko lal karo", "isko delete karo", "इसे बोल्ड करो", "इसे हेडिंग बनाओ"], (s) => expect.soft(aboutTheText(commandText(s)), s).toBe(false));
  });
});

describe("a lesson on a board", () => {
  it("is an idea", () => {
    each(["explain photosynthesis", "teach me fractions", "explain the pythagorean theorem with a drawing", "explain ohm's law", "explain newton's second law", "explain pascal's triangle", "explain how the heart works", "explain what entropy is", "explain why the sky is blue", "explain why we dream", "show me how photosynthesis works",
      "teach me how to solve quadratic equations", "explain the quadratic equation", "explain the periodic table", "explain gravity to a five year old", "explain recursion in simple words", "draw the water cycle", "draw a diagram of a cell", "teach me excel on a board", "teach me how to use excel on a board", "explain the use of commas", "teach me photoshop with a drawing", "what is entropy on a whiteboard",
      "photosynthesis samjhao", "mujhe samjhao ki gravity kya hai", "mujhe fractions sikhao", "photosynthesis kaise kaam karta hai samjhao", "प्रकाश संश्लेषण समझाओ", "मुझे भिन्न सिखाओ"], (s) => expect.soft(wantsLesson(s), s).not.toBeNull());
  });
  it("is never somebody's thing, what is on the screen, what went wrong, or how an app is used", () => {
    each(["explain rahul's email", "explain rahuls email", "explain this error", "explain the second paragraph", "explain my bill", "explain priya's proposal", "explain why my build failed", "explain why the build failed", "explain why my wifi keeps dropping", "break down the numbers on this invoice", "break down the invoice", "explain the chart",
      "explain the refund policy", "explain to Rahul that I'll be late", "explain more", "explain again", "explain what I should do", "explain this error with a drawing", "teach me excel", "teach me photoshop basics", "teach me pivot tables in excel", "show me how to add a filter in Excel", "show me how to change my password", "explain how to use figma",
      "walk me through setting up a VPN on this laptop", "draw a circle around the total", "draw a line under the total", "draw a cat", "explain the red line in the chart", "explain question 5", "explain what the save button does", "break down the budget", "password kaise change kare samjhao", "explain photosynthesis and send it to Priya", "help me understand what this email is asking",
      "ye error samjhao", "rahul ka email samjhao", "is email ko samjhao", "mera bill samjhao", "excel sikhao", "यह एरर समझाओ", "राहुल का ईमेल समझाओ", "मेरा बिल समझाओ"], (s) => expect.soft(wantsLesson(s), s).toBeNull());
  });
  it("is never the last answer again, or put another way: there is no topic in that", () => {
    each(["phir se samjhao", "fir se samjhao", "firse samjhao", "samajh nahi aaya dobara samjhao", "dobara samjhao", "thik se samjhao", "achhe se samjhao", "ek baar aur samjhao", "mujhe phir se samjhao", "mujhe samjhao", "hindi me samjhao", "thoda aur detail me samjhao", "phir se aasan bhasha me samjhao", "simple karke samjhao", "aage samjhao", "matlab samjhao", "samjhao phir se",
      "फिर से समझाओ", "समझ नहीं आया फिर से समझाओ", "ठीक से समझाओ", "हिंदी में समझाओ", "एक बार और समझाओ", "आसान भाषा में समझाओ", "मतलब समझाओ", "explain in hindi", "explain in simple words", "explain step by step", "explain one more time", "explain it again"], (s) => expect.soft(wantsLesson(s), s).toBeNull());
    each(["phir se photosynthesis samjhao", "compound interest hindi me samjhao", "recursion aasan bhasha me samjhao", "black hole detail me samjhao", "प्रकाश संश्लेषण आसान भाषा में समझाओ", "explain vaccines in hindi", "explain relativity again"], (s) => expect.soft(wantsLesson(s), s).not.toBeNull());
  });
  it("is never what is pointed at in Hinglish or Hindi; an ordinal inside an idea is no pointing", () => {
    each(["pehla question samjhao", "dusra option samjhao", "email wala samjhao", "last wala samjhao", "teesra sawal samjhao", "question 4 samjhao", "upar wala paragraph samjhao", "jo likha hai wo samjhao", "kya hua samjhao", "kaise karna hai samjhao", "kahan galti hui samjhao", "error kyu aa raha hai samjhao", "chart samjhao", "mummy ko samjhao",
      "पहला सवाल समझाओ", "दूसरा ऑप्शन समझाओ", "ईमेल वाला समझाओ", "जो लिखा है वो समझाओ", "क्या हुआ समझाओ", "गलती समझाओ"], (s) => expect.soft(wantsLesson(s), s).toBeNull());
    each(["newton ka dusra niyam samjhao", "dusra vishwa yuddh samjhao", "gravity kya hoti hai samjhao", "न्यूटन का दूसरा नियम समझाओ", "पहला विश्व युद्ध समझाओ", "ब्लैक होल क्या होता है समझाओ"], (s) => expect.soft(wantsLesson(s), s).not.toBeNull());
  });
});

describe("a drawing by Ask's own pen", () => {
  it("is a thing drawn for them to see", () => {
    each(["draw a circle", "draw a cat", "write hello on my screen", "ek star banao", "screen pe ek gola banao", "एक तारा बनाओ", "स्क्रीन पर लाल गोला बना दो", "draw an arrow to the left", "draw an arrow pointing to the right", "draw a line from left to right", "draw a cat under a tree", "draw a circle in the middle of the screen", "draw a box around a star"],
      (s) => expect.soft(wantsSketch(s, NAMES, "Chrome"), s).not.toBeNull());
  });
  it("is not a mark on what is there", () => {
    each(["draw a circle around the total", "draw a circle around compose", "draw an arrow to settings", "draw a box around compose", "draw a line under heading", "draw a heart around our names", "underline the heading", "mark the save button", "point an arrow at the menu", "highlight the total",
      "save button ke around gola banao", "total pe circle banao", "screen pe save button ke around gola banao", "heading ke neeche line banao", "टोटल के चारों तरफ गोला बनाओ", "एक लिस्ट बनाओ"], (s) => expect.soft(wantsSketch(s, NAMES, "Chrome"), s).toBeNull());
  });
});

describe("words to be written for them", () => {
  it("with no place named, they are the answer", () => {
    each(["write a poem", "give me 5 names", "write a poem in the style of Ghalib", "write an essay on word problems", "write a story about a slack fisherman", "barish par ek kavita likho", "ek joke sunao", "बारिश पर एक कविता लिखो"], (s) => expect.soft(wantsWords(s), s).toBe(true));
  });
  it("a place named, or an app, is where they go: a task", () => {
    each(["create a list of groceries in notes", "write a poem in word", "make a list in excel", "add milk to my keep", "write a poem in a new google doc", "create a list of ideas on notion", "write a caption to my notes", "write a poem in the document", "write a story in Word about a dog",
      "notes me ek list banao", "word mein ek kavita likho", "yahan ek joke likho", "वर्ड में एक कविता लिखो"], (s) => expect.soft(wantsWords(s), s).toBe(false));
  });
  it("a song to be played, a message, a form to fill and a list of their own things are done", () => {
    each(["ek gaana suna do", "arijit ka gaana sunao", "rahul ko mera naam bata do", "priya ko guest list de do", "sabko guest list bhej kar bata do", "form me mera naam likh do", "slide pe naam likh do", "column b me sabke naam likh do", "mera pura naam likh do", "mere unread emails ki list bana do", "meri files ki list bana do", "Taxes naam ka folder bana do",
      "एक गाना सुना दो", "राहुल को मेरा नाम बता दो", "प्रिया को लिस्ट दे दो", "फॉर्म में मेरा नाम लिख दो", "मेरे ईमेल की लिस्ट बना दो", "टैक्स नाम का फोल्डर बना दो"], (s) => expect.soft(wantsWords(s), s).toBe(false));
  });
  it("…while these are still words, whoever they are for", () => {
    each(["mujhe ek joke sunao", "meri behen ke birthday ke liye ek speech likho", "mere kutte ke liye 5 naam batao", "beti ko sulane ke liye ek kahani sunao", "raat ko sunane ke liye kahani sunao", "monsoon par ek gaana likho", "90s ke best gaane ke naam batao", "top 10 movies ki list de do", "trip ke liye packing list bana do", "ek chutkula sunao yaar",
      "बेटे के लिए नाम बताओ", "बच्चों के लिए कहानी सुनाओ", "मॉनसून पर एक गाना लिखो", "राजमा की रेसिपी बता दो"], (s) => expect.soft(wantsWords(s), s).toBe(true));
  });
});
