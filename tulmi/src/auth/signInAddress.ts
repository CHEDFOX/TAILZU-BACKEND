/**
 * THE SIGN-IN ADDRESS OF A NUMBER-ONLY ACCOUNT (the computer's QR sign-in, auth/deviceLink.ts).
 *
 * Supabase makes a one-time sign-in for a computer only from an address (its admin API's magic link). An account that
 * signs in with its phone number has none, so the first time it approves a computer it is given one of its own: made from
 * its id on a domain with no mailbox, confirmed by the admin API (so no mail is sent), and used only to make that sign-in.
 * The number stays how the person signs in, everywhere. The address is never a person's: realEmail() turns it into no
 * address at all wherever the server reads one (resolveUser and the admin reads), so nothing shows it or mails it.
 */

/** The domain: nothing receives mail there. */
export const SIGNIN_ADDRESS_DOMAIN = "signin.x0bot.com";

/** The account's own sign-in address. */
export const signInAddressFor = (userId: string): string => `phone-${userId.toLowerCase()}@${SIGNIN_ADDRESS_DOMAIN}`;

/** Is this one of those addresses (not a person's)? */
export const isSignInAddress = (email: string | null | undefined): boolean =>
  typeof email === "string" && email.trim().toLowerCase().endsWith(`@${SIGNIN_ADDRESS_DOMAIN}`);

/** The person's own address: none when it is only a sign-in address. */
export const realEmail = (email: string | null | undefined): string | undefined =>
  typeof email === "string" && email && !isSignInAddress(email) ? email : undefined;
