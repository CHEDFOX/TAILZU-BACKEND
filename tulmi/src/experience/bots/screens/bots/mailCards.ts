/**
 * THE MAIL BOT'S SET-UP (docs/mail.md section 9): one box ON the mail bot's page, the postie on his stage across its top, its words
 * changing under him from one step to the next. Never a card over the page: the page stays where it is and the box grows and shrinks
 * with what it asks. Each step is kept as soon as it is answered, so leaving halfway loses nothing:
 *
 *   the start         a person with no business yet (`mailStart`): two short lines and Set it up, in the middle. A tap opens the box
 *                     in place (the page's state, no new screen) onto step 1, the postie carrying on above; Cancel closes it again.
 *                     Where people can have an address of their own (the overview's personalDomain), two choices in place of the
 *                     button: Personal, or Business
 *   personal          its one step (`personalStep`): their name and the part before the @, POST /v1/mail/personal. Made, it is set up:
 *                     no records, no website. Also from the page's menu (params add=me)
 *   1. the business   its name and its domain: POST /v1/mail/businesses. The domain and its mailbox (hello@) are made on our mail server, and
 *                     the page comes back with the business, for the rest. Also "Add a domain", in its settings (params add=1)
 *   2. the records    what to add at the domain's DNS (MX, SPF, DKIM, DMARC), each with Copy and its live check; "Check again" reads them
 *                     again. Mail arrives once the MX is in: it can take a while, so Next never waits on it. Next also reads the domain's
 *                     website, widely (POST .../brief/draft: up to sixteen of its pages and what it states about itself, then a model
 *                     call; up to a minute)
 *   3. personality    the company personality, read from the website: about, voice, facts and rules, shown as read. Keep keeps it (PUT
 *                     the brief); Change it keeps it too, then opens its own page to change (four long fields with a keyboard up want a
 *                     page), whose Keep comes back here for the last step (params step=mode). Kept: the business is set up (`ready`);
 *                     it can be changed later in its settings
 *   4. it answers     nothing to choose: "We'll take your mail from here", a small line that it is tuned in Settings, and one button. The
 *                     business answers everyone by itself from that tap (PUT .../answering; after a short wait, and money, legal matters,
 *                     complaints and anything unsure still wait). Who it answers is changed in its settings, under Rules
 *   then              "All set.", the bot's happy moment, and the page
 *
 * Steps 2 to 4 open only when asked: straight after the business is made, "Finish setting up" on the page, or "Set it up again" in the
 * settings (params setup=1). Each carries Later, which leaves them for another day: the page then offers "Finish setting up". A build
 * without the living card gets the same steps in a plain box.
 */
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { type BotsCtx, botCard, box, C, call, canMove, col, FACE, grow, icon, labelled, primaryButton, row, SCREENS, seq, statusMark, text, when, type IconName } from "../../kit.js";
import { said } from "../../said.js";
import { line, permitStep, setState, toast } from "../firstRun/parts.js";
import { copyAction } from "./keysDesk.js";
import { type BriefView, type DnsView, MAIL, MAIL_SLUG, type MailData, type MailBusinessView, shownBusiness } from "./mailParts.js";

/** The state the cards keep. */
export const MC = {
  name: "mc_name", domain: "mc_domain", made: "mc_made",
  dns: "mc_dns", mode: "mc_mode", brief: "mc_brief", busy: "mc_busy", draft: "mc_draft", closed: "mc_closed",
  /** The start's box is open on step 1 (the name and the domain). */
  open: "mc_open",
  /** A personal address: its step is open at the start, the name people see, and the part before the @. */
  me: "mc_me", meName: "mc_me_name", local: "mc_local",
} as const;
/** The postie's stage across the top of the box. */
const STAGE = 104;

/** The first step is due: a business asked for ("Set it up", "Add a domain"). */
export const needsBusiness = (ctx: BotsCtx, d: MailData): boolean => !d.down && !!d.overview && ctx.params.add === "1";
/** The business shown is the owner's and not set up yet: the page offers "Finish setting up" (the cards are not opened for it). */
export const unfinished = (ctx: BotsCtx, d: MailData): boolean => {
  const b = shownBusiness(ctx, d.overview);
  // Set-up is the owner's: a handler is given addresses to answer, never the business's records, personality or rules.
  return !!b && b.access !== "handler" && !b.ready;
};
/** The other steps are due: asked for (straight after the business is made, "Finish setting up", or "Set it up again" in its settings). */
export const needsSetup = (ctx: BotsCtx, d: MailData): boolean => {
  const b = shownBusiness(ctx, d.overview);
  return !!b && !b.personal && b.access !== "handler" && !needsBusiness(ctx, d) && ctx.params.setup === "1";
};
/** A personal address was asked for ("Add a personal address"), and they can have one. */
const needsPersonal = (ctx: BotsCtx, d: MailData): boolean => !d.down && !!d.overview?.personalDomain && ctx.params.add === "me";
export const mailCardsDue = (ctx: BotsCtx, d: MailData): boolean => needsBusiness(ctx, d) || needsPersonal(ctx, d) || needsSetup(ctx, d);

/** What the page starts with while the cards are due. Back from changing the personality (params step=mode), the records and the personality
 *  are already kept: the card opens at how it answers. */
export function mailCardsState(ctx: BotsCtx, d: MailData): Record<string, unknown> {
  const p: Partial<BriefView> = d.brief?.profile ?? {};
  const atMode = ctx.params.step === "mode";
  return {
    // "Add a domain" (params add=1) opens the box on its first step at once.
    [MC.name]: "", [MC.domain]: "", [MC.made]: false, [MC.open]: ctx.params.add === "1",
    [MC.me]: false, [MC.meName]: ctx.user?.name ?? "", [MC.local]: "",
    [MC.dns]: atMode, [MC.mode]: false, [MC.brief]: atMode, [MC.busy]: false, [MC.closed]: false,
    // The brief's fields, as "Fill from my website" answers them ({ draft, pages }), so its answer lands in the same places.
    [MC.draft]: { draft: { about: p.about ?? "", knowledge: p.knowledge ?? "", voice: p.voice ?? "", policies: p.policies ?? "" } },
  };
}

/** The mail bot's page again, as it is now (the business made, or the set-up done). */
const again = (business?: string, more: Record<string, string> = {}): ActionSpec =>
  ({ kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, ...(business ? { b: business } : {}), ...more }, replace: true });
/** Made: on to its records, personality and how it answers, for the business just made (the newest is the one shown). */
const onToSetup = (): ActionSpec => again(undefined, { setup: "1" });
/** Opens the cards again for a business (its settings' "Set it up again"), or for a new domain ("Add a domain"). */
export const openSetup = (business: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, b: business, setup: "1" } });
/** The set-up's last step (how it answers), after the personality was changed on its own page: that page is replaced, so nothing stale is behind. */
export const toModeStep = (business: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, b: business, setup: "1", step: "mode" }, replace: true });
export const addBusiness = (): ActionSpec => ({ kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, add: "1" } });
export const addPersonal = (): ActionSpec => ({ kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, add: "me" } });
/** Made: the page on their own address. Nothing of it is read from the page's state: a write fetches the page again, which starts that over. */
const toMine: ActionSpec = { kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, own: "1" }, replace: true };

/** Before an "@" that opens a text: a mark that takes no room, so the apps do not read the text as a label's key. */
export const AT = "\u200B@";

/** A one-line field in the cards' look (oracleCards.ts cardField's), or a taller one for the brief. `after`: fixed words at its end. */
export function mailField(path: string, placeholder: string, desk: boolean, o: { label: string; onSubmit?: ActionRef; multiline?: boolean; minHeight?: number; keyboard?: "email" | "text" | "number"; capitalize?: boolean; after?: string }): Node {
  const tall = o.multiline ? (o.minHeight ?? 110) : 0;
  const input: Node = {
    type: "TextField", id: path, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: tall || 44, color: C.ink, autoCorrect: !!o.multiline, returnKeyType: o.multiline ? "default" : "done",
      ...(o.multiline ? { multiline: true } : {}), ...(o.capitalize ? { autoCapitalize: "words" } : { autoCapitalize: o.multiline ? "sentences" : "none" }),
      ...(o.keyboard === "email" ? { keyboardType: "url" } : o.keyboard === "number" ? { keyboardType: "number-pad" } : {}),
    },
    ...(o.onSubmit ? { on: { onSubmit: o.onSubmit } } : {}),
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: tall || 44, paddingHorizontal: 0, paddingVertical: o.multiline ? 10 : 0,
      fontFamily: FACE.medium, fontSize: o.multiline ? 15 : 17, lineHeight: o.multiline ? 21 : undefined, color: C.ink, borderWidth: 0,
      backgroundColor: "transparent", outlineStyle: "none", ...(o.multiline ? { textAlignVertical: "top" } : {}),
    },
  };
  return row([
    input,
    // Only once there is something to clear: an x on an empty field does nothing, and on a card like this it reads as a way out.
    ...(o.after ? [text(o.after, { size: 15, weight: 500, color: C.grey70, lineHeight: 20, lines: 1, style: { flexShrink: 0, paddingRight: 10 } })]
      : o.multiline ? [] : [when({ truthy: path }, labelled(box([icon("close", { size: 18, color: C.meta })], { width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 },
      setState(path, "")), `Clear ${o.label}`))]),
  ], {
    ...(o.multiline ? { minHeight: tall + 2, alignItems: "flex-start" } : { height: desk ? 54 : 56 }),
    borderWidth: 1.5, borderColor: C.ink, borderRadius: desk ? 14 : 16, paddingLeft: 16, paddingRight: o.multiline ? 12 : desk ? 6 : 4,
  });
}

/** One DNS record to add: what kind, under what name, whether it is there yet, and its value with Copy. */
export function recordRow(ctx: BotsCtx, r: DnsView["records"][number]): Node {
  const ok = r.status === "ok";
  const value = r.type === "MX" && r.priority !== undefined ? `${r.value}  (priority ${r.priority})` : r.value;
  return col([
    row([
      ok ? icon("check", { size: 14, color: C.ink, label: "Found" }) : labelled(box([statusMark("waiting", { size: 9 })], { width: 14, alignItems: "center" }), "Not yet"),
      text(r.type === "TXT" ? `${r.kind} (TXT)` : r.type, { size: 13, weight: 600, lineHeight: 18, style: { flexShrink: 0 } }),
      text(`Name: ${r.host}`, { size: 12, color: C.grey70, lineHeight: 16, lines: 1, style: { flexShrink: 1 } }),
      { type: "Stack", style: { flexGrow: 1 } },
      text(ok ? "Found" : r.status === "differs" ? "Change it" : "Not yet", { size: 12, color: ok ? C.ink : C.meta, lineHeight: 16, style: { flexShrink: 0 } }),
    ], { gap: 8, alignItems: "center" }),
    row([
      // A DKIM key has no spaces: without minWidth 0 it would push Copy off the card.
      text(value, { size: 12, mono: true, color: C.ink, lineHeight: 17, lines: 2, style: { flexShrink: 1, flexGrow: 1, flexBasis: 0, minWidth: 0 } }),
      labelled(row([text("Copy", { size: 12, weight: 500, lineHeight: 16 })], { minHeight: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: C.outline, alignItems: "center", flexShrink: 0 },
        copyAction(ctx, r.value)), `Copy the ${r.kind} value`),
    ], { gap: 10, alignItems: "center" }),
    ...(r.note ? [text(r.note, { size: 12, color: C.meta, lineHeight: 16 })] : []),
  ], { gap: 4, paddingVertical: 10, borderTopWidth: 1, borderColor: C.line });
}

type Look = { color: string; avatar?: string; moment?: Record<string, unknown> };

/** Step 1, the business: made, then the page again with it (the rest of the set-up is built from it). */
function businessStep(ctx: BotsCtx, d: MailData, o: { when: Condition; cancel: ActionRef }): Node {
  const desk = ctx.client === "desktop";
  const living = canMove(ctx);
  const make: ActionSpec = {
    kind: "condition", if: { all: [{ truthy: MC.name }, { truthy: MC.domain }] },
    then: seq(setState(MC.busy, true), call("POST", `${MAIL}/businesses`, { name: `$state.${MC.name}`, domain: `$state.${MC.domain}` }, {
      // The living box cheers, then goes on to the rest (frame's onComplete); the plain one goes at once.
      ok: seq({ kind: "haptic", style: "success" } as ActionSpec, setState(MC.busy, false), setState(MC.made, true), ...(living ? [] : [onToSetup()])),
      fail: seq(setState(MC.busy, false), toast("Couldn't set that up. Check the domain (like leafandco.in) and try again.")),
    })),
    else: toast("Add the business's name and its domain."),
  } as ActionSpec;
  return permitStep({
    when: o.when,
    title: d.overview?.businesses.some((x) => !x.personal) ? "Another domain" : "Your business's email",
    lines: [line("Its name, and the domain its email is on.")],
    extra: [
      mailField(MC.name, "Business name, like Leaf & Co", desk, { label: "the name", capitalize: true }),
      mailField(MC.domain, "Domain, like leafandco.in", desk, { label: "the domain", keyboard: "email", onSubmit: make }),
      when({ truthy: MC.busy }, line("Making its mailbox…")),
    ],
    cta: { label: "Next", onPress: make },
    quiet: { label: "Cancel", onPress: o.cancel },
  });
}

/** A person's own address: their name, and the part before the @. Made, there is nothing more to set up. */
function personalStep(ctx: BotsCtx, domain: string, o: { when: Condition; cancel: ActionRef }): Node {
  const desk = ctx.client === "desktop";
  const make: ActionSpec = {
    kind: "condition", if: { all: [{ truthy: MC.meName }, { truthy: MC.local }] },
    then: seq(setState(MC.busy, true), call("POST", `${MAIL}/personal`, { name: `$state.${MC.meName}`, local: `$state.${MC.local}` }, {
      ok: seq({ kind: "haptic", style: "success" } as ActionSpec, setState(MC.busy, false), setState(MC.made, true), ...(canMove(ctx) ? [] : [toMine])),
      // Taken, or not a name one can have: the server says which.
      fail: seq(setState(MC.busy, false), said("Couldn't make it just now. Try again.")),
    })),
    else: toast("Add your name, and the address you'd like."),
  } as ActionSpec;
  return permitStep({
    when: o.when,
    title: "Your own address",
    lines: [line("Pick one you'll keep: it can't be renamed later.")],
    extra: [
      mailField(MC.meName, "Your name, as people see it", desk, { label: "your name", capitalize: true }),
      mailField(MC.local, "name", desk, { label: "your address", keyboard: "email", after: `${AT}${domain}`, onSubmit: make }),
      text("The AI reads what arrives, to sort it and draft replies. Nothing is sent until you send it.", { size: 12, color: C.meta, lineHeight: 16 }),
      when({ truthy: MC.busy }, line("Making your mailbox…")),
    ],
    cta: { label: "Get it", onPress: make },
    quiet: { label: "Cancel", onPress: o.cancel },
  });
}

/** One of a few ways on, as a row: what it is, in a line, and a chevron. */
export function choiceRow(glyph: IconName, title: string, sub: string, onPress: ActionRef): Node {
  return labelled(row([
    box([icon(glyph, { size: 20, color: C.ink })], { width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    col([text(title, { size: 15, weight: 600, lineHeight: 20 }), text(sub, { size: 13, color: C.meta, lineHeight: 18 })], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 }, onPress), title);
}

/**
 * THE START, for a person with no business yet: the postie at his work on the stage, two short lines and Set it up in the middle.
 * A tap opens the same box onto the name and the domain, in place (the page's state: no new screen, no card over the page), and
 * the postie carries on above; Cancel closes it again. Made: his happy moment, then the page with the business, for the rest.
 */
export function mailStart(ctx: BotsCtx, d: MailData, look: Look): Node[] {
  const domain = d.overview?.personalDomain;
  const shut: Condition = { all: [{ falsy: MC.open }, ...(domain ? [{ falsy: MC.me }] : []), { falsy: MC.made }] };
  const start = domain ? when(shut, col([
    col([
      text("Your email, answered", { size: 18, weight: 600, tracking: -0.2, lineHeight: 23, align: "center" }),
      text("Sorted as it comes, replies ready to send.", { size: 14, color: C.grey70, lineHeight: 20, align: "center" }),
    ], { gap: 6, paddingHorizontal: 22 }),
    col([
      choiceRow("person", "Personal", `An address of your own, you@${domain}`, setState(MC.me, true)),
      box([], { height: 1, alignSelf: "stretch", marginHorizontal: 14, backgroundColor: C.divider }),
      choiceRow("bag", "Business", "On a domain you have, like leafandco.in", setState(MC.open, true)),
    ], { gap: 0, paddingHorizontal: 8 }),
  ], { gap: 10, paddingTop: 12, paddingBottom: 12 })) : when(shut, col([
    text("Your business's email, answered", { size: 18, weight: 600, tracking: -0.2, lineHeight: 23, align: "center" }),
    text("Replies written in its voice, ready to send.", { size: 14, color: C.grey70, lineHeight: 20, align: "center" }),
    row([primaryButton("Set it up", setState(MC.open, true), { size: "md" })], { justifyContent: "center", marginTop: 8 }),
  ], { gap: 6, paddingHorizontal: 22, paddingTop: 12, paddingBottom: 24 }));
  const form = businessStep(ctx, d, { when: { all: [{ truthy: MC.open }, { falsy: MC.made }] }, cancel: setState(MC.open, false) });
  const mine = domain ? [personalStep(ctx, domain, { when: { all: [{ truthy: MC.me }, { falsy: MC.made }] }, cancel: setState(MC.me, false) })] : [];
  // Whichever was made is the only one they have: the page opens on it, with the steps a business still has and a person's own has not.
  return frame(ctx, [start, form, ...mine], { look, done: { truthy: MC.made }, next: onToSetup() });
}

/**
 * The set-up's box, while it is due; nothing otherwise. `look`: the bot's colour, his look and the moment he plays.
 */
export function mailCards(ctx: BotsCtx, d: MailData, look: Look): Node[] {
  if (!mailCardsDue(ctx, d)) return [];
  if (needsPersonal(ctx, d)) {
    return frame(ctx, [personalStep(ctx, d.overview!.personalDomain!, { when: { falsy: MC.made }, cancel: again() })], { look, done: { truthy: MC.made }, next: toMine });
  }
  const living = canMove(ctx);
  const first = needsBusiness(ctx, d);
  const b: MailBusinessView | undefined = first ? undefined : shownBusiness(ctx, d.overview);

  // 1. Another domain ("Add a domain" in the settings): the same first step, at the top of the page it was asked on.
  if (first) return frame(ctx, [businessStep(ctx, d, { when: { falsy: MC.made }, cancel: again() })], { look, done: { truthy: MC.made }, next: onToSetup() });

  const id = b!.id;
  const allKept: Condition = { all: [{ truthy: MC.dns }, { truthy: MC.mode }, { truthy: MC.brief }] };
  // The living card ends with its happy moment, then the page again; the plain one goes back to the page as the last step is kept.
  const kept = (flag: string): ActionRef => seq(
    { kind: "haptic", style: "success" } as ActionSpec, setState(flag, true),
    ...(living ? [] : [{ kind: "condition", if: allKept, then: again(id) } as ActionSpec]),
  );

  // 2. The records. Next reads the domain's website as they go on (a model call), and the personality card fills in with it; set up again
  //    with a personality already kept, it is not read again unless they ask.
  const analyse = seq(setState(MC.busy, true), call("POST", `${MAIL}/businesses/${id}/brief/draft`, {}, {
    assignTo: MC.draft,
    ok: setState(MC.busy, false),
    fail: seq(setState(MC.busy, false), toast(`Couldn't read ${b!.domain}. Write the personality yourself, or later.`)),
  }));
  const records = (d.dns?.records ?? []).filter((r) => r.required);
  const dnsStep = permitStep({
    when: { falsy: MC.dns },
    title: `Point ${b!.domain} here`,
    lines: [line(`Add these where ${b!.domain} was bought (GoDaddy, Cloudflare…). Mail arrives once the MX is in: minutes to a few hours.`)],
    extra: records.length
      ? [col(records.map((r) => recordRow(ctx, r)), { gap: 0 })]
      : [line("The records couldn't be read just now. They are in the domain's settings, under Domain records.")],
    cta: { label: "Next", onPress: d.brief?.saved ? kept(MC.dns) : seq(kept(MC.dns), analyse) },
    quiet: { label: "Check again", onPress: { kind: "refresh" } as ActionSpec },
  });

  // 3. The company personality: read from the website, shown as read. Keep keeps it; Change it keeps it too (what was read is not lost),
  //    then opens its own page, which comes back here for the last step. Later, it is in the settings.
  const P = `${MC.draft}.draft`;
  const personality = { about: `$state.${P}.about`, voice: `$state.${P}.voice`, knowledge: `$state.${P}.knowledge`, policies: `$state.${P}.policies` };
  const brief = `${MAIL}/businesses/${id}/brief`;
  const reading = toast(`Still reading ${b!.domain}…`);
  const keep: ActionSpec = { kind: "condition", if: { truthy: MC.busy }, then: reading,
    else: call("PUT", brief, personality, { ok: kept(MC.brief), fail: toast("Couldn't save that. Try again.") }) } as ActionSpec;
  const change: ActionSpec = { kind: "condition", if: { truthy: MC.busy }, then: reading,
    else: call("PUT", brief, personality, { ok: { kind: "navigate", screenId: SCREENS.mailBrief, params: { b: id, from: "setup" }, replace: true }, fail: toast("Couldn't save that. Try again.") }) } as ActionSpec;
  const tag = (s: string) => text(s, { size: 11, weight: 600, tracking: 0.4, upper: true, color: C.meta, lineHeight: 15 });
  const block = (k: string, label: string): Node => when({ truthy: `${P}.${k}` }, col([
    tag(label), text("", { bind: `${P}.${k}`, size: 14, color: C.ink, lineHeight: 19, lines: 3 }),
  ], { gap: 3 }));
  const personalityStep = permitStep({
    when: { all: [{ truthy: MC.dns }, { falsy: MC.brief }] },
    title: "Company personality",
    lines: [line(`How ${b!.name} sounds and what it knows, read from ${b!.domain}. The AI writes every email with it. Change it now, or later in its settings.`)],
    extra: [
      // The whole site is read (its pages, and what it states about itself), so it takes up to a minute.
      when({ truthy: MC.busy }, col([
        row([icon("spark", { size: 16, color: C.ink }), text(`Reading ${b!.domain}…`, { size: 14, weight: 500, lineHeight: 18 })], { gap: 8, alignItems: "center" }),
        text("Its pages, prices and policies, and what the web says about it. Up to a minute.", { size: 12, color: C.meta, lineHeight: 16 }),
      ], { gap: 4, paddingVertical: 6 })),
      when({ falsy: MC.busy }, col([
        // How much was read ("Read 11 pages of leafandco.in and 5 results from the web"), as the worker says it.
        when({ truthy: `${MC.draft}.summary` }, text("", { bind: `${MC.draft}.summary`, size: 12, color: C.meta, lineHeight: 16 })),
        block("about", "About"), block("voice", "Voice"), block("knowledge", "Facts"), block("policies", "Rules"),
        when({ all: [{ falsy: `${P}.about` }, { falsy: `${P}.knowledge` }] }, text(`Nothing about ${b!.name} could be read from ${b!.domain} yet. Change it to write it, or do it later.`, { size: 13, color: C.grey70, lineHeight: 18 })),
      ], { gap: 12, padding: 14, borderRadius: 16, backgroundColor: C.surface })),
      ...(d.brief?.saved ? [labelled(row([icon("spark", { size: 16, color: C.ink }), text(`Read ${b!.domain} again`, { size: 14, weight: 500, lineHeight: 18 })],
        { gap: 8, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: C.outline, alignSelf: "flex-start", alignItems: "center" }, analyse), `Read ${b!.domain} again`)] : []),
    ],
    cta: { label: "Keep", onPress: keep },
    quiet: { label: "Change it", onPress: change },
  });

  // 4. It answers from here: no choice to make. The business answers everyone by itself from this tap (PUT .../answering), and who it
  //    answers is tuned in its settings (Rules).
  const answers: ActionRef = call("PUT", `${MAIL}/businesses/${id}/answering`, { auto: true, to: "everyone" }, { ok: kept(MC.mode), fail: toast("Couldn't save that. Try again.") });
  const modeStep = permitStep({
    when: { all: [{ truthy: MC.dns }, { truthy: MC.brief }, { falsy: MC.mode }] },
    title: "We'll take your mail from here.",
    lines: [
      line("Every email gets a thoughtful reply in your business's voice, so your time is free for better things."),
      text("Fine-tune who gets a reply any time, in Settings.", { size: 12, color: C.meta, lineHeight: 16 }),
    ],
    cta: { label: "Sounds good", onPress: answers },
  });

  return frame(ctx, [dnsStep, personalityStep, modeStep], { look, done: allKept, business: id, later: again(id) });
}

/**
 * The box on the page: the postie's stage across its top and the steps under him (the living card, inline: it fills its row and
 * grows with the step on show), or a plain box for a build without it. `later`: a way to leave the rest for another day, said in
 * the box's corner. Every step is kept as it is answered, so leaving halfway loses nothing and the box carries on from there.
 */
function frame(ctx: BotsCtx, steps: Node[], o: { look: Look; done: Condition; business?: string; next?: ActionSpec; later?: ActionSpec }): Node[] {
  const doneLine = when(o.done, row([text(o.business ? "All set." : "Made.", { size: 22, weight: 600, tracking: -0.3, lineHeight: 28 })], { justifyContent: "center", paddingTop: 18, paddingBottom: 26 }));
  const later = o.later ? [when({ not: o.done }, row([grow(), labelled(row([text("Later", { size: 14, weight: 500, color: C.meta, lineHeight: 19 })],
    { minHeight: 40, paddingHorizontal: 16, alignItems: "center" }, o.later), "Set this up later")], { marginBottom: -14, paddingTop: 2 }))] : [];
  // In the window the box is as wide as the page, and a form that wide is a phone's stretched: its steps keep to a column in the middle.
  if (ctx.client === "desktop") steps = steps.map((st) => ({ ...st, style: { ...(st.style ?? {}), width: "100%", maxWidth: 460, marginHorizontal: "auto" } }));
  if (canMove(ctx)) {
    return [botCard([...later, ...steps, doneLine], {
      kind: "custom", color: o.look.color, stageHeight: STAGE, label: "The mail bot",
      ...(o.look.avatar ? { avatar: o.look.avatar } : {}), ...(o.look.moment ?? {}),
      doneWhen: o.done, doneDelayMs: 1600, onComplete: seq(setState(MC.closed, true), o.next ?? again(o.business)), closeWhen: { truthy: MC.closed },
    })];
  }
  return [when({ all: [{ falsy: MC.closed }, { not: o.done }] }, col([...later, ...steps], {
    alignSelf: "stretch", borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingTop: 6,
  }))];
}
