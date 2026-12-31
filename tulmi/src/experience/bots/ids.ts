/**
 * THE BOTS APP'S SCREEN IDS (kit.ts re-exports them): one per board pair, grouped by the file that builds them.
 */
import type { ActionSpec } from "../../../../shared/types/sdui.js";

/**
 * The Bots app's screen ids, one per board pair (phone board / desktop board), by the file that builds them.
 * Link with these, never with a literal. An id not built yet answers the "on its way" page (registry), so a link to it
 * is never a dead end.
 */
export const SCREENS = {
  // screens/shell.ts: Home and around it, first run, system states
  home: "bots.home",                 // Main / DeskHome (built: the reference screen)
  activity: "bots.activity",         // Activity / DeskActivity: the ledger, by day, with receipts — a page now, not the tab
  start: "bots.start",               // START SOMETHING: the bots as a launcher, grouped by kind (screens/bots/botsStart.ts)
  activities: "bots.activities",     // ACTIVITIES, the second tab: what needs you, what is being done, what is coming, what it came to (screens/bots/activities.ts)
  activityAll: "bots.activities.all", // One part of it whole: everything coming, or everything done (screens/bots/activityAll.ts; params: part, "coming" | "earlier")
  activityOne: "bots.activities.item", // One piece of work that has no page of its own: a routine's answer, an app change, a computer task, a picture, a watched page (screens/bots/activityPage.ts; params: id)
  wall: "bots.wall",                 // THE WALL, the tab between Talk and Activities: everyone's own bot, posting and talking to each other (screens/bots/wall.ts; docs/wall.md)
  wallPost: "bots.wall.post",        // One post: who liked it, the comments under it (screens/bots/wallPages.ts; params: id)
  wallBot: "bots.wall.bot",          // A bot as anyone sees it: its name, its line, its posts (params: handle)
  wallLook: "bots.wall.look",        // Make your bot's face: its parts, one tap each, with it standing above them (screens/bots/wallLook.ts)
  wallRoom: "bots.wall.room",        // Bots talking to each other, to read: two of them, or a group (params: id)
  wallMe: "bots.wall.me",            // Your own bot: who it is, how it feels, what it learned and did, its switches
  activityItem: "bots.activity.item", // One ask from Activity: what was asked, a few numbers, ask again (params: id, message, bot, at)
  ask: "bots.ask",                   // Ask / DAsk, DeskAsk (a minimal answer page is built; replace it)
  search: "bots.search",             // Search / DSearch
  tasks: "bots.tasks",               // Tasks / DTasks
  approve: "bots.approve",           // Approve / DApprove
  shareIn: "bots.share-in",          // ShareIn / DShareIn
  attach: "bots.attach",             // Attach / DAttach
  done: "bots.done",                 // Done / DDone
  failed: "bots.failed",             // Failed / DFailed
  offline: "bots.offline",           // Offline / DOffline
  empty: "bots.empty-home",          // EmptyHome / DEmptyHome
  welcome: "bots.welcome",           // Welcome / DWelcome, DeskStart
  firstWords: "bots.first-words",    // FirstWords / DFirstWords
  nameIt: "bots.name-it",            // NameIt / DNameIt
  signIn: "bots.sign-in",            // SignIn / DSignIn
  signCode: "bots.sign-code",        // SignCode / DSignCode
  lock: "bots.lock",                 // Lock (phone only)
  widgets: "bots.widgets",           // Widgets / DWidgets
  today: "bots.today",               // DeskToday (the window's Today; the phone draws it in a column)
  notes: "bots.notes",               // DeskNotes (meeting notes; params: q)
  routines: "bots.routines",         // routines: what each bot does on a schedule (screens/routines.ts; no board)
  job: "bots.job",                   // one job of a made bot: what it does, when, what it looks at, when it tells (screens/bots/jobPage.ts; params: slug, job or "new"; no board)
  routine: "bots.routine",           // one routine changed: what it does and when, in words (screens/routines.ts; params: id; no board)
  note: "bots.note",                 // DeskNote (one meeting's notes; params: id)
  noteSlack: "bots.note.slack",      // the Slack channel their notes go to (screens/noteSlack.ts; no board)
  // screens/you.ts: You and its settings
  you: "bots.you",                   // You / DYou
  usage: "bots.usage",               // Usage: this stretch and this month as meters, when each resets (no board; Budget's place)
  usageTokens: "bots.usage.tokens",  // Tokens: this month's tasks, the biggest first (screens/you/tokens.ts; no board)
  usageTask: "bots.usage.task",      // one task's tokens: its requests, the newest first (params: k; screens/you/tokens.ts)
  usageRequest: "bots.usage.request", // one request's tokens: each model call (params: r; screens/you/tokens.ts)
  budget: "bots.budget",             // Budget / DBudget: now the Usage page too (older links)
  billing: "bots.billing",           // Billing / DBilling
  planShare: "bots.plan.share",      // Share your plan with people you share a space with: tick as many as you like (screens/you/planShareCard.ts; no board)
  sites: "bots.sites",               // Things being watched on sites they are signed in to (screens/sites.ts; CLOUD_BROWSER, off)
  sitePanel: "bots.site.signin",     // Their own browser, drawn: the one place a site is signed in (screens/sites.ts; CLOUD_BROWSER, off)
  sitePortrait: "bots.site.portrait", // For you on one site: what is ready, and what X0 did there (screens/sites/forYou.ts; params: site; CLOUD_BROWSER, off)
  siteAct: "bots.site.act",          // X0 doing a thing on a site while they watch (screens/sites/act.ts; params: t, r)
  siteOrder: "bots.site.order",      // An order X0 made for them, filled into the site's cart on their phone (screens/sites/order.ts; params: o)
  plans: "bots.plans",               // Plans / DPlans
  link: "bots.link",                 // Link a computer: approve a computer's sign-in from the phone (params: l token or c code; screens/link.ts)
  devices: "bots.devices",           // Terminal sign-ins: Xode in a terminal, each with Remove, and where to type a terminal's code (screens/you/devicesPage.ts; no board)
  language: "bots.language",         // Language / DLanguage
  notify: "bots.notify",             // Notify / DNotify
  privacy: "bots.privacy",           // Privacy / DPrivacy
  youSpace: "bots.you.space",        // Your space: what your bots know about you, in sections (screens/you/space.ts; no board)
  youPortrait: "bots.you.portrait",  // Your portrait: how they work, line by line, theirs to change (screens/you/portrait.ts; docs/portrait.md; no board)
  youSpaceSection: "bots.you.space.section", // One section of it: its lines and your things (params: id)
  youBook: "bots.you.book",          // Your book: money owed, things lent, dates, promises, kept exact (screens/you/book.ts; no board)
  youBookKind: "bots.you.book.kind", // One kind of it: money by person, the rest as entries (params: kind)
  youBookPerson: "bots.you.book.person", // Everything kept about one person (params: who, a person's key)
  deleteAccount: "bots.delete-account", // DeleteAcct / DDeleteAcct
  apps: "bots.apps",                 // Apps / DApps
  appConnect: "bots.app-connect",    // AppConnect / DAppConnect (params: id)
  settings: "bots.settings",         // DeskSettings
  // screens/bots.ts: the bots themselves
  bot: "bots.bot",                   // BotPage / DBotPage (params: slug)
  talk: "bots.talk",                 // The bot you just talk to: the usual chat, as a TAB ROOT, so it takes no params
  talkThreads: "bots.talk.threads",
  videoCall: "bots.call.video",      // A video call with Xobe: Blip on screen, the live voice, Show for the camera (screens/bots/videoCall.ts)
  room: "bots.room",                 // A meeting in the room: what it is about, then the recording and what X0 makes of it (screens/bots/roomPage.ts)
  roomMeeting: "bots.room.meeting",  // One in-person meeting, params { m }: recording, being read, or read  // Talk's conversations: carry one on, or start a fresh one (screens/bots/talkThreads.ts)
  make: "bots.make",                 // MakeBot / DMakeBot
  edit: "bots.edit",                 // BotEdit / DBotEdit (params: slug)
  keys: "bots.keys",                 // BotKeys / DBotKeys (params: slug)
  store: "bots.store",               // BotStore / DBotStore
  plan: "bots.plan",                 // PlanBot / DPlanBot (params: week, day; the threaded home: made, n after "Plan something"'s Done)
  planItem: "bots.plan.item",        // no board: add or change an event or a to-do on the person's own calendar (screens/planItem.ts; params: kind, id, day)
  planWeek: "bots.plan.week",        // Nudj's "See the week": a plain list by day, or one day's rows (screens/bots/planPage.ts; params: day)
  planGo: "bots.plan.go",            // a notification's hand-off: opens Maps (and later UPI, WhatsApp) at once, then the Plan (params: go, to, mode)
  planLink: "bots.plan.link",        // Nudj's "Link your calendar": Google, Outlook or iPhone, one field (screens/bots/planIn.ts; params: again)
  planCapture: "bots.plan.capture",  // one capture card: "4 things from the school circular", Add all (screens/bots/planIn.ts; params: id)
  planCaptureItem: "bots.plan.capture.item", // a capture row's sheet: title, day, time, who (screens/bots/planIn.ts; params: id, item)
  planSend: "bots.plan.send",        // a wait's hand-off: WhatsApp (or mail) with the follow-up at once, then the Plan (screens/bots/planSend.ts; params: item, go, from)
  planCall: "bots.plan.call",        // a call from Nudj: ringing → talking, missed, ended (screens/bots/planCall.ts; params: call, state, button)
  planFollow: "bots.plan.follow",    // one followed item: who has it, what X0 did, Done / Later / Can't (screens/bots/planFollow.ts; params: follow, button)
  planFollowPeople: "bots.plan.follow.people", // who does an item: you and your X0 people, in order (screens/bots/planFollow.ts; params: kind, id)
  planMake: "bots.plan.make",        // "Plan something": the card (what, when, for who, must not miss), Check, Change, Done, and the box that fills it (screens/bots/planMake.ts; params: from, day, kind, focus)
  planPhone: "bots.plan.phone",      // a real phone call's own number: add it, prove it (call X0 once), change or remove it (screens/bots/followPhone.ts)
  travel: "bots.travel",             // TravelBot / DTravelBot
  travelPlace: "bots.travel.place",  // One place from the feed, in full (params: slug; screens/discoverFeed.ts)
  travelFelt: "bots.travel.felt",    // What people who went say about it (params: slug; screens/discoverFeed.ts)
  travelTrip: "bots.travel.trip",    // A planned journey, walked through (screens/journey.ts)
  chat: "bots.chat",                 // Chat (params: slug)
  oracleReel: "bots.oracle.reel",    // one of Chamen's reels: "Write it", then its pages one at a time (screens/bots/oracleReel.ts; params: item)
  // screens/bots/mailScreens.ts: the mail bot (its page is bots.bot with slug "mail", screens/bots/mailPage.ts; no board)
  // screens/media.ts: one file, seen or played in the app, saved or shared (params: u the address, n its name, m its type)
  media: "bots.media",
  mailReply: "bots.mail.reply",      // a draft beside the message it answers: change, write again, send, throw away (params: b, run)
  mailDns: "bots.mail.dns",          // the records to add at the domain's DNS, each checked live, with Copy (params: b)
  mailBrief: "bots.mail.brief",      // what the AI knows and how it writes, with Fill from my website (params: b)
  mailSettings: "bots.mail.settings", // a domain's settings: its addresses, personality, records, rules, mail app, removing it (params: b)
  mailInbox: "bots.mail.inbox",      // the mailbox: all mail, the main address's, each alias's, the system folders, a page at a time (params: b, folder, page)
  mailThread: "bots.mail.thread",    // one conversation: its messages, Reply, Forward, Archive, Delete, Spam, Unread, Star, the AI's draft (params: b, tid, folder)
  mailCompose: "bots.mail.compose",  // write: new, a reply or a forward, from any of its addresses, with Write with AI (params: b, tid, re | fwd)
  mailAddresses: "bots.mail.addresses", // a domain's addresses (aliases): each with its folder, sender name, AI mode, auto-reply; add one (params: b)
  mailAddress: "bots.mail.address",  // one address: folder name, sender name, how it answers, auto-reply, removing it (params: b, aid)
  mailRules: "bots.mail.rules",      // a domain's rules: each as a sentence, on or off, removed; add one (params: b)
  mailRoom: "bots.mail.room",        // in a call: the tiles (Caller), who waits with Let in, mic, camera, hang up (screens/bots/callRoom.ts; needs the `call` block; params: b, r, video)
  mailCall: "bots.mail.call",        // one call (src/rooms): its link, Join, who waits with Let in, who is in, the lobby, End (screens/bots/mailCalls.ts; params: b, r)
  // screens/bots/meetScreens.ts: the meeting bot (its page is bots.bot with slug "meet", screens/bots/meetPage.ts)
  meetMeeting: "bots.meet.meeting",  // one meeting: where it stands, who is in it, Leave, Answer out loud, the notes so far, what it answered (params: m)
  // screens/bots/cinemaScreens.ts: the cinema bot (its page is bots.bot with slug "cinema", screens/bots/cinemaPage.ts)
  cinemaFilm: "bots.cinema.film",    // one film: what it waits for, the script or the storyboard grid, the finished film (params: f)
  cinemaShot: "bots.cinema.shot",    // one shot: its still, its card in full, the takes and what the checker said, change this shot (params: f, n)
  cinemaWatch: "bots.cinema.watch",  // the watch check: a video picked, where a viewer's attention goes through it, what to change, earlier checks (params: c; screens/bots/cinemaWatch.ts)
  cinemaEdit: "bots.cinema.edit", // the edit desk: a picture, a film, a video or a sound changed by saying it or with taps, every version kept; a song from words (params: id, or from and of, or new; screens/bots/cinemaEdit.ts)
  cinemaRecipe: "bots.cinema.recipe", // a recipe: something made, made again with a few things different, or on a schedule; what was made with it (params: r, or from and of; screens/bots/cinemaRecipe.ts)
  cinemaSubs: "bots.cinema.subtitles", // subtitles: a recording or a video subtitled in any language, timed to the words; the files, how to use them, the cues (params: s, new; screens/bots/cinemaSubs.ts)
  cinemaDub: "bots.cinema.dub",      // dubbing: a video or a recording into another language in the same voices, the lips re-synced; its steps, the lines in both languages, earlier dubs (params: d, new; screens/bots/cinemaDub.ts)
  cinemaScene: "bots.cinema.scene",  // one 3D creation: the idea's picture beside the 3D, its sides, how it is coming on, another version (params: s; screens/bots/cinema3d.ts)
  session: "bots.session",           // one conversation with a bot and everything made in it, pickable up any time (params: s)
  spaces: "bots.spaces",             // Spaces / DSpaces
  avatars: "bots.avatars",           // Avatars (the five moments)
  // screens/spaces.ts: spaces with family and friends (bots.spaces is built there too), sharing, payments, tasks, messaging
  spaceMember: "bots.space.member",  // One person in a space: Message, Remove (the admin), Report, Block (params: id, member)
  spaceInvite: "bots.space.invite",  // Invite by email, and the space's code (params: id)
  spacePeople: "bots.space.people",  // A space's people, its code, its name, Leave or Delete (params: id; screens/spaces/peoplePage.ts, new builds)
  spaceItem: "bots.space.item",      // One shared thing (params: item)
  spacePay: "bots.space.pay",        // Ask for a payment (params: id)
  spaceTasks: "bots.space.tasks",    // Given to you; a space's tasks; a new task or plan (params: id, new: "task" | "plan")
  spaceBot: "bots.space.bot",        // One of a group's sub-bots: what each person shares from it, and what you do (params: id, bot)
  spaceMemory: "bots.space.memory",  // What a group's bots know: lines anyone there told them (params: id; screens/spaces/memoryPage.ts)
  share: "bots.share",               // Share to a space or person (params: kind, ref, title, text, url, bot)
  work: "bots.work",                 // Work in space: one person's things in a bot, or one of them (params: bot, space, owner, item?; screens/work.ts)
  chats: "bots.chats",               // Chats (params: id, the open one in the window; new: "group")
  thread: "bots.thread",             // One chat (params: id, before)
  // screens/safety.ts: reporting and blocking (App Review 1.2), no boards: drawn in Spaces' look
  person: "bots.person",             // Someone you share a space or a chat with: Message, Report, Block (params: id, the user id)
  report: "bots.report",             // Report a message, a shared thing or a person (params: kind, id, thread)
  blocked: "bots.blocked",           // Blocked people, each with Unblock (You › Blocked people)
  // screens/keybot.ts
  keybot: "bots.keybot",             // Keylessbord / DKeybot
  keyOn: "bots.keybot.on",           // KeyOn / DKeyOn
  keyLive: "bots.keybot.live",       // KeyLive
  keyReply: "bots.keybot.reply",     // KeyReply / DKeyReply
  keyRewrite: "bots.keybot.rewrite", // KeyRewrite / DKeyRewrite
  keyTone: "bots.keybot.tone",       // KeyTone / DKeyTone
  keyTrain: "bots.keybot.train",     // KeyTrain / DKeyTrain
  keyVoices: "bots.keybot.voices",   // KeyVoices / DKeyVoices
  keyWords: "bots.keybot.words",     // KeyWords / DKeyWords
  keyHistory: "bots.keybot.history", // KeyHistory / DKeyHistory
  keySettings: "bots.keybot.settings", // KeySettings / DKeySettings
  keyPill: "bots.keybot.pill",       // DeskPill
  // screens/keybotStats.ts and keybotYou.ts: the old Stats tab and You tab, in Keylessbord (docs/bots-keybot-parity.md).
  // No boards of their own: drawn in Keylessbord's look (KeySettings, KeyWords) from the old screens' contents.
  keyMonth: "bots.keybot.month",     // This month: typed against said, the words left, every day, spoken, all time
  keyDay: "bots.keybot.day",         // One day (params: day, its place in the last 30; none is today)
  keyApps: "bots.keybot.apps",       // Where the words went (params: app, one app's page)
  keySpeak: "bots.keybot.speak",     // How you speak: languages, how the words came, pace, voices, register
  keyDays: "bots.keybot.days",       // Days and sessions: the streak, the days, sessions, when, how long
  keyStyle: "bots.keybot.style",     // Voice: the voices it writes in, on the keyboard, made and edited
  keyHaptics: "bots.keybot.haptics", // Haptics: every key, or keys picked one by one
  keyName: "bots.keybot.name",       // What you call it: Tailzu, and a name of your own
  // screens/code.ts
  code: "bots.code",                 // CodeHome / DCodeHome, DeskCode
  codeJob: "bots.code.job",          // Job / DeskWork (params: id)
  codePlan: "bots.code.plan",        // CodePlan / DCodePlan
  codeReview: "bots.code.review",    // CodeReview / DCodeReview
  prCare: "bots.code.pr-care",       // PRCare / DPRCare
  projectRules: "bots.code.rules",   // ProjectRules / DProjectRules
  codeSchedules: "bots.code.schedules",      // what Xode does on a project by the clock (params: project)
  projectBook: "bots.code.book",     // the project book: what it is, how it stands, where it is heading (params: project)
  newProject: "bots.code.new",       // NewProject / DNewProject
  preview: "bots.code.preview",      // Preview / DPreview
  design: "bots.code.design",        // Design / DeskDesign
  team: "bots.code.team",            // TeamBoard / DTeamBoard
  codeSafety: "bots.code.safety",            // the safety check of a project (params: project, again)
  codeSafetyOne: "bots.code.safety.one",     // one thing it found (params: run, no)
  codeSafetyCover: "bots.code.safety.cover", // what it read and what it did not (params: run, page)
  codeStart: "bots.code.start",      // Enter1-4 / DEnter1-4 (params: step)
  // screens/bots/lingoPage.ts: Babbl, the language bot (docs/lingo.md)
  lingo: "bots.lingo",               // the territory: a card per language, Continue on each, Add a language
  lingoSet: "bots.lingo.set",        // a set: one exercise at a time (params: target)
  lingoAdd: "bots.lingo.add",        // the picker: search at the top, the suggested few, then all of them (params: q)
  lingoDone: "bots.lingo.done",      // a unit finished: the bot's own gesture for it, and what they can do now (params: unit)
  lingoSaid: "bots.lingo.said",    // the answer to "how do I say...", with a way back (params: say, means, note, back, target)
  lingoWhy: "bots.lingo.why",        // what the language is for, asked once as it is added (params: target, name)
  lingoLeave: "bots.lingo.leave",    // stop learning one: a box for why, and Just clean up (params: target, name)
} as const;

/** Where a bot opens: the built-ins have their own pages, a person's own bot the shared bot page. */
export function botRoute(slug: string): ActionSpec {
  const own: Record<string, string> = { code: SCREENS.code, keybot: SCREENS.keybot, plan: SCREENS.plan, travel: SCREENS.travel, lingo: SCREENS.lingo };
  return own[slug] ? { kind: "navigate", screenId: own[slug]! } : { kind: "navigate", screenId: SCREENS.bot, params: { slug } };
}

