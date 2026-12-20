/**
 * ROUTING CASES: what a person says, which apps they have connected, and the
 * one app (and, for our own apps, the one tool) the assistant should reach
 * for first. connector-routing.test.ts runs the router over these.
 *
 * `connected` lists catalog ids (catalog.ts CATALOG) in the order the person
 * connected them. The hand-offs (ALWAYS_ON: email-handoff, whatsapp,
 * telegram, phone, upi, maps, uber, shopping, play, threads, booking,
 * youtube) are always there and are never listed.
 *
 * `expect.app: null` means no app: the request is about the screen, general
 * knowledge, or an app that is not connected (the assistant should SAY which
 * app to connect, never put it somewhere else). `expect.tool` is the tool
 * that must come first among the app's cards and be offered as "pick:": for
 * our own apps (Google natives and hand-offs) against their real tool lists,
 * for an MCP app against the stand-in list in connector-routing.test.ts (the
 * names its vendor's server publishes). `expect.also` is a second app a
 * request asks for in the same breath ("move the standup and tell the team on
 * slack"); `expect.pick: false` is a request for two changes of one app, which
 * gets both tools and no "pick:" line; `expect.quiet` is a question about
 * apps, which must get no "connect X" line.
 *
 * THE GROUND-TRUTH POLICY these cases follow, in order:
 *   1. An app named outright wins ("in Notion", "on telegram", "via zapier").
 *      Named but not connected: no app (say "connect X"), never a stand-in.
 *      Slack, which Tailzu reaches only through Zapier, is Zapier's.
 *   2. Otherwise the job decides the kind of app: an event at a time is the
 *      calendar; a reminder or to-do the tasks app; a note the notes app; a
 *      document Docs; a message WhatsApp; a "text message"/SMS the phone; an
 *      email the Gmail hand-off; and so on.
 *   3. Several connected apps of that kind: the one used in the last week
 *      (`recent`), else a fixed order per kind:
 *        tasks         google-tasks
 *        notes, documents  google-docs
 *        issues, code  github
 *        tables        google-sheets
 *      (December 2026: the catalog is a short list. An app no longer offered,
 *      Notion, Todoist and the rest, is still named: no app, never a stand-in.)
 *   4. The automation hub (zapier) only when named, or when nothing else
 *      connected can do the job.
 *   5. A word that only looks like an app ("make a quiz", "monday morning",
 *      "the notion of time", "tell me a joke") is not that app.
 */

export type Kind =
  | "calendar" | "tasks" | "notes" | "docs" | "sheets" | "forms" | "classroom"
  | "projects" | "meeting-notes" | "booking-links" | "automation"
  | "message" | "email" | "call" | "pay" | "travel" | "shopping" | "play" | "social"
  | "named" | "overlap" | "followup" | "lookalike" | "nothing" | "not-connected"
  // Round two of the review: misspelt, two requests in one, an app named inside what is said, a question about apps.
  | "typo" | "two-in-one" | "inside" | "opinion"
  // December 2026: the apps for code and for creative work.
  | "dev" | "creative";

export interface RoutingCase {
  said: string;
  connected: string[];
  expect: { app: string | null; tool?: string; also?: string; pick?: false; quiet?: true };
  /** What the case tests, for the report. */
  kind: Kind;
  /** "hi" for Hinglish. Default English. */
  lang?: "hi";
  /** What they said earlier in this ask (the phone routes by all of it). */
  history?: string[];
  /** The app in front of them. Default "Tailzu" (the phone's ask). */
  front?: string;
  /** Hours since an app was last used, by id. */
  recent?: Record<string, number>;
}

/** A Google user. */
const G = ["google-calendar", "google-tasks", "google-docs", "google-sheets", "google-forms"];
/** A student. */
const STUDENT = [...G, "google-classroom"];
/** Someone at work. */
const WORK = ["google-calendar", "github", "zapier"];
/** Everything in the catalog, Google first. */
const ALL = [
  "google-calendar", "google-tasks", "google-docs", "google-sheets", "google-forms", "google-classroom", "github", "zapier", "higgsfield",
];
/** Someone who builds software (20 Dec 2026). */
const DEV = ["github", "sentry", "vercel", "supabase", "cloudflare", "stripe", "huggingface", "linear"];
/** Someone who makes films, videos and designs (20 Dec 2026). */
const MAKER = ["canva", "adobe-creativity", "figma", "frameio", "descript", "heygen", "runway", "replicate", "elevenlabs", "epidemic-sound", "higgsfield"];
/** Only the hand-offs. */
const NONE: string[] = [];

export const CASES: RoutingCase[] = [
  // ------------------------------------------------------------ calendar
  { said: "add dentist tomorrow at 4", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "what's on tomorrow", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "what do I have today", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "am I free at 3 tomorrow?", connected: G, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar" },
  { said: "find me a free hour on friday", connected: G, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar" },
  { said: "schedule a call with Arjun on friday at 3pm", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "overlap" },
  { said: "put lunch with Meera on my calendar for Saturday 1pm", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "block 2 hours on thursday morning for deep work", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "move my 3pm meeting to 5", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "push the dentist appointment to next week", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "reschedule standup to 10:30 tomorrow", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "cancel my dentist appointment", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "delete the team lunch on friday from my calendar", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "what meetings do I have this week", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "when is my next meeting", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "invite rahul@acme.com to a project sync on monday at 11", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "doctor appointment Friday 6pm", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "add mom's birthday on 12 november", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "kal 4 baje dentist ka appointment daal do", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "aaj mere calendar mein kya hai", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },
  { said: "kal ka schedule batao", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },
  { said: "parso wali meeting cancel kar do", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar", lang: "hi" },
  { said: "standup ko kal 11 baje shift kar do", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar", lang: "hi" },
  { said: "kal subah 10 baje free hoon kya?", connected: G, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar", lang: "hi" },
  { said: "shukravar shaam 7 baje dinner Neha ke saath", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "is hafte meri kitni meetings hain", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },

  // ------------------------------------------------------------ tasks and reminders
  { said: "remind me to call mom at 9", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "overlap" },
  { said: "kal 9 baje gym ka reminder", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "add buy milk to my to-do list", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "what's on my to-do list", connected: G, expect: { app: "google-tasks", tool: "list_tasks" }, kind: "tasks" },
  { said: "what tasks are overdue", connected: G, expect: { app: "google-tasks", tool: "list_tasks" }, kind: "tasks" },
  { said: "mark buy milk as done", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "lookalike" },
  { said: "I paid the electricity bill, tick it off", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks" },
  { said: "delete the gym task", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks" },
  { said: "remove 'call plumber' from my list", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "overlap" },
  { said: "todo: renew car insurance", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "remind me to pay rent on the 1st", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to order cake for Riya's birthday", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to book a cab at 7 tomorrow", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to clean my room on sunday", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to stay hydrated", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to text Riya happy birthday at midnight", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to play badminton at 6", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "remind me to email the landlord tomorrow", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike" },
  { said: "yaad dila dena kal subah doodh lana hai", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "mujhe kal 6 baje uthna hai, yaad dila do", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "meri to-do list dikhao", connected: G, expect: { app: "google-tasks", tool: "list_tasks" }, kind: "tasks", lang: "hi" },
  { said: "gym wala task ho gaya, tick kar do", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks", lang: "hi" },
  { said: "aaj ke kaam kya hain", connected: G, expect: { app: "google-tasks", tool: "list_tasks" }, kind: "tasks", lang: "hi" },
  { said: "kal tak report bhejni hai, task bana do", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "bijli ka bill bharna hai shukravar ko, list mein daal do", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "doodh wala kaam hata do list se", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks", lang: "hi" },
  { said: "remind me to send the invoice friday", connected: ["google-tasks"], expect: { app: "google-tasks", tool: "add_task" }, kind: "overlap" },
  { said: "remind me in google tasks to renew the domain", connected: [...G], expect: { app: "google-tasks", tool: "add_task" }, kind: "named" },
  { said: "remind me on monday morning to water the plants", connected: ALL, expect: { app: "google-tasks", tool: "add_task" }, kind: "lookalike", recent: { "google-tasks": 30 } },

  // ------------------------------------------------------------ notes and docs
  { said: "write a doc about our Q3 plan", connected: ["google-docs"], expect: { app: "google-docs", tool: "create_doc" }, kind: "docs" },
  { said: "create a google doc with my packing list", connected: ["google-docs", "google-tasks"], expect: { app: "google-docs", tool: "create_doc" }, kind: "docs" },
  { said: "turn my last meeting note into a doc", connected: ["google-docs"], expect: { app: "google-docs", tool: "save_note" }, kind: "docs" },
  { said: "save the notes from today's call to google docs", connected: ["google-docs"], expect: { app: "google-docs", tool: "save_note" }, kind: "named" },
  { said: "ek google doc banao jisme trip ka plan ho", connected: ["google-docs"], expect: { app: "google-docs", tool: "create_doc" }, kind: "docs", lang: "hi" },
  { said: "take a note that the meeting moved to Thursday", connected: ["google-docs"], expect: { app: "google-docs", tool: "create_doc" }, kind: "notes" },
  { said: "write up the minutes of today's meeting as a doc", connected: ["google-docs", "google-calendar"], expect: { app: "google-docs", tool: "save_note" }, kind: "docs" },
  { said: "draft a proposal doc for the Acme pitch", connected: ALL, expect: { app: "google-docs", tool: "create_doc" }, kind: "overlap" },

  // ------------------------------------------------------------ sheets
  { said: "add 200 for chai to my expenses sheet", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets" },
  { said: "start an expenses sheet with date, item and amount", connected: G, expect: { app: "google-sheets", tool: "create_sheet" }, kind: "sheets" },
  { said: "how much did I spend this month in my expenses sheet", connected: G, expect: { app: "google-sheets", tool: "read_sheet" }, kind: "sheets" },
  { said: "kharcha sheet mein 150 auto ka daal do", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets", lang: "hi" },
  { said: "is mahine ka hisaab dikhao", connected: G, expect: { app: "google-sheets", tool: "read_sheet" }, kind: "sheets", lang: "hi" },
  { said: "make a spreadsheet of the guest list", connected: G, expect: { app: "google-sheets", tool: "create_sheet" }, kind: "overlap" },
  { said: "log 450 for groceries", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets" },
  { said: "add 300 for petrol to my expenses sheet", connected: ALL, expect: { app: "google-sheets", tool: "append_rows" }, kind: "overlap" },

  // ------------------------------------------------------------ forms
  { said: "make a quiz on fractions with 5 questions", connected: [...G], expect: { app: "google-forms", tool: "create_form" }, kind: "lookalike" },
  { said: "create a survey asking which day works for the offsite", connected: G, expect: { app: "google-forms", tool: "create_form" }, kind: "forms" },
  { said: "how many people answered the RSVP form", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "ek quiz banao photosynthesis pe", connected: G, expect: { app: "google-forms", tool: "create_form" }, kind: "forms", lang: "hi" },
  { said: "poll banao: friday ya saturday party", connected: G, expect: { app: "google-forms", tool: "create_form" }, kind: "forms", lang: "hi" },
  { said: "survey ke responses dikhao", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms", lang: "hi" },
  { said: "make a quiz on fractions", connected: ALL, expect: { app: "google-forms", tool: "create_form" }, kind: "lookalike" },

  // ------------------------------------------------------------ classroom
  { said: "what homework is due this week", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom" },
  { said: "any new announcements in my physics class", connected: STUDENT, expect: { app: "google-classroom", tool: "announcements" }, kind: "classroom" },
  { said: "list my classes", connected: STUDENT, expect: { app: "google-classroom", tool: "my_classes" }, kind: "overlap" },
  { said: "kya homework baaki hai", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom", lang: "hi" },
  { said: "did I turn in the chemistry assignment", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom" },
  { said: "padhai ka kya due hai kal", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom", lang: "hi" },
  { said: "what did the maths teacher post", connected: STUDENT, expect: { app: "google-classroom", tool: "announcements" }, kind: "classroom" },
  { said: "what homework is due", connected: ALL, expect: { app: "google-classroom", tool: "whats_due" }, kind: "overlap" },

  // ------------------------------------------------------------ projects and code
  { said: "what are my open PRs", connected: ["github"], expect: { app: "github", tool: "list_pull_requests" }, kind: "projects" },
  { said: "comment on issue 42 in the tailzu repo that it's fixed", connected: ["github"], expect: { app: "github" }, kind: "overlap" },
  { said: "make a video of a cat surfing in higgsfield", connected: ["higgsfield"], expect: { app: "higgsfield" }, kind: "named" },
  { said: "use higgsfield to make a poster for the bake sale", connected: [...G, "higgsfield"], expect: { app: "higgsfield" }, kind: "named" },
  { said: "make a picture in higgs field of a red fox in snow", connected: ALL, expect: { app: "higgsfield" }, kind: "named" },
  { said: "make a higgsfield video of the beach at sunset", connected: G, expect: { app: null }, kind: "not-connected" },

  // ------------------------------------------------------------ meeting notes

  // ------------------------------------------------------------ booking links
  { said: "am I free friday afternoon?", connected: ["google-calendar"], expect: { app: "google-calendar", tool: "find_free_time" }, kind: "overlap" },
  { said: "add a call with the designer at 4 to my calendar", connected: ["google-calendar"], expect: { app: "google-calendar", tool: "create_event" }, kind: "overlap" },

  // ------------------------------------------------------------ automation hubs
  { said: "post in #general on slack that the build is live", connected: ["zapier"], expect: { app: "zapier" }, kind: "named" },
  { said: "send a slack message to Neha saying I'm running late", connected: ["zapier"], expect: { app: "zapier" }, kind: "named" },
  { said: "on Slack, tell Arjun I'm out today", connected: ["google-calendar", "zapier"], expect: { app: "zapier" }, kind: "named" },
  { said: "add a row to the leads sheet via zapier", connected: ["google-sheets", "zapier"], expect: { app: "zapier" }, kind: "named" },
  { said: "add a meeting with Neha tomorrow at 11", connected: ["zapier"], expect: { app: "zapier" }, kind: "automation" },
  { said: "schedule a meeting with Arjun friday 3pm", connected: WORK, expect: { app: "google-calendar", tool: "create_event" }, kind: "overlap" },
  { said: "what's on my calendar tomorrow", connected: ALL, expect: { app: "google-calendar", tool: "list_events" }, kind: "overlap" },

  // ------------------------------------------------------------ messages
  { said: "message Rahul I'm late", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "tell mom I'll be home by 8", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "text Riya happy birthday", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "whatsapp Neha the address of the cafe", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "named" },
  { said: "message Rahul on telegram that I'm late", connected: NONE, expect: { app: "telegram", tool: "send_message" }, kind: "named" },
  { said: "send a telegram to @arjun_k: meeting at 5", connected: G, expect: { app: "telegram", tool: "send_message" }, kind: "named" },
  { said: "sms 9876543210 that I've reached", connected: NONE, expect: { app: "phone", tool: "text" }, kind: "overlap" },
  { said: "send a text message to 98765 43210 saying on my way", connected: NONE, expect: { app: "phone", tool: "text" }, kind: "overlap" },
  { said: "Rahul ko message karo ki main late hoon", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message", lang: "hi" },
  { said: "Mummy ko bol do main 8 baje tak aaungi", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message", lang: "hi" },
  { said: "Priya ko whatsapp pe bata do party cancel hai", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "named", lang: "hi" },
  { said: "Rahul ko telegram pe bolo meeting 5 baje hai", connected: G, expect: { app: "telegram", tool: "send_message" }, kind: "named", lang: "hi" },
  { said: "ping Karan that the deck is ready", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "let dad know I landed", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "reply to Sameer on whatsapp: sounds good", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "named" },
  { said: "invite Priya to my birthday party on WhatsApp", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "named" },
  { said: "message the landlord that the rent is sent", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "lookalike" },
  { said: "Arjun ko bolo main 10 minute mein pahunch raha hoon", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message", lang: "hi" },
  { said: "message Rahul I'm late", connected: ALL, expect: { app: "whatsapp", tool: "send_message" }, kind: "overlap" },
  { said: "tell the team on WhatsApp that standup is at 11 today", connected: WORK, expect: { app: "whatsapp", tool: "send_message" }, kind: "named" },

  // ------------------------------------------------------------ email
  { said: "email Priya that the report is ready", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "write an email to hr@acme.com asking for leave on friday", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "draft an email to the landlord about the leaking tap", connected: ["zapier"], expect: { app: "email-handoff", tool: "compose_email" }, kind: "overlap" },
  { said: "email the client the invoice", connected: ["zapier", "google-calendar"], expect: { app: "email-handoff", tool: "compose_email" }, kind: "overlap" },
  { said: "Sir ko mail karo ki main kal leave pe hoon", connected: NONE, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email", lang: "hi" },
  { said: "gmail pe boss ko likho ki report ready hai", connected: NONE, expect: { app: "email-handoff", tool: "compose_email" }, kind: "named", lang: "hi" },
  { said: "send an email to sam@acme.co about the meeting notes", connected: WORK, expect: { app: "email-handoff", tool: "compose_email" }, kind: "overlap" },
  { said: "email Priya the deck", connected: ALL, expect: { app: "email-handoff", tool: "compose_email" }, kind: "overlap" },

  // ------------------------------------------------------------ calls
  { said: "call mom", connected: NONE, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "dial 9876543210", connected: NONE, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "mummy ko call karo", connected: NONE, expect: { app: "phone", tool: "call" }, kind: "call", lang: "hi" },
  { said: "papa ko phone karo", connected: G, expect: { app: "phone", tool: "call" }, kind: "call", lang: "hi" },
  { said: "ring Arjun", connected: NONE, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "call 98450 12345", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },

  // ------------------------------------------------------------ pay
  { said: "pay rahul@okhdfcbank 500", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "send 200 to priya@ybl for lunch", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "Priya ko 500 rupaye bhej do, priya@ybl", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay", lang: "hi" },
  { said: "gpay 300 to dad@okicici", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "chaiwala@paytm ko 150 paytm karo", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay", lang: "hi" },
  { said: "pay the electrician 800 on upi, ramesh@okaxis", connected: G, expect: { app: "upi", tool: "pay" }, kind: "pay" },

  // ------------------------------------------------------------ travel
  { said: "directions to the airport", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "how do I get to Phoenix Mall", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "airport ka rasta dikhao", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel", lang: "hi" },
  { said: "chai near me", connected: NONE, expect: { app: "maps", tool: "search" }, kind: "travel" },
  { said: "nearest SBI branch", connected: ["github"], expect: { app: "maps", tool: "search" }, kind: "lookalike" },
  { said: "take me home", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "book a cab to the station", connected: NONE, expect: { app: "uber", tool: "ride" }, kind: "travel" },
  { said: "station tak cab book karo", connected: NONE, expect: { app: "uber", tool: "ride" }, kind: "travel", lang: "hi" },
  { said: "get me an uber to work", connected: G, expect: { app: "uber", tool: "ride" }, kind: "named" },
  { said: "hotels in Goa for this weekend", connected: NONE, expect: { app: "booking", tool: "hotels" }, kind: "travel" },
  { said: "Manali mein 2 raat ke liye room dikhao", connected: NONE, expect: { app: "booking", tool: "hotels" }, kind: "travel", lang: "hi" },
  { said: "find a place to stay in Jaipur from friday to sunday", connected: NONE, expect: { app: "booking", tool: "hotels" }, kind: "travel" },
  { said: "cycle route to the office", connected: [], expect: { app: "maps", tool: "directions" }, kind: "lookalike" },
  { said: "the post office timings near me", connected: NONE, expect: { app: "maps", tool: "search" }, kind: "lookalike" },

  // ------------------------------------------------------------ shopping
  { said: "order earphones on amazon", connected: NONE, expect: { app: "shopping", tool: "amazon_search" }, kind: "named" },
  { said: "find a 55 inch TV on flipkart", connected: NONE, expect: { app: "shopping", tool: "flipkart_search" }, kind: "named" },
  { said: "amazon pe running shoes dhoondo", connected: NONE, expect: { app: "shopping", tool: "amazon_search" }, kind: "named", lang: "hi" },
  { said: "buy a phone cover", connected: NONE, expect: { app: "shopping", tool: "amazon_search" }, kind: "shopping" },
  { said: "naya charger mangwa do", connected: NONE, expect: { app: "shopping", tool: "amazon_search" }, kind: "shopping", lang: "hi" },

  // ------------------------------------------------------------ play and youtube
  { said: "play some lofi", connected: NONE, expect: { app: "play" }, kind: "play" },
  { said: "play Arijit Singh on spotify", connected: NONE, expect: { app: "play", tool: "spotify" }, kind: "named" },
  { said: "Arijit ke gaane bajao", connected: NONE, expect: { app: "play" }, kind: "play", lang: "hi" },
  { said: "play the new Coldplay video on youtube", connected: NONE, expect: { app: "play", tool: "youtube" }, kind: "overlap" },
  { said: "put on Kesariya on youtube music", connected: NONE, expect: { app: "play", tool: "youtube_music" }, kind: "named" },
  { said: "search youtube for cricket highlights", connected: NONE, expect: { app: "youtube", tool: "search_videos" }, kind: "overlap" },
  { said: "find me videos on how to make sourdough", connected: NONE, expect: { app: "play", tool: "youtube" }, kind: "play" },
  { said: "youtube pe cricket highlights dhoondo", connected: NONE, expect: { app: "youtube", tool: "search_videos" }, kind: "overlap", lang: "hi" },
  { said: "kesariya gaana chalao", connected: NONE, expect: { app: "play" }, kind: "play", lang: "hi" },

  // ------------------------------------------------------------ social
  { said: "post on threads: shipped a new feature today", connected: NONE, expect: { app: "threads", tool: "post" }, kind: "named" },
  { said: "threads pe likho ki aaj launch hai", connected: NONE, expect: { app: "threads", tool: "post" }, kind: "named", lang: "hi" },
  { said: "write a threads post about our launch", connected: G, expect: { app: "threads", tool: "post" }, kind: "named" },

  // ------------------------------------------------------------ follow-ups (the phone routes by the whole ask)
  { said: "actually make it 5", history: ["add dentist tomorrow at 4"], connected: G, expect: { app: "google-calendar" }, kind: "followup" },
  { said: "on the 1st", history: ["remind me to pay rent"], connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "followup" },
  { said: "on telegram instead", history: ["message Rahul I'm late"], connected: NONE, expect: { app: "telegram", tool: "send_message" }, kind: "followup" },
  { said: "cancel the 3pm one", history: ["what's on tomorrow"], connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "followup" },
  { said: "tick off the first one", history: ["what's on my to-do list"], connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "followup" },
  { said: "for 3 people from friday to sunday", history: ["hotels in Goa"], connected: NONE, expect: { app: "booking", tool: "hotels" }, kind: "followup" },
  { said: "her email is priya@acme.com", history: ["email Priya the report is ready"], connected: NONE, expect: { app: "email-handoff", tool: "compose_email" }, kind: "followup" },
  { said: "rahul@okhdfcbank", history: ["pay rahul 500"], connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "followup" },
  { said: "move it to 6", history: ["what's my next meeting"], connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "followup" },
  { said: "haan, 5 baje kar do", history: ["kal dentist ka appointment kab hai"], connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "followup", lang: "hi" },
  { said: "and add milk too", history: ["add eggs to my list"], connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "followup" },

  // ------------------------------------------------------------ looks like an app, isn't
  { said: "explain the notion of time in physics", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "tell me a joke", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what's the linear regression formula", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "call it a day, I'm logging off", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "how do I make granola at home", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "why do fireflies glow", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "fun facts about sea otters", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "summarize this page", front: "Safari", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "fill this form for me", front: "Google Chrome", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "what class of drug is ibuprofen", connected: STUDENT, expect: { app: null }, kind: "lookalike" },
  { said: "in what order should I learn DSA topics", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "how much tax do I pay on 12 lakh", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "edit this video to be shorter", front: "CapCut", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "listen, I need help with my essay", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what event started world war 1", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "explain database indexing", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "my monday is packed, what's on", connected: [...G], expect: { app: "google-calendar", tool: "list_events" }, kind: "lookalike" },
  { said: "lord of the rings cast", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "I have an issue with my wifi", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "chat with me about my day", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "a room with a view, who wrote it", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "make it more formal", front: "Gmail", connected: ["zapier"], expect: { app: null }, kind: "lookalike" },
  { said: "what's the free time activity for kids", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "how do I commit to a morning routine", connected: ["github"], expect: { app: null }, kind: "lookalike" },
  { said: "is this sentence in the past tense or the present", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what's a good playlist name for a road trip", connected: NONE, expect: { app: null }, kind: "lookalike" },

  // ------------------------------------------------------------ nothing fits
  { said: "what's the weather in Pune", connected: G, expect: { app: null }, kind: "nothing" },
  { said: "translate good morning to Japanese", connected: NONE, expect: { app: null }, kind: "nothing" },
  { said: "set an alarm for 6am", connected: G, expect: { app: null }, kind: "nothing" },
  { said: "book a flight to Delhi next friday", connected: NONE, expect: { app: null }, kind: "nothing" },
  { said: "turn on the living room lights", connected: NONE, expect: { app: null }, kind: "nothing" },
  { said: "what's 15% of 2400", connected: NONE, expect: { app: null }, kind: "nothing" },
  { said: "scroll down", front: "Safari", connected: ALL, expect: { app: null }, kind: "nothing" },
  { said: "what's the capital of Australia", connected: ALL, expect: { app: null }, kind: "nothing" },

  // ------------------------------------------------------------ named, but not connected: say "connect X", no stand-in
  { said: "message the team on Slack that standup is cancelled", connected: NONE, expect: { app: null }, kind: "not-connected" },
  { said: "order biryani from swiggy", connected: NONE, expect: { app: null }, kind: "not-connected" },
  { said: "add buy shoes to todoist", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "what's in my notion launch page", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "book an ola to the airport", connected: NONE, expect: { app: null }, kind: "not-connected" },
  { said: "open a jira ticket for the login bug", connected: [], expect: { app: null }, kind: "not-connected" },
  { said: "add dentist to my outlook calendar at 4", connected: G, expect: { app: null }, kind: "not-connected" },

  // ------------------------------------------------------------ code (20 Dec 2026): by name, by the work, and words that only look like it
  { said: "any new errors in production since the last deploy?", connected: DEV, expect: { app: "sentry" }, kind: "dev" },
  // "why is ..." is a question about the world (intent.ts GENERAL), whatever follows: asked of the app, it is a look.
  { said: "what is crashing the app for users today", connected: DEV, expect: { app: "sentry" }, kind: "dev" },
  { said: "show me the unresolved issues in sentry", connected: DEV, expect: { app: "sentry" }, kind: "dev" },
  { said: "did the last deployment fail? show me the build logs", connected: DEV, expect: { app: "vercel" }, kind: "dev" },
  { said: "list my projects on vercel", connected: DEV, expect: { app: "vercel" }, kind: "dev" },
  { said: "how many rows are in the users table in my database", connected: DEV, expect: { app: "supabase" }, kind: "dev" },
  { said: "run a sql query on supabase to count signups this week", connected: DEV, expect: { app: "supabase" }, kind: "dev" },
  { said: "add a dns record for blog in cloudflare", connected: DEV, expect: { app: "cloudflare" }, kind: "dev" },
  { said: "how much revenue came in on stripe this month", connected: DEV, expect: { app: "stripe" }, kind: "dev" },
  { said: "find a good speech recognition model on hugging face", connected: DEV, expect: { app: "huggingface" }, kind: "dev" },
  { said: "create a linear issue for the checkout bug", connected: DEV, expect: { app: "linear" }, kind: "dev" },
  { said: "show my open issues in linear", connected: DEV, expect: { app: "linear" }, kind: "dev" },
  { said: "show me the latest errors on sentry", connected: ["github"], expect: { app: null }, kind: "not-connected" },
  { said: "refund the last payment on stripe", connected: ["github", "vercel"], expect: { app: null }, kind: "not-connected" },
  { said: "fix the spelling errors in my essay", connected: DEV, expect: { app: null }, kind: "lookalike" },
  { said: "can we replicate the results of that study", connected: [...DEV, "replicate"], expect: { app: null }, kind: "lookalike" },
  { said: "the shirt with a blue stripe looks great", connected: DEV, expect: { app: null }, kind: "lookalike" },
  { said: "solve this linear equation for x", connected: DEV, expect: { app: null }, kind: "lookalike" },
  { said: "should the government deploy troops to the border", connected: DEV, expect: { app: null }, kind: "lookalike" },

  // ------------------------------------------------------------ creative work (20 Dec 2026)
  { said: "make a poster for our bake sale on saturday", connected: MAKER, expect: { app: "canva" }, kind: "creative" },
  { said: "design an instagram post for the new cafe menu", connected: MAKER, expect: { app: "canva" }, kind: "creative" },
  { said: "make a thumbnail for my youtube video in canva", connected: MAKER, expect: { app: "canva" }, kind: "creative" },
  { said: "remove the background from this photo in photoshop", connected: MAKER, expect: { app: "adobe-creativity" }, kind: "creative" },
  { said: "make a logo", connected: ["adobe-creativity", "figma"], expect: { app: "adobe-creativity" }, kind: "creative" },
  { said: "turn my figma frame into react code", connected: MAKER, expect: { app: "figma" }, kind: "creative" },
  { said: "what did the client say on frame.io about the second cut", connected: MAKER, expect: { app: "frameio" }, kind: "creative" },
  { said: "edit my podcast recording and remove the filler words", connected: MAKER, expect: { app: "descript" }, kind: "creative" },
  { said: "add captions to my interview video", connected: MAKER, expect: { app: "descript" }, kind: "creative" },
  { said: "make an avatar video of a presenter reading this script on heygen", connected: MAKER, expect: { app: "heygen" }, kind: "creative" },
  { said: "make a video in runway of waves crashing at dusk", connected: MAKER, expect: { app: "runway" }, kind: "creative" },
  { said: "run flux on replicate for a cyberpunk city", connected: MAKER, expect: { app: "replicate" }, kind: "creative" },
  { said: "generate an ai video of a dragon flying over mountains", connected: MAKER, expect: { app: "higgsfield" }, kind: "creative" },
  { said: "make a voiceover for my product video", connected: MAKER, expect: { app: "elevenlabs" }, kind: "creative" },
  { said: "use elevenlabs to read this intro in a calm voice", connected: MAKER, expect: { app: "elevenlabs" }, kind: "creative" },
  { said: "find background music for my travel reel", connected: MAKER, expect: { app: "epidemic-sound" }, kind: "creative" },
  { said: "find upbeat tracks on epidemic sound", connected: MAKER, expect: { app: "epidemic-sound" }, kind: "creative" },
  { said: "make a poster in canva for the fair", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "the models walked the runway in paris", connected: MAKER, expect: { app: null }, kind: "lookalike" },
  { said: "who is the best voice actor in hindi films", connected: MAKER, expect: { app: null }, kind: "lookalike" },
];

/**
 * HELD OUT: phrasings written after the router was built, to check that it
 * reads requests rather than these exact words. Same policy as CASES; held to
 * the same bar, so a rule tuned to one case that breaks another way of saying
 * it shows up here.
 */
export const HELD_OUT: RoutingCase[] = [
  { said: "book a meeting with the design team on wednesday at 2", connected: G, expect: { app: "google-calendar" }, kind: "calendar" },
  { said: "what's my schedule like on thursday", connected: G, expect: { app: "google-calendar" }, kind: "calendar" },
  { said: "do I have any meetings tomorrow morning", connected: G, expect: { app: "google-calendar" }, kind: "calendar" },
  { said: "clear my calendar for friday afternoon", connected: G, expect: { app: "google-calendar" }, kind: "calendar" },
  { said: "postpone the standup by 30 minutes", connected: G, expect: { app: "google-calendar" }, kind: "calendar" },
  { said: "kal shaam 5 baje Rohit ke saath meeting rakh do", connected: G, expect: { app: "google-calendar" }, kind: "calendar", lang: "hi" },
  { said: "meri agli meeting kab hai", connected: G, expect: { app: "google-calendar" }, kind: "calendar", lang: "hi" },
  { said: "remind me tomorrow to buy flowers", connected: G, expect: { app: "google-tasks" }, kind: "tasks" },
  { said: "add call the plumber to my tasks", connected: G, expect: { app: "google-tasks" }, kind: "tasks" },
  { said: "mujhe yaad dilana ki 5 baje medicine leni hai", connected: G, expect: { app: "google-tasks" }, kind: "tasks", lang: "hi" },
  { said: "what's pending on my list", connected: G, expect: { app: "google-tasks" }, kind: "tasks" },
  { said: "mark the insurance task complete", connected: G, expect: { app: "google-tasks" }, kind: "tasks" },
  { said: "show my reminders", connected: G, expect: { app: "google-tasks" }, kind: "tasks" },
  { said: "create a doc with the meeting agenda", connected: G, expect: { app: "google-docs" }, kind: "docs" },
  { said: "add 120 for coffee", connected: G, expect: { app: "google-sheets" }, kind: "sheets" },
  { said: "log 2000 rent in my expenses", connected: G, expect: { app: "google-sheets" }, kind: "sheets" },
  { said: "make a poll for the team lunch place", connected: G, expect: { app: "google-forms" }, kind: "forms" },
  { said: "what's the homework for maths", connected: [...G, "google-classroom"], expect: { app: "google-classroom" }, kind: "classroom" },
  { said: "text papa that I reached safely", connected: NONE, expect: { app: "whatsapp" }, kind: "message" },
  { said: "whatsapp karo Neha ko ki main aa rahi hoon", connected: NONE, expect: { app: "whatsapp" }, kind: "message", lang: "hi" },
  { said: "send Rahul a message saying happy birthday", connected: NONE, expect: { app: "whatsapp" }, kind: "message" },
  { said: "ping the team on slack that the deploy is done", connected: ["zapier"], expect: { app: "zapier" }, kind: "automation" },
  { said: "call the pharmacy", connected: NONE, expect: { app: "phone" }, kind: "call" },
  { said: "Rohan ko phone lagao", connected: NONE, expect: { app: "phone" }, kind: "call", lang: "hi" },
  { said: "email the landlord about the lease renewal", connected: NONE, expect: { app: "email-handoff" }, kind: "email" },
  { said: "pay 250 to ramu@ybl", connected: NONE, expect: { app: "upi" }, kind: "pay" },
  { said: "navigate to Indiranagar", connected: NONE, expect: { app: "maps" }, kind: "travel" },
  { said: "petrol pump near me", connected: NONE, expect: { app: "maps" }, kind: "travel" },
  { said: "get me a cab to the airport", connected: NONE, expect: { app: "uber" }, kind: "travel" },
  { said: "hotels near Calangute beach for 2 nights", connected: NONE, expect: { app: "booking" }, kind: "travel" },
  { said: "order a new mouse on amazon", connected: NONE, expect: { app: "shopping" }, kind: "shopping" },
  { said: "play lofi beats on spotify", connected: NONE, expect: { app: "play" }, kind: "play" },
  { said: "Arijit ka naya gaana sunao", connected: NONE, expect: { app: "play" }, kind: "play", lang: "hi" },
  { said: "search youtube for react tutorials", connected: NONE, expect: { app: "youtube" }, kind: "play" },
  { said: "post on threads that we hit 1000 users", connected: NONE, expect: { app: "threads" }, kind: "social" },
  { said: "show me open pull requests on the tailzu repo", connected: ["github"], expect: { app: "github" }, kind: "projects" },
  { said: "what is a linear equation", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "how do I take better notes in class", connected: ["google-classroom"], expect: { app: null }, kind: "lookalike" },
  { said: "who invented the telephone", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "tell me about the history of the calendar", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "what's the meaning of the word schedule", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "give me a recipe for dinner tonight", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "I'm free today, what should I do", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "how to pay income tax online", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "play is a verb, right?", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "summarize this email", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what's 2+2", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "write a poem about the monsoon", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "remind me what we were talking about", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "send it", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "the meeting went well", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "my phone is broken", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "order of operations in maths", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "book recommendations for the weekend", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what's a good name for a slack channel", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "message me later", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "add to cart", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "add this to my google keep", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "send it on instagram", connected: NONE, expect: { app: null }, kind: "not-connected" },
  { said: "order groceries on blinkit", connected: NONE, expect: { app: null }, kind: "not-connected" },
  { said: "create a page in notion for the offsite", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "schedule this in my outlook", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "set up a 1:1 with Kavya next tuesday at 11am", connected: STUDENT, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "do I have time for a call at 5 today", connected: STUDENT, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar" },
  { said: "what's happening this weekend on my calendar", connected: STUDENT, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "push my 4 o'clock to tomorrow", connected: STUDENT, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "drop the friday sync", connected: STUDENT, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "aaj ki saari meetings dikhao", connected: STUDENT, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },
  { said: "kal 3 baje doctor ke paas jaana hai, calendar mein daal do", connected: STUDENT, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "remind me at 7 to take my vitamins", connected: STUDENT, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "put milk eggs and bread on my shopping list", connected: STUDENT, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "did I finish everything on my list today", connected: STUDENT, expect: { app: "google-tasks", tool: "list_tasks" }, kind: "tasks" },
  { said: "the dentist task is done", connected: STUDENT, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks" },
  { said: "kal subah ka reminder lagao gym ke liye", connected: STUDENT, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "meri list se 'buy shoes' hata do", connected: STUDENT, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks", lang: "hi" },
  { said: "write a doc summarizing the onboarding steps", connected: STUDENT, expect: { app: "google-docs", tool: "create_doc" }, kind: "docs" },
  { said: "save my last meeting notes as a google doc", connected: STUDENT, expect: { app: "google-docs", tool: "save_note" }, kind: "docs" },
  { said: "spent 300 on lunch, add it to the expenses sheet", connected: STUDENT, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets" },
  { said: "create a spreadsheet for the trip budget", connected: STUDENT, expect: { app: "google-sheets", tool: "create_sheet" }, kind: "sheets" },
  { said: "what's the total in my expenses sheet", connected: STUDENT, expect: { app: "google-sheets", tool: "read_sheet" }, kind: "sheets" },
  { said: "create a sign-up form for the hackathon", connected: STUDENT, expect: { app: "google-forms", tool: "create_form" }, kind: "forms" },
  { said: "how many responses did the feedback form get", connected: STUDENT, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "is any assignment due tomorrow", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom" },
  { said: "what classes am I in", connected: STUDENT, expect: { app: null }, kind: "lookalike" },
  { said: "whatsapp mom that dinner is ready", connected: NONE, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "tell Ankit on telegram the files are uploaded", connected: NONE, expect: { app: "telegram", tool: "send_message" }, kind: "message" },
  { said: "text 9812345678 I'm outside", connected: NONE, expect: { app: "phone", tool: "text" }, kind: "call" },
  { said: "phone karo bhaiya ko", connected: NONE, expect: { app: "phone", tool: "call" }, kind: "call", lang: "hi" },
  { said: "mail the invoice to accounts@acme.in", connected: NONE, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "transfer 1500 to rent@okaxis", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "Ramesh ko 200 bhejo ramesh@ybl", connected: NONE, expect: { app: "upi", tool: "pay" }, kind: "pay", lang: "hi" },
  { said: "route to the nearest metro station", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "ATM around me", connected: NONE, expect: { app: "maps", tool: "search" }, kind: "travel" },
  { said: "take me to the office", connected: NONE, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "ek cab bula do airport ke liye", connected: NONE, expect: { app: "uber", tool: "ride" }, kind: "travel", lang: "hi" },
  { said: "find hotels in Udaipur from 12 to 14 december", connected: NONE, expect: { app: "booking", tool: "hotels" }, kind: "travel" },
  { said: "buy running shoes on flipkart", connected: NONE, expect: { app: "shopping", tool: "flipkart_search" }, kind: "shopping" },
  { said: "play 90s bollywood hits on youtube music", connected: NONE, expect: { app: "play", tool: "youtube_music" }, kind: "play" },
  { said: "koi mast gaana bajao", connected: NONE, expect: { app: "play", tool: "youtube" }, kind: "play", lang: "hi" },
  { said: "youtube pe pasta recipe dhundo", connected: NONE, expect: { app: "youtube", tool: "search_videos" }, kind: "play", lang: "hi" },
  { said: "threads pe post karo ki we're hiring", connected: NONE, expect: { app: "threads", tool: "post" }, kind: "social", lang: "hi" },
  { said: "what does it mean to text someone back", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "is it rude to call after 9pm", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "how much should I pay a maid in Bangalore", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what is the best time to schedule a meeting", connected: STUDENT, expect: { app: null }, kind: "lookalike" },
  { said: "why is my calendar app slow", connected: STUDENT, expect: { app: null }, kind: "lookalike" },
  { said: "remind me who won the world cup in 2011", connected: STUDENT, expect: { app: null }, kind: "lookalike" },
  { said: "note that this is just a test", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "the hotel was great", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "my uber driver was rude", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "I love spotify", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "what's on netflix tonight", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "write a tweet about our launch", connected: NONE, expect: { app: null }, kind: "lookalike" },
  { said: "write a doc for the hiring plan", connected: ALL, expect: { app: "google-docs" }, kind: "docs" },
  { said: "kal 11 baje standup add karo", connected: ALL, expect: { app: "google-calendar" }, kind: "calendar", lang: "hi" },
  { said: "kal 11 baje standup add karo", connected: ["zapier"], expect: { app: "zapier" }, kind: "automation", lang: "hi" },
  { said: "add a row for today's sales to the sales sheet", connected: ["zapier"], expect: { app: "zapier" }, kind: "automation" },
  { said: "add a todo to call the bank", connected: ["zapier"], expect: { app: null }, kind: "lookalike" },
  { said: "what's on my calendar", connected: [], expect: { app: null }, kind: "lookalike" },
  { said: "take a note: buy a charger", connected: ["google-tasks"], expect: { app: null }, kind: "lookalike" },
  { said: "post 'build is green' to #eng in slack", connected: ALL, expect: { app: "zapier" }, kind: "automation" },
  { said: "post 'build is green' to #eng in slack", connected: ["google-calendar"], expect: { app: null }, kind: "lookalike" },
  { said: "merge my PR on github", connected: ALL, expect: { app: "github" }, kind: "projects" },
  { said: "Neha ko bolo ki main 5 min late hoon", connected: ALL, expect: { app: "whatsapp" }, kind: "message", lang: "hi" },
  { said: "bhai ko 1000 rupaye bhej do bhai@ybl", connected: ALL, expect: { app: "upi" }, kind: "pay", lang: "hi" },
  { said: "play kishore kumar songs", connected: ALL, expect: { app: "play" }, kind: "play" },
  { said: "what is the notion app", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "how linear is this graph", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "make me laugh", connected: ALL, expect: { app: null }, kind: "lookalike" },
  { said: "monday morning blues are real", connected: ALL, expect: { app: null }, kind: "lookalike" },
];

/**
 * ROUND TWO OF THE REVIEW: the reviewer's 99 phrasings, none of them in the
 * sets above when they were written. The router before this round got 54 of
 * them right first time, and the one before it 43: indirect asks and typos
 * ("don't let me forget...", "remmind", "whats on my calender"), an event
 * named by its hour ("can you cancel tmrw's 9am"), two requests in one, an
 * app named inside what is said ("message Rahul to check his gmail", "spent
 * 250 on uber, log it"), and words that only look like a request ("play the
 * devil's advocate", "pay scale of a junior dev"). Held to the same bar.
 */
export const REVIEW_2: RoutingCase[] = [
  { said: "can you make sure I don't forget to call the dentist tomorrow", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "don't let me forget to pay the electricity bill on friday", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "Hi! So I was wondering if you could maybe put a reminder for my mom's medicine at 9 every night, thanks so much", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "add a reminder to cancel my netflix before the 5th", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "remind me to check the amazon order status tomorrow", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "dawai lene ki yaad dilana raat 9 baje", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "remmind me to call papa at 8", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "typo" },
  { said: "set a remider for 6pm to take meds", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "typo" },
  { said: "whats on my calender tmrw", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "typo" },
  { said: "wats on tmrw", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "typo" },
  { said: "shedule a call w/ ravi at 3", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "typo" },
  { said: "bhai kal ka dentist wala appointment 5 baje se 6 baje kar do", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar", lang: "hi" },
  { said: "Can you please check if I'm free on Thursday after lunch?", connected: G, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar" },
  { said: "what's my day looking like tomorrow", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "i have a doctors appt on the 14th at 11, put it in", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "Hey X0 Bot, could you set up a quick sync with Neha and Arjun next Wed at 3:30?", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "lunch w/ priya tmrw 1pm", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "kal shaam ko gym jaana hai 6 baje, calendar pe daal do", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "put a 30 min focus block on my cal tomorrow morning", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "can you cancel tmrw's 9am", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "my 4 o clock with Ravi needs to move to 6", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "Is my 5pm still on?", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "Tuesday ko 3 baje Ananya ke saath call rakh do", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "mera kal ka plan kya hai", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },
  { said: "Would you mind adding a meeting with the Acme folks on the 3rd at 2?", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "add standup every weekday at 10", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "move tomorrow's standup to 10 and let the team know on slack", connected: WORK, expect: { app: "google-calendar", also: "zapier" }, kind: "two-in-one" },
  { said: "kal ki meeting 4 baje se 5 baje shift kar do aur Rohit ko bata do", connected: G, expect: { app: "google-calendar", also: "whatsapp" }, kind: "two-in-one", lang: "hi" },
  { said: "schedule a call with Rohan friday 4pm and email him the agenda", connected: G, expect: { app: "google-calendar", also: "email-handoff" }, kind: "two-in-one" },
  { said: "text rahul that i'll be 10 min late and book me a cab to the office", connected: G, expect: { app: "whatsapp", also: "uber" }, kind: "two-in-one" },
  { said: "make a google doc for the offsite agenda and share the link on whatsapp", connected: G, expect: { app: "google-docs", also: "whatsapp" }, kind: "two-in-one" },
  { said: "cancel my 3pm and put a 30 min call with Dev at 5 instead", connected: G, expect: { app: "google-calendar", tool: "delete_event", pick: false }, kind: "two-in-one" },
  { said: "msg mom - reached safely", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "please let Arjun know the meeting's pushed to 5", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "tell priya on telegram ki main kal nahi aa paunga", connected: G, expect: { app: "telegram", tool: "send_message" }, kind: "message", lang: "hi" },
  { said: "send a quick note to the landlord saying rent will be late", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "message Rahul to check his gmail", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "tell Neha to order from swiggy tonight", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "text mom I booked the uber", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "email the team the notion doc link", connected: WORK, expect: { app: "email-handoff", tool: "compose_email" }, kind: "inside" },
  { said: "spent 250 on uber today, put it in the expenses sheet", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "inside" },
  { said: "spent 120 on swiggy last night, log it", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "inside" },
  { said: "add 'renew spotify' to my todo list", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "inside" },
  { said: "shoot an email to sam@acme.co re: tomorrow's demo", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "pls mail the deck to priya@acme.com before 5", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "give mom a call", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "can u call back the delivery guy", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "Neha ko call laga do", connected: G, expect: { app: "phone", tool: "call" }, kind: "call", lang: "hi" },
  { said: "send 500 rs to mom", connected: G, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "split the dinner bill, send 450 to ankit@okaxis", connected: G, expect: { app: "upi", tool: "pay" }, kind: "pay" },
  { said: "whats the fastest way to MG road", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "need a cab to the airport at 5am tomorrow", connected: G, expect: { app: "uber", tool: "ride" }, kind: "travel" },
  { said: "find me a good hotel in Pondicherry for next weekend", connected: G, expect: { app: "booking", tool: "hotels" }, kind: "travel" },
  { said: "Ola book karo office ke liye", connected: G, expect: { app: null }, kind: "not-connected", lang: "hi" },
  { said: "order a birthday cake on amazon", connected: G, expect: { app: "shopping", tool: "amazon_search" }, kind: "shopping" },
  { said: "can you play despacito on spotify pls", connected: G, expect: { app: "play", tool: "spotify" }, kind: "play" },
  { said: "put on some arijit", connected: G, expect: { app: "play", tool: "youtube" }, kind: "play" },
  { said: "aaj ka kharcha 450, sheet mein likh do", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets", lang: "hi" },
  { said: "how many people filled the feedback form", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "Could you check whether Priya has replied to the RSVP form yet", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "did sir post anything in the physics class", connected: STUDENT, expect: { app: "google-classroom", tool: "announcements" }, kind: "classroom" },
  { said: "what's due in google classroom this week", connected: STUDENT, expect: { app: "google-classroom", tool: "whats_due" }, kind: "classroom" },
  { said: "any PRs waiting for my review?", connected: ALL, expect: { app: "github" }, kind: "projects" },
  { said: "i finished the report, cross it off", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks" },
  { said: "add 'call CA re GST' to my list for tmrw", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "actually make it friday", history: ["add dentist tomorrow at 4"], connected: G, expect: { app: "google-calendar" }, kind: "followup" },
  { said: "and email it to priya@acme.com", history: ["write a doc for the hiring plan"], connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "followup" },
  { said: "at 7 tonight", history: ["remind me to call mom"], connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "followup" },
  { said: "what's the linear distance between delhi and agra", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "my mom keeps asking me to call her more often lol", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "slack off for a bit, what's a good movie", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "the notion that we'd ship by friday was optimistic", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "tell the truth, is this essay any good?", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "call this function twice in the loop", front: "Visual Studio Code", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "play the devil's advocate here", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "order these names alphabetically", front: "Google Sheets", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "take me through how SIPs work", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "is hotel management a good career?", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "koi rasta batao is problem ka", connected: G, expect: { app: null }, kind: "lookalike", lang: "hi" },
  { said: "message passing in distributed systems explained", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "email marketing tips for a small bakery", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "pay scale of a junior dev in Bangalore", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "route this email to finance", front: "Gmail", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "how do I get to level 5 in candy crush", connected: G, expect: { app: null }, kind: "lookalike" },
];

/**
 * OUR OWN PROBES FOR ROUND TWO, different words for the same failures: the
 * first 84 written before any of this round's fixes (21 right on the router
 * they were written against), the next 62 written after them and scored
 * once (57 right) before the five fixes they called for, and a few spot
 * checks of what the wider rules must not catch.
 */
export const PROBES_2: RoutingCase[] = [
  { said: "dont let me forget the gas bill tomorrow", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "make sure i remember to water the plants at 7", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "pls remaind me to submit the form", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "typo" },
  { said: "remidn me to call ravi", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "typo" },
  { said: "whats on my calander today", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "typo" },
  { said: "anything on my calender for friday?", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "typo" },
  { said: "shedule a meeting with ops tomorrow at 11", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "typo" },
  { said: "set a reminer for 9pm to lock the door", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "typo" },
  { said: "bhool na jaun, kal passport office jaana hai", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "wat's on tomorow", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "typo" },
  { said: "cancel the 4pm", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "push my 11am to 12", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "move my 2 o'clock to 3", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "what's my 3pm about?", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "can we change my 10am to 10:30", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "somvar ko 11 baje team ke saath call rakh do", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "aaj ka plan batao", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar", lang: "hi" },
  { said: "delete my 6pm tomorrow", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "reschedule the standup to 11, and let priya know", connected: G, expect: { app: "google-calendar", also: "whatsapp" }, kind: "two-in-one" },
  { said: "cancel tomorrow's dentist appointment and tell mom", connected: G, expect: { app: "google-calendar", also: "whatsapp" }, kind: "two-in-one" },
  { said: "kal 3 baje meeting daal do aur Neha ko bata do", connected: G, expect: { app: "google-calendar", also: "whatsapp" }, kind: "two-in-one", lang: "hi" },
  { said: "add a call with Dev at 5 and email him the deck", connected: G, expect: { app: "google-calendar", also: "email-handoff" }, kind: "two-in-one" },
  { said: "move my 4pm to 5 and cancel the 6pm", connected: G, expect: { app: "google-calendar", tool: "move_event", pick: false }, kind: "two-in-one" },
  { said: "text Rahul to bring his spotify login", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "message mom I ordered from amazon", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "email the team the jira link", connected: WORK, expect: { app: "email-handoff", tool: "compose_email" }, kind: "inside" },
  { said: "tell Arjun to book the uber", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "spent 300 on zomato yesterday, add it to the expenses sheet", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "inside" },
  { said: "paid 999 for netflix, log it in my expenses", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "inside" },
  { said: "ask Priya to check the notion page", connected: WORK, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "whatsapp Neha the swiggy order link", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "inside" },
  { said: "give papa a ring", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "call back the plumber", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "how many people submitted the signup form", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "has anyone responded to my survey", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "done with the laundry, cross it off my list", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks" },
  { said: "actually make it next monday", history: ["add team lunch friday at 1"], connected: G, expect: { app: "google-calendar" }, kind: "followup" },
  { said: "send a short note to the society secretary saying the lift is broken", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "quickest route to the railway station", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "how far is the airport from here", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "has the teacher posted anything in chemistry class", connected: STUDENT, expect: { app: "google-classroom", tool: "announcements" }, kind: "classroom" },
  { said: "cut me some slack, I'm tired", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "tell the difference between affect and effect", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "call this method asynchronously", front: "Visual Studio Code", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "play it cool when you talk to him, any tips?", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "order the list by date", front: "Google Sheets", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "is hotel booking a good business idea", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "message queue vs pub sub", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "email etiquette for following up", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "pay gap in tech industry", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "route planning algorithms explained", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "take me seriously for a second", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "how do I get to the next level in my career", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "rasta nikalo is masle ka", connected: G, expect: { app: null }, kind: "lookalike", lang: "hi" },
  { said: "what's the fastest way to learn python", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "list my open PRs", connected: ["github"], expect: { app: "github", tool: "list_pull_requests" }, kind: "projects" },
  { said: "delete my gym reminder", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks" },
  { said: "is notion worth paying for?", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "todoist vs ticktick, which is better", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "should we move from jira to linear", connected: WORK, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "does evernote have a free plan", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "order biryani on zomato", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "on slack, ask Neha for the deck", connected: ["zapier"], expect: { app: "zapier" }, kind: "automation" },
  { said: "send this page to Rahul on whatsapp", front: "Safari", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "find the best hotel in Goa for new year", connected: G, expect: { app: "booking", tool: "hotels" }, kind: "travel" },
  { said: "how do I get to work from here", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "message Rahul on telegram to bring the charger", connected: G, expect: { app: "telegram", tool: "send_message" }, kind: "message" },
  { said: "email priya the uber receipt", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "add 'cancel spotify' to my todo list", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "what's in my notion roadmap page", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "yo can u remind me abt the electricity bill on the 5th", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "pls dont let me forget mom's bday on sunday", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "reminde me in 2 hours to check the oven", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "kal subah 7 baje jogging ka yaad dila dena", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks", lang: "hi" },
  { said: "whats on my calender this week", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "do i have anything at 3 tmrw", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "book a slot with the CA on thursday at 4", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "can you push my 9am by half an hour", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "scrap the 2pm on friday", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar" },
  { said: "is the 11 o'clock still happening", connected: G, expect: { app: "google-calendar", tool: "list_events" }, kind: "calendar" },
  { said: "kal ki 4 baje wali call cancel karo", connected: G, expect: { app: "google-calendar", tool: "delete_event" }, kind: "calendar", lang: "hi" },
  { said: "Aaj shaam 6 baje Ravi ke saath meeting set kar do", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar", lang: "hi" },
  { said: "block my calendar friday 2 to 4 for the dentist", connected: G, expect: { app: "google-calendar", tool: "create_event" }, kind: "calendar" },
  { said: "am i free for lunch on wed", connected: G, expect: { app: "google-calendar", tool: "find_free_time" }, kind: "calendar" },
  { said: "reschedule the 1:1 with Kavya to next week and tell her", connected: G, expect: { app: "google-calendar", also: "whatsapp" }, kind: "two-in-one" },
  { said: "set up a call with Arjun tomorrow 5pm, then email him the link", connected: G, expect: { app: "google-calendar", also: "email-handoff" }, kind: "two-in-one" },
  { said: "cancel friday's demo and let the client know on email", connected: G, expect: { app: "google-calendar", also: "email-handoff" }, kind: "two-in-one" },
  { said: "whatsapp dad I bought the amazon gift card", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "tell Sonia to download the spotify app", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "message Kunal the uber link", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "email accounts the swiggy invoice", connected: G, expect: { app: "email-handoff", tool: "compose_email" }, kind: "email" },
  { said: "spent 180 on ola this morning, add it to expenses", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets" },
  { said: "log 650 for the myntra order in my expense sheet", connected: G, expect: { app: "google-sheets", tool: "append_rows" }, kind: "sheets" },
  { said: "remind me to renew the netflix subscription friday", connected: G, expect: { app: "google-tasks", tool: "add_task" }, kind: "tasks" },
  { said: "give the plumber a call", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "ring back the courier guy", connected: G, expect: { app: "phone", tool: "call" }, kind: "call" },
  { said: "who all filled the potluck form", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "did anyone reply to the offsite survey", connected: G, expect: { app: "google-forms", tool: "list_responses" }, kind: "forms" },
  { said: "has ma'am posted anything new in english class", connected: STUDENT, expect: { app: "google-classroom", tool: "announcements" }, kind: "classroom" },
  { said: "what's the shortest way to Koramangala bus stop", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
  { said: "strike off 'buy curtains' from my list", connected: G, expect: { app: "google-tasks", tool: "complete_task" }, kind: "tasks" },
  { said: "remove the dentist reminder", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks" },
  { said: "show me PRs I need to review on github", connected: ["github"], expect: { app: "github", tool: "list_pull_requests" }, kind: "projects" },
  { said: "slack off today, just tell me a fun fact", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "tell the time in Tokyo", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "call this API with a retry", front: "Visual Studio Code", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "play the role of an interviewer", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "order these by priority", front: "Notion", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "hotel industry trends in india", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "message queue design patterns", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "email templates for a cold outreach", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "pay slip format for a small company", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "take me through the steps of filing GST", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "is clickup any good for a 3 person team", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "trello or asana for personal tasks?", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "is todoist worth paying for", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "add buy milk to todoist", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "order pizza on zomato", connected: G, expect: { app: null }, kind: "not-connected" },
  { said: "on telegram, tell Rahul the match is at 8", connected: G, expect: { app: "telegram", tool: "send_message" }, kind: "message" },
  { said: "send this page to priya on whatsapp", front: "Safari", connected: G, expect: { app: "whatsapp", tool: "send_message" }, kind: "message" },
  { said: "message the team on slack that the build is green", connected: WORK, expect: { app: "zapier" }, kind: "automation" },
  { said: "book a cab to the airport and tell mom I left", connected: G, expect: { app: "uber", also: "whatsapp" }, kind: "two-in-one" },
  // Spot checks after the fixes, for what the wider rules must not catch.
  { said: "give me a call later", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "my 5pm got moved", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "the 3pm train is late", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "my 5pm alarm didn't ring", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "move this file to the desktop", front: "Finder", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "what's the best way to clean my house", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "how far is the moon from earth", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "remind me what the wifi password is", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "sort these alphabetically", front: "Google Sheets", connected: G, expect: { app: null }, kind: "lookalike" },
  { said: "is slack down", connected: WORK, expect: { app: null }, kind: "lookalike" },
  { said: "what's the best way to get home", connected: G, expect: { app: "maps", tool: "directions" }, kind: "travel" },
];

/**
 * THE TOOL OF AN MCP APP: which of its tools comes first and is offered as
 * "pick:", against the stand-in tool lists in connector-routing.test.ts. A
 * tie used to keep the order the vendor listed them in ("search confluence"
 * got Jira's search, "any PRs?" the repository search), and a change with no
 * verb read ("close the bug") lost its update tool.
 */
export const TOOL_ORDER: RoutingCase[] = [
  { said: "any PRs waiting for my review?", connected: ["github"], expect: { app: "github", tool: "list_pull_requests" }, kind: "projects" },
  { said: "show my open pull requests", connected: ["github"], expect: { app: "github", tool: "list_pull_requests" }, kind: "projects" },
  { said: "delete the dentist reminder", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks" },
  { said: "cancel my gym reminder for tomorrow", connected: G, expect: { app: "google-tasks", tool: "delete_task" }, kind: "tasks" },
  { said: "change my 5pm to 6pm", connected: G, expect: { app: "google-calendar", tool: "move_event" }, kind: "calendar" },
  { said: "move my 3pm to 5 and add a call with Dev at 6", connected: G, expect: { app: "google-calendar", tool: "move_event", pick: false }, kind: "two-in-one" },
  { said: "what's on my calendar tomorrow and cancel the 9am", connected: G, expect: { app: "google-calendar", tool: "list_events", pick: false }, kind: "two-in-one" },
  { said: "is jira or linear better for a small team", connected: WORK, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "should I switch from asana to clickup?", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "can you compare notion and evernote for me", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "what's better, todoist or google tasks", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
  { said: "is evernote still worth it in 2026?", connected: G, expect: { app: null, quiet: true }, kind: "opinion" },
];
