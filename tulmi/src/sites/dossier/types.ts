/**
 * WHAT IS KEPT OF A SITE FOR A PERSON (docs/sites.md "Knowing the site").
 *
 * The pages of a connected site worth reading from time to time, and the little each one teaches: where it delivers to,
 * which ways they can pay, what they saved and what is in their cart. Never a street line, a name, a phone number or a
 * card: an address keeps its label, area, city and postal code, and nothing else.
 */
import type { SiteCategory } from "../known.js";
import type { SiteKind } from "../history/kinds.js";

export const DOSSIER_PAGES = ["home", "addresses", "payments", "saved", "cart"] as const;
export type DossierPage = (typeof DOSSIER_PAGES)[number];

export interface SiteAddress { label?: string; area?: string; city?: string; pin?: string; default?: true }
export type PayWay = "cod" | "upi" | "card" | "netbanking" | "wallet" | "emi" | "giftcard";
export interface SavedItem { name: string; price?: number }

export interface SiteFacts {
  /** At most 6. Never a street line, a name or a phone. */
  addresses?: SiteAddress[];
  /** Which ways the site showed, by rules. Never a number. */
  pays?: PayWay[];
  /** Wishlist, at most 30. */
  saved?: SavedItem[];
  /** What is in the cart now, at most 20. */
  cart?: SavedItem[];
  /** "Koramangala Bengaluru": said by the person when no address was known (80 at most). */
  near?: string;
}

export interface PageMark { readAt?: number; hash?: string; outcome?: "learned" | "same" | "empty" | "signed_out" | "failed" }
export interface Dossier { site: string; facts: SiteFacts; marks: Partial<Record<DossierPage, PageMark>>; updatedAt?: number }

/** A page this phone should read now, unseen. */
export interface TraceReader { site: string; page: DossierPage; url: string }

/** Everything known of one site for one person, assembled for a screen or a bot. */
export interface DossierView {
  site: string;
  name: string;
  category: SiteCategory | "unknown";
  kind: SiteKind;
  signedIn: boolean;
  needsSignIn?: boolean;
  /** The default address's "area city", else what they said. */
  near?: string;
  /** "Home · Koramangala, Bengaluru". */
  deliversTo?: string;
  pays?: PayWay[];
  saved?: SavedItem[];
  cart?: SavedItem[];
  places?: Array<{ kind: string; label: string; url: string }>;
  /** The site's search address is known. */
  canSearch: boolean;
  /** The newest of the marks. */
  readAt?: number;
}
