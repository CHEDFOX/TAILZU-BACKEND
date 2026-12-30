/**
 * ONE JOB OF A MADE BOT, ALL OF IT CHANGEABLE (bots.job, params: slug, job; "new" for one more).
 *
 *   what it does          in words
 *   what it looks at      its connections and theirs, each ticked or not, and one more typed in ("mysite.com", its pages found for them); none: it just does it
 *   when                  in words, as they would say it ("every 2 hours from 9 am to 6 pm on weekdays"), with ready ones to tap
 *   when it tells them    each time, only something new, or never by itself: it waits for the bot's next update
 *   how it does it        worked out by X0 (blueprint/think.ts), to read: nothing here is asked of them
 *
 * Saved in one go (PUT /v1/bots/:slug/jobs/:key, blueprint/edit.ts reads it). What it found last, Run now and Delete are under it. A routine
 * that is such a job opens here too (screens/routines.ts), so it is one thing with one page.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { back, box, type BotsCtx, C, call, chip, chips, col, emptyState, grow, listCard, meta, page, primaryButton, quietButton, RADIUS, row, secondaryButton, sectionLabel, seq, switchMark, text, title, when } from "../../kit.js";
import { READY_TIMES, WHEN_ASKED, whenSaid } from "../../../../bots/blueprint/edit.js";
import { sourceOf, sourceWords } from "../../../../bots/blueprint/types.js";
import type { MadeView } from "../../../../bots/service.js";
import { scheduleWords } from "../../../../routines/words.js";
import { field, inputBox, refresh, setState, toast } from "./parts.js";

const enc = encodeURIComponent;

const TELL = [
  { value: "new", label: "Something new", says: "You are told only when there is something new." },
  { value: "each", label: "Every time", says: "You are told each time it runs, even when nothing is new." },
  { value: "quiet", label: "In the next update", says: "It never pings you by itself. What it finds goes into the bot's next update, and is on its page." },
] as const;

export function jobPage(ctx: BotsCtx, bot: { slug: string; name: string }, v: MadeView | undefined, key: string): ScreenResponse {
  const desk = ctx.client === "desktop", b = v?.blueprint, fresh = key === "new";
  const j = b?.jobs.find((x) => x.key === key), seen = v?.jobs.find((x) => x.key === key);
  const frame = { back: true as const, title: "Job", gap: 18, maxWidth: 640, ...(desk ? { nav: bot.slug } : {}) };
  if (!b || (!fresh && (!j || !seen))) {
    return page(ctx, { ...frame, body: [emptyState({ pose: "think", title: v ? "That job is gone" : "Couldn't open it", body: v ? "It may have been deleted." : "Check your connection and try again." })] });
  }
  const at = `/v1/bots/${enc(bot.slug)}/jobs`, tz = ctx.tzOffsetMinutes;
  const names = new Map([...Object.entries(v!.names), ...v!.offers.map((o) => [o.source, o.name] as const)]);
  // Its own connections, then what they could give it: ticking one of those gives it to the bot too.
  const things = [...b.connections.map(sourceOf), ...v!.offers.map((o) => o.source)].slice(0, 14);
  const watched = new Set(j?.trigger.kind === "watch" ? j.trigger.sources : []);
  const state: Record<string, unknown> = {
    task: j?.task ?? "", when: j ? whenSaid(j) : "", look: "", tell: seen?.tell ?? "", del: false, ...Object.fromEntries(things.map((s, i) => [`src_${i}`, watched.has(s)])),
  };
  const body = { task: "$state.task", when: "$state.when", look: "$state.look", tell: "$state.tell", sources: things.map((s, i) => ({ s, on: `$state.src_${i}` })), tz };
  const said = toast("Couldn't save that. Say when like “every 2 hours from 9 am to 6 pm”.", true);
  const save: ActionRef = fresh ? call("POST", at, body, { ok: seq(toast("Saved"), back()), fail: said }) : call("PUT", `${at}/${enc(key)}`, body, { ok: seq(toast("Saved"), back()), fail: said });
  const part = (label: string, ...kids: Node[]): Node => col([sectionLabel(label), ...kids], { gap: 8 });
  const times = [...(watched.size || fresh ? READY_TIMES.watch : READY_TIMES.plain), ...(fresh ? READY_TIMES.plain.slice(0, 2) : [])].map(scheduleWords);

  return page(ctx, {
    ...frame, live: ["routines"], state,
    body: [
      col([title(fresh ? "New job" : j!.name), meta(fresh ? `${bot.name} does it on its own, at the times you say.` : [bot.name, seen!.on ? (seen!.next ? `next ${seen!.next.replace(/^To/, "to")}` : "") : seen!.paused || "paused"].filter(Boolean).join(" · "), { size: 13, lines: 3 })], { gap: 2 }),
      part("What it does", inputBox([field("job-task", "task", "Tell me when the price drops under ₹500", { multiline: true })], { radius: 16 })),
      part("What it looks at",
        ...(things.length ? [listCard(things.map((s, i) => row([
          text(names.get(s) ?? sourceWords(s), { size: 15, lines: 1, style: { flexGrow: 1, flexShrink: 1 } }), switchMark(`src_${i}`),
        ], { gap: 12, alignItems: "center", minHeight: 48, paddingVertical: 10, paddingHorizontal: 14 }, { kind: "toggleState", path: `src_${i}` })))] : []),
        inputBox([field("job-look", "look", "Another site, like mysite.com")]),
        meta("The site is enough: X0 finds the pages that matter. When nothing changed, nothing is spent and nobody is told.", { size: 12 })),
      part("When",
        inputBox([field("job-when", "when", fresh ? "Every 2 hours from 9 am to 6 pm" : whenSaid(j!))], { radius: 16 }),
        row([...new Set([...times, WHEN_ASKED])].map((t) => chip(t, { onPress: setState("when", t) })), { gap: 8, flexWrap: "wrap" }),
        meta("Say it as you would: “every 30 minutes on weekdays”, “every day at 9, 1 and 6”.", { size: 12 })),
      part("When it tells you", chips(TELL.map(({ label, value }) => ({ label, value })), "tell"), ...TELL.map((t) => when({ eq: ["tell", t.value] }, meta(t.says, { size: 12 }))),
        // Nothing picked on a new one: what fits the job (types.ts tellOf), said before it is saved.
        ...(fresh ? [when({ falsy: "tell" }, meta(`Pick none, and ${b.jobs.some((x) => x.on && x.trigger.kind === "schedule") ? "what it finds goes into the bot's next update" : "a look tells you only what is new"}. A job that looks at nothing tells you every time.`, { size: 12 }))] : [])),
      ...(seen?.how?.length ? [part("How it does it",
        box(seen.how.map((x, i) => row([box([meta(`${i + 1}`, { size: 13, color: C.idle, lineHeight: 20 })], { width: 16, flexShrink: 0 }), text(x, { size: 14, lineHeight: 20, color: C.grey70, style: { flexGrow: 1, flexShrink: 1, minWidth: 0 } })], { gap: 10, alignItems: "flex-start" })), { gap: 8, padding: 12, borderRadius: RADIUS.card, backgroundColor: C.surface }),
        meta("X0 worked this out for you. Change what it does above, and it is worked out again.", { size: 12 }))]
        : !fresh && v!.thinking ? [meta("X0 is working out the best way to do this. It runs as it is meanwhile.", { size: 12 })] : []),
      ...(seen?.last?.text ? [part("Last time", box([meta(seen.last.words, { size: 12 }), text(seen.last.text, { size: 14, lineHeight: 20, color: C.grey70 })], { gap: 4, padding: 12, borderRadius: RADIUS.card, backgroundColor: C.surface }))] : []),
      primaryButton("Save", save, { wide: true }),
      ...(fresh ? [] : [
        when({ falsy: "del" }, row([
          quietButton("Run now", call("POST", `${at}/${enc(key)}/run`, {}, { ok: seq(toast(`${bot.name} did it`), refresh), fail: toast("It didn't run. Try again in a minute.", true) })),
          quietButton(seen!.on ? "Pause" : "Turn on", call("PUT", `${at}/${enc(key)}`, { on: !seen!.on, tz }, { ok: seq(toast(seen!.on ? "Paused" : "Turned on"), refresh), fail: toast("Couldn't change it. Try again.", true) })),
          grow(), quietButton("Delete", setState("del", true)),
        ], { gap: 4, flexWrap: "wrap" })),
        when({ truthy: "del" }, row([
          meta("Delete this job?", { size: 13 }), grow(), quietButton("Keep", setState("del", false)),
          secondaryButton("Delete", call("DELETE", `${at}/${enc(key)}`, undefined, { ok: seq(toast("Job deleted"), back()), fail: toast("Couldn't delete it. Try again.", true) })),
        ], { gap: 6, alignItems: "center" })),
      ]),
    ],
  });
}
