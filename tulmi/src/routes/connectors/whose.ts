/**
 * WHOSE ACCOUNT A SIGN-IN IS ABOUT TO BE CONNECTED TO, said before it is.
 *
 * The browser that comes back from Google or GitHub has no X0 session: the signed state says who asked. Somebody who starts a sign-in
 * and sends its link to another person would get that person's Google in their own X0 Bot, so nothing is connected until the person in
 * front of the page has read which X0 account it goes to and pressed the button. The button is the same address with `ok`, a signature
 * over the code and the state, so the page can't be skipped by an address made up elsewhere.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { supabase } from "../../auth/supabase.js";
import { realEmail } from "../../auth/signInAddress.js";
import { stateKey } from "../../connectors/crypto.js";
import { ask } from "./connectors.js";

const signed = (code: string, state: string): string => createHmac("sha256", stateKey()).update(`connect-ok\n${code}\n${state}`).digest("base64url");

const sameText = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** "ma•••@gmail.com", "•••• 4321": enough to know one's own by. */
export function hintOf(u: { email?: string | null; phone?: string | null } | null | undefined): string | null {
  const email = realEmail(u?.email ?? undefined);
  if (email) { const [name = "", host = ""] = email.split("@"); return `${name.slice(0, 2)}•••@${host}`; }
  return u?.phone ? `•••• ${u.phone.slice(-4)}` : null;
}

/** The page to answer with first, or null when they have said yes (or there are no accounts here: a server with no Supabase). */
export async function whoseFirst(o: { url: string; code: string; state: string; ok: unknown; userId: string; what: string }): Promise<string | null> {
  const sb = supabase();
  if (!sb) return null;
  const ok = signed(o.code, o.state);
  if (typeof o.ok === "string" && sameText(o.ok, ok)) return null;
  const who = hintOf((await sb.auth.admin.getUserById(o.userId).catch(() => null))?.data?.user);
  const query = new URLSearchParams(o.url.slice(o.url.indexOf("?") + 1));
  query.set("ok", ok);
  return ask(
    `Connect ${o.what} to X0 Bot?`,
    `It will be connected to the X0 account ${who ?? "that asked for it"}. If that isn't yours, or you didn't start this in X0 Bot, close this page.`,
    `?${query.toString()}`, "Yes, connect",
  );
}
