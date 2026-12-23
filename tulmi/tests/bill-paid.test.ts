/**
 * A BILL PAID FROM TALK (src/botsBots/billPaid.ts), and what a bill's own reminder is not (src/calendar/service.ts taskView).
 *
 *   PAID    "I've paid" ticks the bill it was for, once, and next month's is made; somebody else's payment, or none on the list, ticks nothing
 *   LATER   an hour somebody asked for with Later is "put off"; the hour a bill or a to-do has by itself never is
 *   THE DATABASE  no migration checks a length past 255 inside a pattern: Postgres takes the table and refuses every row
 */
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.NODE_ENV = "test"; });

import { billPaid } from "../src/botsBots/billPaid.js";
import { memoryCaptureStore, PlanCapture, setPlanCapture } from "../src/botsBots/planCapture.js";
import { calendar, resetCalendarForTests } from "../src/calendar/service.js";
import { calendarRows } from "../src/calendar/store.js";

const U = "00000000-0000-4000-8000-00000000bbbb", H = 3_600_000;
/** Sat 5 Dec 2026, 10:05 am in India. */
const N = Date.UTC(2026, 11, 5, 4, 35);
const bill = (title: string, day: string, payee: string) => calendar().addTask(U, { title, day, time: "", tz: 330 }, { kind: "me" }, null, { kind: "due", repeat: "monthly", payee });
const open = async () => (await calendar().openTasks(U)).map((t) => `${t.title} ${t.due}`);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(N); resetCalendarForTests(); });
afterEach(() => { setPlanCapture(null); vi.useRealTimers(); resetCalendarForTests(); });

describe("a payment made from Talk", () => {
  it("ticks its bill, the oldest one, however it was typed; nobody else's, and none that is weeks away", async () => {
    const a = await bill("Rent", "2026-12-05", "Ravi Kumar");
    await bill("Rent", "2026-12-07", "Ravi Kumar");
    await bill("Rent", "2026-12-05", "Meena");
    expect(await billPaid(U, { title: "rent", payee: "ravi kumar" }, N)).toBe(a.id);
    expect((await open()).sort()).toEqual(["Rent 2026-12-05", "Rent 2026-12-07"]);
    expect((await calendar().task(U, a.id)).done).toBe(true);
    expect(await billPaid(U, { title: "Milk", payee: "Ravi Kumar" }, N)).toBeNull();
    expect(await billPaid(U, { title: "Rent", payee: "" }, N)).toBeNull();
    resetCalendarForTests();
    await bill("Rent", "2026-12-25", "Ravi Kumar");
    expect(await billPaid(U, { title: "Rent", payee: "Ravi Kumar" }, N)).toBeNull();
  });
  it("makes next month's, as Already paid does", async () => {
    setPlanCapture(new PlanCapture({ calendar: calendar(), store: memoryCaptureStore(), now: () => N, tzOf: async () => 330, usdInr: () => 100, aiOk: async () => false } as never));
    const a = await bill("Rent", "2026-12-05", "Ravi Kumar");
    expect(await billPaid(U, { title: "Rent", payee: "Ravi Kumar" }, N)).toBe(a.id);
    expect(await open()).toEqual(["Rent 2027-01-05"]);
  });
});

describe("put off", () => {
  const back = async (id: string) => (await calendar().task(U, id)).remindAt;
  it("is the hour asked for with Later, and not the bill's own 6 pm once that hour is over", async () => {
    const t = await bill("Electricity", "2026-12-05", "BESCOM");
    await calendar().later(U, t.id);
    expect(await back(t.id)).toBe(N + H);
    // Its hour came, and the calendar set the bill's own second reminder (remindPlan).
    vi.setSystemTime(N + H + 60_000);
    const six = Date.UTC(2026, 11, 5, 12, 30);
    await calendarRows().tasks.update({ id: t.id, user_id: U }, { next_remind_ms: six });
    expect(await back(t.id)).toBeUndefined();
    await calendarRows().tasks.update({ id: t.id, user_id: U }, { next_remind_ms: six + 60_000 });
    expect(await back(t.id)).toBe(six + 60_000);
  });
  it("ends when the thing is given another day", async () => {
    const t = await calendar().addTask(U, { title: "Send the form", day: "2026-12-05", time: "17:00", tz: 330 }, { kind: "me" }, null, {});
    await calendar().later(U, t.id);
    expect(await back(t.id)).toBe(N + H);
    await calendar().changeTask(U, t.id, { day: "2026-12-14", time: "17:00", tz: 330 } as never);
    expect(await back(t.id)).toBeUndefined();
  });
});

describe("the migrations", () => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const long = (sql: string) => [...sql.replace(/--.*$/gm, "").matchAll(/\{(\d+)(?:,(\d*))?\}/g)].filter((m) => Number(m[1]) > 255 || Number(m[2] || 0) > 255).map((m) => m[0]);
  it("say no length past 255 in a pattern; the two that did are put right by 0144", () => {
    const bad = readdirSync(dir).filter((f) => f.endsWith(".sql")).flatMap((f) => long(readFileSync(new URL(f, dir), "utf8")).map((x) => `${f} ${x}`));
    expect(bad).toEqual(["0058_quick_access.sql {1,320}", "0059_widget_glance.sql {32,512}"]);
    const mended = readFileSync(new URL("0144_quick_access_checks.sql", dir), "utf8");
    for (const c of ["quick_actions_key_check", "widget_activity_tokens_token_check"]) expect(mended.match(new RegExp(c, "g"))!.length).toBe(2);
  });
});
