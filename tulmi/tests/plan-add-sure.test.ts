/**
 * ADDED WITHOUT ASKING (src/botsBots/planCapture.ts byItself): what somebody shares goes on their days by itself only when X0 is sure of all
 * of it, once, with Undo, and with one word about it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const { Calendar, memoryCalendarRows } = await import("../src/calendar/index.js");
const { memoryPlanPrefs } = await import("../src/botsBots/planPrefs.js");
const { PlanCapture, memoryCaptureStore } = await import("../src/botsBots/planCapture.js");
const { cleanSettings, DEFAULT_SETTINGS } = await import("../src/you/settings.js");
const { resetConfigForTests } = await import("../src/config.js");

const U = "aaaaaaaa-0000-4000-8000-000000000001", IST = 330;
const T0 = Date.UTC(2026, 10, 6, 4, 30);
const PTM = { kind: "event", title: "Parent-teacher meeting", day: "2026-11-14", time: "09:30", sure: 0.9 };
const DRESS = { kind: "event", title: "Dress-up day", day: "2026-11-13", before: { title: "Buy a costume", day: "2026-11-11" }, sure: 0.95 };
const TEXT = "Dear parents,\nDress-up day on Fri 13 Nov. Buy a costume by Wed.\nPTM on Sat 14 Nov at 9:30 am\nTrip money 300 by 11 Nov, pay at upi://pay?pa=school@ybl";

function rig(items: unknown[], on: boolean | "broken" = true) {
  const clock = { t: T0 }, sent: Array<{ kind: string; vars: Record<string, string>; category?: string }> = [];
  const c = new Calendar({ rows: memoryCalendarRows(), now: () => clock.t } as never);
  const store = memoryCaptureStore();
  const capture = new PlanCapture({
    calendar: c, prefs: memoryPlanPrefs(() => clock.t), store, now: () => clock.t, tzOf: async () => IST, usdInr: () => 100, aiOk: async () => true,
    readers: { text: async () => ({ text: JSON.stringify({ label: "school circular", items }), usd: 0.001 }), picture: async () => ({ text: "{}", usd: 0 }), glance: async () => ({ text: "no", usd: 0 }) },
    byItself: async () => { if (on === "broken") throw new Error("no table"); return on; },
    send: async (_u, m) => { sent.push(m); },
  });
  const share = async () => {
    const l = await capture.look(U, { text: TEXT, tz: IST });
    const id = "capture" in l ? l.capture.id : "";
    await capture.settled(id);
    return id;
  };
  const days = async () => { const l = await c.list(U, { from: "2026-11-06", to: "2026-11-30", tz: IST }); return [...l.events, ...l.tasks].map((x) => x.title).sort(); };
  return { capture, c, store, clock, sent, share, days };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); resetConfigForTests(); });

describe("what is shared, added by itself", () => {
  it("adds it all when sure of all of it, says so, and Undo takes it all out and does not add it again", async () => {
    const r = rig([PTM, DRESS]);
    const id = await r.share();
    expect(await r.days()).toEqual(["Buy a costume", "Dress-up day", "Parent-teacher meeting"]);
    expect(await r.capture.view(U, id)).toMatchObject({ state: "added", added: { n: 2, line: "Added 2 things", self: true } });
    await r.capture.undo(U, id);
    expect(await r.days()).toEqual([]);
    r.clock.t += 60_000; await r.capture.tick();
    await r.share();
    expect(await r.days()).toEqual([]);
    expect((await r.capture.view(U, id)).state).toBe("ready");
  });

  it("asks when anything is unsure, has no day, or is a bill with a link to pay by", async () => {
    for (const odd of [{ ...PTM, title: "Sports day", sure: 0.5 }, { kind: "event", title: "Sports day", day: null, sure: 0.9 },
      { kind: "due", title: "Trip money", day: "2026-11-11", amount: 300, pay_link: "upi://pay?pa=school@ybl", sure: 0.95 }]) {
      const r = rig([DRESS, odd]);
      const id = await r.share();
      expect((await r.capture.view(U, id)).state, odd.title).toBe("ready");
      expect(await r.days()).toEqual([]);
    }
  });

  it("asks when they turned it off, or their settings cannot be read", async () => {
    for (const on of [false, "broken"] as const) {
      const r = rig([PTM], on);
      expect((await r.capture.view(U, await r.share())).state).toBe("ready");
      expect(await r.days()).toEqual([]);
    }
  });

  it("tells them once when they had left, with nothing to answer", async () => {
    const r = rig([PTM]);
    r.clock.t += 1;
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await r.share();
    await vi.advanceTimersByTimeAsync(21_000);
    vi.useRealTimers();
    await new Promise((f) => setTimeout(f, 0));
    expect(r.sent.map((s) => [s.vars.title, s.category])).toEqual([["Added 1 thing from the school circular", undefined]]);
    expect(await r.capture.eveningLine(U)).toEqual([]);
  });

  it("says it in the evening when no push could", async () => {
    const r = rig([PTM, DRESS]);
    await r.share();
    expect(await r.capture.eveningLine(U)).toEqual(["I added 2 things from the school circular"]);
    expect(await r.capture.eveningLine(U)).toEqual([]);
  });

  it("two taps at once add once", async () => {
    const r = rig([PTM, DRESS], false);
    const id = await r.share();
    const both = await Promise.all([r.capture.addAll(U, id), r.capture.addAll(U, id)]);
    expect(both.map((b) => b.line).sort()).toEqual(["Added 2 things", "Already added"]);
    expect(await r.days()).toHaveLength(3);
  });

  it("puts the card back when something could not be added", async () => {
    const r = rig([PTM, DRESS], false);
    const id = await r.share();
    const add = r.c.addTask.bind(r.c);
    r.c.addTask = async () => { throw new Error("database down"); };
    await expect(r.capture.addAll(U, id)).rejects.toThrow();
    r.c.addTask = add;
    expect(await r.days()).toEqual([]);
    expect(await r.capture.addAll(U, id)).toMatchObject({ n: 2 });
  });

  it("is on until they turn it off", () => {
    expect(DEFAULT_SETTINGS.notify.addSure).toBe(true);
    expect(cleanSettings({ notify: { addSure: false } }).notify.addSure).toBe(false);
  });
});
