# The person's clock

Every day, hour and date a person sees, or means when they say "tomorrow at 8", is on their own clock, wherever they are. It is not something a feature does: the clock is already theirs when the feature's code runs. `src/clock/` is the only place that keeps clocks, and the only one with a default.

## What a feature does

Nothing, mostly. When its code needs an offset (minutes east of UTC):

| For | Use |
| --- | --- |
| the person this work is for | `myTz()` |
| an offset that came with something (a request's `tz`, a kept row's) | `tzOr(v)`: that one when it can be true, else theirs |
| the day it is for them | `myDay()`; with an offset in hand, `dayOf(ms, tz)` of `calendar/words.ts` |
| somebody else (the other people of a space, a job that goes through many people) | `await theirTz(userId)`; `knownTz(userId)` when "nobody has said" matters |
| work outside a request (a routine, a job, a note at night) | `asPerson(userId, work)` of `privacy/aiGate.ts`: it is on their clock inside |
| to hear that a clock changed (summer time, a trip) | `onClock(fn)`: routines and Xode's standing jobs move with it and keep their hour |
| a prompt | a role that speaks to a person is told the time by itself (below) |

## How it knows

1. **Their app says it.** The apps send their offset with what they ask. `clockHook` (`http/hooks.ts`) reads it before any route runs. `tzOffsetMinutes` is a device's own word and is kept as theirs; `tz` is what a screen had when it was drawn, and counts for that request alone.
2. **Signing in says whose it is.** `resolveUser` (`auth/supabase.ts`) hands the person to the clock, so a request that sent no offset gets the kept one.
3. **It is kept** in `plan_prefs.tz_min` (`botsBots/planEase.ts` `attach`), so a restart, a second server or a job at night has it. Older accounts have it on their portrait, which is read when the row has none. A row with a clock and nothing else starts no notes.
4. **Nobody has said it yet**: `HOME_TZ`, India's, and prompts say that it is assumed.

Two devices on two clocks do not pull a person's routines to and fro: the clock before is not gone back to within ten minutes.

## Prompts

Every role with `core.lang` speaks to somebody, so `compose()` (`principles/roles.ts`) gives it the principle `core.clock` and ends the person's message with `Now: Monday 2 November 2026, 14:05 (UTC+05:30).` A prompt that says the time itself is left as it is. A role that works with days and speaks to nobody lists `core.clock`. A prompt that is no role uses `withNow(text)` (`clock/now.ts`). A role marked `public` (a bot on the Wall) is never told: the time would say where its owner is.

## The check

`npm run check:clock` (in `tulmi/`, and in CI on every push) fails on code outside `src/clock/` that brings a clock of its own: a default offset, its own limits, a map of people's offsets, the server's local time, or Greenwich's day taken for today. It says which line and what to use.

A line that means it says why, on itself or above it: `// clock: <why>`. Those are the daily caps, which turn over at one moment for everybody so that nothing an app says about its clock moves them, and keys nobody reads. The free words' month and streak (`usage/allowance.ts`) are on UTC days for the same reason.

## What it can't do yet

The apps send an offset, not the name of a zone. So the clocks changing is learned when an app is next opened, and a repeating event made in winter is not known in advance to fall an hour off in summer. It would take an app that sends its zone.
