/**
 * A DOMAIN'S ADDRESSES (ALIASES) AND ITS RULES (docs/mail.md section 9), as Xooteq Mail's settings have them.
 *
 *   bots.mail.addresses  params b: every address of the domain (the main one, then each alias), each with its folder, how it answers and
 *                        whether it auto-replies and who answers it; another alias added with its folder's name. Mail to any of them arrives in All mail and in
 *                        that address's folder
 *   bots.mail.address    params b, aid: one address: its folder's name (an alias's), the name people see it from, how the AI answers it
 *                        (Drafts, Sends, Off), who answers it (chips of the people in the owner's spaces, from the overview: a tap gives the
 *                        address to one, POST .../handlers, or takes it back, DELETE .../handlers/<id>; none to choose from: a line says to add
 *                        them to a space first), its auto-reply (on or off, subject, message, once per sender every 1, 3 or 7 days); an alias is
 *                        removed on a second yes
 *   bots.mail.rules      params b. First, WHO IT ANSWERS BY ITSELF (mail-worker answering.ts): one switch, "Do not auto reply". On: every
 *                        reply waits in Drafts for a person. Off: two choices, To everyone (every email gets its reply) or Select (only
 *                        the chosen: whoever the business has exchanged mail with, each a tap to choose or leave out, and a thin line to
 *                        add an address by hand; with nobody yet, only that line). Each tap is kept at once (PUT .../answering).
 *                        The people scroll inside their own box past a handful. Then any sorting rules the business already has: each
 *                        as a sentence ("When From contains invoice: move to Billing"), turned off or removed. No form adds another
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, page, row, col, text, C, card, chip, chips, meta, notice, primaryButton, secondaryButton, quietButton, listCard, listRow,
  sectionLabel, call, seq, when, SCREENS, statusMark, switchRow, box, icon, labelled, FACE, canScroll, scrollBox, mark, movingMark, canGlyphMotion,
} from "../../kit.js";
import { type BotsScreen, screen } from "../../registry.js";
import { toast } from "../firstRun/parts.js";
import { addBusiness, AT, mailField } from "./mailCards.js";
import {
  accessOf, bizParam, firstName, listOf, MAIL, type MailAddressView, type MailAnswering, type MailBusinessView, type MailContact, type MailOverview,
  type MailPerson, MODE_WORDS, type RuleView,
} from "./mailParts.js";
import { isDesk, setState } from "./parts.js";

type Deps = Parameters<NonNullable<BotsScreen["load"]>>[1];
const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const refresh: ActionSpec = { kind: "refresh" };
const aidParam = (v: unknown): string => (/^[1-9][0-9]{0,11}$/.test(String(v ?? "")) ? String(v) : "");
export const openAddress = (b: string, aid: number): ActionSpec => ({ kind: "navigate", screenId: SCREENS.mailAddress, params: { b, aid: String(aid) } });
export const openAddresses = (b: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.mailAddresses, params: { b } });
export const openRules = (b: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.mailRules, params: { b } });

/** "Support folder · Drafts for you · Auto-reply on": an address in a line. */
function addressLine(a: MailAddressView): string {
  const who = (a.handledBy ?? []).slice(0, 2).map(firstName);
  return [a.isPrimary ? "The main address" : `${a.label || "Its"} folder`, MODE_WORDS[a.aiMode] ?? "", a.autoReply?.enabled ? "Auto-reply on" : "",
    who.length ? `${listOf(who)} ${who.length > 1 ? "answer" : "answers"} it` : ""].filter(Boolean).join(" · ");
}

/** A pill to type a word in: the part before the @, or a word beside the business's name. */
function pillField(path: string, placeholder: string, label: string, o: { email?: boolean; onSubmit?: ActionSpec; grow?: boolean } = {}): Node {
  return row([{
    type: "TextField", id: path, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0, minHeight: 40,
      color: C.ink, autoCorrect: false, returnKeyType: "done", autoCapitalize: o.email ? "none" : "words", accessibilityLabel: label,
    },
    ...(o.onSubmit ? { on: { onSubmit: o.onSubmit } } : {}),
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 40, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.medium, fontSize: 15, color: C.ink,
      borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none", ...(o.email ? {} : { textAlign: "center" }),
    },
  }], {
    height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: C.ink, paddingHorizontal: 14,
    // Beside the fixed domain it keeps a width of its own; round the business's name the two share what is left.
    ...(o.grow === false ? { width: 150, flexShrink: 0 } : { minWidth: 0, flexBasis: 0, flexGrow: 1, flexShrink: 1 }),
  });
}

/** The state of the name an address sends as: a word before the business's name, and one after. */
const NAME = { before: "ma_before", after: "ma_after" } as const;
/**
 * THE NAME IT SENDS AS: the business's name in the middle, a pill on each side. A word in the first is "Support Leaf & Co", in the
 * second "Leaf & Co Support"; neither, and it sends as the business. The worker puts them together (companies.ts nameAround).
 */
function nameAround(business: string): Node {
  return row([
    pillField(NAME.before, "Add word", "a word before the business's name"),
    text(business, { size: 15, weight: 600, lineHeight: 20, lines: 1, style: { flexShrink: 1, maxWidth: "46%" } }),
    pillField(NAME.after, "Add word", "a word after the business's name"),
  ], { gap: 8, alignItems: "center", maxWidth: 460 });
}
/** A name the worker made that way, taken apart again; a name written some other way is left whole (`whole`). */
export function nameParts(displayName: string, business: string): { before: string; after: string; whole: boolean } {
  const d = displayName.trim(), at = d.indexOf(business);
  if (!d) return { before: "", after: "", whole: false };
  if (!business || at < 0) return { before: "", after: "", whole: true };
  return { before: d.slice(0, at).trim(), after: d.slice(at + business.length).trim(), whole: false };
}

export type AddressesData = { business?: MailBusinessView };

export function addressesPage(ctx: BotsCtx, d: AddressesData | undefined) {
  const b = bizParam(ctx.params.b);
  const biz = d?.business;
  const desk = isDesk(ctx);
  if (!biz) return page(ctx, { back: true, backTitle: "Addresses", title: "Addresses", body: [notice("This couldn't be read just now. Try again in a moment.")] });
  const add: ActionSpec = {
    kind: "condition", if: { truthy: "ma_local" },
    then: call("POST", `${MAIL}/businesses/${b}/addresses`, { local: "$state.ma_local", nameBefore: `$state.${NAME.before}`, nameAfter: `$state.${NAME.after}` }, {
      ok: seq(setState("ma_local", ""), setState(NAME.before, ""), setState(NAME.after, ""), said("Added. Its mail has a folder of its own."), refresh),
      fail: toast("Couldn't add it. Use letters, numbers, dots or dashes before the @."),
    }),
    else: toast(`Type a name for the address, like support.`),
  } as ActionSpec;
  // Another domain, from here: a round key at the top, the globe with its plus. The owner's only (a member's admin adds none for them).
  const addDomain: Node | undefined = accessOf(biz) === "own" ? labelled(box([(canGlyphMotion(ctx) ? movingMark : mark)("addDomain", { size: 26, color: C.paper, ground: C.ink })], {
    width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, addBusiness()), "Add another domain") : undefined;
  return page(ctx, {
    back: true, backTitle: "Addresses", ...(addDomain ? { backRight: addDomain } : {}), title: `Addresses of ${biz.domain}`, ...(desk ? { maxWidth: 720 } : {}),
    body: [
      col([
        text(biz.domain, { size: 20, weight: 600, lineHeight: 25, tracking: -0.3 }),
        meta("Mail to any of these arrives in All mail and in that address's own folder. Each can answer in its own way.", { size: 13, lineHeight: 18 }),
      ], { gap: 6 }),
      listCard(biz.addresses.map((a) => listRow({ label: a.email, sub: addressLine(a), onPress: openAddress(b, a.id) }))),
      col([
        sectionLabel("Another address"),
        // Its name in a pill, and the domain fixed after it. (A text that starts with "@" is read as a label's key by the apps, so the
        // domain's text starts with a mark that takes no room.)
        row([
          pillField("ma_local", "name", `the part before the @ of ${biz.domain}`, { email: true, onSubmit: add, grow: false }),
          text(`${AT}${biz.domain}`, { size: 15, weight: 500, color: C.grey70, lineHeight: 20, lines: 1, style: { flexShrink: 1 } }),
        ], { gap: 6, alignItems: "center" }),
        meta("Sends as", { size: 12, lineHeight: 16 }),
        nameAround(biz.name),
        row([secondaryButton("Add", add, { size: "md" })], {}),
      ], { gap: 10 }),
    ],
    state: { ma_local: "", [NAME.before]: "", [NAME.after]: "" },
    gap: 18,
  });
}

export type AddressData = { business?: MailBusinessView; people?: MailPerson[] };

export function addressPage(ctx: BotsCtx, d: AddressData | undefined) {
  const b = bizParam(ctx.params.b), aid = aidParam(ctx.params.aid);
  const desk = isDesk(ctx);
  const a = d?.business?.addresses.find((x) => String(x.id) === aid);
  if (!d?.business || !a) return page(ctx, { back: true, backTitle: "Address", title: "Address", body: [notice("This address couldn't be found. It may have been removed.")] });
  const A = `${MAIL}/businesses/${b}/addresses/${a.id}`;
  // The name it sends as, in its two pills; a name written some other way (before the pills) keeps its one field.
  const parts = nameParts(a.displayName ?? "", d.business.name);
  const mode = (m: "draft" | "send" | "off"): ActionSpec => call("PUT", A, { aiMode: m }, { ok: seq(said(`${MODE_WORDS[m]}.`), refresh), fail: toast("Couldn't change that. Try again.") }) as ActionSpec;
  // A person's own address: theirs alone to answer, under the one name their settings keep, and nothing goes by itself.
  const personal = !!d.business.personal;
  const save = call("PUT", A, {
    ...(a.isPrimary ? {} : { label: "$state.ma_label" }),
    ...(personal ? {} : parts.whole ? { displayName: "$state.ma_name" } : { nameBefore: `$state.${NAME.before}`, nameAfter: `$state.${NAME.after}` }),
    autoReplyEnabled: "$state.ma_auto", autoReplySubject: "$state.ma_subject", autoReplyBody: "$state.ma_body", autoReplyDays: "$state.ma_days",
  }, { ok: said("Saved."), fail: toast("Couldn't save it. An auto-reply that is on needs a message.") });
  const remove = call("DELETE", A, undefined, {
    ok: seq(said("Removed."), { kind: "navigate", screenId: SCREENS.mailAddresses, params: { b }, replace: true } as ActionSpec),
    fail: toast("Couldn't remove it. Try again."),
  });
  const r = a.autoReply;
  // Who answers it: the owner's (or their admin's) choice among people in their spaces. A tap on a chosen one takes the address back.
  const handlers = (a.handledBy ?? []).map((p) => p.id);
  const people = d.people ?? [];
  const mine = accessOf(d.business) !== "handler" && !personal;
  const toggle = (p: MailPerson): ActionSpec => handlers.includes(p.id)
    ? call("DELETE", `${A}/handlers/${p.id}`, undefined, { ok: seq(said(`${firstName(p)} doesn't answer it any more.`), refresh), fail: toast("Couldn't change that. Try again.") }) as ActionSpec
    : call("POST", `${A}/handlers`, { memberId: p.id }, { ok: seq(said(`${firstName(p)} answers it now.`), refresh), fail: toast("Couldn't change that. Try again.") }) as ActionSpec;
  const answers: Node[] = !mine ? [] : people.length
    ? [col([
      text("Who answers it", { size: 15, weight: 600, lineHeight: 20 }),
      meta("They see and answer only this address's mail, and send only from it. Settings stay yours.", { size: 12, lineHeight: 16 }),
      row(people.map((p) => chip(firstName(p), { selected: handlers.includes(p.id), onPress: toggle(p) })), { gap: 6, flexWrap: "wrap" }),
    ], { gap: 8 })]
    : [meta("People in your spaces can answer an address. Add them to a space first.", { size: 13, lineHeight: 18 })];
  const label = (s: string, sub?: string): Node => col([text(s, { size: 15, weight: 600, lineHeight: 20 }), ...(sub ? [meta(sub, { size: 12, lineHeight: 16 })] : [])], { gap: 2 });
  return page(ctx, {
    back: true, backTitle: a.email, title: a.email, ...(desk ? { maxWidth: 720 } : {}),
    body: [
      ...(a.isPrimary ? [] : [col([label("Folder", "Its mail is filed here, and stays in All mail."), mailField("ma_label", "Support", desk, { label: "the folder's name", capitalize: true })], { gap: 8 })]),
      ...(personal ? [] : [col([label("Sends as"), parts.whole ? mailField("ma_name", d.business.name, desk, { label: "the name it sends as", capitalize: true }) : nameAround(d.business.name)], { gap: 8 })]),
      ...answers,
      col([label("How the AI answers it"), row((personal ? ["draft", "off"] as const : ["draft", "send", "off"] as const).map((m) => chip(MODE_WORDS[m]!, { selected: a.aiMode === m, onPress: mode(m) })), { gap: 6, flexWrap: "wrap" })], { gap: 8 }),
      col([
        listCard([switchRow("Auto-reply", "ma_auto", { sub: personal ? "A short note back to everyone who writes, for while you're away." : "A short note back to everyone who writes, even while the AI drafts or a person is away." })]),
        when({ truthy: "ma_auto" }, col([
          mailField("ma_subject", "Subject, like Thanks, we've got your message", desk, { label: "the auto-reply's subject" }),
          mailField("ma_body", personal ? "I'm away until Monday." : "We usually answer within a working day.", desk, { label: "the auto-reply's message", multiline: true, minHeight: 110 }),
          col([meta("Once per sender every", { size: 12 }), chips([{ label: "Day", value: "1" }, { label: "3 days", value: "3" }, { label: "Week", value: "7" }], "ma_days")], { gap: 6 }),
        ], { gap: 10 })),
      ], { gap: 10 }),
      ...(a.isPrimary ? [] : [col([
        when({ falsy: "ma_sure" }, quietButton(`Remove ${a.email}`, setState("ma_sure", true), { size: "md" })),
        when({ truthy: "ma_sure" }, card([
          row([statusMark("failed", { size: 10 }), text(`Remove ${a.email}?`, { size: 15, weight: 600, lineHeight: 20, style: { flexShrink: 1 } })], { gap: 8, alignItems: "center" }),
          meta("Mail sent to it afterwards is not received. Its folder and the mail in it stay.", { size: 13, lineHeight: 18 }),
          row([primaryButton("Remove", remove, { size: "md" }), quietButton("Cancel", setState("ma_sure", false), { size: "md" })], { gap: 8 }),
        ], { gap: 10 })),
      ], { gap: 8 })]),
    ],
    footer: [primaryButton("Save", save, { wide: true })],
    state: {
      ma_label: a.label, ma_name: a.displayName, [NAME.before]: parts.before, [NAME.after]: parts.after, ma_auto: !!r?.enabled, ma_subject: r?.subject ?? "", ma_body: r?.body ?? "",
      ma_days: String(r?.days && [1, 3, 7].includes(r.days) ? r.days : 1), ma_sure: false,
    },
    gap: 20,
  });
}

export type RulesData = { rules?: RuleView[]; business?: MailBusinessView; answering?: MailAnswering; contacts?: MailContact[] };

/** The rules page's state: the switch (on: it does not answer by itself), who it answers, and the address being added. */
const RS = { quiet: "mr_quiet", to: "mr_to", add: "mr_add" } as const;

/** How many people show before their list scrolls (half of the next one peeks, to say there are more), and a person's row. */
const PEOPLE_SHOWN = 4;
const PERSON_H = 60;

/** A round mark at a row's end: chosen (ink, a tick) or not (an empty ring). */
const pickMark = (on: boolean): Node => box(on ? [icon("check", { size: 14, color: C.paper })] : [], {
  width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0,
  ...(on ? { backgroundColor: C.ink } : { borderWidth: 1.5, borderColor: C.outline }),
});

/**
 * WHO IT ANSWERS BY ITSELF: the switch, then (while it answers) everyone or the chosen, then (while it answers the chosen) the people to
 * choose from and the line to add one. The switch and the two choices move on the tap (the page's state) and are kept behind it; a
 * person chosen or left out is kept and the page read again.
 */
function answeringPart(ctx: BotsCtx, b: string, a: MailAnswering, contacts: MailContact[]): Node[] {
  const desk = isDesk(ctx);
  const A = `${MAIL}/businesses/${b}/answering`;
  const failed = toast("Couldn't save that. Try again.");
  const put = (body: Record<string, unknown>, ok?: ActionSpec): ActionSpec => call("PUT", A, body, { ...(ok ? { ok } : {}), fail: seq(failed, refresh) });

  const choice = (value: "everyone" | "selected", title: string, sub: string): Node => labelled(row([
    col([text(title, { size: 15, weight: 500, lineHeight: 20 }), meta(sub, { size: 12, lineHeight: 16 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    when({ eq: [RS.to, value] }, pickMark(true)), when({ not: { eq: [RS.to, value] } }, pickMark(false)),
  ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16, minHeight: 48, alignItems: "center" }, seq(setState(RS.to, value), put({ to: value }))), title);

  // The people to choose from: whoever the business has exchanged mail with, then anyone added by hand who is not among them.
  const known = new Set(contacts.map((c) => c.email));
  const people: MailContact[] = [...contacts, ...a.senders.filter((e) => !known.has(e)).map((email) => ({ email, name: "" }))];
  const chosen = new Set(a.senders);
  const person = (c: MailContact): Node => {
    const on = chosen.has(c.email);
    return labelled(row([
      col([
        text(c.name || c.email, { size: 15, lineHeight: 20, lines: 1 }),
        ...(c.name ? [meta(c.email, { size: 12, lineHeight: 16 })] : []),
      ], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
      pickMark(on),
    ], { gap: 12, paddingHorizontal: 16, height: PERSON_H, alignItems: "center" }, put(on ? { remove: c.email } : { add: c.email }, refresh)),
    `${on ? "Stop answering" : "Answer"} ${c.email} automatically`);
  };
  // Past a handful they scroll inside their own box (where the build draws one), so the line to add one stays in reach under them.
  const rowsOf = people.flatMap((c, i) => [...(i ? [box([], { height: 1, alignSelf: "stretch", backgroundColor: C.divider })] : []), person(c)]);
  const peopleCard: Node = canScroll(ctx) && people.length > PEOPLE_SHOWN
    ? box([scrollBox(rowsOf, { maxHeight: PEOPLE_SHOWN * PERSON_H + PERSON_H / 2 })], { borderRadius: 16, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.paper })
    : listCard(people.map(person));
  const add: ActionSpec = {
    kind: "condition", if: { truthy: RS.add },
    then: call("PUT", A, { add: `$state.${RS.add}` }, { ok: seq(setState(RS.add, ""), refresh), fail: toast("That doesn't look like an email address.") }),
    else: toast("Type an email address to add."),
  } as ActionSpec;
  // The thin line to add one: the address typed straight into it (no frame of its own), and Add at its end.
  const field: Node = {
    type: "TextField", id: RS.add, bind: { value: RS.add },
    props: {
      placeholder: "Add an email address", placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: 44, color: C.ink, autoCorrect: false, returnKeyType: "done", autoCapitalize: "none", keyboard: "email",
      accessibilityLabel: "An email address to answer automatically",
    },
    on: { onSubmit: add },
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.medium, fontSize: 15, color: C.ink,
      borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
    },
  };
  const addLine: Node = row([field, quietButton("Add", add, { size: "md" })],
    { gap: 8, alignItems: "center", paddingLeft: 16, paddingRight: 6, height: 48, borderRadius: desk ? 14 : 16, borderWidth: 1, borderColor: C.outline });

  return [
    listCard([switchRow("Do not auto reply", RS.quiet, { onChange: put({ auto: !a.auto }, refresh) })]),
    when({ truthy: RS.quiet }, meta("Replies wait in Drafts for you to send.", { size: 12, lineHeight: 16 })),
    when({ falsy: RS.quiet }, col([
      sectionLabel("Who it answers"),
      listCard([
        choice("everyone", "To everyone", "Every email gets its reply."),
        choice("selected", "Select", "Only the people you choose."),
      ]),
      when({ eq: [RS.to, "selected"] }, col([
        ...(people.length ? [peopleCard] : []),
        addLine,
      ], { gap: 10 })),
      // One short line for what waits: everyone not chosen (where it chooses), and what a person should answer, whoever it is from.
      when({ eq: [RS.to, "selected"] }, meta("Everyone else, and anything sensitive, waits in Drafts.", { size: 12, lineHeight: 16 })),
      when({ not: { eq: [RS.to, "selected"] } }, meta("Anything sensitive still waits in Drafts.", { size: 12, lineHeight: 16 })),
    ], { gap: 10 })),
  ];
}

export function rulesPage(ctx: BotsCtx, d: RulesData | undefined) {
  const b = bizParam(ctx.params.b);
  const desk = isDesk(ctx);
  if (!d?.rules) return page(ctx, { back: true, backTitle: "Rules", title: "Rules", body: [notice("The rules couldn't be read just now. Try again in a moment.")] });
  const R = `${MAIL}/businesses/${b}/rules`;
  const rows = d.rules.map((r) => card([
    row([
      statusMark(r.enabled ? "done" : "waiting", { size: 9 }),
      text(r.line, { size: 14, lineHeight: 19, style: { flexShrink: 1, color: r.enabled ? C.ink : C.meta } }),
    ], { gap: 10, alignItems: "flex-start" }),
    row([
      quietButton(r.enabled ? "Turn off" : "Turn on", call("POST", `${R}/${r.id}/toggle`, {}, { ok: refresh, fail: toast("Couldn't change it. Try again.") }), { size: "md" }),
      quietButton("Remove", call("DELETE", `${R}/${r.id}`, undefined, { ok: seq(said("Removed."), refresh), fail: toast("Couldn't remove it. Try again.") }), { size: "md" }),
    ], { gap: 4 }),
  ], { gap: 6, padding: 14 }));
  return page(ctx, {
    back: true, backTitle: "Rules", title: "Rules", ...(desk ? { maxWidth: 720 } : {}),
    body: [
      text(`Rules for ${d.business?.domain ?? "this domain"}`, { size: 20, weight: 600, lineHeight: 25, tracking: -0.3 }),
      ...(d.answering ? answeringPart(ctx, b, d.answering, d.contacts ?? []) : []),
      // The sorting rules a business already has still run, so they are still shown, to turn off or remove. There is no form for another.
      ...(rows.length ? [col([sectionLabel("Sorting"), ...rows], { gap: 8, marginTop: 8 })] : []),
      ...(!d.answering && !rows.length ? [meta("Nothing to set here yet.", { size: 13 })] : []),
    ],
    state: { [RS.quiet]: !(d.answering?.auto ?? false), [RS.to]: d.answering?.to ?? "everyone", [RS.add]: "" },
    gap: 16,
  });
}

export const mailAliasScreens: BotsScreen[] = [
  screen<AddressesData>({
    id: SCREENS.mailAddresses,
    load: async (ctx, deps: Deps) => {
      const b = bizParam(ctx.params.b);
      const business = b ? await deps.api<{ business: MailBusinessView }>("GET", `${MAIL}/businesses/${b}`).then((r) => r.business).catch(() => undefined) : undefined;
      return business ? { business } : {};
    },
    build: (ctx, d) => addressesPage(ctx, d),
  }),
  screen<AddressData>({
    id: SCREENS.mailAddress,
    load: async (ctx, deps: Deps) => {
      const b = bizParam(ctx.params.b);
      if (!b) return {};
      const [business, people] = await Promise.all([
        deps.api<{ business: MailBusinessView }>("GET", `${MAIL}/businesses/${b}`).then((r) => r.business).catch(() => undefined),
        deps.api<MailOverview>("GET", `${MAIL}/overview`).then((r) => r.people ?? []).catch(() => [] as MailPerson[]),
      ]);
      return business ? { business, people } : {};
    },
    build: (ctx, d) => addressPage(ctx, d),
  }),
  screen<RulesData>({
    id: SCREENS.mailRules,
    load: async (ctx, deps: Deps) => {
      const b = bizParam(ctx.params.b);
      if (!b) return {};
      const [rules, business, who] = await Promise.all([
        deps.api<{ rules: RuleView[] }>("GET", `${MAIL}/businesses/${b}/rules`).then((r) => r.rules).catch(() => undefined),
        deps.api<{ business: MailBusinessView }>("GET", `${MAIL}/businesses/${b}`).then((r) => r.business).catch(() => undefined),
        // A mail server from before this setting answers 404: the page is then its sorting rules alone.
        deps.api<{ answering?: MailAnswering; contacts?: MailContact[] }>("GET", `${MAIL}/businesses/${b}/answering`).catch(() => undefined),
      ]);
      return { ...(rules ? { rules } : {}), ...(business ? { business } : {}), ...(who?.answering ? { answering: who.answering, contacts: who.contacts ?? [] } : {}) };
    },
    build: (ctx, d) => rulesPage(ctx, d),
  }),
];
