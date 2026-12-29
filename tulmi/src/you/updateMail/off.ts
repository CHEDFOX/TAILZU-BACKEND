/**
 * THE UPDATE MAIL'S WAY OUT, and the envelope that carries it (docs/update-mail.md).
 *
 *   offLink(userId)         the link that turns the mail off without signing in: the mail's last line, and its List-Unsubscribe
 *   offUser(t)              who a link was signed for; null when it isn't one of ours
 *   updateEnvelope(userId)  what an update mail goes out with besides its words: who it is from, and the mail app's own Unsubscribe
 *
 * The link has no end: somebody may turn it off from a mail they kept for a year. It can do that one thing and nothing else, and its key is
 * derived from the server's service key for this alone, so no other signed link of ours can stand in for it.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { getConfig } from "../../config.js";

/** The outbox's kind for it (botsBots/mail.ts). */
export const UPDATE_MAIL = "update_mail";
export const UPDATE_OFF_PATH = "/v1/you/mail/off";

const UUIDISH = /^[A-Za-z0-9_-]{1,64}$/;

function sign(userId: string): string | null {
  const secret = getConfig().SUPABASE_SERVICE_KEY;
  if (!secret) return null;
  const key = createHmac("sha256", secret).update("x0-update-mail-off-v1").digest("hex");
  return createHmac("sha256", key).update(userId).digest("base64url").slice(0, 32);
}

/** Null when the server has nothing to sign it with: then no mail goes either (send.ts), since it could not be turned off. */
export function offLink(userId: string, origin = process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"): string | null {
  const sig = UUIDISH.test(userId) ? sign(userId) : null;
  return sig ? `${origin.replace(/\/+$/, "")}${UPDATE_OFF_PATH}?t=${userId}.${sig}` : null;
}

export function offUser(t: unknown): string | null {
  const [userId, sig, more] = typeof t === "string" ? t.split(".") : [];
  if (!userId || !sig || more !== undefined || !UUIDISH.test(userId)) return null;
  const want = Buffer.from(sign(userId) ?? ""), got = Buffer.from(sig);
  return want.length > 0 && want.length === got.length && timingSafeEqual(want, got) ? userId : null;
}

/** The sender, and one-click unsubscribe (RFC 8058): Gmail, Apple Mail and Outlook draw it beside the sender's name. */
export function updateEnvelope(userId: string): { from: string; headers?: Record<string, string> } {
  const link = offLink(userId);
  return {
    from: getConfig().UPDATE_MAIL_FROM,
    ...(link ? { headers: { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  };
}
