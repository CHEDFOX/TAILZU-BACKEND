/**
 * MY SERVERS: the person's own machines, connected to X0 (docs/servers.md). It is the page of the app "my-servers", so every way to that
 * app leads here: Connected apps, a Connect button in an answer, Settings (bots.app-connect with id my-servers, screens/you.ts).
 *
 * Each server with its system and whether it is there now, and under it, once pressed: only look or ask first, its name, and Remove,
 * which asks once. One reached over SSH that has not let X0 in yet shows the line that lets it, and Check. Then the two ways to connect
 * another: one line to run on the server and the code it shows (bots.link approves it, as a terminal's), or SSH for one where nothing
 * can be installed.
 *
 * Reads GET /v1/servers; writes /v1/servers/… (routes/servers/servers.ts), whose refusals come back as words to show ({ ok: false,
 * message }), because a call that fails outright gives a screen nothing to say.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, box, button, C, call, col, divider, emptyState, grow, icon, listCard, meta, mono, page, primaryButton, quietButton, row, secondaryButton, seq,
  switchRow, text, title, when,
} from "../../kit.js";
import type { ServerView } from "../../../../servers/service.js";
import { copyWords } from "../../copy.js";
import { field } from "../keybotParts.js";
import { codeField, withCode } from "../link.js";
import { dayMonth, oops, refresh, toast } from "./parts.js";
import { ago } from "./you.js";

/** GET /v1/servers. */
export interface ServersData { servers: ServerView[]; command: string }

const set = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value });
/** What the answer says: done, or the server's own sentence, kept on the page (`res`) because it may be long. */
const answered = (ok: ActionRef): ActionSpec => ({ kind: "condition", if: { truthy: "res.ok" }, then: ok, else: set("busy", "") } as ActionSpec);
const send = (busy: string, path: string, body: Record<string, unknown> | undefined, ok: ActionRef, what: string): ActionRef =>
  seq(set("res", null), set("busy", busy), call("POST", path, body, { assignTo: "res", stay: true, ok: answered(ok), fail: seq(set("busy", ""), oops(what)) }));

function where(ctx: BotsCtx, s: ServerView): string {
  if (s.ssh) return s.ssh.ready ? `SSH · ${s.ssh.address}` : "Hasn't let X0 in yet";
  if (s.online) return "Connected now";
  return s.lastSeenAt ? `Not connected · last seen ${ago(ctx, s.lastSeenAt).replace(/^In use now$/, "just now").replace(/^Today/, "today").replace(/^Yesterday/, "yesterday")}` : "Not connected yet";
}

/** A command to run somewhere else: its words, and Copy. */
const command = (ctx: BotsCtx, words: string): Node => col([
  mono(words, { boxed: false, size: 13, lineHeight: 20 }),
  row([secondaryButton("Copy", copyWords(ctx, words), { size: "md" })]),
], { gap: 10, padding: 14, borderRadius: 14, backgroundColor: C.surface });

/** The refusal of whatever was pressed last, under what was pressed. */
const refusal = (busy: string): Node => when({ all: [{ truthy: "res.message" }, { eq: ["last", busy] }] }, text("", { size: 14, lineHeight: 20, bind: "res.message" }));

/** The one line that puts X0's key where that account's SSH reads it. "restrict": it can run commands and nothing else (no tunnels). */
export const letIn = (publicKey: string): string =>
  `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo 'restrict ${publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;

function sshSetup(ctx: BotsCtx, s: ServerView, path: string): Node {
  const key = `check_${s.id}`;
  return col([
    text(`On that server, signed in as ${s.ssh!.address.split("@")[0]}, run this once:`, { size: 14, lineHeight: 20 }),
    command(ctx, letIn(s.ssh!.publicKey)),
    row([
      when({ neq: ["busy", key] }, button("Check the connection", seq(set("last", key), send(key, `${path}/check`, undefined, seq(toast(`${s.name} is connected`), refresh), "check it")), { size: "md" })),
      when({ eq: ["busy", key] }, meta("Connecting…", { size: 13 })),
    ]),
    refusal(key),
  ], { gap: 10 });
}

function serverRow(ctx: BotsCtx, s: ServerView, i: number): Node {
  const path = `/v1/servers/${encodeURIComponent(s.id)}`;
  const waiting = !!s.ssh && !s.ssh.ready;
  const remove = call("DELETE", path, undefined, { ok: seq(toast(`${s.name} is out`), refresh), fail: oops("remove it") });
  const isOpen = { eq: ["open", s.id] as [string, unknown] };
  return col([
    row([
      box([icon("code", { size: 18 })], { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
      col([
        text(s.name, { size: 15, weight: 500, lineHeight: 20, lines: 1 }),
        meta([where(ctx, s), s.os, s.lookOnly ? "looking only" : ""].filter(Boolean).join(" · "), { size: 12, lineHeight: 16 }),
      ], { gap: 2, flexShrink: 1, minWidth: 0 }),
      grow(),
      when({ neq: ["open", s.id] }, secondaryButton("Change", set("open", s.id), { size: "md" })),
      when(isOpen, quietButton("Close", set("open", ""), { size: "md" })),
    ], { gap: 12 }),
    ...(waiting ? [sshSetup(ctx, s, path)] : []),
    when(isOpen, col([
      s.lookOnlyThere
        ? meta("X0 only looks here. That was chosen on the server itself, so it's changed there.", { size: 13, lineHeight: 18 })
        : listCard([switchRow("Only look", `look_${i}`, {
          sub: s.lookOnly ? "X0 changes nothing here" : "Off · X0 asks you before every change",
          onChange: call("POST", path, { lookOnly: !s.lookOnly }, { ok: refresh, fail: seq(set(`look_${i}`, s.lookOnly), oops()) }),
        })]),
      row([
        box([field(`name_${i}`, "Its name", { label: "The server's name" })], { flexGrow: 1, flexShrink: 1, minWidth: 0 }),
        secondaryButton("Rename", seq(set("last", `name_${s.id}`), send("", path, { name: `$state.name_${i}` }, seq(toast("Renamed"), refresh), "rename it")), { size: "md" }),
      ], { gap: 10 }),
      refusal(`name_${s.id}`),
      ...(s.ssh?.fingerprint ? [meta(`Its key: ${s.ssh.fingerprint}`, { size: 12, lineHeight: 16 })] : []),
      meta(`Added ${dayMonth(ctx, s.createdAt)}`, { size: 12, lineHeight: 16 }),
      when({ neq: ["remove", s.id] }, row([secondaryButton("Remove", set("remove", s.id), { size: "md" })])),
      when({ eq: ["remove", s.id] }, col([
        text(`Remove ${s.name}?`, { size: 15, weight: 600, lineHeight: 20 }),
        meta(s.ssh ? "X0 forgets its key at once. You can also take the x0bot line out of authorized_keys there." : "X0 is cut off at once, and anything it is running there stops.", { size: 13, lineHeight: 18 }),
        row([button("Remove", remove, { kind: "secondary", size: "md" }), quietButton("Keep it", set("remove", ""), { size: "md" })], { gap: 8 }),
      ], { gap: 8 })),
    ], { gap: 12, paddingTop: 4 })),
  ], { gap: 12, paddingVertical: 12, paddingHorizontal: 16 });
}

const step = (n: string, words: string, under: Node[]): Node => col([text(`${n}. ${words}`, { size: 15, lineHeight: 21 }), ...under], { gap: 10 });

function oneLine(ctx: BotsCtx, cmd: string): Node {
  return col([
    text("Connect a server", { size: 17, weight: 600, lineHeight: 23 }),
    step("1", "On the server, run this. X0 will work as the account that runs it.", [command(ctx, cmd)]),
    step("2", "Type the code it shows, and approve it.", [codeField(), row([primaryButton("Continue", withCode, { size: "md" })])]),
    meta("It opens no ports and keeps no password here. Linux servers for now. To let X0 look and never change anything, add  -s -- --look-only  to the end of the line.", { size: 13, lineHeight: 18 }),
  ], { gap: 16 });
}

function overSsh(): Node {
  const add = seq(set("last", "add"), send("add", "/v1/servers/ssh", {
    host: "$state.host", username: "$state.username", port: "$state.port", name: "$state.name", key: "$state.key", passphrase: "$state.passphrase",
  }, seq(...["host", "username", "name", "key", "passphrase", "ssh"].map((k) => set(k, k === "ssh" ? false : "")), refresh), "add it"));
  return col([
    text("Can't install anything there?", { size: 17, weight: 600, lineHeight: 23 }),
    when({ falsy: "ssh" }, col([
      meta("X0 can connect in over SSH instead. It has to be reachable from the internet.", { size: 13, lineHeight: 18 }),
      row([secondaryButton("Connect with SSH", set("ssh", true), { size: "md" })]),
    ], { gap: 10 })),
    when({ truthy: "ssh" }, col([
      field("host", "Address, like web.example.com", { label: "The server's address" }),
      row([
        box([field("username", "Account, like deploy", { label: "The account to sign in as" })], { flexGrow: 1, flexShrink: 1, minWidth: 0 }),
        box([field("port", "Port", { label: "The SSH port" })], { width: 96, flexShrink: 0 }),
      ], { gap: 10 }),
      field("name", "What to call it (optional)", { label: "What to call it" }),
      meta("X0 makes a key of its own for this server, and shows you the line that lets it in.", { size: 13, lineHeight: 18 }),
      when({ falsy: "own" }, row([quietButton("Use a key I have", set("own", true), { size: "md" })])),
      when({ truthy: "own" }, col([
        field("key", "Paste the private key, all of it", { multiline: true, height: 96, label: "The private key" }),
        field("passphrase", "Its passphrase, if it has one", { label: "The key's passphrase" }),
        meta("It is kept encrypted, and used only to reach this server.", { size: 13, lineHeight: 18 }),
      ], { gap: 10 })),
      row([
        when({ neq: ["busy", "add"] }, primaryButton("Add it", add, { size: "md" })),
        when({ eq: ["busy", "add"] }, meta("Adding…", { size: 13 })),
      ]),
      refusal("add"),
    ], { gap: 10 })),
  ], { gap: 12 });
}

export function serversPage(ctx: BotsCtx, d: ServersData | undefined) {
  const list = d?.servers;
  return page(ctx, {
    back: true, nav: "settings", title: "My servers", maxWidth: 720, gap: 24,
    state: {
      open: "", remove: "", code: "", busy: "", last: "", res: null, ssh: false, own: false, host: "", username: "", port: "22", name: "", key: "", passphrase: "",
      ...Object.fromEntries((list ?? []).flatMap((s, i) => [[`look_${i}`, s.lookOnly], [`name_${i}`, s.name]])),
    },
    body: [
      col([
        title("My servers"),
        meta("X0 checks on them, reads their logs and helps you deploy. Looking is free. Before it changes anything it shows you exactly what, and waits for your yes, every time. Files that hold keys or passwords stay closed to it.", { size: 13, lineHeight: 18 }),
      ], { gap: 4 }),
      ...(!d || !list ? [emptyState({ pose: "think", title: "Couldn't load your servers", body: "Check your connection and try again.", action: { label: "Try again", onPress: refresh } })] : [
        ...(list.length ? [col(list.flatMap((s, i) => [...(i ? [divider()] : []), serverRow(ctx, s, i)]), { borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: "hidden" })] : []),
        oneLine(ctx, d.command),
        divider(),
        overSsh(),
      ]),
    ],
  });
}
