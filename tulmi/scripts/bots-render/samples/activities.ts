/**
 * THE ACTIVITIES TAB, as the boards' day has it (Aanya, Tuesday 28 October): what the render check draws
 * (docs/talk-door.md, screens/bots/activities.ts).
 *
 * Written to show the one thing the screen exists for — that a piece of work can have MORE THAN ONE bot on it, drawn
 * joined — alongside the shapes that only have one: a job running on its own, a missed call, a finished thing.
 */
const N = Date.UTC(2026, 9, 28, 9, 12);
const H = 3_600_000;

const TRAVEL = { slug: "travel", name: "Nomaz", color: "#3f7d8c" };
const PLAN = { slug: "plan", name: "Nudj", color: "#b08a3e" };
const CODE = { slug: "code", name: "Xode", color: "#5f7d4f" };
const MAIL = { slug: "mail", name: "Mail", color: "#b89b72" };
const X0 = { slug: "tailzu", name: "X0", color: "#0a0a0a" };

const MEET = { slug: "meet", name: "Meeting bot", color: "#3f6f8c" };

export const ACTIVITIES_API: Record<string, unknown> = {
  "GET /v1/botsapp/activities?tz=330": {
    upcoming: [
      { id: "approval:t1", kind: "approval", ref: "t1", title: "Send the invoice to Mehta & Sons", when: "Waiting on you", at: N - 3 * H, bot: MAIL, state: "needs", open: { screenId: "bots.approve", params: { task: "t1" } } },
      { id: "todo:k1", kind: "todo", ref: "k1", title: "Pay the electricity bill", when: "Overdue · Mon 26 Oct", sub: "Pay BESCOM", at: N - 40 * H, bot: PLAN, state: "overdue", open: { screenId: "bots.plan.item", params: { kind: "task", id: "k1" } } },
      { id: "job:j1", kind: "job", ref: "j1", title: "Cart rounds 99.5 down", when: "Writing the tests · 3 of 5", at: N - 2 * H, bot: CODE, state: "working", open: { screenId: "bots.code.job", params: { id: "j1" } } },
      { id: "event:e1", kind: "event", ref: "e1", title: "Riya's mehendi", when: "Today at 11 am", sub: "Indiranagar", at: N + 2 * H, bot: PLAN, state: "on", open: { screenId: "bots.plan.item", params: { kind: "event", id: "e1" } } },
      { id: "meeting:m1", kind: "meeting", ref: "m1", title: "Design review", when: "Today at 4 pm", sub: "Joins and takes notes", at: N + 7 * H, bot: MEET, state: "on", open: { screenId: "bots.meet.meeting", params: { m: "m1" } } },
      { id: "mail:b1:7", kind: "mail", ref: "7", business: "b1", title: "Re: catering for 120 guests", when: "Sends today at 6 pm", at: N + 9 * H, bot: MAIL, state: "on", open: { screenId: "bots.mail.reply", params: { b: "b1", run: "7" } } },
      { id: "todo:k2", kind: "todo", ref: "k2", title: "Book the cake", when: "Tomorrow", at: N + 20 * H, bot: PLAN, state: "on", open: { screenId: "bots.plan.item", params: { kind: "task", id: "k2" } } },
      { id: "routine:r1", kind: "routine", ref: "r1", title: "Sum up my week", when: "Fri 30 Oct at 5 pm", sub: "Every Friday at 5 pm", at: N + 56 * H, bot: X0, state: "on" },
      { id: "routine:r2", kind: "routine", ref: "r2", title: "File what came in overnight", when: "Paused", sub: "Every day at 7 am", at: null, bot: MAIL, state: "paused" },
    ],
    days: [
      { key: "2026-10-28", label: "Today", threads: [
        { id: "s:1", title: "Three days in Goa", line: "1 thing needs your yes · Nomaz found what you asked for", bots: [TRAVEL, PLAN], state: "needs", at: N - H,
          open: { screenId: "bots.session", params: { s: "1" } },
          steps: [
            { text: "You: plan three days in Goa for the long weekend", at: N - 2 * H, by: "you" },
            { text: "Nomaz found what you asked for", at: N - 2 * H + 60_000, by: "travel", state: "done" },
            { text: "You: put the flights on my calendar", at: N - H - 600_000, by: "you" },
            { text: "1 thing needs your yes", at: N - H, by: "plan", state: "needs" },
          ] },
        { id: "s:2", title: "Cart rounds 99.5 down", line: "Xode · writing the tests", bots: [CODE], state: "working", at: N - 2 * H,
          open: { screenId: "bots.session", params: { s: "2" } },
          steps: [{ text: "You: the cart rounds 99.5 down, fix it", at: N - 3 * H, by: "you" }, { text: "Xode · writing the tests", at: N - 3 * H, by: "code", state: "working" }] },
        { id: "r:call:c1", title: "Missed call from X0", line: "Leave by 10:20 for Riya's mehendi", bots: [PLAN], state: "working", at: N - 5 * H, steps: [], open: { screenId: "bots.plan.call", params: { call: "c1", state: "missed" } } },
      ] },
      { key: "2026-10-27", label: "Yesterday", threads: [
        { id: "s:3", title: "Reply to the caterer", line: "Sent · filed under Wedding", bots: [MAIL, X0], state: "done", at: N - 20 * H, steps: [], open: { screenId: "bots.session", params: { s: "3" } } },
        { id: "s:5", title: "What's on Saturday?", line: "2 questions", bots: [PLAN], state: "done", at: N - 22 * H, steps: [], open: { screenId: "bots.session", params: { s: "5" } } },
      ] },
      { key: "2026-10-26", label: "Mon 26 Oct", threads: [
        { id: "r:job:j2", title: "Add slot times to the booking page", line: "Opened a pull request", bots: [CODE], state: "done", at: N - 30 * H, steps: [] },
      ] },
    ],
    schedules: [
      { id: "r1", bot: X0, task: "Sum up my week", when: "Every Friday at 5 pm", next: "Fri 30 Oct at 5 pm", paused: false },
      { id: "r2", bot: MAIL, task: "File what came in overnight", when: "Every day at 7 am", next: "Tomorrow at 7 am", paused: false },
    ],
    now: [
      // TWO BOTS ON ONE PIECE OF WORK: the whole reason this screen is not a list of events.
      {
        id: "s:1", title: "Three days in Goa", line: "1 thing needs your yes · Found what you asked for",
        bots: [TRAVEL, PLAN], state: "needs", at: N - H,
        open: { screenId: "bots.travel" },
      },
      {
        id: "s:2", title: "Cart rounds 99.5 down", line: "3 of 7 done · writing the tests",
        bots: [CODE], state: "working", at: N - 2 * H,
        open: { screenId: "bots.code.job", params: { id: "job-cart-rounding" } },
      },
      {
        id: "r:call:c1", title: "Missed call from X0", line: "Leave by 10:20 for Riya's mehendi",
        bots: [PLAN], state: "needs", at: N - 5 * H,
      },
    ],
    done: [
      { id: "s:3", title: "Reply to the caterer", line: "Sent · and filed under Wedding", bots: [MAIL, X0], state: "done", at: N - 20 * H },
      { id: "r:job:j2", title: "Add slot times to the booking page", line: "Opened a pull request", bots: [CODE], state: "done", at: N - 30 * H },
      { id: "s:4", title: "Salon on Saturday", line: "On your calendar", bots: [PLAN], state: "done", at: N - 40 * H },
    ],
  },
};

/** Nothing on yet: what a new account's second tab says. */
export const ACTIVITIES_EMPTY_API: Record<string, unknown> = {
  "GET /v1/botsapp/activities?tz=330": { upcoming: [], days: [], schedules: [], now: [], done: [] },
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
