/**
 * FINDING A SITE ON THE LIST (docs/sites.md "Finding a site"). The App-environment's search ("Create your app environment")
 * answers from the list alone (15 Dec 2026): searchSites (catalog.ts), the sites we have checked, found by name ("swiggy"), by
 * a slip of the keyboard, by what they sell, by their address, each with its own sign-in page. A name or an address that is
 * not on the list finds nothing: it is not signed in to (gate.ts siteAllowed). The web is not asked.
 *
 * THE ADDRESS IS ALWAYS SHOWN. Every row carries its host, which the screen draws under the name.
 */
import { searchSites, type SiteEntry } from "./catalog.js";

/** One row of the search's answer. `checked`: one of ours (the catalog and its directory), which every row now is. */
export interface FoundSite {
  id: string;
  name: string;
  host: string;
  signIn: string;
  category: string;
  checked: boolean;
  /** What a row says under the name: what the site is for ("Food delivery"), never its address (15 Dec 2026). */
  line: string;
}

/** What a kind of site is for, in the words under its name. */
const FOR: Readonly<Record<string, string>> = {
  Food: "Food delivery", Grocery: "Groceries, delivered fast", Shopping: "Shopping", Fashion: "Fashion",
  Pharmacy: "Medicines", Travel: "Travel", Stays: "Hotels and stays", Tickets: "Tickets", Parcels: "Parcels",
  Bills: "Bills", Finance: "Money", Streaming: "Shows, films and music",
};

/**
 * The line under a row's name: what the site is for, in words, and never its address (15 Dec 2026). A person picks a company
 * by its name; the address is what the list itself is sure of, so nobody has to read one (docs/sites.md).
 */
export const rowLine = (category: string): string => FOR[category] ?? (category && category !== "Website" ? category : "");

export const fromCatalog = (e: SiteEntry): FoundSite => ({
  id: e.id, name: e.name, host: e.host, signIn: e.signIn, category: e.category, checked: true, line: rowLine(e.category),
});

/**
 * THE SEARCH'S ANSWER, AS IT IS TYPED: the list's sites by name, by a slip of the keyboard, by what they sell or what kind of
 * site they are, by their address, the person's country's first (catalog.ts searchSites). Nothing that is not on the list.
 */
export function typedSites(q: string, country?: string): FoundSite[] {
  return searchSites(q, { ...(country ? { country } : {}) }).map(fromCatalog);
}
