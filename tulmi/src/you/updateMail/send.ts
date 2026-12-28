/**
 * THE UPDATE MAIL: WHEN IT GOES (docs/update-mail.md; what it says is mail.ts).
 *
 *   startUpdateMails({ store, read, tzOf })   every five minutes, the people whose hour has come; returns the way to stop
 *   sendUpdates(o, looked)                    one such look
 *
 * It goes to who turned Email update on, at the hour of their daily summary ("What pings you"), and only when something happened that day: a
 * quiet day sends nothing. It is put in the mail outbox (botsBots/mail.ts), which sends it from UPDATE_MAIL_FROM and tries again when it fails.
 *
 * ONCE A DAY: the outbox row's `ref` is the person and the day, and one that is there is not made again, whatever restarts in between. The row is
 * swept a week later with every finished mail, and goes with the account (`sent_by`: botsBots/inviteSweeper.ts).
 *
 * NEVER to an account that is waiting to be deleted, to an address nobody proved, or to a phone account's sign-in address.
 *
 * Nothing is queued while there is no mail service: a day's news sent a week late is no news. Addresses and words are never logged.
 */
import { doneToday } from "../../botsBots/activityBoard.js";
import type { ActivityData } from "../../botsBots/activityRead.js";
import { mailerFromEnv, MailOutbox } from "../../botsBots/mail.js";
import { realEmail } from "../../auth/signInAddress.js";
import { supabase } from "../../auth/supabase.js";
import { isLeaving } from "../deletion.js";
import { summaryDue, summaryLine } from "../push.js";
import type { YouStore } from "../store.js";
import { mailNeeds, updateMail } from "./mail.js";
import { offLink, UPDATE_MAIL } from "./off.js";

/** Activities, by the link the apps claim; a browser is sent on to get the app (routes/bots/updateMail.ts). */
export const OPEN_SCREEN = "bots.activities";
const OPEN_LINK = `${(process.env.DEVICE_LINK_ORIGIN || "https://app.x0bot.com").replace(/\/+$/, "")}/s/${OPEN_SCREEN}`;
const TICK_MS = 5 * 60_000;
const PEOPLE_MAX = 2000;

export interface UpdateMails {
  store: Pick<YouStore, "peopleWith">;
  /** Their Activities as of a moment (botsBots/activityRead.ts). */
  read: (userId: string, at: { now: number; tz: number }) => Promise<Pick<ActivityData, "work" | "board" | "missing" | "cleared">>;
  /** Their offset from UTC, from where it is kept: this runs when no screen of theirs has said it. */
  tzOf: (userId: string) => Promise<number>;
  addressOf?: (userId: string) => Promise<string | null>;
  outbox?: Pick<MailOutbox, "byRef" | "queue">;
  now?: () => number;
  log?: { warn(o: object, m: string): void };
}

/** The address they proved is theirs, from their account. */
async function provedAddress(userId: string): Promise<string | null> {
  const got = await supabase()?.auth.admin.getUserById(userId);
  if (got?.error) throw got.error;
  const u = got?.data.user;
  return u?.email_confirmed_at ? realEmail(u.email) ?? null : null;
}

/** `looked`: the day each person was last seen to, so their records are read once in the half hour and not at each look. */
export async function sendUpdates(o: UpdateMails, looked: Map<string, string>): Promise<number> {
  const now = (o.now ?? Date.now)();
  const outbox = o.outbox ?? new MailOutbox();
  let queued = 0;
  for (const { userId, settings } of await o.store.peopleWith("mail", PEOPLE_MAX)) {
    // One person's trouble is not the next one's: theirs is looked at again in five minutes.
    try {
      const tz = await o.tzOf(userId);
      const due = summaryDue(now, tz, settings.notify.summaryAt);
      if (!due || looked.get(userId) === due.day) continue;
      const ref = `${userId}:${due.day}`;
      const off = offLink(userId);
      const to = off && !(await outbox.byRef(UPDATE_MAIL, ref)) && !(await isLeaving(userId)) ? await (o.addressOf ?? provedAddress)(userId) : null;
      if (!off || !to) { looked.set(userId, due.day); continue; }
      const { work, board, missing, cleared } = await o.read(userId, { now: due.at, tz });
      const line = summaryLine({ done: doneToday(work, due.at, tz, cleared), needs: mailNeeds(board).length });
      if (line) {
        await outbox.queue({ to, kind: UPDATE_MAIL, ref, by: userId, ...updateMail({ line, day: due.day, board, now: due.at, tz, open: OPEN_LINK, off }) });
        queued += 1;
      }
      // Nothing to say, and something could not be read: the next look asks again.
      if (line || !missing.length) looked.set(userId, due.day);
    } catch (err) {
      o.log?.warn({ error: (err as Error)?.name }, "update mail: one could not be made");
    }
  }
  return queued;
}

/** Whether the server can send it at all: the row on "What pings you" is drawn only then. */
export const updateMailOn = (): boolean => mailerFromEnv().configured;

export function startUpdateMails(o: UpdateMails): () => void {
  if (!updateMailOn()) return () => undefined;
  const looked = new Map<string, string>();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    sendUpdates(o, looked).catch((err) => o.log?.warn({ error: (err as Error)?.name }, "update mail: a look failed")).finally(() => { busy = false; });
  }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
