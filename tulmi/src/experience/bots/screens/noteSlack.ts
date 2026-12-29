/**
 * NOTES IN SLACK: the one page that connects a channel (docs/notes.md "Slack", notes/slack.ts, routes/notesSlack.ts).
 *
 *   bots.note.slack   not connected: "Add to Slack" where our Slack app is set up, else the address pasted, with where to find it.
 *                     Connected: the channel, a switch for every note by itself, and Disconnect.
 *
 * `slackButtonFor` is the button on a note's own page: it sends when a channel is connected, and leads here when none is.
 */
import type { ActionSpec, Node } from "../../../../../shared/types/sdui.js";
import type { SlackLink } from "../../../notes/slack.js";
import {
  button, call, card, col, listCard, meta, notice, open, page, primaryButton, quietButton, SCREENS, sectionLabel, seq, switchRow, text, type BotsCtx,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import { mailField } from "./bots/mailCards.js";

const SLACK = "/v1/notes/slack";
export interface SlackData { on: boolean; oneTap: boolean; link: SlackLink | null }

const toast = (message: string, bad = false): ActionSpec => ({ kind: "toast", message, ...(bad ? { tone: "error" as const } : {}) });
const refresh: ActionSpec = { kind: "refresh" };
/** What the server said, when it said something for a person; else this. */
const oops = (message: string): ActionSpec => toast(message, true);

export const readSlack = (deps: { api<T>(m: "GET" | "POST", p: string, body?: unknown): Promise<T> }): Promise<SlackData | undefined> =>
  deps.api<SlackData>("GET", SLACK).catch(() => undefined);

const channelOf = (l: SlackLink): string => l.channel || "your channel";

/** On a note's page: send it now, or connect first. None on a server where Slack can't be connected. */
export function slackButtonFor(noteId: string, d: SlackData | undefined, size: "md" | "lg"): Node[] {
  if (!d?.on) return [];
  const press = d.link
    ? call("POST", `/v1/notes/${encodeURIComponent(noteId)}/slack`, {}, {
      ok: toast(`Sent to ${channelOf(d.link)}`),
      fail: seq(oops("Slack didn't take it. Check the connection."), open(SCREENS.noteSlack)),
    })
    : open(SCREENS.noteSlack);
  return [button("Send to Slack", press, { kind: "secondary", size })];
}

const STEPS = [
  "Open api.slack.com/apps and make an app from scratch, in your workspace.",
  "Turn on Incoming Webhooks, then Add New Webhook to Workspace, and pick the channel.",
  "Copy the address it gives you and paste it here.",
];

function connectBody(ctx: BotsCtx, d: SlackData): Node[] {
  const desk = ctx.client === "desktop";
  if (d.oneTap) {
    return [card([
      text("Pick a channel and your meeting notes can go there.", { size: 15, lineHeight: 22 }),
      primaryButton("Add to Slack", call("POST", `${SLACK}/connect`, {}, {
        assignTo: "slack", ok: { kind: "openUrl", url: "$state.slack.authorizeUrl" }, fail: oops("Couldn't open Slack. Try again."),
      }), { wide: true }),
    ], { gap: 14 })];
  }
  const save = call("PUT", SLACK, { address: "$state.sl_address" }, {
    ok: seq({ kind: "setState", path: "sl_address", value: "" }, toast("Slack is connected"), refresh), fail: oops("That address didn't work. Copy it again from Slack."),
  });
  return [card([
    col([sectionLabel("Where to find the address"), ...STEPS.map((s, i) => text(`${i + 1}. ${s}`, { size: 14, lineHeight: 20 }))], { gap: 8 }),
    { ...button("Open Slack's page", { kind: "openUrl", url: "https://api.slack.com/apps", handoff: true }, { kind: "secondary", size: "md" }) },
    mailField("sl_address", "https://hooks.slack.com/services/…", desk, { label: "the Slack address", keyboard: "email", onSubmit: save }),
    primaryButton("Connect", { kind: "condition", if: { truthy: "sl_address" }, then: save, else: toast("Paste the address first.") } as ActionSpec, { wide: true }),
  ], { gap: 14 })];
}

function slackPage(ctx: BotsCtx, d: SlackData | undefined) {
  const desk = ctx.client === "desktop";
  const l = d?.link;
  const body: Node[] = !d ? [notice("Slack couldn't be read just now. Try again.", { mark: "close" })]
    : !d.on ? [notice("Slack isn't set up on this server.")]
      : !l ? connectBody(ctx, d) : [
        listCard([
          switchRow("Send every note by itself", "sl_auto", {
            sub: `Each one goes to ${channelOf(l)} when it is ready`,
            onChange: call("PUT", SLACK, { byItself: "$state.sl_auto" }, { fail: seq({ kind: "toggleState", path: "sl_auto" }, oops("Couldn't save that. Try again.")) }),
          }),
        ], { title: [channelOf(l), l.team].filter(Boolean).join(" · ") }),
        meta("The title, the summary, the decisions and the to-dos are sent, in the language the note is shown in. The transcript never is.", { size: 13 }),
        quietButton("Disconnect Slack", call("DELETE", SLACK, undefined, { ok: seq(toast("Slack disconnected"), refresh), fail: oops("Couldn't disconnect it. Try again.") })),
      ];
  return page(ctx, {
    ...(desk ? { nav: "notes", maxWidth: 640 } : {}), back: true, backTitle: "Slack", title: "Slack", gap: 16,
    body, state: { sl_address: "", sl_auto: l?.byItself ?? false },
  });
}

export const noteSlackScreens: BotsScreen[] = [
  screen<SlackData | undefined>({ id: SCREENS.noteSlack, load: (_ctx, deps) => readSlack(deps), build: slackPage }),
];
