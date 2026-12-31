/** Your portrait's sample answers (screens/you/portrait.ts): before their yes, being made, whole, and waiting. */
import type { PortraitData, PortraitLineView } from "../src/experience/bots/screens/you/portrait.js";

const DAY = 86_400_000, AT = Date.parse("2026-07-10T04:30:00Z");
const line = (id: string, part: PortraitLineView["part"], text: string, o: Partial<PortraitLineView> = {}): PortraitLineView =>
  ({ id, part, text, mark: "seen", from: "counts", n: 64, first: AT - 28 * DAY, last: AT - DAY, mine: false, ...o });
const chats = (mark: "said" | "guess", n: number): Partial<PortraitLineView> => ({ mark, from: "chats", n });

export const PORTRAIT_ASK: PortraitData = { on: false, held: false, making: false, total: 0, countedAt: null, readTo: null, parts: [], before: [] };
export const PORTRAIT_MAKING: PortraitData = { ...PORTRAIT_ASK, on: true, making: true };
export const PORTRAIT: PortraitData = {
  on: true, held: false, making: false, total: 13, countedAt: AT, readTo: AT - 400 * DAY,
  parts: [
    { part: "doing", lines: [line("doing.most", "doing", "Mostly does code and pictures and video with X0"), line("l0a1b2c3", "doing", "Building a shop's website with its own bookings", chats("said", 9))] },
    { part: "energy", lines: [line("energy.peak", "energy", "Most active from 9 pm to 12 am"), line("energy.days", "energy", "Active on weekdays, hardly at weekends"), line("energy.where", "energy", "Most of the effort goes into code")] },
    { part: "interacting", lines: [line("interacting.bots", "interacting", "Talks to Xode and Nudj the most"), line("interacting.people", "interacting", "Messages Rahul the most, on WhatsApp", { from: "people", n: 12 })] },
    { part: "saying", lines: [line("l1a1b2c3", "saying", "Comes back often to how fast pages load", chats("said", 6))] },
    { part: "thinking", lines: [line("l2a1b2c3", "thinking", "Decides fast once the options are laid out", chats("guess", 5))] },
    { part: "drivers", lines: [line("l3a1b2c3", "drivers", "Wants to ship before March", { mark: "said", from: "you", n: 1, mine: true }), line("l4a1b2c3", "drivers", "Would rather finish one thing than start three", chats("guess", 4))] },
  ],
  before: [
    line("l5a1b2c3", "doing", "Building an app for a cricket club", { ...chats("said", 11), first: AT - 390 * DAY, last: AT - 260 * DAY, past: true }),
    line("lingo.course", "doing", "Was learning Spanish for work", { from: "lingo", n: 1, first: AT - 70 * DAY, last: AT - 70 * DAY, past: true }),
  ],
};
export const PORTRAIT_HELD: PortraitData = { ...PORTRAIT, held: true };
export const PORTRAIT_KEY = "GET /v1/bots/you/portrait";
