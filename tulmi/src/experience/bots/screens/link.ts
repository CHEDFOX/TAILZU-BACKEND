/**
 * LINK A COMPUTER (bots.link): the phone's side of signing in on a computer with the phone (docs/bots-gaps.md item 16;
 * the window's side is its sign-in's QR panel, DeskLinkSignIn, firstRun.ts).
 *
 *   bots.link            You › Link a computer: how it goes (the phone's camera opens the computer's QR code), and the
 *                        typed way for a phone that cannot scan: the 8-letter code under the QR. Continue opens the
 *                        page below with that code. In the window, only the typed way, for Xode in a terminal.
 *   bots.link?l=<token>  where the QR's link lands (https://app.x0bot.com/s/bots.link?l=…, a link the app claims)
 *   bots.link?c=<code>   the same, from the typed code
 *                        "Sign in on <computer>?": which computer, when it asked, which account it signs in as, and
 *                        Approve / Not me. Approved, the computer signs itself in a moment later.
 *                        For Xode in a terminal (kind "cli", `xode login`; docs/xode-cli.md) it says so plainly: "Xode in the
 *                        terminal on <computer>", that it can work on the person's projects from there, and that it can be
 *                        removed any time in Settings (Terminal sign-ins, screens/you/devicesPage.ts). The window can approve
 *                        a terminal too; a window's own sign-in is still the phone's to approve.
 *
 *                        For a server (kind "server", `xode server connect`; docs/servers.md) it asks "Connect <server>?" and says
 *                        what a yes lets X0 do there. The window can approve one too.
 *
 * Reads POST /v1/auth/link/view; writes POST /v1/auth/link/approve and /deny (routes/account/deviceLink.ts). The token or code
 * travels in the bodies only.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../shared/types/sdui.js";
import {
  blip, box, C, call, col, FACE, icon, listCard, listRow, meta, open, page, primaryButton, row, SCREENS, secondaryButton, seq,
  text, title, toTab, when, type BotsCtx,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";

/** POST /v1/auth/link/view, as this page reads it. */
export interface LinkData {
  /** What is asking: the desktop app's window, Xode in a terminal, or a server to be connected. Absent from an older server: the window. */
  kind?: "app" | "cli" | "server";
  deviceName: string;
  platform: "mac" | "windows" | "linux" | "";
  status: "pending" | "approved" | "denied" | "used" | "expired";
  createdAt: number;
  expiresAt: number;
  /** The account can approve: any real account (one with an address or a number; a number-only one is given a sign-in address). */
  canApprove: boolean;
  /** Which account the computer would be signed in as. */
  account?: string;
}

const setState = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value });
const toast = (message: string): ActionSpec => ({ kind: "toast", message, tone: "error" } as ActionSpec);
/** Continue with the typed code, once there is one (Terminal sign-ins takes a code the same way). */
export const withCode: ActionSpec = { kind: "condition", if: { falsy: "code" }, then: toast("Type the code from your computer first"), else: open(SCREENS.link, { c: "$state.code" }) } as ActionSpec;

/** The request this page is about, as the routes take it: the QR's token, or the typed code. */
function refOf(ctx: BotsCtx): { token: string } | { code: string } | null {
  const l = ctx.params.l, c = ctx.params.c;
  if (typeof l === "string" && /^[A-Za-z0-9_-]{43}$/.test(l)) return { token: l };
  if (typeof c === "string" && c.trim()) return { code: c.trim().slice(0, 16) };
  return null;
}

const SYSTEM: Record<string, string> = { mac: "Mac", windows: "Windows", linux: "Linux" };

function askedAgo(ctx: BotsCtx, at: number): string {
  const min = Math.floor(Math.max(0, ctx.live.now - at) / 60_000);
  return min < 1 ? "just now" : min === 1 ? "1 min ago" : min < 60 ? `${min} min ago` : "over an hour ago";
}

/** One small step: its number in a ring, its words. */
const step = (n: number, words: string): Node => row([
  box([text(String(n), { size: 12, weight: 600, lineHeight: 14 })], {
    width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }),
  text(words, { size: 15, lineHeight: 21, style: { flexShrink: 1 } }),
], { gap: 12 });

/** Where to go once it is answered: a link may have opened this page alone, so Home rather than back. */
const finish: ActionRef = toTab("talk");

// ----------------------------------------------------------------- You › Link a computer

/** The typed code's field, into state `code`; Enter continues. */
export function codeField(): Node {
  const field: Node = {
    type: "TextField", id: "link.code", bind: { value: "code" },
    props: {
      placeholder: "K7Q4-2MXP", placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: 44, color: C.ink, autoCapitalize: "characters", autoCorrect: false, returnKeyType: "go", maxLength: 12,
    },
    on: { onSubmit: withCode },
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.mono, fontSize: 18,
      letterSpacing: 2, color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
    },
  };
  return row([field], { borderWidth: 1.5, borderColor: C.ink, borderRadius: 14, paddingHorizontal: 14, minHeight: 52 });
}

function howTo(ctx: BotsCtx) {
  const desk = ctx.client === "desktop";
  return page(ctx, {
    back: true, nav: "settings", title: "Link a computer", gap: 20, state: { code: "" },
    body: [
      col([
        title("Link a computer"),
        text(desk ? "Signing in on another computer is done from your phone." : "Sign in on your computer without typing anything.", { size: 15, lineHeight: 22, color: C.grey70 }),
      ], { gap: 6 }),
      col([
        step(1, "On the computer, open X0 Bot. Its sign-in shows a code."),
        step(2, "Point this phone's camera at the code."),
        step(3, "Tap Approve here. The computer signs itself in."),
      ], { gap: 14 }),
      desk
        ? col([
          text("Signing in Xode in a terminal? Type its code", { size: 15, weight: 600, lineHeight: 20 }),
          meta("It's the 8 letters and numbers xode login shows.", { size: 13, lineHeight: 18 }),
          codeField(),
        ], { gap: 8 })
        : col([
          text("No camera? Type the code", { size: 15, weight: 600, lineHeight: 20 }),
          meta("It's the 8 letters and numbers under the code on the computer, or the one xode login shows.", { size: 13, lineHeight: 18 }),
          codeField(),
        ], { gap: 8 }),
    ],
    footer: [primaryButton("Continue", withCode, { wide: !desk })],
  });
}

// ----------------------------------------------------------------- Sign in on <computer>?

function gone(ctx: BotsCtx, head: string, words: string) {
  return page(ctx, {
    back: ctx.params.l ? finish : true, title: "Link a computer", gap: 18,
    body: [
      box([blip("think", 120)], { alignItems: "center", paddingTop: 12 }),
      col([title(head, { align: "center" }), text(words, { size: 15, lineHeight: 22, color: C.grey70, align: "center" })], { gap: 8, alignItems: "center" }),
    ],
    footer: [secondaryButton("Done", finish, { wide: true })],
  });
}

/** What the page says, for each thing that can ask. */
interface Says { ask: string; means?: string; what: string; whose: string; onlyIf: string; done: string; next: string; no: string; noMore: string }
const WINDOW_SAYS = (name: string): Says => ({
  ask: `Sign in on ${name}?`, what: "Computer", whose: "Signs in as",
  onlyIf: "Approve only if you're at this computer and signing in right now.",
  done: `Signed in on ${name}`, next: "It's ready on the computer in a moment. You can sign it out from its Settings.",
  no: "Okay, it stays signed out", noMore: "Nothing was shared with that computer.",
});
const CLI_SAYS = (name: string): Says => ({
  ask: `Xode in the terminal on ${name}`, means: "It can work on your projects from that terminal. You can remove it any time in Settings.",
  what: "Terminal on", whose: "Signs in as", onlyIf: "Approve only if you just ran xode login yourself.",
  done: `Xode is signed in on ${name}`, next: "Go back to your terminal. You can remove it any time in Settings, Terminal sign-ins.",
  no: "Okay, it stays signed out", noMore: "Nothing was shared with that terminal.",
});
const SERVER_SAYS = (name: string): Says => ({
  ask: `Connect ${name}?`, means: "X0 can look around that server, and make changes there after your yes to each one. You can remove it any time in Connected apps, My servers.",
  what: "Server", whose: "Connects to", onlyIf: "Approve only if you just ran the line on that server yourself.",
  done: `${name} is connected`, next: "It's ready in a moment. Ask X0 how it's doing.",
  no: "Okay, it isn't connected", noMore: "Nothing on that server changed.",
});

function approve(ctx: BotsCtx, d: LinkData, ref: { token: string } | { code: string }) {
  const name = d.deviceName;
  const system = SYSTEM[d.platform] ?? "Computer";
  const cli = d.kind === "cli";
  const say = d.kind === "server" ? SERVER_SAYS(name) : cli ? CLI_SAYS(name) : WINDOW_SAYS(name);
  const decided: ActionRef = { kind: "refresh" };
  const yes = call("POST", "/v1/auth/link/approve", ref, {
    ok: setState("done", "approved"),
    fail: seq(toast("Couldn't approve that. Show a new code on your computer and try again."), decided),
  });
  const no = call("POST", "/v1/auth/link/deny", ref, {
    ok: setState("done", "denied"),
    fail: seq(toast("Couldn't send that. Try again."), decided),
  });
  const asking = { falsy: "done" } as const;
  return page(ctx, {
    back: ctx.params.l ? finish : true, title: "Link a computer", gap: 18, state: { done: "" },
    body: [
      when(asking, col([
        box([blip("needs", 112)], { alignItems: "center", paddingTop: 4 }),
        col([
          title(say.ask, { align: "center" }),
          text(`${system} · asked ${askedAgo(ctx, d.createdAt)}`, { size: 15, lineHeight: 22, color: C.grey70, align: "center" }),
          ...(say.means ? [text(say.means, { size: 15, lineHeight: 22, align: "center" })] : []),
        ], { gap: 6, alignItems: "center" }),
        listCard([
          listRow({ label: say.what, value: name, chevron: false }),
          ...(d.account ? [listRow({ label: say.whose, value: d.account, chevron: false })] : []),
        ]),
        row([
          icon("shield", { size: 18, color: C.grey70 }),
          text(`${say.onlyIf} X0 Bot never asks for this in a message or a call.`, {
            size: 13, lineHeight: 19, color: C.grey70, style: { flexShrink: 1 },
          }),
        ], { gap: 10, alignItems: "flex-start" }),
      ], { gap: 18 })),
      when({ eq: ["done", "approved"] }, col([
        box([blip("done", 120)], { alignItems: "center", paddingTop: 12 }),
        col([
          title(say.done, { align: "center" }),
          text(say.next, { size: 15, lineHeight: 22, color: C.grey70, align: "center" }),
        ], { gap: 8, alignItems: "center" }),
      ], { gap: 18 })),
      when({ eq: ["done", "denied"] }, col([
        box([blip("hello", 120)], { alignItems: "center", paddingTop: 12 }),
        col([
          title(say.no, { align: "center" }),
          text(say.noMore, { size: 15, lineHeight: 22, color: C.grey70, align: "center" }),
        ], { gap: 8, alignItems: "center" }),
      ], { gap: 18 })),
    ],
    footer: [
      when(asking, col([primaryButton("Approve", yes, { wide: true }), secondaryButton("Not me", no, { wide: true })], { gap: 10 })),
      when({ truthy: "done" }, primaryButton("Done", finish, { wide: true })),
    ],
  });
}

function link(ctx: BotsCtx, d: LinkData | undefined) {
  const ref = refOf(ctx);
  if (!ref) return howTo(ctx);
  if (!d) {
    return "code" in ref
      ? gone(ctx, "That code didn't work", "Check the code on your computer and type it again. It changes every few minutes.")
      : gone(ctx, "We couldn't find that sign-in", "Show a new code on your computer and scan it again.");
  }
  const cli = d.kind === "cli";
  const server = d.kind === "server";
  // The window can approve a terminal or a server; another window's sign-in is the phone's to approve.
  if (ctx.client === "desktop" && !cli && !server) {
    return gone(ctx, "Approve it on your phone", "Signing in on a computer is approved from X0 Bot on your phone.");
  }
  const expired = d.status === "expired" || (d.status === "pending" && d.expiresAt <= ctx.live.now);
  if (expired) {
    return gone(ctx, "This code ran out", server ? "Codes last 5 minutes. Run the line on your server again for a new one." : cli ? "Codes last 5 minutes. Run xode login again for a new one." : "Codes last 5 minutes. Show a new one on your computer and scan it again.");
  }
  if (d.status === "approved" || d.status === "used") return gone(ctx, "Already approved", server ? `${d.deviceName} is connected.` : cli ? `Xode is signed in on ${d.deviceName}.` : `${d.deviceName} is signed in.`);
  if (d.status === "denied") {
    return gone(ctx, "You said not you", server ? "That server isn't connected. Run the line on it again to try again." : cli ? "That terminal stays signed out. Run xode login again to try again." : "That computer stays signed out. Show a new code there to try again.");
  }
  if (!d.canApprove) {
    return cli || server
      ? gone(ctx, "This account can't approve it", "Sign in to X0 Bot with your own account, then try again.")
      : gone(ctx, "This account can't approve it", "Sign in to X0 Bot on this phone with your own account, then scan the code again.");
  }
  return approve(ctx, d, ref);
}

export const linkScreens: BotsScreen[] = [
  screen<LinkData>({
    id: SCREENS.link,
    load: async (ctx, deps) => {
      const ref = refOf(ctx);
      if (!ref) throw new Error("nothing to read");
      return deps.api<LinkData>("POST", "/v1/auth/link/view", ref);
    },
    build: link,
  }),
];
