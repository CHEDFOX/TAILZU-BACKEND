/**
 * THE MAIL BOT'S PAGE (src/mail, docs/mail.md section 9): bots.bot with slug "mail". Its chat is the usual bots.chat; this is its mail.
 *
 *   the head       back, the bot's name, the domain's main address, Write, and its settings; a chip per domain, and Add a domain.
 *   the pill       Meetings and Notes, in one ink pill at the foot of the page, as Activities has its own (this is the one page: they
 *                  open from it). Meetings (two mugs, steaming) opens two choices just above the pill: a meeting of our own, or sending
 *                  the bot to one; both show from the first day and work once mail is set up. Notes (a page and a pencil) opens the notes.
 *                  Every business the person reaches has a chip: their own by its domain, a member's (they are its space's admin) as "Ravi · domain",
 *                  addresses an owner gave them to answer as "Ravi · hello@domain +1". Under the head, a line says whose it is: the admin can see
 *                  and change everything; a handler is told which addresses are theirs. A handler's page has no settings, no set-up cards, and
 *                  a Mailbox of only their addresses' folders (no All mail, no Sent and other folders); Write still writes from their addresses
 *   the start      a person with no business yet: one box under the head, the postie at his work across its top, two short lines and
 *                  Set it up; a tap opens the same box onto the name and the domain, in place (mailCards.ts mailStart). Under it, the
 *                  mailbox as it will be, drawn as its bare shapes: the search, the folders, a day of mail (mailSkeleton)
 *   the set-up     the rest of it in the same box, on the page, only when asked (mailCards.ts): its domain's records, its company
 *                  personality (read from its website, theirs to change), how it answers. Never a card over the page. A business not set
 *                  up yet, with the box not open, gets a "Finish setting up" card instead
 *   the search     one thin round field: what is typed is found in all mail (bots.mail.inbox with q)
 *   the switcher   one row under the head: the domain in an ink pill (a tap opens the domains and Add a domain), then All mail, each
 *                  address by its name, Sent and more (switcher, below)
 *   waiting        one line when replies wait for a person, opening the first
 *   the mail       the newest mail, as a mail app lists it: under its day, and today by the part of the day (This morning, This afternoon,
 *                  This evening), then Yesterday, the weekday, the date; each row who, when, the subject, the start of it, and what the AI
 *                  did with it. More mail opens the mailbox at its next page
 *   calls          Start a call and the latest calls (mailCalls.ts), under the mail, when calls are switched on and the business is theirs
 *   the ask bar    the bots' own (parts.ts chatBar): Sribbu's chat reads the same mail (mail/digest.ts)
 *
 * Before anything arrives, one line says that mail comes once the domain points here, with the records a tap away.
 */
import type { ActionSpec, BotTileSpec, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, page, row, col, text, box, icon, labelled, back, grow, card, chip, meta, notice, quietButton, primaryButton, C, botAvatar,
  open, SCREENS, canMoments, botMoment, canBuddy, botBuddy, statusMark, canScrollX, scrollRow, when, mark, movingMark, canGlyphMotion,
} from "../../kit.js";
import { toast } from "./parts.js";
import { addBusiness, mailCards, mailCardsDue, mailCardsState, mailStart, openSetup, unfinished } from "./mailCards.js";
import { callsSection, startCall } from "./mailCalls.js";
import { sribbuOpen, sribbuParts } from "./sribbu.js";
import { mailDays, mailSearch, openCompose, openInbox } from "./mailInbox.js";
import {
  accessLine, accessOf, businessChip, type FolderView, MAIL_SLUG, type MailBusinessView, type MailData, openReply, shownBusiness,
} from "./mailParts.js";
import { type BotPageData, chatBar, isDesk, lookOf } from "./parts.js";

export type MailPageData = BotPageData & { mail?: MailData };

/** The mail bot's look (shared/bots/looks.json): the postie, in a navy cap, his postal-red satchel at his back with a letter peeking out. */
export const POSTIE = "postie";

/** The mail bot's tile on Home: the postie catching the letters as they drop in and filing each in his bag (m.sort, on a loop), for a build
 *  that plays looks; else a plain tile. */
export function mailTileLook(ctx: BotsCtx): Pick<BotTileSpec, "avatar" | "moment" | "momentMode"> {
  if (!canMoments(ctx)) return {};
  const m = botMoment(ctx, "m.sort", "loop");
  return { avatar: POSTIE, ...(m.moment ? { moment: m.moment, ...(m.momentMode ? { momentMode: m.momentMode } : {}) } : {}) };
}

/** The switcher's menu is open (the domains, and Add a domain). */
const DOMAIN_MENU = "mdMenu";

/**
 * THE SWITCHER: one row under the head to move about the mail with.
 *
 *   the domain   first, an ink pill with the domain and a chevron. A tap opens its menu under the row: every domain, the one shown
 *                ticked, a tap to switch; and, for the owner, Add a domain (the globe with its plus). With one domain the pill and its
 *                menu are there all the same: that is where another is added.
 *   the rest     outlined pills after it: All mail, each address by its name before the @ (once there is more than one), Sent and more;
 *                each with what is unread. A handler sees only the addresses given to them.
 *
 * One line that swipes sideways where the build can; else it wraps.
 */
function switcher(ctx: BotsCtx, b: MailBusinessView, list: MailBusinessView[], folders: FolderView[] | undefined): Node[] {
  const handler = accessOf(b) === "handler";
  const all = folders?.find((f) => f.key === "inbox");
  const own = (folders ?? []).filter((f) => f.kind === "address");
  const withCount = (label: string, f?: FolderView) => (f?.unread ? `${label} · ${f.unread}` : label);
  const set = (value: boolean) => ({ kind: "setState", path: DOMAIN_MENU, value }) as const;
  const domain = labelled(row([
    // Their own by its domain; a member's or a given one as its chip says it ("Ravi · leafandco.in").
    text(businessChip(b), { size: 13, weight: 600, color: C.paper, lineHeight: 17, lines: 1, style: { flexShrink: 1 } }),
    when({ falsy: DOMAIN_MENU }, icon("chevronDown", { size: 14, color: C.paper })),
    when({ truthy: DOMAIN_MENU }, icon("chevronUp", { size: 14, color: C.paper })),
  ], { gap: 6, alignItems: "center", paddingVertical: 8, paddingLeft: 14, paddingRight: 10, borderRadius: 18, backgroundColor: C.ink, borderWidth: 1, borderColor: C.ink, alignSelf: "flex-start", maxWidth: 240 },
  { kind: "condition", if: { truthy: DOMAIN_MENU }, then: set(false), else: set(true) }), `${businessChip(b)}: switch domain`);
  const doors: Node[] = [
    domain,
    ...(handler ? [] : [chip(withCount("All mail", all), { onPress: openInbox(b.id, "inbox") })]),
    ...(own.length > 1 || handler ? own.map((f) => chip(withCount(f.email ? `${f.email.split("@")[0]}@` : f.name ?? "", f), { onPress: openInbox(b.id, f.key) })) : []),
    ...(handler ? [] : [chip("Sent and more", { onPress: openInbox(b.id, "sent") })]),
  ];
  const line = canScrollX(ctx) ? scrollRow(doors, { gap: 8, marginHorizontal: -20, paddingHorizontal: 20, alignItems: "center" }) : row(doors, { gap: 8, flexWrap: "wrap", alignItems: "center" });

  const tick = (on: boolean): Node => box(on ? [icon("check", { size: 14, color: C.paper })] : [], {
    width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0,
    ...(on ? { backgroundColor: C.ink } : { borderWidth: 1.5, borderColor: C.outline }),
  });
  const rowOf = (x: MailBusinessView): Node => {
    const main = x.addresses.find((a) => a.isPrimary) ?? x.addresses[0];
    return labelled(row([
      col([text(businessChip(x), { size: 15, weight: 500, lineHeight: 20, lines: 1 }), ...(main ? [meta(main.email, { size: 12, lineHeight: 16 })] : [])], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      tick(x.id === b.id),
    ], { gap: 12, paddingVertical: 12, paddingHorizontal: 16, minHeight: 48, alignItems: "center" },
    x.id === b.id ? set(false) : { kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG, b: x.id }, replace: true }), `Show ${x.domain}`);
  };
  const adds = list.some((x) => accessOf(x) === "own") || !list.length;
  const addRow: Node = labelled(row([
    box([(canGlyphMotion(ctx) ? movingMark : mark)("addDomain", { size: 26, color: C.paper, ground: C.ink })], { width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    text("Add a domain", { size: 15, weight: 500, lineHeight: 20, style: { flexGrow: 1 } }),
    icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, paddingVertical: 10, paddingHorizontal: 16, minHeight: 48, alignItems: "center" }, { kind: "sequence", actions: [set(false), addBusiness()] }), "Add a domain");
  const rows = [...list.map(rowOf), ...(adds ? [addRow] : [])];
  const menu = when({ truthy: DOMAIN_MENU }, card(
    rows.flatMap((r, i) => [...(i ? [box([], { height: 1, alignSelf: "stretch", backgroundColor: C.divider })] : []), r]),
    { gap: 0, padding: 0 }));
  return [line, menu];
}

/**
 * THE MAILBOX AS IT WILL BE, in bare shapes, under the start's box: the search, the folders' chips, a day's label and four messages
 * (who, when, the subject, the start of it, what was done with it), each fainter than the one above, as a list going on out of
 * sight. The same sizes and gaps as the real ones (mailInbox.ts mailSearch, messageRow; folderChips above), so nothing moves when
 * the real mailbox takes its place. Nothing here is a control; it is read aloud as one line.
 */
export function mailSkeleton(): Node {
  const bar = (width: number | string, height = 10, extra: Record<string, unknown> = {}): Node =>
    box([], { width, height, borderRadius: height / 2, backgroundColor: C.surface, ...extra });
  const search = row([icon("search", { size: 16, color: C.dashed }), bar(84, 9)], {
    gap: 8, height: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: C.line, alignItems: "center",
  });
  const chipShape = (width: number): Node => box([bar(width - 30, 8)], {
    width, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", flexShrink: 0,
  });
  const message = (name: number, subject: string, start: string, opacity: number): Node => row([
    box([], { width: 36, height: 36, borderRadius: 18, backgroundColor: C.surface, flexShrink: 0 }),
    col([
      row([bar(name, 11), grow(), bar(34, 8)], { alignItems: "center" }),
      bar(subject, 10), bar(start, 8), bar(72, 16, { marginTop: 2 }),
    ], { gap: 8, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
  ], { gap: 12, paddingVertical: 12, alignItems: "flex-start", opacity });
  const line = (): Node => box([], { height: 1, alignSelf: "stretch", backgroundColor: C.divider });
  return labelled(col([
    search,
    row([chipShape(84), chipShape(104), chipShape(66), chipShape(78)], { gap: 8, overflow: "hidden" }),
    col([
      bar(96, 8, { marginTop: 6, marginBottom: 2 }),
      message(118, "74%", "92%", 1), line(), message(86, "58%", "84%", 0.78), line(), message(132, "66%", "90%", 0.52), line(), message(102, "48%", "70%", 0.28),
    ], { gap: 0 }),
  ], { gap: 14 }), "Your mailbox will be here");
}

/** Where Meetings' two choices are open: page state. */
const MEET_MENU = "mtMenu";

/** One of Meetings' two choices: what it is, in a line, and a chevron. */
function meetChoice(glyph: Parameters<typeof icon>[0], title: string, line: string, onPress: Parameters<typeof box>[2]): Node {
  return labelled(row([
    box([icon(glyph, { size: 20, color: C.ink })], { width: 40, height: 40, borderRadius: 20, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    col([text(title, { size: 15, weight: 600, lineHeight: 20 }), meta(line, { size: 13, lineHeight: 18 })], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    icon("chevron", { size: 16, color: C.meta }),
  ], { gap: 12, alignItems: "center", paddingVertical: 12, paddingHorizontal: 14 }, onPress), title);
}

export function mailPage(ctx: BotsCtx, d: MailPageData, o: { tabs?: Node[] } = {}) {
  const bot = d.bot!;
  const look = lookOf(bot.slug, bot.colour);
  const m: MailData = d.mail ?? {};
  const list = m.overview?.businesses ?? [];
  const b = shownBusiness(ctx, m.overview);
  const desk = isDesk(ctx);

  const primary = b?.addresses.find((a) => a.isPrimary) ?? b?.addresses[0];
  const line = b && primary ? primary.email : "Your business's email, sorted and answered";
  const name = col([
    text(bot.name, { size: desk ? 17 : 19, weight: 600, lineHeight: desk ? 22 : 24 }),
      meta(line, { size: 12, lines: 1 }),
  ], { gap: 1, flexShrink: 1 });
  // Write an email (an envelope and a pencil, on ink) and the settings (a cog, on a light round): two keys of one size, in the
  // marks' own style, so neither reads as "add".
  const key = (glyph: Node, onPress: Parameters<typeof box>[2], label: string, light: boolean): Node => labelled(box([glyph], {
    width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", flexShrink: 0,
    backgroundColor: light ? C.paper : C.ink, ...(light ? { borderWidth: 1, borderColor: C.line } : {}),
  }, onPress), label);
  const write = b ? [key(mark("compose", { size: 20, color: C.paper, ground: C.ink }), openCompose(b.id), "Write an email", false)] : [];
  const settings = b && accessOf(b) !== "handler" ? [key(mark("settings", { size: 20, color: C.ink, ground: C.paper }), open(SCREENS.mailSettings, { b: b.id }), "Settings", true)] : [];
  // The postie in the head, as Chamen's page has its character: he stamps a letter and sends it off as the page opens.
  // (Not while the set-up's box is on the page: he is on its stage, and two of him is one too many.)
  const postie = b && canBuddy(ctx) && !mailCardsDue(ctx, m) ? [botBuddy({
    kind: "custom", color: look.color, life: "page.mail", width: desk ? 150 : 64, height: desk ? 60 : 48, size: desk ? 38 : 30, state: "idle",
    avatar: POSTIE, lookTo: "down", ...botMoment(ctx, "m.stamp", "once"),
  })] : [];
  // MEETINGS AND NOTES, in one ink pill at the foot of the page, as Activities has its own (the mail bot and Keylessbord): this
  // page is the one page, and they open from it. Meetings opens two choices just above the pill; Notes opens the notes.
  const parts = sribbuParts(ctx);
  // A meeting of our own goes out under the business's name (src/rooms): offered where calls are on for the business, and
  // before there is a business too. Sending the bot to a call is the meeting bot's (where it is set up). BOTH ARE SHOWN FROM
  // THE FIRST DAY AND WORK ONCE MAIL IS SET UP: before there is a business, either choice says so and does nothing else.
  const ownCalls = !m.down && (!b || !!m.calls);
  const toCalls = parts.includes("meetings");
  // DIRECT NOTES, in a window with the note-taker: this computer listens to the call and writes it up, and nobody joins (the
  // window's own "notes.toggle", as Start notes on the Notes page). It needs no mail, so it works from the first day.
  const direct = desk && ctx.desk.notes && parts.includes("notes");
  const set = (value: boolean) => ({ kind: "setState", path: MEET_MENU, value }) as const;
  const first = toast("Set up your business's email first. Meetings work once it is.");
  const alive = canGlyphMotion(ctx);
  const onInk = { size: 26, color: C.paper, ground: C.ink };
  const half = (glyph: Node, onPress: Parameters<typeof box>[2], label: string): Node =>
    labelled(box([glyph], { width: 60, height: 56, alignItems: "center", justifyContent: "center" }, onPress), label);
  const halves: Node[] = [
    ...(ownCalls || toCalls || direct ? [half(alive ? movingMark("meeting", onInk) : mark("meeting", onInk),
      { kind: "condition", if: { truthy: MEET_MENU }, then: set(false), else: set(true) }, "Meetings")] : []),
    ...(parts.includes("notes") ? [half(mark("notes", onInk), sribbuOpen("notes"), "Notes")] : []),
  ];
  const footPill: Node[] = halves.length ? [row([grow(), row(
    halves.flatMap((h, i) => [...(i ? [box([], { width: 1, height: 24, backgroundColor: "rgba(255,255,255,0.28)" })] : []), h]),
    { height: 56, borderRadius: 28, backgroundColor: C.ink, alignItems: "center", paddingHorizontal: 4, flexShrink: 0 },
  )], {})] : [];
  const choices: Node[] = [
    ...(ownCalls ? [meetChoice("video", "Start a meeting", "Your own call, with a link to send. Nobody needs an app to join.",
      { kind: "sequence", actions: [set(false), b ? startCall(b.id) : first] })] : []),
    ...(toCalls ? [meetChoice("people", `Send ${bot.name} to a meeting`, "It joins your Meet, Zoom, Teams or Webex call and takes the notes.",
      { kind: "sequence", actions: [set(false), b ? sribbuOpen("meetings") : first] })] : []),
    // While one is being noted the choice leads to Notes, where Stop is (it names the note it stops); it never toggles one off here.
    ...(direct ? [m.noting
      ? meetChoice("mic", "Taking notes now", "Open Notes to see it, or to stop.", { kind: "sequence", actions: [set(false), sribbuOpen("notes")] })
      : meetChoice("mic", "Take notes on this computer", "It listens to your call here and writes it up. Nobody joins.",
        { kind: "sequence", actions: [set(false), { kind: "notes.toggle" } as ActionSpec, sribbuOpen("notes")] })] : []),
  ];
  const meetMenu: Node[] = choices.length ? [when({ truthy: MEET_MENU }, card(
    choices.flatMap((c, i) => [...(i ? [box([], { height: 1, alignSelf: "stretch", backgroundColor: C.divider })] : []), c]),
    { gap: 0, padding: 0 }))] : [];
  const head = desk
    ? row([botAvatar(look, 30), name, grow(), ...postie, ...write, ...settings], { gap: 10 })
    : row([
      labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
      name, grow(), ...postie, ...write, ...settings,
    ], { gap: 6 });

  // The set-up's box, on the page under the head: the postie on its stage, catching the first letter as it opens.
  const who = b ? accessLine(b) : undefined;
  const postieAt = (moment: string, mode: "once" | "loop") => ({ color: look.color, ...(canMoments(ctx) ? { avatar: POSTIE, moment: botMoment(ctx, moment, mode) } : {}) });
  const cards = mailCards(ctx, m, postieAt("m.catch", "once"));
  // Opened in Xobe's chat (inChat.ts) to be set up: its steps alone, and nothing of the mailbox.
  if (ctx.inChat) {
    return page(ctx, {
      title: "Your business's email", state: mailCardsState(ctx, m),
      body: m.down ? [notice("The mail service couldn't be reached just now. Try again in a moment.", { mark: "close" })] : cards.length ? cards : !b ? mailStart(ctx, m, postieAt("m.sort", "loop")) : [text(`${b.domain} is set up. Ask me about your mail any time.`, { size: 15, lineHeight: 21 })],
    });
  }
  const body: Node[] = [head, ...(o.tabs ?? []), ...(b && !m.down ? switcher(ctx, b, list, m.folders) : []), ...(who ? [meta(who, { size: 13, lineHeight: 18 })] : []), ...cards];

  if (m.down) {
    body.push(notice("The mail service couldn't be reached just now. Pull to try again.", { mark: "close" }));
  } else if (!b) {
    // No business yet. The start's box (the postie sorting the letters as they drop in, for as long as the page is open), unless
    // "Add a domain" already opened the box above; and under it the mailbox as it will be.
    if (!cards.length) body.push(...mailStart(ctx, m, postieAt("m.sort", "loop")));
    body.push(mailSkeleton());
  } else {
    const waiting = (m.overview?.waiting ?? []).filter((w) => !w.companyId || w.companyId === b.id);
    const v = m.messages;
    // A handler has no All mail: their list and their search are their first address's.
    const folder = v?.folder.key ?? (accessOf(b) === "handler" ? m.folders?.find((f) => f.kind === "address")?.key : undefined) ?? "inbox";
    // Not set up yet: a card on the page, never one over it (Meetings and Notes stay a tap away).
    if (unfinished(ctx, m) && !mailCardsDue(ctx, m)) {
      body.push(card([
        text(`Finish setting up ${b.domain}`, { size: 15, weight: 600, lineHeight: 20 }),
        meta("Point it here and let it read your website. A few minutes; you can stop halfway.", { size: 13, lineHeight: 18 }),
        primaryButton("Finish setting up", openSetup(b.id), { size: "md" }),
      ], { dashed: true, gap: 8, padding: 16 }));
    }
    body.push(mailSearch(b.id, folder));
    if (waiting.length) {
      const first = waiting[0]!;
      body.push(labelled(row([
        statusMark("needs", { size: 8 }),
        text(waiting.length === 1 ? "1 reply waits for you" : `${waiting.length} replies wait for you`, { size: 14, weight: 600, lineHeight: 19, style: { flexGrow: 1 } }),
        icon("chevron", { size: 16, color: C.meta }),
      ], { gap: 10, alignItems: "center", paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: C.surface }, openReply(b.id, first.id)), "Open what waits for you"));
    }
    if (v?.messages.length) {
      body.push(...mailDays(ctx, b.id, folder, v.messages));
      if (v.more) body.push(quietButton("More mail", openInbox(b.id, folder, 1), { size: "md" }));
    } else if (v || (!(m.runs ?? []).length && !waiting.length)) {
      body.push(col([
        notice(`Nothing has arrived yet. Mail starts once ${b.domain} points here.`, { mark: "mail" }),
        ...(accessOf(b) === "handler" ? [] : [quietButton("Domain records", open(SCREENS.mailDns, { b: b.id }), { size: "md" })]),
      ], { gap: 6 }));
    } else {
      body.push(notice("Your mail couldn't be read just now. Pull to try again.", { mark: "mail" }));
    }
    body.push(...callsSection(ctx, b.id, m.calls));
  }

  const ids = (m.overview?.waiting ?? []).map((w) => String(w.id));
  return page(ctx, {
    back: desk, title: bot.name, nav: bot.slug, ...(desk ? { maxWidth: 720 } : {}),
    pullBot: { top: true, items: ids },
    body,
    // The foot: Meetings' two choices when they are open, the pill, and under it the ask bar once there is mail to ask about.
    footer: [...meetMenu, ...(ownCalls && b ? [when({ truthy: "mc_busy" }, meta("Starting a meeting…", { size: 13, align: "right" }))] : []), ...footPill, ...(b && !m.down ? [chatBar(ctx, bot.slug, bot.name, "Ask about your mail…", open(SCREENS.chat, { slug: bot.slug }))] : [])],
    gap: 14,
    // The box's own state: while the set-up is asked for, and for the start (no business yet), which opens in place.
    state: { [MEET_MENU]: false, [DOMAIN_MENU]: false, ...(mailCardsDue(ctx, m) || (!b && !m.down) ? mailCardsState(ctx, m) : {}) },
  });
}
