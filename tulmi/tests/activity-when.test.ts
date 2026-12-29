/** ACTIVITIES: HOW A TIME IS SAID (src/botsBots/activityWhen.ts). Near days by their name, the rest by date; a few dozen phrases, never a new one a day. */
import { describe, expect, it } from "vitest";
import { lineText, phraseText } from "../src/experience/say.js";
import { clock, DAY, dayKey, daySaid, dayTitle, HOUR, pastSaid, startOfDay, timeSaid } from "../src/botsBots/activityWhen.js";

const IST = 330;
/** Wed 28 Oct 2026, 2:42 pm in India. */
const N = Date.UTC(2026, 9, 28, 9, 12);
const day = (key: string): string => phraseText(daySaid(key, N, IST));

describe("a day", () => {
  it("is named by its nearest name, and past a week by its date", () => {
    expect([day("2026-10-28"), day("2026-10-29"), day("2026-10-27")]).toEqual(["Today", "Tomorrow", "Yesterday"]);
    expect([day("2026-11-03"), day("2026-11-04"), day("2026-10-22"), day("2026-10-21")]).toEqual(["Tuesday", "4 Nov", "Thursday", "21 Oct"]);
    // The same weekday, a week on, is never called by a name that could be today's.
    expect(day("2026-11-04")).not.toBe("Wednesday");
  });
  it("over a list says what kind of day a date was", () => {
    expect([lineText(dayTitle("2026-10-27", N, IST)), lineText(dayTitle("2026-10-22", N, IST)), lineText(dayTitle("2026-10-01", N, IST))]).toEqual(["Yesterday", "Thursday", "Thursday · 1 Oct"]);
  });
  it("is the person's own, on both sides of midnight and of Greenwich", () => {
    const late = Date.UTC(2026, 9, 28, 18, 29);
    expect([dayKey(late, IST), dayKey(late + 60_000, IST)]).toEqual(["2026-10-28", "2026-10-29"]);
    expect(startOfDay(N, IST)).toBe(Date.UTC(2026, 9, 27, 18, 30));
    expect(startOfDay(Date.UTC(2026, 9, 28, 3, 0), -480)).toBe(Date.UTC(2026, 9, 27, 8, 0));
  });
});

describe("a time", () => {
  it("has no minutes when it is on the hour, and noon and midnight are 12", () => {
    expect([clock(N, IST), clock(Date.UTC(2026, 9, 28, 18, 30), IST), clock(Date.UTC(2026, 9, 28, 6, 30), IST), clock(Date.UTC(2026, 9, 28, 3, 35), IST)]).toEqual(["2:42 pm", "12 am", "12 pm", "9:05 am"]);
  });
  it("comes after its day; the day and the hour go into the same few phrases", () => {
    expect([timeSaid(N + HOUR, N, IST), timeSaid(N + 2 * DAY, N, IST), timeSaid(N + 10 * DAY, N, IST)].map((p) => phraseText(p))).toEqual(["Today 3:42 pm", "Friday 2:42 pm", "7 Nov 2:42 pm"]);
    const said = new Set<string>();
    for (let d = -400; d < 400; d++) for (const p of [daySaid(dayKey(N + d * DAY, IST), N, IST), timeSaid(N + d * DAY + d * HOUR, N, IST)]) { if ("w" in p) { said.add(p.w); expect(p.w).not.toMatch(/\d/); } }
    // The twelve months twice: past ten months either way the year is said, or next year's passport reads as next month's.
    expect(said.size).toBeLessThanOrEqual(2 * (3 + 7 + 12 + 12));
    expect([daySaid("2027-11-07", N, IST), daySaid("2027-01-09", N, IST), timeSaid(N + 375 * DAY, N, IST)].map((p) => phraseText(p))).toEqual(["7 Nov 2027", "9 Jan", "7 Nov 2027 2:42 pm"]);
  });
  it("of something over is its hour today, else its day; never how long ago", () => {
    expect([pastSaid(N - HOUR, N, IST), pastSaid(N - DAY, N, IST), pastSaid(N - 4 * DAY, N, IST), pastSaid(N - 9 * DAY, N, IST)].map((p) => phraseText(p))).toEqual(["1:42 pm", "Yesterday", "Saturday", "19 Oct"]);
  });
});
