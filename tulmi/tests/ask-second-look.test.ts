/**
 * WHAT A SECOND REVIEW FOUND, in the words it was found with (English, Hinglish, Hindi): orders the rules had come to read as words, a
 * question whose verb unlocked the act, somebody else's laptop, a reminder sent to the wrong place.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { intentOf, orderedSince } = await import("../src/agent/intent.js");
const { wantsWords } = await import("../src/agent/grammar.js");
const { riskOf } = await import("../src/agent/risk.js");
const { computerTask } = await import("../src/computer/intent.js");
const { decideAsk, AskDecideReply } = await import("../src/askDecide/index.js");
import type { AgentStepRequest } from "../../shared/types/api.js";

const each = <T>(list: string[], f: (s: string) => T, want: T) => expect(list.map((s) => [s, f(s)])).toEqual(list.map((s) => [s, want]));

describe("orders to write something somewhere are orders", () => {
  const orders = ["shopping list me doodh likh do", "certificate pe rahul ka naam likh do", "is chart ka naam sales likh do", "ek folder banao naam taxes de do", "naya to do list bana do", "whatsapp broadcast list bana do",
    "शॉपिंग लिस्ट में दूध लिख दो", "write my name in the form", "sheet ka naam budget likh do", "group ka naam family likh do", "photo par naam likh do", "फोटो पर नाम लिख दो", "सर्टिफिकेट पर राहुल का नाम लिखो", "rahul ka naam likh do",
    "write a poem and email it to mom", "write a joke and post it", "write a birthday wish and send it to rahul", "create a folder named recipe", "create a new file called story.txt", "create a list of my unread emails", "create a list named work and add rahul",
    "give me the list of open tabs", "netflix pe my list bana do", "doston ki list bana do", "यूट्यूब पर कहानी सुनाओ", "ek kavita likho aur mummy ko bhej do"];
  const words = ["barish par ek kavita likho", "mere kutte ke liye 5 naam batao", "write a poem in the form of a letter", "बिल्ली के लिए तीन नाम बताओ", "ek joke sunao", "give me 5 names for a cat",
    "write a poem about salt and pepper", "write a story about a dog and a cat", "generate a caption for this photo", "write a summary of this document", "india ke 5 state ke naam batao", "insta post ke liye caption batao", "create a list of baby names", "give me a list of ideas for a party", "शिक्षक दिवस पर भाषण लिखो"];
  it("with no brain", () => { each(orders, (s) => intentOf(s), "act"); each(words, (s) => intentOf(s), "look"); each(words, (s) => wantsWords(s), true); });
  // Orders that name something of theirs, or something written: the brain reading them as a job must leave them the orders they are.
  const theirs = ["write a poem and email it to mom", "write a joke and post it", "create a new file called story.txt", "create a list of my unread emails", "यूट्यूब पर कहानी सुनाओ", "ek kavita likho aur mummy ko bhej do"];
  it("and with one: a list is then a job, a poem may be said or put somewhere, and what it heard as a question is still words", () => {
    each([...orders.filter((s) => !theirs.includes(s)), "make a list of groceries"], (s) => intentOf(s, [], { decided: { do: "task" } }), "act");
    each(["write a poem about rain", "barish par ek kavita likho"], (s) => intentOf(s, [], { decided: { do: "task" } }), "either");
    each(["write a poem about rain", "barish par ek kavita likho"], (s) => intentOf(s, [], { decided: { do: "answer" } }), "look");
  });
  it("and an order about what is theirs, or what is written, is one with a brain as it is without", () => {
    each(theirs, (s) => intentOf(s), "act");
    each(theirs, (s) => intentOf(s, [], { decided: { do: "task" } }), "act");
  });
});

describe("a question stays one, whoever read it as a job", () => {
  it("either, not act", () => {
    each(["did Rahul reply to my message?", "find the cheapest flight to goa on friday"], (s) => intentOf(s, [], { decided: { do: "task" } }), "either");
    each(["which of my emails should I delete"], (s) => intentOf(s, [], { decided: { do: "task" } }), "either");
  });
  it("and an order read as a job stays an order, though it names something of theirs", () => {
    each(["send my files to rahul", "find my resume and open it", "organise my downloads by type"], (s) => intentOf(s), "act");
    each(["send my files to rahul", "find my resume and open it", "organise my downloads by type"], (s) => intentOf(s, [], { decided: { do: "task" } }), "act");
  });
  it("how to do it, in Hinglish and Hindi, is shown", () => {
    each(["mera order kaise cancel karu", "apna email kaise change kare", "mere bhai ko message kaise kare", "मेरा ऑर्डर कैसे कैंसिल करूं"], (s) => intentOf(s), "look");
  });
});

describe("what a question's run has since been told", () => {
  const Q = "which of my files should I delete";
  const since = (said: string, before?: { did: string; note: string }) => orderedSince(Q, [{ said: Q, ...(before ?? {}) }, { said }]);
  it("an answer, a refusal and a thing to be told are no orders", () => {
    for (const s of ["the Downloads one", "the second one", "Gmail, not text", "no don't reply", "tell me what he said", "search my work account", "the one from work", "the message from Rahul", Q, "nahi, mat karo", "no"]) expect([s, since(s)]).toEqual([s, ""]);
  });
  it("an order is one, and so is a yes to what was put to them", () => {
    for (const s of ["yes, reply to him saying ok", "delete the big ones", "ok send it", "tell him yes", "Riya ko bhej do", "हाँ, हटा दो", "find them and delete them"]) expect([s, since(s) !== ""]).toEqual([s, true]);
    expect(since("yes", { did: "ASK", note: "Shall I delete these four?" })).toBe("Shall I delete these four?");
    expect(since("yes", { did: "OPEN Gmail", note: "" })).toBe("");
  });
  it("Enter sends only where a message is", () => {
    const enter = (app: string, label: string) => riskOf({ kind: "key", keys: "enter" }, { said: "how much space is left on my mac", ordered: "", trusted: true,
      req: { runId: "run_x1234567", step: 1, platform: "mac", app, screen: { elements: [{ id: "e1", role: "area", label, focused: true }] } } as AgentStepRequest });
    expect([enter("Terminal", "shell"), enter("Terminal", ""), enter("Google Chrome", "Ask anything"), enter("Google Chrome", "Search")]).toEqual(["free", "free", "free", "free"]);
    expect([enter("Slack", "Message Rahul"), enter("WhatsApp", "")]).toEqual(["confirm", "confirm"]);
  });
});

describe("the computer's jobs", () => {
  it("not on somebody else's, old or branded", () => each(["दोस्त के पुराने लैपटॉप से फोटो हटा दो", "Rahul ke samsung laptop se files delete kar do", "papa ke bade laptop pe movie laga do", "uske office laptop se report bhej do"], computerTask, null));
  it("on the system, said first", () => {
    for (const [s, g] of [["system pe chrome khol do", /chrome khol do/i], ["system me chrome kholo", /chrome kholo/i], ["system se file bhej do", /file bhej do/i], ["machine pe zoom kholo", /zoom kholo/i]] as const) expect([s, g.test(computerTask(s) ?? "")]).toEqual([s, true]);
    each(["solar system ka diagram bana do", "nervous system pe video dikha do", "operating system ke notes bana do", "washing machine pe kapde daal do"], computerTask, null);
  });
  it("on a file or an app that is called an offer", () => {
    for (const s of ["laptop se offer letter bhej do", "laptop pe offer letter kholo", "computer pe emi calculator kholo", "computer se deal report bhej do", "laptop pe sale report kholo", "laptop pe discount sheet khol do", "computer me article save kar do"]) expect([s, computerTask(s) !== null]).toEqual([s, true]);
    each(["laptop pe offers dhundo", "laptop pe best deals dikhao"], computerTask, null);
  });
});

describe("their own day: no list of words makes a bot's of what the brain called a task", () => {
  const model = (async () => {
    const json = AskDecideReply.parse({ goal: "", screen: false, web: false, sure: 0.9, do: "task" });
    return { text: JSON.stringify(json), json, toolCalls: [], model: "m", promptTokens: 1, completionTokens: 1, costUsd: 0, paise: 1, costSource: "estimated", truncated: false, ms: 1, calls: 1, trail: [] };
  }) as unknown as import("../src/code/work/model.js").CallFn;
  const does = async (words: string) => (await decideAsk({ words, field: null }, "u", { call: model })).do;
  it("not when it is their day by its words", async () => {
    for (const s of ["set reminder 5pm call mom", "set a daily reminder to drink water", "new reminder call mom at 5", "create a reminder call mom", "cancel tomorrow's reminder", "delete all reminders", "add a to-do to call the bank",
      "create a to-do buy milk", "put dentist on my calendar friday 5pm", "block my calendar from 2 to 4", "what's my schedule tomorrow", "find a free slot in my calendar", "add buy groceries to do list", "रिमाइंडर कैंसिल कर दो",
      "set a reminder to check my email at 5"]) expect([s, await does(s)]).toEqual([s, "task"]);
  });
  it("nor when it only sounds like it", async () => {
    for (const s of ["hide the task bar", "print my schedule", "mark the task done in jira", "set a reminder in todoist", "set a reminder on my iPhone", "delete the reminder email from the bank", "open the calendar app", "create a reminder component in react", "create a to-do list app"])
      expect([s, await does(s)]).toEqual([s, "task"]);
  });
});
