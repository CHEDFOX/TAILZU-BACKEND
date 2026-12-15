import { describe, expect, it } from "vitest";
import { cleanSchedule, nextRun, nextWords, readRoutine, scheduleWords } from "../src/routines/words.js";

const IST = 330;
// Sat 1 Nov 2026, 10:00 in India.
const NOW = Date.parse("2026-11-01T10:00:00+05:30");

describe("readRoutine", () => {
  const cases: Array<[string, string, string]> = [
    ["Every morning at 8, check my email and tell me what matters", "Every day at 8 am", "Check my email and tell me what matters"],
    ["every day at 7:30 pm sum up what my bots did", "Every day at 7:30 pm", "Sum up what my bots did"],
    ["Every Friday at 5, sum up my week", "Every Friday at 5 pm", "Sum up my week"],
    ["Weekdays at 9am send me the top tech news", "Weekdays at 9 am", "Send me the top tech news"],
    ["On Mondays and Thursdays at 7 pm plan my gym sessions", "Every Mon and Thu at 7 pm", "Plan my gym sessions"],
    ["Find cheap flights to Goa every weekend", "Weekends at 9 am", "Find cheap flights to Goa"],
    ["On the 1st of every month at 10 am list my subscriptions", "On the 1st of every month at 10 am", "List my subscriptions"],
    ["daily, give me one new word to learn", "Every day at 9 am", "Give me one new word to learn"],
    ["Every evening at 7 plan tomorrow for me", "Every day at 7 pm", "Plan tomorrow for me"],
    ["Please check the weather in Lisbon every morning", "Every day at 9 am", "Check the weather in Lisbon"],
  ];
  for (const [said, when, task] of cases) {
    it(said, () => {
      const r = readRoutine(said, NOW, IST);
      expect(r).not.toBeNull();
      expect(scheduleWords(r!.schedule)).toBe(when);
      expect(r!.task).toBe(task);
    });
  }

  it("knows when no time was said", () => {
    expect(readRoutine("every week summarise my notes", NOW, IST)!.timeSaid).toBe(false);
    expect(readRoutine("every week at 6 pm summarise my notes", NOW, IST)!.timeSaid).toBe(true);
    // "every week" with no day is the day it was set up on (a Sunday).
    expect(scheduleWords(readRoutine("every week summarise my notes", NOW, IST)!.schedule)).toBe("Every Sunday at 9 am");
  });

  it("leaves what is not a routine alone", () => {
    for (const s of [
      "remind me every day at 8 to drink water",
      "how do I back up my laptop every day?",
      "what should I eat every morning",
      "every time I open Slack, mute it",
      "tell everyone the launch moved",
      "book a table for Friday at 8",
      "every day at 8",
      "fix the failing tests",
    ]) expect(readRoutine(s, NOW, IST), s).toBeNull();
  });
});

describe("nextRun", () => {
  it("runs later today, or on the next day it is due", () => {
    const daily = { every: "day" as const, minute: 20 * 60 };
    expect(nextWords(nextRun(daily, IST, NOW), IST, NOW)).toBe("Today at 8 pm");
    const morning = { every: "day" as const, minute: 8 * 60 };
    expect(nextWords(nextRun(morning, IST, NOW), IST, NOW)).toBe("Tomorrow at 8 am");
    // 1 Nov 2026 is a Sunday: weekdays start Monday.
    expect(nextWords(nextRun({ every: "weekdays", minute: 9 * 60 }, IST, NOW), IST, NOW)).toBe("Tomorrow at 9 am");
    expect(nextWords(nextRun({ every: "week", minute: 17 * 60, days: [5] }, IST, NOW), IST, NOW)).toBe("Fri 6 Nov at 5 pm");
    expect(nextWords(nextRun({ every: "month", minute: 9 * 60, monthDay: 1 }, IST, NOW), IST, NOW)).toBe("Tue 1 Dec at 9 am");
  });

  it("is in the person's own time", () => {
    const at = nextRun({ every: "day", minute: 8 * 60 }, -300, Date.parse("2026-11-01T12:00:00Z"));
    expect(new Date(at).toISOString()).toBe("2026-11-01T13:00:00.000Z");
  });
});

describe("cleanSchedule", () => {
  it("keeps good schedules and refuses the rest", () => {
    expect(cleanSchedule({ every: "week", minute: 60, days: [5, 1, 5] })).toEqual({ every: "week", minute: 60, days: [1, 5] });
    expect(cleanSchedule({ every: "month", minute: 60, monthDay: 31 })).toBeNull();
    expect(cleanSchedule({ every: "hour", minute: 60 })).toBeNull();
    expect(cleanSchedule({ every: "day", minute: 1440 })).toBeNull();
    expect(cleanSchedule({ every: "week", minute: 60, days: [] })).toBeNull();
  });
});

describe("Hinglish and Hindi schedule words", () => {
  const NOW = Date.UTC(2026, 10, 2, 6, 0);
  const read = (w: string) => { const r = readRoutine(w, NOW, 330); return r ? `${scheduleWords(r.schedule)} | ${r.task}` : null; };
  it("reads har, roz, subah, shaam, baje, the days and tarikh as English would", () => {
    expect(read("har friday shaam 6 baje mujhe hafte ka summary bhejna")).toBe("Every Friday at 6 pm | Mujhe hafte ka summary bhejna");
    expect(read("roz subah 8 baje top tech news batao")).toBe("Every day at 8 am | Top tech news batao");
    expect(read("har mahine 1 tarikh ko bijli ka bill check karo")).toBe("On the 1st of every month at 9 am | Bijli ka bill check karo");
  });
  it("reads Devanagari, and keeps a task written in it", () => {
    expect(read("हर सोमवार सुबह 9 बजे मुझे हफ्ते की योजना बताना")).toBe("Every Monday at 9 am | मुझे हफ्ते की योजना बताना");
  });
  it("an hour said beside a day and a part of the day is read in that part", () => {
    expect(read("every friday evening at 6 send me the week summary")).toBe("Every Friday at 6 pm | Send me the week summary");
    expect(read("every 15th of the month sum up my spending")).toBe("On the 15th of every month at 9 am | Sum up my spending");
  });
  it("still not a routine without a schedule", () => {
    expect(read("raat ko kuch nahi")).toBeNull();
  });
});

describe("a repeat word used as a plain word is no routine", () => {
  const now = Date.UTC(2026, 11, 15, 6);
  it("a weekend trip, this weekend, daily notes, a weekly template, a monthly budget", () => {
    for (const w of ["plan a weekend trip to Goa for us", "what to do this weekend in Pune", "write my daily standup notes for the team",
      "make a weekly report template for sales", "set a monthly budget for food and rent", "weekday lunch ideas for the office"]) expect(readRoutine(w, now, 330), w).toBeNull();
  });
  it("a real repeat still is", () => {
    for (const w of ["send me a daily summary of my mails at 9", "summarize my inbox daily", "check my sales numbers weekly", "post a joke daily at 8am", "water the plants on weekends"])
      expect(readRoutine(w, now, 330), w).not.toBeNull();
  });
});
