/**
 * THE UPDATE MAIL: WHAT IT SAYS (docs/update-mail.md; how it looks is look.ts, when it goes is send.ts).
 *
 *   updateMail({ line, day, board, now, tz, open, off })  ->  { subject, text, html }
 *
 * The person's day as Activities has it (botsBots/activityBoard.ts), in three short parts, a part with nothing in it left out:
 *
 *   Needs you   what waits for their answer, or is due today
 *   Today       what it came to, a day's small things together as the tab folds them
 *   Coming up   what is planned next, with its date
 *
 * THE SUBJECT IS TWO NUMBERS, never a name: a subject is read on lock screens and over shoulders. The names are inside, where they have to be opened.
 *
 * DATES ARE WRITTEN OUT ("Tue 29 Dec, 11 am"). "Tomorrow" is right on a page drawn this minute and wrong in a mail opened the next morning.
 *
 * Pure.
 */
import { comingFirst, foldDays, type Board, type WorkRow } from "../../botsBots/activityBoard.js";
import type { PlanItem } from "../../botsBots/activityPlan.js";
import { clock, dayKey } from "../../botsBots/activityWhen.js";
import { lineText, phraseText } from "../../experience/say.js";
import { appOf, planGlyph, workGlyph } from "../../experience/bots/screens/bots/activitySigns.js";
import { appIconUrl } from "../../experience/appIcons.js";
import { html, type MailPart, type MailRowView, type MailSign } from "./look.js";

/** The most rows of each part; what is over them is said as a number, and is in the app. */
const MOST = { needs: 5, today: 6, coming: 4 } as const;

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface UpdateMailIn {
  /** The day in numbers, as the daily summary says it ("5 things done, 2 need you."). */
  line: string;
  /** Whose day it is ("2026-12-28"). */
  day: string;
  board: Board;
  now: number;
  tz: number;
  /** Where the button leads, and the link that turns the mail off. */
  open: string;
  off: string;
}

/** What in `needs` is worth a mail: a late to-do is theirs to do whenever they like, and a line every evening about it nags. */
export const mailNeeds = (b: Board): WorkRow[] => b.needs.filter((x) => x.kind !== "late");

const dateOf = (day: string): { weekday: string; date: string } => {
  const d = new Date(`${day}T00:00:00Z`);
  return { weekday: WEEKDAY[d.getUTCDay()]!, date: `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}` };
};

const nameOf = (x: { title: string; head?: Parameters<typeof phraseText>[0] }): string => (x.head ? phraseText(x.head) : x.title);

/** The sign it wears on the tab. A person's face and a picture itself are only there: here they are what kind of thing it is. */
function signOf(x: WorkRow): MailSign {
  const app = appOf(x), glyph = workGlyph(x);
  return appIconUrl(app) ? { app } : glyph ? { glyph, color: x.bot.color } : "done";
}
function planSign(p: PlanItem): MailSign {
  const glyph = planGlyph(p);
  return glyph ? { glyph, color: p.bot.color } : "ring";
}

/** "Tue 29 Dec, 11 am"; a thing with no day says when in its own words ("When it starts"). */
function whenOf(p: PlanItem): string {
  if (!p.day) return p.when ? phraseText(p.when) : "";
  const { weekday, date } = dateOf(p.day);
  const time = p.when && "f" in p.when ? p.when.f?.time : undefined;
  return `${weekday.slice(0, 3)} ${date}${time ? `, ${time}` : ""}`;
}

const part = <T>(title: string, rows: readonly T[], most: number, row: (x: T) => MailRowView, live = false): MailPart[] =>
  (rows.length ? [{ title, live, rows: rows.slice(0, most).map(row), more: Math.max(0, rows.length - most) }] : []);

export function updateMail(o: UpdateMailIn): { subject: string; text: string; html: string } {
  const { weekday, date } = dateOf(o.day);
  const today = o.board.earlier.filter((x) => !x.quiet && x.state !== "stopped" && dayKey(x.at, o.tz) === o.day);
  const coming = comingFirst(o.board.coming.filter((p) => p.state !== "late" && p.state !== "paused"), o.now, o.tz);
  const parts = [
    ...part("Needs you", mailNeeds(o.board), MOST.needs, (x) => ({ sign: signOf(x), title: nameOf(x), line: lineText(x.line), when: x.when ? phraseText(x.when) : "" }), true),
    ...part("Today", foldDays(today, o.tz), MOST.today, (x) => ({ sign: signOf(x), title: nameOf(x), line: lineText(x.line), when: clock(x.at, o.tz) })),
    ...part("Coming up", coming, MOST.coming, (p) => ({ sign: planSign(p), title: nameOf(p), line: lineText(p.line), when: whenOf(p) })),
  ];
  const view = { day: `${weekday}, ${date}`, line: o.line, parts, open: o.open, off: o.off };
  return { subject: `${weekday}: ${o.line.replace(/\.$/, "")}`, text: plain(view), html: html(view) };
}

/** The same mail for an app that shows no HTML. */
function plain(m: Parameters<typeof html>[0]): string {
  const row = (r: MailRowView): string => [`- ${r.title}${r.when ? ` (${r.when})` : ""}`, ...(r.line ? [`  ${r.line}`] : [])].join("\n");
  return [
    `${m.day}\n${m.line}`,
    ...m.parts.map((p) => [p.title.toUpperCase(), ...p.rows.map(row), ...(p.more ? [`  and ${p.more} more`] : [])].join("\n")),
    `Open Activities: ${m.open}`,
    `You get this because you turned on Email update in X0 Bot.\nTurn it off: ${m.off}\nQuestions? Write to support@x0bot.com`,
  ].join("\n\n");
}
