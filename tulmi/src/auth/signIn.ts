/**
 * WHICH SIGN-IN A TOKEN IS OF. Every request of one app carries the session token of the one time somebody signed in there, renewed for as
 * long as it stays signed in: its `session_id` is the same throughout, and no other computer or phone has it. So it is that app on that
 * machine, with nothing asked of the app. `at`: when they signed in (the token's `amr`), or 0 when it does not say.
 *
 * Read off a token that was verified already (auth/supabase.ts resolveUser). Pure.
 */
export interface SignIn { id: string; at: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function signInOf(token: string | undefined): SignIn | null {
  const part = token?.split(".")[1];
  if (!part) return null;
  try {
    const o = JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")) as { session_id?: unknown; amr?: unknown };
    if (typeof o.session_id !== "string" || !UUID.test(o.session_id)) return null;
    // The first way they proved who they are is the sign-in; a second one (a code after a password) comes after it.
    const times = (Array.isArray(o.amr) ? o.amr : []).map((a) => (a as { timestamp?: unknown } | null)?.timestamp).filter((t): t is number => typeof t === "number" && t > 0);
    return { id: o.session_id.toLowerCase(), at: times.length ? Math.min(...times) * 1000 : 0 };
  } catch { return null; }
}
