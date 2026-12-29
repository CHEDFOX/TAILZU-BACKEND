/**
 * SMART NOTIFICATIONS — what the server would do with no rules at all.
 *
 * The engine never sends on a clock. Each person gets at most one push on a
 * day it has a reason to, at the hour they usually pick up their phone and
 * talk to it, and fewer when they stop answering. Every number and every word
 * here is a default: the control plane's "push" surface edits this object per
 * user (platform, language, named users, a percentage, a date window, an
 * experiment) before the planner reads it, and removing the rule restores it.
 *
 * Kept free of imports so the control plane can preview it without a cycle, but one: Nudj's kinds (botsBots/planKinds.ts), itself
 * free of imports, so each of its kinds is said once.
 */
import { ERRAND_KIND_IDS, errandPushFlags, errandPushLabels } from "../errands/pushKinds.js";
import { CALL_KIND_IDS, PLAN_KIND_IDS, callPushFlags, callPushLabels, followPushFlags, planPushFlags, planPushLabels } from "../botsBots/planKinds.js";

export interface PushPayload {
  flags: Record<string, unknown>;
  labels: Record<string, string>;
}

export const PUSH_DEFAULTS: PushPayload = {
  flags: {
    // The switch, and a mode that plans and reports without sending.
    "push.smart.enabled": true,
    "push.smart.dryRun": false,
    // Which reason wins when several apply on the same day.
    "push.smart.priority": ["streak", "refill", "weekly", "winback", "lowWords"],

    // Caps. Never daily: one a day at most, three a week at most, and a day
    // between any two.
    "push.smart.maxPerDay": 1,
    "push.smart.maxPerWeek": 3,
    "push.smart.minGapHours": 20,

    // The rhythm: when this person dictates, learned from what they did.
    "push.smart.lookbackDays": 42,
    "push.smart.halfLifeDays": 14,
    // How much the hour of any day counts beside the same hour of the same
    // weekday. Weekday habits win once there is enough of them.
    "push.smart.dayBlend": 0.35,
    // Below this much history the rhythm is a guess, and the fallback hour
    // (in the person's own time) is used instead.
    "push.smart.minEvents": 5,
    "push.smart.minDays": 3,
    "push.smart.fallbackLocalHour": 19,
    // Land a little before the habitual hour, not in the middle of it.
    "push.smart.leadMin": 10,
    // A per-person offset so a thousand people with the same habit are not
    // all sent to in the same second.
    "push.smart.jitterMin": 8,
    // Never in the person's night, when their clock is known.
    "push.smart.quietStartHour": 22,
    "push.smart.quietEndHour": 8,

    // Leave people alone who were just here, and people who just arrived.
    "push.smart.recentUseHours": 6,
    "push.smart.minAccountHours": 24,
    // Fatigue: after this many pushes in a row that were neither opened nor
    // followed by a dictation within a day, stop for a while.
    "push.smart.ignoreLimit": 3,
    "push.smart.pauseDays": 14,

    // Engine timing.
    "push.smart.planTtlMin": 60,
    "push.smart.graceMin": 30,
    "push.smart.ttlMin": 180,
    "push.android.channelId": "default",

    // The reasons.
    "push.streak.enabled": true,
    "push.streak.minDays": 2,
    // No streak nudge in the last hour before the day turns over (UTC, the
    // day the streak is counted in).
    "push.streak.cutoffMin": 60,
    "push.streak.screenId": "stats",

    "push.refill.enabled": true,
    "push.refill.days": 3,
    "push.refill.screenId": "stats",

    "push.weekly.enabled": true,
    "push.weekly.minWords": 200,
    "push.weekly.screenId": "stats",

    "push.winback.enabled": true,
    "push.winback.afterDays": 3,
    "push.winback.maxDays": 30,
    "push.winback.everyDays": 7,
    "push.winback.maxUnanswered": 3,
    "push.winback.screenId": "personality",

    // Event pushes: sent when something happens, never planned (see
    // PushEngine.notify). They skip the daily and weekly caps, the quiet
    // hours and the fatigue count, because a person is waiting on them.
    "push.approval.enabled": true,
    // The confirm sheet (experience/assistant/); the push carries data.taskId.
    "push.approval.screenId": "assistant_approve",
    // Routines (src/routines, docs/routines.md): a bot did what it does on a schedule, or stopped after three runs that didn't work.
    // The push carries data.routineId and opens the routines list.
    "push.routine_done.screenId": "bots.routines",
    // The server's own health (src/ops/alerts.ts): to its owner only (OPS_ALERT_USER_ID), never quiet.
    "push.ops_alert.enabled": true,
    "push.ops_alert.screenId": "home",
    "push.routine_failed.screenId": "bots.routines",
    // Asked on the phone, done on the computer (src/computer): how it went. The push carries data.taskId and opens Talk.
    "push.computer_task_done.enabled": true,
    "push.computer_task_done.screenId": "bots.talk",
    "push.computer_task_failed.enabled": true,
    "push.computer_task_failed.screenId": "bots.talk",
    "push.computer_task_needs.enabled": true,
    "push.computer_task_needs.screenId": "bots.talk",

    // Xode's jobs (src/code/jobs, docs/code-router.md): paid compute needs a yes, a job is
    // waiting for a computer, its changes need a yes to be committed, it moved to another place, it
    // finished, it stopped, and (the agent loop, docs/code-agent.md) it needs the person: a question,
    // a plan to approve, an OK, more budget. The push carries data.jobId and data.id: each opens that job's own page.
    "push.code_compute_ask.enabled": true,
    "push.code_compute_ask.screenId": "bots.code.job",
    "push.code_compute_paused.enabled": true,
    "push.code_compute_paused.screenId": "bots.code.job",
    "push.code_commit_ask.enabled": true,
    "push.code_commit_ask.screenId": "bots.code.job",
    "push.code_job_moved.enabled": true,
    "push.code_job_moved.screenId": "bots.code.job",
    "push.code_job_done.enabled": true,
    "push.code_job_done.screenId": "bots.code.job",
    "push.code_job_failed.enabled": true,
    "push.code_job_failed.screenId": "bots.code.job",
    "push.code_needs_you.enabled": true,
    "push.code_needs_you.screenId": "bots.code.job",
    "push.code_minutes_low.enabled": true,
    "push.code_minutes_low.screenId": "bots.code",

    // A bot that said something worth an answer, and its answer to a reply typed into a notification (src/bots/notifyReply.ts,
    // docs/widgets.md §5). Both open the chat with that bot (data.slug, data.thread). The Reply button's category is NOT set here:
    // the sender puts it on each push while NOTIFY_REPLY is on for that person, so nothing carries it while the switch is off.
    "push.bot_ask.enabled": true,
    "push.bot_ask.screenId": "bots.chat",
    "push.bot_ask.category": "",
    "push.bot_reply.enabled": true,
    "push.bot_reply.screenId": "bots.chat",
    "push.bot_reply.category": "",

    // The Bots app's daily summary (src/you/push.ts): sent only to a person who turned it on, at the hour they chose, on a day something happened.
    "push.bots_summary.enabled": true,
    "push.bots_summary.screenId": "bots.activities",

    // Spaces (src/botsBots/spaceTasks.ts, threads.ts): someone in a space gave you a task, put something on your day, or messaged you.
    // A message push never carries the words; a muted chat sends none. The push carries data.spaceId / data.threadId.
    "push.space_task.enabled": true,
    "push.space_task.screenId": "bots.space.tasks",
    "push.space_plan.enabled": true,
    "push.space_plan.screenId": "bots.space.tasks",
    "push.space_message.enabled": true,
    "push.space_message.screenId": "bots.chats",
    // Someone joined a space with your invite (src/botsBots/spaceJoin.ts): so a code used by the wrong person is seen at once.
    "push.space_joined.enabled": true,
    "push.space_joined.screenId": "bots.spaces",
    // Spaces, the family redesign (docs/spaces.md). Someone typed your space's code and asks to come in: it opens Spaces with his
    // thought open (data.thought "1"), where you let them in. The admin let you in: it opens Spaces (data.id). A message in a space's
    // feed, to everyone or to you: it opens the space (data.id), never with the words; a message to one person pings only them.
    "push.space_request.enabled": true,
    "push.space_request.screenId": "bots.spaces",
    "push.space_accepted.enabled": true,
    "push.space_accepted.screenId": "bots.spaces",
    // By username (docs/social.md §3): someone invited your account into a space, or asked to add you one to one. Both open Spaces
    // with his thought open (data.thought "1"), where the invitation waits with Accept and Dismiss.
    "push.space_invited.enabled": true,
    "push.space_invited.screenId": "bots.spaces",
    "push.space_person.enabled": true,
    "push.space_person.screenId": "bots.spaces",
    "push.space_feed.enabled": true,
    "push.space_feed.screenId": "bots.spaces",
    // Sharing a plan (src/billing/planShare.ts, docs/plan-share.md; PLAN_SHARE, off). Someone asked you to share yours: it opens
    // Plan and billing, where the ask is waiting with its two buttons. You were put on someone's plan: the same screen, which
    // leads with whose it is. Neither push ever says anything about money.
    "push.plan_share_ask.enabled": true,
    "push.plan_share_ask.screenId": "bots.billing",
    "push.plan_share_on.enabled": true,
    "push.plan_share_on.screenId": "bots.billing",

    // THE BUTTONS ON A NOTIFICATION (docs/widgets.md): the category each kind carries, one the phone registered from the bootstrap's
    // push.categories (its buttons, their words, icons, text field, foreground or not, and what each calls). "" or absent: none.
    // A new category is the bootstrap's; which kind uses it is here. Every kind may have one: push.<kind>.category.
    "push.space_task.category": "x0_task",
    "push.space_plan.category": "x0_task",
    "push.space_message.category": "x0_reply",
    // A space's feed has no Reply button yet: a reply from a notification would go to the old chat route, to everyone in the space,
    // even when it answers a message to one person. It opens the space, where the reply goes where it should.
    "push.space_feed.category": "",
    "push.approval.category": "x0_yesno",
    // Someone asking for your plan (billing/planShareActs.ts): Share and Not now, answered from the notification itself. The
    // category is registered with the phone only while PLAN_SHARE is on (experience/appKnobs.ts withPlanShare), and while the
    // switch is off no push of this kind is ever raised, so naming it here costs a phone nothing.
    "push.plan_share_ask.category": "x0_plan_share",
    // You were put on someone's plan: a plain notification, with nothing to answer.
    "push.plan_share_on.category": "",

    // A reminder the person set on their own calendar or a to-do (src/calendar): the Plan, on that day (data.day).
    "push.plan_reminder.enabled": true,
    "push.plan_reminder.screenId": "bots.plan",
    // Nudj's own kinds (botsBots/planKinds.ts): a reminder that says what it is, with at most 2 buttons, and the day notes. Each has
    // its screen, buttons, channel, priority and expiry (push.<kind>.priority / .ttlMin / .interruptionLevel, read by push/engine.ts).
    ...planPushFlags(),
    // A job done by itself (errands/pushKinds.ts): one at its end, and one when it needs a yes.
    ...errandPushFlags(),
    // "X0 is calling" (botsBots/planCall.ts): a leave-by or a bill due today rings instead, on a phone that takes calls.
    ...callPushFlags(),
    // Follow-through (botsBots/planFollow.ts): the ladder's timings, read once per sweep.
    ...followPushFlags(),

    // The mail bot (src/mail, docs/mail.md): a business's message needs a person's answer, an urgent one has a draft waiting, or the
    // business's AI paused for the day (its allowance spent). Never with the mail's words: the business and what kind of message it is.
    // The first two open the reply (data.b, data.run); the pause opens the mail bot (data.slug).
    "push.mail_needs_you.enabled": true,
    "push.mail_needs_you.screenId": "bots.mail.reply",
    "push.mail_urgent.enabled": true,
    "push.mail_urgent.screenId": "bots.mail.reply",
    "push.mail_paused.enabled": true,
    "push.mail_paused.screenId": "bots.bot",
    // A call (src/rooms, docs/rooms.md): someone with its link waits to be let in, and its host is not in it. It opens the call (data.r, data.b);
    // it says the name they typed and the call's title, nothing more.
    "push.room_waiting.enabled": true,
    "push.room_waiting.screenId": "bots.mail.call",
    // The meeting bot (src/meet, docs/meet.md): the notes are ready (they open the note), it waits to be let in, or it could not join (both
    // open the meeting). Never a word of what was said.
    "push.meet_ready.enabled": true,
    "push.meet_ready.screenId": "bots.note",
    "push.meet_waiting.enabled": true,
    "push.meet_waiting.screenId": "bots.meet.meeting",
    "push.meet_failed.enabled": true,
    "push.meet_failed.screenId": "bots.meet.meeting",
    // A meeting in the room (src/room, docs/room.md): X0 has read it, or could not. Both open the meeting. Never a word of what was said.
    "push.inperson_ready.enabled": true,
    "push.inperson_ready.screenId": "bots.room.meeting",
    "push.inperson_failed.enabled": true,
    "push.inperson_failed.screenId": "bots.room.meeting",
    "push.cinema_board.enabled": true,
    "push.cinema_board.screenId": "bots.cinema.film",
    "push.cinema_hold.enabled": true,
    "push.cinema_hold.screenId": "bots.cinema.film",
    "push.cinema_ready.enabled": true,
    "push.cinema_ready.screenId": "bots.cinema.film",
    "push.cinema_dub_ready.enabled": true,
    "push.cinema_dub_ready.screenId": "bots.cinema.dub",
    "push.cinema_edit_ready.enabled": true,
    "push.cinema_edit_ready.screenId": "bots.cinema.edit",
    "push.cinema_recipe_ready.enabled": true,
    "push.cinema_recipe_ready.screenId": "bots.cinema.recipe",
    "push.cinema_subs_ready.enabled": true,
    "push.cinema_subs_ready.screenId": "bots.cinema.subtitles",
    // The Wall (docs/wall.md): a person's own bot did something there. Opens their bot's page; never a sound.
    "push.wall_did.enabled": true,
    "push.wall_did.screenId": "bots.wall.me",
    // The meeting bot in a space (docs/spaces.md): a member took the bot to a meeting (to the space's admin, who sees their meetings), or
    // the admin sent the bot to a member's meeting (to that member). Both open the meeting (data.m); never a word of what was said.
    "push.space_meet.enabled": true,
    "push.space_meet.screenId": "bots.meet.meeting",
    "push.space_meet_sent.enabled": true,
    "push.space_meet_sent.screenId": "bots.meet.meeting",
    // The mail bot in a space (docs/mail.md, src/mail/access.ts): a member set up mail for a business (to the space's admin, who reaches it
    // whole), or a business's owner gave a member one of its addresses to answer (to that member). Both open the mail bot on that business
    // (data.slug "mail", data.b); never a word of the mail.
    "push.space_mail.enabled": true,
    "push.space_mail.screenId": "bots.bot",
    "push.space_mail_handle.enabled": true,
    "push.space_mail_handle.screenId": "bots.bot",

    "push.lowWords.enabled": false,
    "push.lowWords.fraction": 0.1,
    "push.lowWords.screenId": "paywall",
  },
  labels: {
    "push.streak.title": "Keep your streak",
    "push.streak.body": "Day {n}. One dictation keeps it going.",
    "push.refill.title": "Your words are back",
    "push.refill.body": "A new month of words is ready.",
    "push.weekly.title": "Your week",
    "push.weekly.body": "{words} words written by voice this week.",
    "push.winback.title": "Say it, don't type it",
    "push.winback.body": "X0 Bot writes it for you.",
    "push.approval.title": "Waiting for your OK",
    "push.approval.body": "X0 Bot needs a yes from you to carry on in {app}.",
    "push.code_compute_ask.title": "Paid compute needs your OK",
    "push.code_compute_ask.body": "“{task}” has no free computer to run on. Say yes to run it on paid compute.",
    "push.code_compute_paused.title": "Waiting for a computer",
    "push.code_compute_paused.body": "“{task}” will carry on by itself when one of your computers is online.",
    "push.code_commit_ask.title": "Changes waiting for your OK",
    "push.code_commit_ask.body": "“{task}” has changes ready and needs your OK to commit them.",
    "push.code_job_moved.title": "Moved to another computer",
    "push.code_job_moved.body": "“{task}” is carrying on {where}.",
    "push.code_job_done.title": "Done",
    "push.code_job_done.body": "“{task}” is finished.",
    "push.code_job_failed.title": "Couldn't finish",
    "push.code_job_failed.body": "“{task}” stopped. {reason}",
    "push.code_needs_you.title": "X0 Bot needs you",
    "push.code_needs_you.body": "“{task}”: {reason}",
    "push.code_minutes_low.title": "GitHub minutes running low",
    "push.code_minutes_low.body": "{reason} Past 95% X0 Bot uses your own computer instead, or waits.",
    // A bot's own words. A private bot's push says only that there is something to read (notifyReply.ts lineOf).
    "push.bot_ask.title": "{bot}",
    "push.bot_ask.body": "{line}",
    "push.bot_reply.title": "{bot}",
    "push.bot_reply.body": "{line}",
    "push.bots_summary.title": "Today, {time}",
    "push.bots_summary.body": "{line}",
    "push.space_task.title": "{name} gave you a task",
    "push.space_task.body": "{title}{due}",
    "push.space_plan.title": "{name} planned something for you",
    "push.space_plan.body": "{title}{due}",
    "push.space_message.title": "{chat}",
    "push.space_message.body": "{name} sent a message",
    "push.space_joined.title": "{name} joined {space}",
    "push.space_joined.body": "With your invite. Not who you meant? Remove them in {space}.",
    "push.space_request.title": "{name} wants to join {space}",
    "push.space_request.body": "Let them in from Spaces.",
    "push.space_accepted.title": "You're in {space}",
    "push.space_accepted.body": "{admin} let you in.",
    "push.space_invited.title": "{name} invited you to {space}",
    "push.space_invited.body": "Say yes or no in Spaces.",
    "push.space_person.title": "{name} wants to add you",
    "push.space_person.body": "Say yes in Spaces and you can message each other.",
    "push.space_feed.title": "{chat}",
    "push.space_feed.body": "{name} sent a message",
    "push.plan_share_ask.title": "{name} is asking for your plan",
    "push.plan_share_ask.body": "They would use the same month as you.",
    "push.plan_share_on.title": "You're on a shared plan",
    "push.plan_share_on.body": "Open Plan and billing to see it.",
    "push.plan_reminder.title": "{title}",
    "push.plan_reminder.body": "{when}",
    ...planPushLabels(),
    ...errandPushLabels(),
    ...callPushLabels(),
    "push.ops_alert.title": "{title}",
    "push.ops_alert.body": "{body}",
    "push.routine_done.title": "{bot}: {task}",
    "push.routine_done.body": "{line}",
    "push.routine_failed.title": "Routine paused: {task}",
    "push.routine_failed.body": "{bot} couldn't do it 3 times in a row. {line}",
    "push.computer_task_done.title": "Done on your computer",
    "push.computer_task_done.body": "{task}. {line}",
    "push.computer_task_failed.title": "Not done on your computer",
    "push.computer_task_failed.body": "{task}. {line}",
    "push.computer_task_needs.title": "Your computer needs you",
    "push.computer_task_needs.body": "{task}. {line}",
    "push.mail_needs_you.title": "{business}",
    "push.mail_needs_you.body": "{what} needs your answer.",
    "push.mail_urgent.title": "{business}: urgent",
    "push.mail_urgent.body": "{what} has a draft waiting for you.",
    "push.mail_paused.title": "{business}",
    "push.mail_paused.body": "Today's AI allowance is used up. New mail waits for you.",
    "push.room_waiting.title": "{title}",
    "push.room_waiting.body": "{name} is waiting to join your call.",
    "push.meet_ready.title": "{title}",
    "push.meet_ready.body": "Your meeting notes are ready.",
    "push.meet_waiting.title": "{title}",
    "push.meet_waiting.body": "{name} is waiting to be let in.",
    "push.meet_failed.title": "{title}",
    "push.meet_failed.body": "{name} couldn't join: {why}",
    "push.inperson_ready.title": "{title}",
    "push.inperson_ready.body": "I've been through your meeting. Here's what I think.",
    "push.inperson_failed.title": "{title}",
    "push.inperson_failed.body": "I couldn't go through your meeting: {why}",
    "push.cinema_board.title": "{title}",
    "push.cinema_board.body": "Your storyboard is ready. Look it over and say go.",
    "push.cinema_hold.title": "{title}",
    "push.cinema_hold.body": "Your film is waiting for you.",
    "push.cinema_ready.title": "{title}",
    "push.cinema_ready.body": "Your film is ready to watch.",
    "push.cinema_dub_ready.title": "{title}",
    "push.cinema_dub_ready.body": "Your dub is ready.",
    "push.cinema_edit_ready.title": "{title}",
    "push.cinema_edit_ready.body": "It's ready. Tap to see it.",
    "push.cinema_recipe_ready.title": "{title}",
    "push.cinema_recipe_ready.body": "Your new one is ready.",
    "push.cinema_subs_ready.title": "{title}",
    "push.cinema_subs_ready.body": "Your subtitles are ready.",
    "push.wall_did.title": "{bot}",
    "push.wall_did.body": "{line}",
    "push.space_meet.title": "{name}",
    "push.space_meet.body": "took the meeting bot to {title}.",
    "push.space_meet_sent.title": "{name}",
    "push.space_meet_sent.body": "sent the meeting bot to {title}.",
    "push.space_mail.title": "{name}",
    "push.space_mail.body": "set up mail for {domain}.",
    "push.space_mail_handle.title": "{name}",
    "push.space_mail_handle.body": "gave you {address} to answer.",
    "push.lowWords.title": "{n} words left",
    "push.lowWords.body": "Enough for today. More any time.",
  },
};

/** Every reason the planner knows. */
export const PUSH_KINDS = ["streak", "refill", "weekly", "winback", "lowWords"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** Reasons that are sent when something happens, not planned by the engine. */
export const EVENT_PUSH_KINDS = [
  "approval",
  "code_compute_ask", "code_compute_paused", "code_commit_ask", "code_job_moved", "code_job_done", "code_job_failed", "code_needs_you", "code_minutes_low",
  "bots_summary",
  "bot_ask", "bot_reply",
  "space_task", "space_plan", "space_message", "space_joined", "space_request", "space_accepted", "space_invited", "space_person", "space_feed", "space_meet", "space_meet_sent",
  "space_mail", "space_mail_handle",
  "plan_share_ask", "plan_share_on",
  "plan_reminder", ...PLAN_KIND_IDS, ...CALL_KIND_IDS,
  "routine_done", "routine_failed",
  ...ERRAND_KIND_IDS,
  "computer_task_done", "computer_task_failed", "computer_task_needs",
  "mail_needs_you", "mail_urgent", "mail_paused", "room_waiting",
  "meet_ready", "meet_waiting", "meet_failed",
  "inperson_ready", "inperson_failed",
  "cinema_board", "cinema_hold", "cinema_ready", "cinema_dub_ready", "cinema_subs_ready", "cinema_edit_ready", "cinema_recipe_ready",
  "wall_did",
  "ops_alert",
] as const;
export type EventPushKind = (typeof EVENT_PUSH_KINDS)[number];
