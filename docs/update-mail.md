# The update mail

A person's day by email, once a day, from **activity@x0bot.com**. It is **off until they turn it on**: You, then What pings you, then
**Email update**. The row is there only when the server can send mail and the account has an email address.

## What is in it

The same records as the Activities tab, by the same rules, in three short parts. A part with nothing in it is left out.

| Part | What | At most |
| --- | --- | --- |
| Needs you | what waits for their answer, or is due today | 5 |
| Today | what the day came to, with small things folded together as the tab folds them | 6 |
| Coming up | what is planned next, with its date | 4 |

What is over the most is said as a number, and is in the app. Then one button, **Open Activities**, and one line on how to turn it off.

* **The subject is only numbers** ("Monday: 5 things done, 2 need you"). A subject is read on lock screens, so names stay inside.
* **Dates are written out** ("Tue 29 Dec, 11 am"). "Tomorrow" would be wrong in a mail opened the next morning.
* **Never in it:** a late to-do (a line about it every evening nags), a business's mail from the mail bot, and Xode's schedules. The last two are
  read as the signed-in person, and nobody is signed in when the mail is made.
* **It looks like the Activities tab.** White paper and ink, Geist, a heading over a card, and in each row the thing's own sign on its disc, its name,
  how it stands, and when at the right. Which sign a row wears is decided in one place for both (`activitySigns.ts`). There is a plain text version beside it.
* **The signs are small pictures** (`tulmi/icons/signs/`, made by `scripts/make-mail-signs.ts`), since no mail app draws an SVG. With pictures held back, the
  coloured discs still stand. A person's face and a picture itself are only on the tab: in the mail they wear the sign of their kind.
* **Dark mode.** The mail asks to stay white, and Apple Mail and Outlook have a way to be told so. Gmail's phone apps can still turn it dark.

## When it goes

At the hour of their Daily summary (the time on What pings you), in their own time zone, within five minutes. The two switches are
separate: a person can have the mail, the notification, both or neither.

* **Once a day.** The outbox row is named by the person and the day, so a restart never sends a second one.
* **A quiet day sends nothing.**
* Never to an account waiting to be deleted, to an address nobody proved, or to a phone account's sign-in address.

## Turning it off

Three ways, and each turns off the mail and nothing else:

1. The switch on What pings you.
2. **Turn it off** at the bottom of the mail. It opens a page with one button. Opening the page alone changes nothing, because mail scanners open
   every link they are given.
3. The mail app's own Unsubscribe, beside the sender's name (`List-Unsubscribe` with one click, RFC 8058).

The link needs no sign-in and has no end date. It is signed for one person and can do only this.

## Where it is

| What | File (`tulmi/src/`) |
| --- | --- |
| What it says | `you/updateMail/mail.ts` |
| How it looks | `you/updateMail/look.ts` |
| Which sign a row wears, there and on the tab | `experience/bots/screens/bots/activitySigns.ts` |
| When it goes | `you/updateMail/send.ts` |
| Its sender, and the link that turns it off | `you/updateMail/off.ts` |
| The outbox that sends it and tries again | `botsBots/mail.ts` (kind `update_mail`, deleted 7 days after it was queued) |
| The page behind Turn it off, and the button's fallback in a browser | `routes/bots/updateMail.ts` |
| The setting (`notify.mail`) | `you/settings.ts` |
| The switch | `experience/bots/screens/you/notifyDesk.ts`, `experience/bots/screens/you.ts` |

## Settings

* `MAIL_API_KEY`: the mail service every other mail already goes through. Without it nothing is queued and the row is not drawn.
* `UPDATE_MAIL_FROM`: `X0 Bot <activity@x0bot.com>` unless set. It is on the same domain as `noreply@x0bot.com`, so it needs no new DNS record.

There is no migration.

**Apple's Hide My Email.** Apple passes a mail on to a hidden address only from senders it has been told about. In Apple Developer, under Sign in with Apple
for Email Communication, add the domain `x0bot.com` or the address `activity@x0bot.com`.

**Replies.** Nothing reads mail sent to activity@x0bot.com. The mail points to support@x0bot.com.
