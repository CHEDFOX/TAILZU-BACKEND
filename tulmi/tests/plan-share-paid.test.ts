/**
 * ONLY A PLAN THAT WAS PAID FOR IS SHARED (src/billing/planShare.ts, entitlements.ts, razorpay.ts; docs/plan-share.md section 2a).
 * Free use is each person's own.
 *
 *   - a plan is free when it is live without having been paid for: a store's free trial (or an introductory period priced at
 *     nothing), a Razorpay subscription not yet charged, or access that was given (a promotional grant, a temporary grant)
 *   - such a plan is its holder's own in every other way: it still wins for them, and nobody puts them on another's
 *   - it cannot be shared: from the screen, from an ask's card, or from the ask's notification; each says why in plain words
 *   - a promise made on it comes due the moment the plan is paid, not the moment it goes live
 *   - people already on a plan draw on their own while it is free, and are back the moment it is paid, with nothing pressed
 *   - the screens: nothing to share, one quiet line saying why, the ask's card promising instead of sharing, and no
 *     "ask someone for theirs" for someone who has a plan
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

/** Who has a live plan of their own, and whether it was paid for ("paid"), is a free trial or was given. */
const plans = vi.hoisted(() => new Map<string, "paid" | "trial" | "gift">());
const pushes = vi.hoisted(() => [] as Array<{ userId: string; kind: string }>);

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  const { signedIn } = await import("./spaces-rig.js");
  return { ...real, resolveUser: async (h: string | undefined) => signedIn(h) };
});
vi.mock("../src/billing/entitlements.js", async (orig) => {
  const real = await orig<typeof import("../src/billing/entitlements.js")>();
  return {
    ...real,
    getEntitlement: async (u: { id: string }) => {
      const p = plans.get(u.id);
      return p ? { entitlement: "pro", active: true, ...(p === "paid" ? {} : { free: p }) } : null;
    },
  };
});
vi.mock("../src/push/index.js", () => ({
  pushEngine: () => ({ notify: async (userId: string, msg: { kind: string }) => { pushes.push({ userId, kind: msg.kind }); return null; } }),
}));

const { A_, M_, R_, AREA, spacesServer } = await import("./spaces-rig.js");
const { resetConfigForTests } = await import("../src/config.js");
const {
  MemoryPlanShareStore, forgetAllPayers, hasOwnPlan, hasPaidPlan, freePlanOn, mustHavePlanToShare, payerFor, setPlanShareStoreForTests, settlePromisedAsks, FREE_PLAN_LINE,
} = await import("../src/billing/planShare.js");
const { forgetEntitlement, freePlanOf } = await vi.importActual<typeof import("../src/billing/entitlements.js")>("../src/billing/entitlements.js");
const { Spending } = await import("../src/you/limits.js");
const { MemoryYouStore } = await import("../src/you/store.js");
const { registerPlanShareRoutes } = await import("../src/routes/bots/botsPlanShare.js");
const { QuickActs, MemoryQuickActionStore } = await import("../src/widgets/act.js");
const { actPartsOf } = await import("../src/routes/bots/widgets.js");
const { cleanShare, planAskNeeds } = await import("../src/experience/bots/planShare.js");
const { canAskForPlan, FREE_PLAN_SHARE_LINE } = await import("../src/experience/bots/screens/you/planShareCard.js");

const NOW = Date.UTC(2026, 11, 22, 6, 0);
let store = new MemoryPlanShareStore();

beforeEach(() => {
  plans.clear(); pushes.length = 0;
  store = new MemoryPlanShareStore();
  setPlanShareStoreForTests(store);
  vi.stubEnv("PLAN_SHARE", "true");
  resetConfigForTests();
});
afterEach(() => { vi.unstubAllEnvs(); resetConfigForTests(); forgetAllPayers(); setPlanShareStoreForTests(null); });

describe("which plans are free (entitlements.ts freePlanOf)", () => {
  it("a free trial, an introductory period priced at nothing, and access that was given; everything else is paid", () => {
    expect(freePlanOf({ period: "TRIAL" })).toBe("trial");
    expect(freePlanOf({ period: "trial", store: "APP_STORE" })).toBe("trial");
    expect(freePlanOf({ period: "INTRO", price: 0 })).toBe("trial");
    expect(freePlanOf({ period: "PROMOTIONAL" })).toBe("gift");
    expect(freePlanOf({ period: "NORMAL", store: "promotional" })).toBe("gift");
    expect(freePlanOf({ lastEvent: "TEMPORARY_ENTITLEMENT_GRANT" })).toBe("gift");
    // paid: an ordinary period, a paid introductory price, a prepaid one, and a row from before the period was recorded
    for (const o of [{ period: "NORMAL", store: "APP_STORE" }, { period: "INTRO", price: 0.99 }, { period: "INTRO" }, { period: "PREPAID" }, {}, { period: null, store: "PLAY_STORE", lastEvent: "RENEWAL" }]) {
      expect(freePlanOf(o), JSON.stringify(o)).toBeUndefined();
    }
  });

  it("a Razorpay subscription authenticated and not yet charged is live and free; charged, it is paid", async () => {
    const src = (await import("node:fs")).readFileSync(new URL("../src/billing/razorpay.ts", import.meta.url), "utf8");
    expect(src).toMatch(/String\(live\.status\) === "authenticated" \? \{ free: "trial" as const \} : \{\}/);
  });

  it("the webhook records the period (an intro priced at nothing as a trial), only when the event names one, and survives a database without the column", async () => {
    const src = (await import("node:fs")).readFileSync(new URL("../src/billing/entitlements.ts", import.meta.url), "utf8");
    expect(src).toMatch(/if \(period\) row\.period = freePlanOf\(\{ period, price: ev\.price \}\) === "trial" \? "TRIAL" : period;/);
    expect(src).toMatch(/delete row\.period;/);
    const sql = (await import("node:fs")).readFileSync(new URL("../supabase/migrations/0144_entitlement_period.sql", import.meta.url), "utf8");
    expect(sql).toMatch(/alter table public\.entitlements add column if not exists period text;/);
  });
});

describe("the rule: a free plan is its holder's own, and nobody else's", () => {
  it("is a plan of their own (it still wins for them), and not one to share", async () => {
    plans.set(A_, "trial");
    expect(await hasOwnPlan(A_)).toBe(true);
    expect(await hasPaidPlan(A_)).toBe(false);
    expect(await freePlanOn(A_)).toBe("trial");
    plans.set(A_, "paid");
    expect(await hasPaidPlan(A_)).toBe(true);
    expect(await freePlanOn(A_)).toBeUndefined();
    expect(await freePlanOn(M_)).toBeUndefined();
    expect(await hasPaidPlan(M_)).toBe(false);
  });

  it("refuses in plain words: no plan, a free trial, a plan that was given; a paid one passes", async () => {
    await expect(mustHavePlanToShare(A_)).rejects.toMatchObject({ code: "no_plan", status: 409 });
    plans.set(A_, "trial");
    await expect(mustHavePlanToShare(A_)).rejects.toMatchObject({ code: "free_plan", status: 409, message: FREE_PLAN_LINE.trial });
    plans.set(A_, "gift");
    await expect(mustHavePlanToShare(A_)).rejects.toMatchObject({ code: "free_plan", message: FREE_PLAN_LINE.gift });
    plans.set(A_, "paid");
    await expect(mustHavePlanToShare(A_)).resolves.toBeUndefined();
    for (const line of Object.values(FREE_PLAN_LINE)) expect(line).not.toMatch(/₹|\$|paise/);
  });

  it("people already on a plan draw on their own while it is free, and are back the moment it is paid, with nothing pressed", async () => {
    plans.set(A_, "paid");
    await store.addShare({ ownerId: A_, memberId: M_, createdAt: NOW });
    expect(await payerFor(M_)).toMatchObject({ userId: A_, sharedFrom: { userId: A_ } });
    // the owner's plan lapses and they start a free trial: live, but nobody else's
    plans.set(A_, "trial");
    forgetEntitlement(A_);
    forgetAllPayers();
    expect(await payerFor(M_)).toEqual({ userId: M_ });
    expect(await payerFor(A_)).toEqual({ userId: A_ });
    // the row stayed: paid, and Mom is on it again
    expect(await store.shareOf(M_)).toMatchObject({ ownerId: A_ });
    plans.set(A_, "paid");
    forgetAllPayers();
    expect(await payerFor(M_)).toMatchObject({ userId: A_ });
  });

  it("a promise made on a free trial comes due when the plan is paid, not when it goes live", async () => {
    const ask = { id: "ask-1", askerId: M_, ownerId: A_, state: "promised" as const, createdAt: NOW };
    await store.addAsk(ask);
    plans.set(A_, "trial");
    expect(await settlePromisedAsks(A_, NOW)).toBe(0);
    expect(await store.shareOf(M_)).toBeNull();
    plans.set(A_, "gift");
    expect(await settlePromisedAsks(A_, NOW)).toBe(0);
    plans.set(A_, "paid");
    expect(await settlePromisedAsks(A_, NOW)).toBe(1);
    expect(await store.shareOf(M_)).toMatchObject({ ownerId: A_ });
    expect((await store.askById(ask.id))!.state).toBe("shared");
  });
});

describe("the routes, for someone whose plan is free", () => {
  const served = async () => {
    const clock = { t: NOW };
    const spending = new Spending({ store: new MemoryYouStore(), jobs: null, now: () => NOW, entitlement: async (id) => (plans.has(id) ? { entitlement: "pro", active: true } : null) });
    const s = await spacesServer({ pushes: [], clock, extra: (app, deps, spaces) => registerPlanShareRoutes(app, deps as never, { spaces, spending, now: () => clock.t }) });
    await s.family([M_, R_]);
    return s;
  };
  type S = Awaited<ReturnType<typeof served>>;
  const get = (s: S, who: string) => s.call("GET", `${AREA}/plan/share`, who);
  const share = (s: S, who: string, memberIds: string[]) => s.call("POST", `${AREA}/plan/share`, who, { memberIds });
  const ask = (s: S, who: string, ownerId: string) => s.call("POST", `${AREA}/plan/share/ask`, who, { ownerId });
  const answer = (s: S, who: string, id: string, decision: string) => s.call("PUT", `${AREA}/plan/share/ask/${id}`, who, { decision });

  it("the view: nothing to share, and why; a paid plan says nothing of it", async () => {
    const s = await served();
    plans.set(A_, "trial");
    expect((await get(s, A_)).body).toMatchObject({ canShare: false, freePlan: "trial" });
    plans.set(A_, "gift");
    expect((await get(s, A_)).body).toMatchObject({ canShare: false, freePlan: "gift" });
    plans.set(A_, "paid");
    const paid = (await get(s, A_)).body;
    expect(paid.canShare).toBe(true);
    expect(paid).not.toHaveProperty("freePlan");
    plans.delete(A_);
    const none = (await get(s, A_)).body;
    expect(none.canShare).toBe(false);
    expect(none).not.toHaveProperty("freePlan");
    await s.app.close();
  });

  it("sharing from the screen is refused with the reason, and nobody is put on anything", async () => {
    const s = await served();
    plans.set(A_, "trial");
    const r = await share(s, A_, [M_]);
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ code: "free_plan", message: FREE_PLAN_LINE.trial });
    expect(await store.shareOf(M_)).toBeNull();
    expect(pushes.filter((p) => p.kind === "plan_share_on")).toHaveLength(0);
    await s.app.close();
  });

  it("an ask: 'share' is refused and the ask stays waiting; 'promise' is kept, and comes due when the plan is paid", async () => {
    const s = await served();
    plans.set(A_, "trial");
    // Mom, on Free, sees that Aanya has a plan (a yes/no, and nothing about what kind) and asks
    const asked = await ask(s, M_, A_);
    expect(asked.status).toBe(200);
    const id = asked.body.ask.id as string;
    const no = await answer(s, A_, id, "share");
    expect(no.status).toBe(409);
    expect(no.body).toMatchObject({ code: "free_plan" });
    expect((await store.askById(id))!.state).toBe("waiting");
    expect((await answer(s, A_, id, "promise")).status).toBe(200);
    expect((await store.askById(id))!.state).toBe("promised");
    expect(await store.shareOf(M_)).toBeNull();
    // the trial's first payment lands
    plans.set(A_, "paid");
    expect(await settlePromisedAsks(A_, NOW)).toBe(1);
    expect(await store.shareOf(M_)).toMatchObject({ ownerId: A_ });
    await s.app.close();
  });

  it("the ask's notification: Share says why it cannot, and answers nothing", async () => {
    const s = await served();
    plans.set(A_, "gift");
    const id = (await ask(s, M_, A_)).body.ask.id as string;
    // The notification's own door (widgets/act.ts, billing/planShareActs.ts), with the real parts.
    const acts = new QuickActs(
      actPartsOf({ bots: null, code: null, jobs: null, connectors: null, agent: null } as never, { tasks: null as never, threads: null as never }),
      new MemoryQuickActionStore(), () => NOW,
    );
    const r = await acts.run(A_, { item: `psa:${id}`, action: "share" }, { kind: "session" }, { inPlaceRisks: [], modes: {}, tokenEnabled: true });
    expect(r).toMatchObject({ status: 409 });
    expect(JSON.stringify(r)).toContain(FREE_PLAN_LINE.gift);
    expect((await store.askById(id))!.state).toBe("waiting");
    await s.app.close();
  });

  it("someone on a free trial has a plan of their own: nobody shares with them, and they do not ask", async () => {
    const s = await served();
    plans.set(A_, "paid");
    plans.set(M_, "trial");
    expect((await share(s, A_, [M_])).body).toMatchObject({ code: "has_plan" });
    expect((await ask(s, M_, A_)).body).toMatchObject({ code: "has_plan" });
    await s.app.close();
  });
});

describe("the screens", () => {
  const base = { members: [], people: [{ userId: M_, name: "Mom", hasPlan: true, onMyPlan: false }], asks: [] };

  it("the view is read with its free plan, and nothing else passes for one", () => {
    expect(cleanShare({ ...base, canShare: false, freePlan: "trial" })).toMatchObject({ canShare: false, freePlan: "trial" });
    expect(cleanShare({ ...base, canShare: false, freePlan: "whatever" })).not.toHaveProperty("freePlan");
    expect(cleanShare({ ...base, canShare: true })).not.toHaveProperty("freePlan");
  });

  it("someone whose plan is free is not offered 'Ask someone to share theirs': they have one", () => {
    expect(canAskForPlan({ ...base, canShare: false })).toBe(true);
    expect(canAskForPlan({ ...base, canShare: false, freePlan: "trial" })).toBe(false);
    expect(canAskForPlan({ ...base, canShare: false, freePlan: "gift" })).toBe(false);
  });

  it("the ask's card: a free trial promises the share for when it is paid and opens no plans screen; a given plan points to a paid one", () => {
    const asks = [{ id: "a1", askerId: M_, name: "Mom", at: NOW }];
    const card = (freePlan?: "trial" | "gift") => planAskNeeds({ asks, canShare: false, ...(freePlan ? { freePlan } : {}), monthLeftPct: 80, botName: "X0", color: "#000" })[0]!;
    const trial = card("trial");
    expect(trial.detail).toBe("You're on a free trial, and a free trial can't be shared. Mom goes on your plan the moment it is paid for.");
    expect(trial.choices.map((c) => c.label)).toEqual(["Share when it's paid", "Not now"]);
    expect(JSON.stringify(trial.choices[0])).toContain('"decision":"promise"');
    expect(JSON.stringify(trial.choices[0])).not.toContain("navigate");
    const gift = card("gift");
    expect(gift.detail).toMatch(/^Your plan was given to you free, so it can't be shared\./);
    expect(gift.choices.map((c) => c.label)).toEqual(["See plans and share", "Not now"]);
    // on Free, and with a paid plan, the card is what it always was
    expect(card().detail).toMatch(/^You are on Free\./);
    expect(planAskNeeds({ asks, canShare: true, monthLeftPct: 80, botName: "X0", color: "#000" })[0]!.choices[0]!.label).toBe("Share my plan");
  });

  it("the line under 'Sharing your plan' says the same words the refusal does, and never a price", () => {
    expect(FREE_PLAN_SHARE_LINE).toEqual(FREE_PLAN_LINE);
  });
});
