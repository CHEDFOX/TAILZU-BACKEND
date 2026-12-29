/**
 * WHAT A JOB IS CALLED (src/code/jobs/name.ts): the person's own words, whoever wrote the task its agent was given.
 *
 * Every maker of a task is called here for real, so one whose opening words change is caught before somebody's list says "The person asked about the code and now
 * wants a change".
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

import { buildTask } from "../src/artifacts/build.js";
import { taskFor, type Handoff } from "../src/code/chat/handoff.js";
import { CodeChat } from "../src/code/chat/index.js";
import { planTask, type ProjectPlan } from "../src/code/flow/plan.js";
import { jobName } from "../src/code/jobs/name.js";
import { partTask, repoTask } from "../src/code/team/spawn.js";
import type { TeamPart } from "../src/code/team/types.js";

const handoff = (question: string): Handoff => ({
  located: { targets: [{ path: "src/cart.ts", lines: [12, 40], why: "the total", signals: [], score: 1 }], related: [], tests: [], confidence: 1, used: { expanded: false, picked: false, paise: 0 } } as never,
  question, cites: [], summary: "They asked about the cart. You said the total is computed twice.",
});
const part = (o: Partial<TeamPart> = {}): TeamPart => ({ id: 2, title: "Checkout page", goal: "Build the checkout page", ownedPaths: ["src/checkout/**"], reads: [], dependsOn: [], acceptance: ["It loads"], ...o } as TeamPart);
/** Our own words to an agent, and the words of a talk: none of them is ever a name. */
const OURS = /The person|agent|helper|What they|The plan the owner|conversation|SPEC|approved|YOUR|last try|the chat/i;

describe("a job's name", () => {
  it("is what the person said, in one line", () => {
    expect(jobName("Send invoices by WhatsApp")).toBe("Send invoices by WhatsApp");
    expect(jobName("  Fix the login page\n\n- the button is grey\n- it says Logn ")).toBe("Fix the login page");
    // A greeting or a heading is not a name by itself.
    expect(jobName("Hi Xode,\nplease add a dark mode to the shop")).toBe("Hi Xode, please add a dark mode to the shop");
    expect(jobName("```\n---\nMake the logo bigger")).toBe("Make the logo bigger");
    expect(jobName("दुकान का पेज हिंदी में करो")).toBe("दुकान का पेज हिंदी में करो");
    for (const none of ["", "   \n ", "---", null, undefined]) expect(jobName(none)).toBe("");
  });

  it("out of a talk about the code is the change they asked for; a bare yes is named by what they asked before it", () => {
    const from = (now: string, before = "Why is the cart total wrong for two items?"): string => jobName(taskFor(handoff(before), now));
    expect(from("Round the cart total to two decimals")).toBe("Round the cart total to two decimals");
    for (const yes of ["ok, change it", "Yes please, go ahead and do that", "fix it now", "haan kar do", "👍"]) expect(from(yes), yes).toBe("Why is the cart total wrong for two items?");
    expect(from("ok, change it", "")).toBe("ok, change it");
    // Their words may have a gap in them.
    expect(from("Make the header sticky\n\nand the footer too")).toBe("Make the header sticky");
  });

  it("out of a chat that laid the change out is the same, however long the chat's own words were", async () => {
    const thread = { history: [{ q: "How would I add a coupon box?", a: `Put it in src/cart.tsx.\n\n${"The total is computed in one place. ".repeat(400)}` }] };
    const chat = Object.assign(Object.create(CodeChat.prototype) as CodeChat, { threads: { get: async () => thread } });
    const asked = async (now: string): Promise<string> => jobName(await chat.planned("u", "p", "t", now));
    expect(await asked("do it")).toBe("How would I add a coupon box?");
    expect(await asked("Add the coupon box under the total")).toBe("Add the coupon box under the total");
    // The job's own row keeps only the first 500 letters: what they asked first is still in them.
    expect(jobName((await chat.planned("u", "p", "t", "Add the coupon box under the total"))!.slice(0, 500))).toBe("How would I add a coupon box?");
  });

  it("out of a plan or a design they approved is the plan's goal, and the design's title", () => {
    const plan = { v: 1, goal: "Send invoices by WhatsApp", steps: ["Add the button", "Send it"], status: "approved", at: 0 } as unknown as ProjectPlan;
    expect(jobName(planTask(plan, { keep: "the old invoices", notes: ["in Hindi too"] }))).toBe("Send invoices by WhatsApp");
    expect(jobName(buildTask({ title: "Pricing \"for schools\"", type: "component", version: 3, target: [], kit: "", content: "<div/>" }))).toBe("Pricing \"for schools\"");
  });

  it("out of a part of a bigger goal is the part's title, when nobody knows better", () => {
    expect(jobName(partTask({ goal: "Open a shop" }, part(), { round: 1 }))).toBe("Checkout page");
    expect(jobName(repoTask({ goal: "Open a shop" }, part({ title: "Orders API" }), { project: "acme/shop-api" }))).toBe("Orders API");
  });

  it("tried again after it failed is the same name, however it was made the first time", () => {
    const again = (task: string): string => `${task}\n\nThe last try did not finish: it ran out of time\nThink it through first: find the cause before changing anything, then change as little as needed.`;
    expect(jobName(again("Hi"))).toBe("Hi");
    expect(jobName(again(taskFor(handoff("Why is it slow?"), "Load the list ten at a time")))).toBe("Load the list ten at a time");
  });

  it("is never our own words to the agent, cut off wherever the store cuts them", () => {
    const made = [
      taskFor(handoff("Why is the cart total wrong?"), "Round it to two decimals"), planTask({ v: 1, goal: "Open a shop", steps: ["One"], status: "approved", at: 0 } as unknown as ProjectPlan),
      buildTask({ title: "Pricing", type: "component", version: 1, target: [], kit: "k", content: "c" }), partTask({ goal: "Open a shop" }, part(), { round: 0 }), repoTask({ goal: "Open a shop" }, part(), { project: "acme/api" }),
    ];
    for (const t of made) for (const n of [500, t.length]) expect(jobName(t.slice(0, n)), t.slice(0, 60)).not.toMatch(OURS);
  });

  it("never has what a maker writes under the request: a change to a job, a new plan, a lead's orders", () => {
    expect(jobName('Use blue\n\n(A change to "Let people export a note as a PDF", on the same branch.)')).toBe("Use blue");
    expect(jobName("Dark mode\n\nChange to the plan: Leave the login page alone")).toBe("Dark mode");
    expect(jobName("Export PDF\n\nYOU ARE THE LEAD OF A TEAM. The goal is big, so it is split")).toBe("Export PDF");
    expect(jobName("Export PDF\n\nThe parts of this goal were built by helpers and are merged")).toBe("Export PDF");
  });
});
