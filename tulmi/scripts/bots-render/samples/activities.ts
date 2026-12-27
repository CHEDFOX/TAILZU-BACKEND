/**
 * ACTIVITIES (docs/activities.md): what the render check draws for the tab, its whole lists and the page of one piece of work.
 *
 * The records are written here as the bots leave them, and THE ROWS ARE MADE BY THE REAL RULES (botsBots/activityWork.ts, activityPlan.ts, activityBoard.ts), so a
 * drawing is what the server would send for that day and never a row nobody could get.
 *
 *   the day     somebody with a home, a job and a holiday coming: a bill, a circular from school, a trip, a few things made and done
 *   busy        somebody who runs a salon: a change in an app to say yes to, replies waiting, a call being sat in, a film being made
 *   code        somebody who writes software, to see that the page is the same one: a question with two short answers, and what a helper of Xode's asks
 *   where       the longest question there is, with its answers whole
 *   share       somebody asks for a share of their plan (only while PLAN_SHARE is on)
 *   first       nothing yet
 *
 * Wednesday 28 October, 2:42 pm in India.
 */
import { boardOf, tabOf, type Board } from "../../../src/botsBots/activityBoard.js";
import { planFrom, type PlanInput, type PlanTodo } from "../../../src/botsBots/activityPlan.js";
import { workFrom, type WorkInput, type WorkItem } from "../../../src/botsBots/activityWork.js";
import { codeOne, taskOne, videoCallOne, type WorkOne } from "../../../src/botsBots/activityOne.js";
import { CATALOG } from "../../../src/connectors/catalog.js";
import { previewOf } from "../../../src/connectors/tasks.js";
import { FIXED_NOW } from "../../../src/experience/bots/fixtures.js";
import type { FeedTask } from "../../../src/shell/feed.js";

const N = Date.UTC(2026, 9, 28, 9, 12);
const MIN = 60_000, H = 60 * MIN, D = 24 * H;
const TZ = 330;
const LOOK: Readonly<Record<string, { name: string; color: string }>> = {
  plan: { name: "Nudj", color: "#b08a3e" }, code: { name: "Xode", color: "#5f7d4f" }, mail: { name: "Mail", color: "#8a6a3f" }, cinema: { name: "Kutt", color: "#9c4a32" },
  travel: { name: "Nomaz", color: "#3f7d8c" }, tailzu: { name: "X0", color: "#0a0a0a" },
};
const look = (slug: string) => LOOK[slug] ?? { name: slug, color: "#5c5c5c" };

/** A stand-in for a picture somebody had made: a soft ground and one shape. */
const art = (a: string, b: string, shape: string): string => `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 80 80"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/>${shape}</svg>`,
).toString("base64")}`;
const CARD = art("#f7d9a6", "#e0793f", '<g fill="#fff4dc"><circle cx="40" cy="38" r="9"/><g fill="#f3a53a"><circle cx="40" cy="22" r="7"/><circle cx="55" cy="33" r="7"/><circle cx="49" cy="51" r="7"/><circle cx="31" cy="51" r="7"/><circle cx="25" cy="33" r="7"/></g></g>');
const LAMP = art("#3b2a1c", "#a9743a", '<path d="M26 58h28l-6-8H32z" fill="#e7c27a"/><path d="M40 20c6 8 8 12 8 17a8 8 0 0 1-16 0c0-5 2-9 8-17z" fill="#ffd98a"/>');
const POSTER = art("#cfe3d4", "#3d7a63", '<rect x="22" y="16" width="36" height="48" rx="3" fill="#fffdf6"/><rect x="28" y="24" width="24" height="4" fill="#3d7a63"/><rect x="28" y="33" width="24" height="16" fill="#e7b75f"/>');

const todo = (id: string, title: string, o: Partial<PlanTodo> = {}): PlanTodo => ({ id, title, due: null, at: null, done: false, fixed: false, ...o });
const event = (id: string, title: string, start: number, o: object = {}) => ({ id, seriesId: id, title, start, end: start + H, allDay: false, day: new Date(start + TZ * MIN).toISOString().slice(0, 10), repeat: "", fixed: false, ...o });
const task = (id: string, title: string, o: Partial<FeedTask>): FeedTask => ({ id, state: "done", title, steps: [], approval: null, createdAt: N - 2 * H, updatedAt: N - H, ...o });

function board(work: Partial<WorkInput>, plan: Partial<PlanInput>): Board {
  return boardOf(workFrom({ now: N, tz: TZ, look, ...work }), planFrom({ now: N, tz: TZ, routines: [], codeSchedules: [], todos: [], events: [], meetings: [], mail: [], look, ...plan }), { now: N, tz: TZ });
}
/** The three answers a day gives: the tab's, and each whole list's. */
const api = (b: Board, missing: string[] = []): Record<string, unknown> => ({
  [`GET /v1/botsapp/activities?tz=${TZ}`]: { ...tabOf(b, { now: N, tz: TZ }), missing },
  [`GET /v1/botsapp/activities/all?part=coming&tz=${TZ}`]: { part: "coming", coming: b.coming, missing },
  [`GET /v1/botsapp/activities/all?part=earlier&tz=${TZ}`]: { part: "earlier", earlier: b.earlier, missing },
});

// ===================================================================== the day

const HOME = board({
  computer: [{ id: "c1", goal: "Put the holiday photos in one folder", state: "waiting", createdAt: N - 40 * MIN, endedAt: null, updatedAt: N - 40 * MIN }],
  captures: [{ id: "cap1", label: "School circular", n: 4, sure: 4, until: N + 6 * D, at: N - 2 * H }],
  pictures: [
    { id: "p1", words: "A birthday card for Riya with marigolds", kind: "illustration", url: CARD, createdAt: N - 3 * H },
    { id: "p2", words: "Brass lamp on a wooden table", kind: "product", url: LAMP, createdAt: N - 2 * D },
  ],
  routines: [{ id: "r1", bot: { slug: "tailzu" }, task: "Sum up my week", when: "every Sunday at 8 pm", status: "on", next: { at: N + 4 * D + 5 * H + 18 * MIN, words: "" }, last: { at: N - 2 * D - 18 * H - 42 * MIN, status: "done" } }],
  meetings: [{ id: "m0", title: "Call with the bank", status: "done", startedAt: N - 27 * H, endedAt: N - 26.5 * H, at: N - 27 * H, noteId: "n0" }],
  notes: [{ id: "n0", status: "ready", title: "Call with the bank", startedAt: N - 27 * H, endedAt: N - 26.5 * H, seconds: 1800, todos: 2, decisions: 1 }],
  todos: [
    { id: "d1", title: "Buy milk", kind: "todo", doneAt: N - 22 * H }, { id: "d2", title: "Call Meena", kind: "todo", doneAt: N - 25 * H }, { id: "d3", title: "Send the fees form", kind: "todo", doneAt: N - 26 * H },
    { id: "d4", title: "Water bill", kind: "due", doneAt: N - 3 * D, payee: "BWSSB" },
  ],
  follows: [{ id: "f1", follow: "7c1d2e3f-0000-4000-8000-00000000f001", what: "done_by", who: "Dad", title: "Give Kabir his medicine", at: N - 6.5 * H, via: "app", item: "pt:x1" }],
  missed: [{ id: "call1", name: "X0", line: "Pay the electricity bill", at: N - 1.6 * H, item: "pt:k1" }],
}, {
  todos: [
    todo("k1", "Pay the electricity bill", { kind: "due", due: "2026-10-28", payee: "BESCOM", payLink: "upi://pay?pa=bescom@upi&pn=BESCOM" }), todo("k2", "Collect the school shoes", { due: "2026-10-30" }),
    todo("k3", "Quote for the shelves", { kind: "wait", due: "2026-11-02", who: "Imran" }), todo("k4", "Find a bigger suitcase"),
  ],
  events: [event("e1", "Kabir's dentist", N + 20.3 * H, { where: "Indiranagar" }), event("e2", "Parent teacher meeting", N + 6 * D, { where: "School" })],
  trips: [{ id: "g1", place: "Goa", from: "2026-11-06", to: "2026-11-10", nights: 4, packed: 3, of: 6 }],
  routines: [{ id: "r1", bot: { slug: "tailzu" }, task: "Sum up my week", when: "every Sunday at 8 pm", status: "on", next: { at: N + 4 * D + 5 * H + 18 * MIN, words: "" } }],
});
export const ACTIVITIES_API = api(HOME);
/** The same day with the mail not answering: a line says so, and nothing else moves. */
export const ACTIVITIES_MISSING_API = api(HOME, ["mail"]);

// ===================================================================== busy: a salon

const ago = (d: number, h = 0): number => N - d * D - h * H;
/** The very words Google Calendar's connector asks with (connectors/google/calendar.ts preview). */
const TRIAL = 'Add "Riya, bridal trial" on Thu 29 Oct 16:00–17:00 to Google Calendar. Google will email an invite to riya@example.com';
const STAFF = 'Add "Staff meeting" to Google Calendar: Friday 10:00–10:30';
const BUSY = board({
  openers: new Set(["WhatsApp"]),
  turns: [
    { id: "t0", role: "me", text: "put riya's trial on the calendar tomorrow at 4 and invite her", at: N - 13 * MIN, opens: [], approvals: [], paise: 0 },
    { id: "t1", role: "bot", text: "", at: N - 12 * MIN, opens: [], approvals: [{ taskId: "a1", connector: "google-calendar", preview: TRIAL }], paise: 0 },
    { id: "t2", role: "bot", text: "", at: N - 26 * H, opens: [], approvals: [{ taskId: "a2", connector: "google-calendar", preview: STAFF }], paise: 0 },
  ],
  tasks: [
    task("a1", "put riya's trial on the calendar tomorrow at 4 and invite her", { state: "waiting", updatedAt: N - 12 * MIN, steps: [{ at: N - 12 * MIN, text: "Waiting for you: create event in Google Calendar" }], approval: { id: "ap1", connector: "google-calendar", preview: TRIAL, risk: "send" } }),
    task("a2", "staff meeting", { updatedAt: N - 26 * H, steps: [{ at: N - 26 * H, text: "Waiting for you: create event in Google Calendar" }, { at: N - 26 * H, text: "Google Calendar: create event (you approved)" }] }),
    task("a3", "put the new prices in the sheet", { state: "failed", updatedAt: ago(4), steps: [{ at: ago(4), text: "Google Sheets: append rows failed" }] }),
  ],
  events: [{ id: "u1", kind: "paid", bot: "tailzu", title: "Wiring for the back room", paise: 0, amountPaise: 0, payee: "Sharma Electricals", at: ago(3, 1) }],
  computer: [{ id: "c1", goal: "Export the invoices as PDFs", state: "waiting", createdAt: N - 50 * MIN, endedAt: null, updatedAt: N - 50 * MIN }, { id: "c2", goal: "Find the October invoices", state: "done", createdAt: ago(2, 2), endedAt: ago(2, 1), updatedAt: ago(2, 1) }],
  films: [{ id: "f1", title: "Festive offers, thirty seconds", status: "rendering", hold: null, shots: 8, done: 3, seconds: 0, createdAt: N - 30 * MIN, updatedAt: N - MIN }],
  pictures: [
    { id: "p1", words: "Festive offer poster, green and gold", kind: "poster", url: POSTER, createdAt: N - 5 * H }, { id: "p2", words: "Bridal package card", kind: "illustration", url: CARD, createdAt: N - 5.5 * H },
    { id: "p3", words: "Gift card with a brass lamp", kind: "product", url: LAMP, createdAt: N - 5.7 * H }, { id: "p4", words: "Logo for the second branch", kind: "logo", url: POSTER, createdAt: ago(5) },
  ],
  meetings: [
    { id: "m1", title: "Call with CA Suresh", status: "in_call", startedAt: N - 12 * MIN, endedAt: null, at: N - 12 * MIN, noteId: null },
    { id: "m2", title: "Supplier call, towels", status: "done", startedAt: ago(1, 3), endedAt: ago(1, 2.3), at: ago(1, 3), noteId: "n2" }, { id: "m3", title: "Rent renewal", status: "done", startedAt: ago(6, 3), endedAt: ago(6, 2), at: ago(6, 3), noteId: "n3" },
  ],
  notes: [
    { id: "n2", status: "ready", title: "", startedAt: ago(1, 3), endedAt: ago(1, 2.3), seconds: 2500, todos: 4, decisions: 2 }, { id: "n3", status: "ready", title: "", startedAt: ago(6, 3), endedAt: ago(6, 2), seconds: 3600, todos: 1, decisions: 3 },
    { id: "n4", status: "ready", title: "Ideas for the second branch", startedAt: ago(8), endedAt: ago(8), seconds: 260, todos: 0, decisions: 0 },
  ],
  mail: {
    waiting: [{ id: 31, business: "b1", title: "Bridal package for 12 Feb", from: "Riya Shah", drafted: true, at: N - 20 * MIN }, { id: 32, business: "b1", title: "Uniforms", from: "Kiran", drafted: true, at: N - 2 * H }, { id: 33, business: "b1", title: "Gift cards", from: "Neha", drafted: false, at: N - 3 * H }],
    answered: 6, business: "b1",
  },
  orders: [{ id: "o1", site: "amazon.in", name: "Amazon", title: "Hair colour, 12 tubes", at: ago(4, 2) }],
  routines: [{ id: "r1", bot: { slug: "tailzu" }, task: "Tell me tomorrow's bookings", when: "every day at 8 pm", status: "on", next: { at: N + 5.3 * H, words: "" }, last: { at: N - 18.7 * H, status: "done" } }],
  todos: [
    { id: "d1", title: "Call the electrician", kind: "todo", doneAt: ago(1, 1) }, { id: "d2", title: "Renew the shop licence", kind: "todo", doneAt: ago(1, 2) }, { id: "d3", title: "Buy tea", kind: "todo", doneAt: ago(1, 4) },
    { id: "d4", title: "Broadband", kind: "due", doneAt: ago(5, 3), payee: "ACT" }, { id: "d5", title: "Mirrors for the front", kind: "wait", doneAt: ago(6), who: "Rahul" }, { id: "d6", title: "Clean the AC filters", kind: "todo", doneAt: ago(7) },
  ],
  pages: [{ id: "pg1", type: "markdown", title: "Price list, festive season", createdAt: ago(7, 2) }],
  made: [{ slug: "recipe-bot", name: "Recipe bot", createdAt: ago(9) }],
  scenes: [{ id: "s1", creation: "s1", ask: "Reception desk with a marble top", status: "done", createdAt: ago(8, 1), updatedAt: ago(8, 1) }],
  missed: [{ id: "call1", name: "X0", line: "Leave for the bank", at: ago(5, 4) }],
}, {
  todos: [
    todo("k1", "Order foils", { due: "2026-10-29" }), todo("k2", "Renew the domain", { due: "2026-10-26" }), todo("k3", "Send Ritu the logo files", { due: "2026-10-27" }), todo("k4", "Quote for the mirrors", { kind: "wait", due: "2026-10-30", who: "Rahul" }),
    todo("k5", "Pay the staff insurance", { kind: "due", due: "2026-11-02", payee: "Star Health" }), todo("k6", "Think about a loyalty card"),
  ],
  events: [event("e1", "Neha, hair colour", N + 78 * MIN, { where: "Indiranagar" }), event("e2", "Team standup", N + 19.3 * H, { repeat: "daily" }), event("e3", "Stock count", N + 3 * D, { allDay: true })],
  meetings: [{ id: "m1", title: "Call with CA Suresh", status: "in_call", joinAt: N - 12 * MIN }, { id: "m9", title: "Design review with Kite Studio", status: "scheduled", joinAt: N + 2 * D + 1.8 * H }],
  mail: [{ id: 41, companyId: "b1", subject: "Re: Saturday slots", summary: null, status: "scheduled", sendAt: N + 3.3 * H, createdAt: N - 4 * H }],
  routines: [
    { id: "r1", bot: { slug: "tailzu" }, task: "Tell me tomorrow's bookings", when: "every day at 8 pm", status: "on", next: { at: N + 5.3 * H, words: "" } },
    { id: "r2", bot: "mail", task: "File what came in overnight", when: "every day at 7 am", status: "paused", next: null },
  ],
});
export const ACTIVITIES_BUSY_API = api(BUSY);

// ===================================================================== somebody who writes software

const CODE = board({
  projects: { p1: "Salon booking app" },
  jobs: [
    { id: "j1", task: "Cart rounds 99.5 down", state: "waiting_for_you", waitingOn: "answer", question: { text: "Should totals round to the nearest rupee, or keep two decimals?", options: ["Nearest rupee", "Two decimals"], decide: true }, spentPaise: 0, projectId: "p1", createdAt: N - 2 * H, updatedAt: N - 20 * MIN },
    { id: "j5", task: "Online booking for the second branch", helper: true, part: "Booking page", state: "waiting_for_you", waitingOn: "answer", question: { text: "What should the page say when every slot is taken?", decide: true }, spentPaise: 0, projectId: "p1", createdAt: N - 2 * H, updatedAt: N - 50 * MIN },
    { id: "j6", task: "Move the price list out of the code", state: "waiting_for_you", waitingOn: "approval", spentPaise: 0, projectId: "p1", createdAt: N - 3 * H, updatedAt: N - 90 * MIN },
    { id: "j2", task: "Dark mode for the settings page", state: "running", phase: "verify", spentPaise: 0, projectId: "p1", createdAt: N - H, updatedAt: N - MIN },
    { id: "j3", task: "Login page is slow on old phones", state: "done", spentPaise: 0, projectId: "p1", createdAt: N - 6 * H, updatedAt: N - 3 * H, pr: { number: 128, ready: true }, checks: true, commits: 2 },
    { id: "j4", task: "Update the packages", state: "failed", spentPaise: 0, projectId: "p1", createdAt: N - 30 * H, updatedAt: N - 28 * H },
  ],
  todos: [{ id: "d1", title: "Reply to Asha", kind: "todo", doneAt: N - 25 * H }],
}, { events: [event("e1", "Design review", N + 78 * MIN)], codeSchedules: [{ id: "cs1", projectId: "p1", task: "Look for slow queries", when: "every Monday at 9 am", status: "on", nextAt: Date.UTC(2026, 10, 2, 3, 30), lastJobId: "j9" }] });
export const ACTIVITIES_CODE_API = api(CODE);

/** The question a job is asked most, when a request could belong in more than one place (code/work/locate.ts): several lines, and answers that are paths. */
export const ACTIVITIES_WHERE_API = api(board({
  projects: { p1: "Salon booking app" },
  jobs: [{
    id: "j1", task: "Round the bill to the nearest rupee", state: "waiting_for_you", waitingOn: "answer", spentPaise: 0, projectId: "p1", createdAt: N - 2 * H, updatedAt: N - 20 * MIN,
    question: {
      text: "Which of these is it about?\nA) src/features/billing/components/InvoiceTotal.tsx: draws the total on the bill\nB) src/server/billing/roundTotals.ts: works out what is owed\nOr tell me another.",
      options: ["A: src/features/billing/components/InvoiceTotal.tsx", "B: src/server/billing/roundTotals.ts"], decide: true,
    },
  }],
}, {}));

const SHARES = [
  { id: "psk1", name: "Meera", look: { seed: "u-meera", avatar: "sage", color: "#6B8E4E" }, about: "the Diwali invitations", at: N - 2 * H, can: true },
  { id: "psk2", name: "Kabir", look: { seed: "u-kabir", avatar: "bolt", color: "#5B7DB1" }, at: N - 26 * H, can: true },
];
export const ACTIVITIES_SHARE_API = api(board({ shares: SHARES }, {}));
/** The same, to somebody without a plan of their own. */
export const ACTIVITIES_SHARE_FREE_API = api(board({ shares: SHARES.map((x) => ({ ...x, can: false })) }, {}));

/** Nothing on yet: what a new account's second tab says. */
export const ACTIVITIES_EMPTY_API: Record<string, unknown> = api(board({}, {}));

// ===================================================================== one piece of work

const rowIn = (b: Board, id: string): WorkItem => {
  const x = [...b.needs, ...b.doing, ...b.earlier].find((y) => y.id === id);
  if (!x) throw new Error(`samples/activities: no row ${id}`);
  return x;
};
const one = (x: WorkOne): Record<string, unknown> => ({ [`GET /v1/botsapp/activities/item?id=${encodeURIComponent(x.item.id)}&tz=${TZ}`]: x });
const RUN = HOME.earlier.find((x) => x.kind === "run")!;
const LOST = workFrom({ now: N, tz: TZ, look, computer: [{ id: "c9", goal: "Print the salon price list", state: "failed", createdAt: N - 3 * H, endedAt: N - 2.8 * H, updatedAt: N - 2.8 * H }] })[0]!;
const SITE = workFrom({ now: N, tz: TZ, look, sites: [{ id: "w1", site: "bluedart.com", label: "Riya's blouse from Jaipur", state: "open", line: "Out for delivery", readAt: N - 25 * MIN }] })[0]!;

/** A change made in an app, by the words the app was asked about it with: what its name does not say is read under it. */
const LINEAR = CATALOG.find((c) => c.id === "linear")!;
const CHANGE = taskOne({
  id: "a9", userId: "u", runId: null, state: "done", title: "tell the shop team the card machine keeps dropping the line", approval: null, createdAt: N - 27 * H, updatedAt: N - 26 * H,
  steps: [{ at: N - 27 * H, text: "Waiting for you: create issue in Linear" }, { at: N - 26 * H, text: "Linear: create issue (you approved)" }],
}, previewOf(LINEAR, "create_issue", {
  title: "Card machine drops the line", description: "It stops after three payments and has to be restarted. Riya saw it twice on Monday.", team: "Indiranagar shop", assignee: "Kiran",
}), LINEAR.id, { now: N, tz: TZ, look })!;

/** A video call with X0: a tap that drips, looked at twice, and the steps it was put right with. */
const TAP_VIEW = art("#dfe8ea", "#8fa9b3", '<rect x="0" y="56" width="80" height="24" fill="#c7d3d6"/><path d="M30 20h20v7H43v12h10a7 7 0 0 1 7 7v8h-9v-6H34a8 8 0 0 1-8-8V20z" fill="#6f7f86"/><path d="M55 60c2 3 3 4 3 6a3 3 0 0 1-6 0c0-2 1-3 3-6z" fill="#4a93c7"/>');
const WASHER_VIEW = art("#f1ddc9", "#c99f7c", '<path d="M8 80c4-24 18-34 34-34s26 12 30 34z" fill="#d9a680"/><circle cx="42" cy="38" r="15" fill="#33302d"/><circle cx="42" cy="38" r="6" fill="#e7cbb1"/>');
const TALKED = videoCallOne({
  id: "4f3c1b7e-0000-4000-8000-000000000001", state: "ready", seconds: 402, at: N - 3 * H, updatedAt: N - 3 * H,
  notes: { headline: "Fixing the dripping kitchen tap", summary: "Your tap drips because the washer inside has worn flat. You took the old one out, boss, so all that's missing is a new one.", next: ["Buy a half-inch washer", "Turn the water back on slowly"] },
  pics: [{ url: TAP_VIEW, at: 24, shown: true, w: 768, h: 1024 }, { url: WASHER_VIEW, at: 268, shown: false, asked: "The washer in your hand", w: 768, h: 1024 }],
  beats: [
    { at: 8, who: "me", text: "My kitchen tap keeps dripping, can you help me fix it?" }, { at: 24, pic: 0 },
    { at: 30, who: "x0", text: "That's a washer tap, and it drips from the spout, so the washer inside is worn. Turn the water off under the sink first." },
    { at: 62, guide: { title: "Stop the drip", steps: ["Turn the water off under the sink", "Unscrew the handle and lift it off", "Take the old washer out", "Put the new one in, handle back on"] } },
    { at: 255, who: "me", text: "Okay, I've got it out. What size is this?" }, { at: 268, pic: 1 },
    { at: 273, who: "x0", text: "Half an inch, and flat as a coin. No wonder it dripped." },
    { at: 340, who: "me", text: "Will any shop have it?" }, { at: 344, who: "x0", text: "Any hardware shop, boss. Take the old one along and they'll match it." },
  ],
}, { now: N, tz: TZ, look })!;

/** Each kind's own page: the params it opens with, and what the server answers. */
export const ACTIVITY_ONE: Record<string, { params: { id: string }; api: Record<string, unknown> }> = {
  run: { params: { id: RUN.id }, api: one({
    item: RUN, when: "Every Sunday at 8 pm", on: true,
    text: "**Your week**\n\nYou finished 9 of 11 things. The two left are the shelves, where Imran still owes you a quote, and the suitcase.\n\n- Kabir starts swimming on Monday at 4 pm\n- The electricity bill is due Wednesday\n- Goa is nine days away: three of six things are packed\n\nNothing on Thursday evening, if you want it free.",
  }) },
  task: { params: { id: CHANGE.item.id }, api: one(CHANGE) },
  held: { params: { id: "computer:c1" }, api: one({ item: rowIn(HOME, "computer:c1") }) },
  lost: { params: { id: LOST.id }, api: one({ item: LOST, text: "The printer on this computer is offline.", again: "On my computer, Print the salon price list" }) },
  picture: { params: { id: "picture:p1" }, api: { ...one({ item: rowIn(HOME, "picture:p1"), picture: CARD }), "GET /v1/cinema/scenes": { scenes: [], render: { ok: true } } } },
  videocall: { params: { id: TALKED.item.id }, api: one(TALKED) },
  site: { params: { id: SITE.id }, api: one({
    item: SITE, text: "With the courier in Indiranagar. Expected today by 7 pm.", link: "https://www.bluedart.com/tracking", stages: [{ name: "Picked up in Jaipur", when: "Mon, 5:40 pm" }, { name: "Reached Bengaluru", when: "Wed, 6:10 am" }, { name: "Out for delivery" }],
  }) },
  standing: { params: { id: "code:cs1" }, api: one(codeOne({ id: "cs1", projectId: "p1", task: "Look for slow queries", when: "every Monday at 9 am", status: "on", nextAt: Date.UTC(2026, 10, 2, 3, 30), lastJobId: "j9" }, { now: N, tz: TZ, look })!) },
  gone: { params: { id: "run:rx:1" }, api: {} },
};

/** The page of a change that waits for a yes, when its words are too long to answer on the row (bots.approve). */
export const APPROVE_CHANGE: { params: { task: string }; api: Record<string, unknown> } = {
  params: { task: "a7" },
  api: { "GET /v1/tasks": { tasks: [{
    id: "a7", state: "waiting", title: "tell the wholesaler we're short again and ask for friday", steps: [{ at: FIXED_NOW - 9 * MIN, text: "Waiting for you: send email in Gmail" }],
    approval: {
      id: "ap7", connector: "gmail", tool: "send_email", risk: "send",
      preview: 'Send email in Gmail — to: "orders@shaluwholesale.in"; subject: "Order 118: two boxes short"; body: "Hello Mr Shah, Tuesday\'s order came with ten tubes of 5.3 in place of twelve, for the second time this month. Could the two missing ones and the developer come with Friday\'s van? We have a full weekend. Thank you, Aanya"',
    },
    createdAt: FIXED_NOW - 9 * MIN, updatedAt: FIXED_NOW - 9 * MIN,
  }] } },
};

/**
 * EVERY BUILT-IN SET UP, for the picker: without Chamen, the meeting bot, the mail bot, the cinema bot and Babbl,
 * three of the four groups are empty and the sideways-scrolling one never shows itself.
 */
export const ALL_BOTS = [
  { slug: "plan", name: "Nudj", colour: "ochre", purpose: "Turns a goal into short ordered steps with timings, and puts them on your calendar and task list.", builtin: true },
  { slug: "oracle", name: "Chamen", colour: "plum", purpose: "Reads your birth chart and the world's divination traditions to answer what you ask about your life.", builtin: true },
  { slug: "meet", name: "Meeting bot", colour: "sea", purpose: "Joins your video calls, takes the notes, and turns what was agreed into your to-dos.", builtin: true },
  { slug: "mail", name: "Mail", colour: "sand", purpose: "Keeps your business's email: sorts what arrives, drafts the replies in your voice.", builtin: true },
  { slug: "notes", name: "Notes", colour: "stone", purpose: "What was said in your meetings, and what you asked to keep.", builtin: true },
  { slug: "code", name: "Xode", colour: "moss", purpose: "Reads your projects, answers questions about the code, and changes it through pull requests.", builtin: true },
  { slug: "cinema", name: "Kutt", colour: "rust", purpose: "Makes films and videos shot by shot from your idea, and pictures.", builtin: true },
  { slug: "travel", name: "Nomaz", colour: "clay", purpose: "Plans trips: routes, stays and timings, with sources.", builtin: true },
  { slug: "lingo", name: "Babbl", colour: "ash", purpose: "Teaches you a language by talking with you.", builtin: true },
  { slug: "keybot", name: "Keylessbord", colour: "clay", purpose: "Writes, rewrites and replies in your own voice, in any language you mix.", builtin: true },
  { slug: "gym-bot", name: "Gym bot", colour: "pine", purpose: "Plans your workouts around your week.", builtin: false },
  { slug: "recipe-bot", name: "Recipe bot", colour: "sand", purpose: "What to cook from what is in the fridge.", builtin: false },
];
