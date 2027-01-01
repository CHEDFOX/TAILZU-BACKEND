/**
 * A PERSON'S OWN ADDRESS, where it differs from a business's (docs/mail.md section 2): its settings, and how it writes. Its mailbox, its
 * drafts and its address's page are the business's, as they are; its set-up is one step (mailCards.ts personalStep).
 *
 * It has no domain to point, no aliases, no website to read, no mail app's password and nothing that answers by itself (the worker refuses
 * each), so none of them is shown.
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, call, card, col, listCard, listRow, meta, meter, page, primaryButton, quietButton, row, SCREENS, secondaryButton, sectionLabel, seq,
  statusMark, text, when,
} from "../../kit.js";
import { said as failed } from "../../said.js";
import { toast } from "../firstRun/parts.js";
import { copyAction } from "./keysDesk.js";
import { openAddress } from "./mailAliases.js";
import { addBusiness, mailField } from "./mailCards.js";
import { type BriefView, MAIL, MAIL_SLUG, type MailBusinessView, MODE_WORDS } from "./mailParts.js";
import { isDesk, setState } from "./parts.js";

const done = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);

export function personalSettings(ctx: BotsCtx, biz: MailBusinessView) {
  const desk = isDesk(ctx);
  const BZ = `${MAIL}/businesses/${biz.id}`;
  const a = biz.addresses[0]!;
  const used = biz.allowance.capUsd > 0 ? Math.min(1, biz.allowance.spentUsd / biz.allowance.capUsd) : 0;
  const rename: ActionSpec = {
    kind: "condition", if: { truthy: "ms_name" },
    then: call("PUT", BZ, { name: "$state.ms_name" }, { ok: done("Saved."), fail: failed("Couldn't save that. Try again.") }), else: toast("Type your name."),
  } as ActionSpec;
  const remove = call("DELETE", BZ, undefined, {
    ok: seq(done(`${biz.email} was removed.`), { kind: "navigate", screenId: SCREENS.bot, params: { slug: MAIL_SLUG }, replace: true } as ActionSpec),
    fail: toast("Couldn't remove it. Try again."),
  });
  return page(ctx, {
    back: true, backTitle: "Personal mail", title: "Personal mail", ...(desk ? { maxWidth: 720 } : {}),
    body: [
      row([
        col([text(biz.email, { size: 20, weight: 600, lineHeight: 25, tracking: -0.3, lines: 1 }), meta("Yours alone", { size: 13, lineHeight: 18 })], { gap: 2, flexShrink: 1, minWidth: 0 }),
        quietButton("Copy", copyAction(ctx, biz.email), { size: "md" }),
      ], { gap: 8, alignItems: "center", justifyContent: "space-between" }),
      col([
        sectionLabel("Your name, as people see it"),
        mailField("ms_name", "Your name", desk, { label: "your name", capitalize: true, onSubmit: rename }),
        row([secondaryButton("Save", rename, { size: "md" })], {}),
      ], { gap: 8 }),
      listCard([
        listRow({ label: "How it answers", sub: `${MODE_WORDS[a.aiMode]} · Auto-reply ${a.autoReply?.enabled ? "on" : "off"}`, onPress: openAddress(biz.id, a.id) }),
        listRow({ label: "How you write", sub: "Your voice, what it may say, your sign-off", onPress: { kind: "navigate", screenId: SCREENS.mailBrief, params: { b: biz.id } } }),
        listRow({ label: "Add a domain", sub: "A business's email, beside your own", onPress: addBusiness() }),
      ]),
      col([
        sectionLabel("The AI, last 24 hours"),
        meter(used, 1, { label: used >= 1 ? "Paused until its use ages: new mail waits for you" : "Its allowance", valueText: `${Math.round(used * 100)}%` }),
      ], { gap: 8 }),
      col([
        when({ falsy: "ms_sure" }, quietButton(`Remove ${biz.email}`, setState("ms_sure", true), { size: "md" })),
        when({ truthy: "ms_sure" }, card([
          row([statusMark("failed", { size: 10 }), text(`Remove ${biz.email} and all its mail?`, { size: 15, weight: 600, lineHeight: 20, style: { flexShrink: 1 } })], { gap: 8, alignItems: "center" }),
          meta("The mail can't be brought back. Nobody else ever gets the address, and you can take it again.", { size: 13, lineHeight: 18 }),
          row([primaryButton("Remove", remove, { size: "md" }), quietButton("Cancel", setState("ms_sure", false), { size: "md" })], { gap: 8 }),
        ], { gap: 10 })),
      ], { gap: 8 }),
    ],
    state: { ms_name: biz.name, ms_sure: false },
    gap: 20,
  });
}

/** The brief, as a person has one: how they write, and what a draft may say for them. */
export function personalVoice(ctx: BotsCtx, biz: MailBusinessView, p: BriefView) {
  const desk = isDesk(ctx);
  const keep = call("PUT", `${MAIL}/businesses/${biz.id}/brief`, {
    about: "$state.mb.about", voice: "$state.mb.voice", knowledge: "$state.mb.knowledge", policies: "$state.mb.policies", signature: "$state.mb.signature",
  }, { ok: done("Kept. The next drafts use it."), fail: toast("Couldn't save it. Try again.") });
  const field = (label: string, sub: string, key: keyof BriefView, placeholder: string, minHeight: number): Node => col([
    text(label, { size: 15, weight: 600, lineHeight: 20 }), meta(sub, { size: 12, lineHeight: 16 }),
    mailField(`mb.${key}`, placeholder, desk, { label, multiline: true, minHeight }),
  ], { gap: 6 });
  return page(ctx, {
    back: true, backTitle: "How you write", title: "How you write", ...(desk ? { maxWidth: 720 } : {}),
    body: [
      meta("Every draft is written with this. What it doesn't say, a draft never makes up.", { size: 13, lineHeight: 18 }),
      field("About you", "What you do, and what people write to you about.", "about", "A designer in Pune, working with small shops", 90),
      field("Voice", "How your replies sound.", "voice", "Warm, clear and brief", 60),
      field("Facts", "What a draft may say for you: your hours, your rates, a link.", "knowledge", "One fact a line", 120),
      field("Rules", "What a draft never says for you.", "policies", "Never agree to a date for me…", 90),
      field("Sign-off", "Added under every reply.", "signature", "Warmly, Priya", 60),
    ],
    footer: [primaryButton("Keep", keep, { wide: true })],
    state: { mb: { about: p.about, voice: p.voice, knowledge: p.knowledge, policies: p.policies, signature: p.signature } },
    gap: 18,
  });
}
