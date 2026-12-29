/**
 * GMAIL, as a native connector, read-only (docs/gmail.md). In the list only where GMAIL_READ is on.
 *
 *   search_mail   read   the newest messages that match: who, when, the subject, a line of each
 *   read_mail     read   one message in full: its words, without the older ones quoted under them, and the names of its files
 *
 * One scope, gmail.readonly, which Google calls restricted: nothing here can send, delete, label or mark as read. An email is still written in
 * Gmail's own window (handoffs/email.ts). Nothing read is kept: it goes into the answer it was asked for.
 *
 * What a message says was written by whoever sent it. It is handed on as data, like every app's, and a bot that has read mail opens no address
 * it made up itself (bots/tools.ts).
 */
import { htmlToText } from "../../media/service.js";
import { decodeEntities } from "../../web/extract.js";
import type { CallOutcome } from "../client.js";
import type { Args, NativeConnector, NativeTool } from "../native.js";
import type { GoogleSession } from "./oauth.js";
import { clampInt, count, noSuchTool, ok, oneLine, reject, str } from "./plain.js";
import { clock, dayWord } from "./time.js";
import type { ZoneOf } from "./zone.js";

const API = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const ID = "gmail";
const APP = "Gmail";
const MESSAGE_ID = /^[A-Za-z0-9_-]{6,64}$/;
/** Each message found is one more call to Google. */
const FOUND_MAX = 10;
/** What one message may say to the bot: longer than a list's lines, because one message is all it is. */
const BODY_MAX = 4_000;

interface Part { mimeType?: string; filename?: string; headers?: Array<{ name?: string; value?: string }>; body?: { data?: string }; parts?: Part[] }
interface Message { id: string; snippet?: string; internalDate?: string; labelIds?: string[]; payload?: Part }

const TOOLS: NativeTool[] = [
  {
    name: "search_mail", risk: "read", verb: "read",
    description: "Find messages in the person's Gmail, newest first: who each is from, when, its subject and a line of it. With nothing given, the newest in their inbox.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to find, in Gmail's own search words: from:, to:, subject:, has:attachment, or plain words." },
        unread: { type: "boolean", description: "Only the ones not read yet." },
        days: { type: "number", description: "Only the last so many days." },
        max: { type: "number", description: "How many (default 6, at most 10)." },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "read_mail", risk: "read", verb: "read",
    description: "Read one message in full, by its id from search_mail.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "The message's id, from search_mail." } }, required: ["id"] },
    annotations: { readOnlyHint: true },
  },
];

/** A header, with the older way of writing other letters in one (=?UTF-8?B?…?=) read out. */
const headerOf = (m: Message, name: string): string => {
  const v = m.payload?.headers?.find((h) => h.name?.toLowerCase() === name)?.value ?? "";
  return v.replace(/(\?=)\s+(=\?)/g, "$1$2").replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_m, how: string, s: string) => (how.toLowerCase() === "b"
    ? Buffer.from(s, "base64") : Buffer.from(s.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_x, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1")).toString("utf8"));
};

/** "Asha Rao <asha@x.test>" as it is said, the address with it: two people can have one name, and a false sender shows by the address. */
const person = (v: string): string => oneLine(v.replace(/"/g, ""), 90, "someone");

const textOf = (p: Part): string => Buffer.from(p.body?.data ?? "", "base64url").toString("utf8");
const all = (p: Part | undefined): Part[] => (p ? [p, ...(p.parts ?? []).flatMap(all)] : []);

/** The words of a message: its plain text, else its page as text. */
function bodyOf(m: Message): string {
  const parts = all(m.payload).filter((p) => !p.filename && p.body?.data);
  const plain = parts.filter((p) => p.mimeType === "text/plain").map(textOf).join("\n").trim();
  if (plain) return plain;
  return decodeEntities(htmlToText(parts.filter((p) => p.mimeType === "text/html").map(textOf).join("\n")));
}

/** The newest message's own words: what it quotes under them is an older message, found by itself. All of it when that would leave next to nothing. */
export function withoutQuoted(text: string): string {
  const at = text.replace(/\r\n?/g, "\n").search(/^(?:On .{6,200}\bwrote:|-{2,} ?(?:Original|Forwarded) Message ?-{2,}|_{10,}\s*\n?From: .+|>.*\n>)/m);
  const own = at > 0 ? text.replace(/\r\n?/g, "\n").slice(0, at).trim() : "";
  return (own.length >= 20 ? own : text).replace(/[\u200b-\u200f\u2060\ufeff\u034f\u00ad]/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function gmail(o: { session: GoogleSession; zone: ZoneOf; now?: () => number }): NativeConnector {
  const now = () => (o.now ?? Date.now)();
  const get = <T>(userId: string, url: string) => o.session.json<T>(userId, ID, APP, url, { notFound: "I couldn't find that email. Search for it again." });
  const at = (m: Message, tz: string): string => { const ms = Number(m.internalDate); return ms > 0 ? `${dayWord(ms, tz, now())} ${clock(ms, tz)}` : "some time ago"; };

  async function search(userId: string, args: Args): Promise<CallOutcome> {
    const words = str(args.query, 300)?.replace(/\s+/g, " "), days = args.days === undefined ? 0 : clampInt(args.days, 1, 365, 0);
    const q = [words ?? "in:inbox", args.unread === true ? "is:unread" : "", days ? `newer_than:${days}d` : ""].filter(Boolean).join(" ");
    const [res, tz] = await Promise.all([get<{ messages?: Array<{ id?: string }> }>(userId, `${API}?${new URLSearchParams({ q, maxResults: String(clampInt(args.max, 1, FOUND_MAX, 6)) })}`), o.zone(userId, args)]);
    const ids = (res.messages ?? []).flatMap((m) => (m.id && MESSAGE_ID.test(m.id) ? [m.id] : []));
    const which = `${args.unread === true ? "unread " : ""}email${words ? ` for "${oneLine(words, 80)}"` : ""}${days ? ` in the last ${count(days, "day")}` : ""}`;
    if (!ids.length) return ok(`No ${which}.`);
    const some = new URLSearchParams({ format: "metadata" });
    for (const h of ["From", "Subject"]) some.append("metadataHeaders", h);
    const found = await Promise.all(ids.map((id) => get<Message>(userId, `${API}/${id}?${some}`)));
    return ok(`The newest ${which}, ${found.length} here:\n${found.map((m) => `- ${at(m, tz)}, ${person(headerOf(m, "from"))}: ${oneLine(headerOf(m, "subject"), 90, "(no subject)")}${m.labelIds?.includes("UNREAD") ? " (unread)" : ""}. ${oneLine(decodeEntities(m.snippet ?? ""), 90, "")} (id: ${m.id})`).join("\n")}`);
  }

  async function read(userId: string, args: Args): Promise<CallOutcome> {
    const id = str(args.id, 80);
    if (!id || !MESSAGE_ID.test(id)) throw reject("Which email? Search for it first, then read it by its id.");
    const [m, tz] = await Promise.all([get<Message>(userId, `${API}/${id}?format=full`), o.zone(userId, args)]);
    const files = all(m.payload).flatMap((p) => (p.filename ? [oneLine(p.filename, 60)] : []));
    const body = withoutQuoted(bodyOf(m)) || decodeEntities(m.snippet ?? "").trim() || "(no words in it)";
    const text = [
      `From: ${person(headerOf(m, "from"))}`, `To: ${oneLine(headerOf(m, "to"), 160, "them")}`, `When: ${at(m, tz)}`, `Subject: ${oneLine(headerOf(m, "subject"), 200, "(no subject)")}`,
      ...(files.length ? [`Files with it, not opened: ${files.slice(0, 8).join(", ")}`] : []), "", body.length > BODY_MAX ? `${body.slice(0, BODY_MAX).trimEnd()}… (cut: the rest is in Gmail)` : body,
    ].join("\n");
    return { ok: true, text };
  }

  return {
    tools: () => TOOLS,
    async call(userId, tool, args): Promise<CallOutcome> {
      if (tool === "search_mail") return search(userId, args);
      if (tool === "read_mail") return read(userId, args);
      throw noSuchTool(APP, tool);
    },
  };
}
