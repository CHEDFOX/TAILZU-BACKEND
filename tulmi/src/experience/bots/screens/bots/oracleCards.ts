/**
 * THE ORACLE'S CARDS (docs/oracle.md section 2): what Chamen needs, asked as the microphone and keyboard card asks (firstRun/arrivalCard.ts):
 * one card over Chamen's page (a BotCard overlay, the page blurred behind it) with the day's character on its stage, and one step after the
 * other, each kept as soon as it is answered, so leaving halfway loses nothing:
 *
 *   back        the card is a modal over the page, so the page's own back is behind it and the phone's edge swipe never reaches it:
 *                it carries its own way out (`onLeave`, the card draws a Back and takes a swipe to the right and the phone's back).
 *                It leaves Chamen; it does not put the cards off, and what was answered is kept for next time
 *   1. when      the date of birth, and the time if they know it: PUT /v1/oracle/sky { date, time }. There is no putting the cards off: the
 *                Chamen reads nothing without a chart (oracle/run.ts refuses too). Opened by Change, with a sky kept, Cancel leaves it as it was
 *   2. where     the town or city, with suggestions as they type (GET /v1/oracle/places: Google's with GOOGLE_PLACES_API_KEY, else the
 *                server's own); a tap keeps one (PUT { placeId, place, session }), Keep finds what they typed (PUT { place })
 *   3. you       their name and gender, only when the app does not have them (the About you card's own read, GET /v1/bots/first-run/about,
 *                and its write, PUT /v1/profile { full_name, gender }, so every bot has them). Signed in with Apple the name is never
 *                required (App Review 4). The engine reads a woman's chart as a woman's only with it
 *   then         "Ask away", the character's happy moment, and the page again, with the sky's line
 *
 * The app shows no list from state, so the suggestions are five rows, each shown while its answer has one. Change, on the sky's line, opens
 * the cards again, filled in (bots.chat with `edit`). A build without the living card gets the same steps in a plain card at the top.
 */
import { randomUUID } from "node:crypto";
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, back, botCard, box, C, call, canMove, col, FACE, icon, labelled, row, seq, text, when } from "../../kit.js";
import { SCREENS } from "../../ids.js";
import { cardSays } from "../../cardSays.js";
import { genderChips } from "../firstRun/aboutCard.js";
import { type About, cardBack, GENDERS, line, nameField, permitStep, setState } from "../firstRun/parts.js";
import { wheelBody, wheels, wheelsPicked, wheelState } from "./oraclePeople.js";

const SKY = "/v1/oracle/sky";
const PLACES = "/v1/oracle/places";
/** The state the cards keep. */
export const OC = {
  date: "oc_date", time: "oc_time", when: "oc_when", q: "oc_q", found: "oc_found", place: "oc_place",
  name: "oc_name", gender: "oc_gender", you: "oc_you", closed: "oc_closed", session: "oc_s",
} as const;
const HITS = 5;
const WIDTH = { phone: 330, desktop: 360 };

/** What the cards read: Chamen's store (GET /v1/oracle/sky) and the profile (GET /v1/bots/first-run/about). */
export interface OracleCardsData {
  /** `sky` is the whole one (null while anything the engine needs is owed); `place` is the place card's own answer, kept
   *  whether or not the rest is, so the cards ask only for what is missing. */
  sky?: { sky: unknown; place?: string | null; when?: { date: string; time: string } | null; parts?: Parameters<typeof wheelState>[1] } | undefined;
  about?: About | undefined;
}

/** Their name and gender are still owed: no gender, or no name of their own (a guess from the email is not theirs; Apple's need not be given). */
export function needsYou(about: About | undefined): boolean {
  if (!about) return false;
  const gender = GENDERS.some((g) => g.value === about.gender);
  const named = about.via === "apple" || ((about.source === "saved" || about.source === "provider") && !!about.name?.trim());
  return !gender || !named;
}

/** Whether the cards are due: the sky is not whole, the person is owed, or Change asked for them. */
export function cardsDue(ctx: BotsCtx, d: OracleCardsData): boolean {
  return ctx.params.edit === "1" || !d.sky?.sky || needsYou(d.about);
}

/** What the page starts with while the cards are due: every step already kept is passed (Change starts at the first again, filled in). */
export function cardsState(ctx: BotsCtx, d: OracleCardsData): Record<string, unknown> {
  const edit = ctx.params.edit === "1";
  const when = d.sky?.when ?? null;
  const gender = GENDERS.some((g) => g.value === d.about?.gender) ? d.about!.gender! : "";
  return {
    // The when is answered only once the TIME is there: a date on its own leaves the engine an hour nobody gave (oracle/birth.ts
    // isComplete). The place is answered as soon as it was kept, whether or not the time was — nobody is asked for it twice.
    [OC.date]: when?.date ?? "", [OC.time]: when?.time ?? "", [OC.when]: !!when?.time && !edit,
    [OC.q]: "", [OC.found]: { q: "", places: [] }, [OC.place]: !!d.sky?.place && !edit,
    [OC.name]: d.about?.name ?? "", [OC.gender]: gender, [OC.you]: !needsYou(d.about) && (edit || !!d.sky?.sky),
    [OC.closed]: false, [OC.session]: randomUUID(),
    // The wheels, on what was kept (Change), else nothing picked.
    ...wheelState("oc", d.sky?.parts ?? null),
  };
}

/** Back to Chamen's page as it is now (without `edit`, so the cards do not open again). */
const again = (): ActionSpec => ({ kind: "navigate", screenId: SCREENS.chat, params: { slug: "oracle" }, replace: true });
/** Opens the cards again, filled in: the sky line's Change, and the stage's "Add your birth details". */
export const openCards = (): ActionSpec => ({ kind: "navigate", screenId: SCREENS.chat, params: { slug: "oracle", edit: "1" }, replace: true });

/** A field in the cards' look (firstRun/parts.ts nameField's), which can also search as they type. */
function cardField(path: string, placeholder: string, desk: boolean, o: { label: string; onChange?: ActionRef; onSubmit?: ActionRef; autoCapitalize?: string }): Node {
  const input: Node = {
    type: "TextField", id: path, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: 44, color: C.ink, autoCorrect: false, returnKeyType: "done", ...(o.autoCapitalize ? { autoCapitalize: o.autoCapitalize } : {}),
    },
    ...(o.onChange || o.onSubmit ? { on: { ...(o.onChange ? { onChange: o.onChange } : {}), ...(o.onSubmit ? { onSubmit: o.onSubmit } : {}) } } : {}),
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.medium, fontSize: 17,
      color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
    },
  };
  return row([
    input,
    // Only once there is something to clear: an x on an empty field does nothing, and on a card like this it reads as a way out.
    when({ truthy: path }, labelled(box([icon("close", { size: 18, color: C.meta })], { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 },
      seq(setState(path, ""), ...(o.onChange ? [o.onChange] : []))), `Clear ${o.label}`)),
  ], { height: desk ? 54 : 56, borderWidth: 1.5, borderColor: C.ink, borderRadius: desk ? 14 : 16, paddingLeft: 16, paddingRight: desk ? 6 : 4 });
}

/**
 * The cards, while they are due; nothing otherwise. `look`: the character on the stage (the page's day character) and Chamen's colour.
 */
export function oracleCards(ctx: BotsCtx, d: OracleCardsData, look: { color: string; avatar?: string; moment?: Record<string, unknown> }): Node[] {
  if (!cardsDue(ctx, d)) return [];
  const desk = ctx.client === "desktop";
  const living = canMove(ctx) && !ctx.inChat;
  // Over the page, so what went wrong is a line in the card (cardSays.ts).
  const says = cardSays("oc_said");
  const you = needsYou(d.about);
  const allKept: Condition = { all: [{ truthy: OC.when }, { truthy: OC.place }, { truthy: OC.you }] };
  // The living card ends with its happy moment, then the page again; the plain one goes back to the page as the last step is kept.
  const kept = (flag: string): ActionRef => seq(
    { kind: "haptic", style: "success" } as ActionSpec, setState(flag, true),
    ...(living ? [] : [{ kind: "condition", if: allKept, then: again() } as ActionSpec]),
  );

  // 1. When.
  // Picked on the wheels, nothing typed. The time is what fixes the sky to a place and a moment, so it is asked for rather than guessed at.
  const saveWhen: ActionSpec = {
    kind: "condition", if: wheelsPicked("oc"),
    then: call("PUT", SKY, wheelBody("oc"), { ok: kept(OC.when), fail: says.say("That date doesn't exist. Check the day and the month.") }),
    else: says.say("Pick the day, the month, the year and the time you were born. Someone at home will know the time, or it is on your birth certificate."),
  } as ActionSpec;
  const editing = ctx.params.edit === "1" && !!d.sky?.sky;
  const whenStep = permitStep({
    when: { falsy: OC.when },
    title: "When were you born?",
    lines: [line("The date and the time you were born. The time is what fixes the sky to that moment, so Chamen asks for both.")],
    extra: [...wheels(ctx, "oc"), says.line],
    cta: { label: "Next", onPress: says.fresh(saveWhen) },
    ...(editing ? { quiet: { label: "Cancel", onPress: again() } } : {}),
  });

  // 2. Where: the search as they type, and five rows for what it found.
  const search = call("GET", `${PLACES}?q=$state.${OC.q}&s=$state.${OC.session}`, undefined, { assignTo: OC.found });
  const pick = (i: number): ActionSpec => call("PUT", SKY, {
    placeId: `$state.${OC.found}.places.${i}.id`, place: `$state.${OC.found}.places.${i}.label`, session: `$state.${OC.session}`,
  }, { ok: kept(OC.place), fail: says.say("I couldn't find that place on the map. Try the nearest city.") });
  const hit = (i: number): Node => when({ truthy: `${OC.found}.places.${i}` }, labelled(row([
    icon("pin", { size: 18, color: C.meta }),
    col([
      text("", { size: 15, weight: 500, lineHeight: 20, lines: 1, bind: `${OC.found}.places.${i}.label` }),
      text("", { size: 12, color: C.meta, lineHeight: 16, lines: 1, bind: `${OC.found}.places.${i}.sub` }),
    ], { gap: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 12, minHeight: 48, alignItems: "center", paddingHorizontal: 4 }, says.fresh(pick(i))), "Pick this place"));
  const keepTyped: ActionSpec = {
    kind: "condition", if: { truthy: OC.q },
    then: call("PUT", SKY, { place: `$state.${OC.q}` }, { ok: kept(OC.place), fail: says.say("I couldn't find that place on the map. Try the nearest city.") }),
    else: says.say("Type the town or city you were born in."),
  } as ActionSpec;
  const whereStep = permitStep({
    when: { all: [{ truthy: OC.when }, { falsy: OC.place }] },
    title: "Where were you born?",
    lines: [line("The town or city. Pick it from the list as you type.")],
    extra: [
      cardField(OC.q, "Town or city", desk, { label: "the place", onChange: says.fresh(search), onSubmit: says.fresh(keepTyped), autoCapitalize: "words" }),
      says.line,
      col(Array.from({ length: HITS }, (_, i) => hit(i)), { gap: 0 }),
    ],
    cta: { label: "Keep", onPress: says.fresh(keepTyped) },
    quiet: { label: "Back", onPress: says.fresh(setState(OC.when, false)) },
  });

  // 3. You: when the app does not have their name and gender, and on their very first chart, with the profile's gender already picked:
  // switched here, it is Chamen's alone (PUT /v1/oracle/people/me), and the profile is left as it is.
  const first = !d.sky?.sky && ctx.params.edit !== "1";
  const apple = d.about?.via === "apple";
  const nameShown = !apple || !!d.about?.name?.trim();
  const both = call("PUT", "/v1/profile", { full_name: `$state.${OC.name}`, gender: `$state.${OC.gender}` }, { ok: kept(OC.you), fail: says.say("Couldn't save that. Try again.") });
  const genderOnly = call("PUT", "/v1/profile", { gender: `$state.${OC.gender}` }, { ok: kept(OC.you), fail: says.say("Couldn't save that. Try again.") });
  const chamenOnly = call("PUT", "/v1/oracle/people/me", { gender: `$state.${OC.gender}` }, { ok: kept(OC.you), fail: says.say("Couldn't save that. Try again.") });
  const saveProfile: ActionSpec = apple
    ? { kind: "condition", if: { truthy: OC.gender }, then: nameShown ? { kind: "condition", if: { truthy: OC.name }, then: both, else: genderOnly } as ActionSpec : genderOnly, else: says.say("Pick one to save.") } as ActionSpec
    : { kind: "condition", if: { all: [{ truthy: OC.name }, { truthy: OC.gender }] }, then: both, else: says.say("Add your name and pick one.") } as ActionSpec;
  const saveYou: ActionSpec = you ? saveProfile : { kind: "condition", if: { truthy: OC.gender }, then: chamenOnly, else: says.say("Pick one to save.") } as ActionSpec;
  const youStep = you || first ? [permitStep({
    when: { all: [{ truthy: OC.when }, { truthy: OC.place }, { falsy: OC.you }] },
    title: "And you?",
    lines: [line(you
      ? "Your name and gender. Some of the oldest ways of reading a life use your name, and some read a woman's chart differently from a man's."
      : "Some read a woman's chart differently from a man's. Chamen uses this for your chart only; your profile stays as it is.")],
    extra: [
      ...(nameShown && you ? [nameField(OC.name, "Your name", { kind: "haptic", style: "selection" } as ActionSpec, desk, { capitalize: true, label: "your name", height: 44, onChange: says.clear })] : []),
      genderChips(desk, OC.gender),
      says.line,
    ],
    cta: { label: "Save", onPress: says.fresh(saveYou) },
  })] : [];

  const done = when(allKept, row([text("Ask away.", { size: 22, weight: 600, tracking: -0.3, lineHeight: 28 })], { justifyContent: "center", paddingTop: 18, paddingBottom: 26 }));
  const steps = [whenStep, whereStep, ...youStep];

  if (living) {
    // The Back is drawn here, as a part of the card, so every build that is already out has one; the apps add the swipe and
    // the phone's own back on top of it (`onLeave`).
    return [botCard([cardBack(back()), ...steps, done], {
      kind: "custom", color: look.color, stageHeight: 96, overlay: true, width: WIDTH[desk ? "desktop" : "phone"], label: "Chamen",
      ...(look.avatar ? { avatar: look.avatar } : {}), ...(look.moment ?? {}),
      doneWhen: allKept, doneDelayMs: 1800, onComplete: seq(setState(OC.closed, true), again()), closeWhen: { truthy: OC.closed },
      // A way off the screen. The card is a modal over the page, so without this there is no back and no swipe on either phone.
      // It does not put the cards off — there is nothing to read without a sky — it leaves Chamen, and they are here again
      // next time, filled in as far as they got.
      onLeave: back(),
    })];
  }
  return [when({ all: [{ falsy: OC.closed }, { not: allKept }] }, col(steps, {
    width: WIDTH[desk ? "desktop" : "phone"], maxWidth: "100%", alignSelf: "center",
    borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingTop: 6,
  }))];
}
