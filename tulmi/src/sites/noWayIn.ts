/**
 * WHAT IS SAID OF A SITE THERE IS NO GETTING INTO, in place of opening it (docs/sites.md "Any site, looked at first").
 *
 *   leadsNowhere(way)        it has no sign-in, or no site is there: nobody is taken to it
 *   nowhereNote(way)         one line, for its row in the search
 *   nowhereScreen(way, …)    a title and a line, for the screen that would have opened it
 *   lookedAt(rows, …)        the search's rows with that known of each: opening on its sign-in, or saying why there is nothing to add
 */
import { catalogFor } from "./catalog.js";
import { fromCatalog, nameOfHost, type FoundSite } from "./find.js";
import { isFront, signInOf } from "./known.js";
import { wayIn, wayKnown, type WayIn } from "./signInFind.js";

export type Nowhere = Extract<WayIn, { is: "none" | "nothing" }>;
export const leadsNowhere = (w: WayIn | undefined): w is Nowhere => w?.is === "none" || w?.is === "nothing";

export function nowhereNote(w: Nowhere): string {
  if (w.is === "none") return w.app ? "Only in its own app, so there's nothing to sign in to here." : "No sign-in here, so there's nothing to add. Just ask X0 about it.";
  return { sale: "This address is for sale. There's no site here.", soon: "This site isn't open yet.", bare: "There's no site at this address yet." }[w.why];
}

export function nowhereScreen(w: Nowhere, name: string, site: string): { title: string; body: string } {
  if (w.is === "none") {
    return w.app
      ? { title: `${name} is only in its app`, body: `It has no sign-in on the web, so there's nothing to add here.` }
      : { title: "Nothing to sign in to", body: `${site} has no sign-in, so there's nothing to add. X0 can still read it for you: just ask. If you know its sign-in page, search for that address.` };
  }
  return {
    sale: { title: "There's no site here", body: `${site} is for sale. Check how it is spelt.` },
    soon: { title: "Not open yet", body: `${site} says it is still on its way.` },
    bare: { title: "There's no site here", body: `Nobody has put a site at ${site} yet. Check how it is spelt.` },
  }[w.why];
}

/** How many of a search's rows are looked at while they wait; the rest say what is known of them already. */
const LOOK_AT = 3;

export async function lookedAt(rows: readonly FoundSite[], o: { look: boolean; waitMs?: number }): Promise<FoundSite[]> {
  const way = (host: string, i: number): Promise<WayIn | undefined> => (o.look && i < LOOK_AT ? wayIn(host, { ...(o.waitMs ? { waitMs: o.waitMs } : {}) }) : Promise.resolve(wayKnown(host)));
  const out = await Promise.all(rows.map(async (r, i): Promise<FoundSite> => {
    // An address typed whole is the one they mean, and a row that already says nothing is there is not looked at.
    if (!r.signIn || !isFront(r.host, r.signIn)) return r;
    let row = r, w = await way(r.host, i);
    if (w?.is === "moved") {
      const { to } = w, listed = catalogFor(to);
      row = { ...(listed ? fromCatalog(listed) : { id: `site:${to}`, name: nameOfHost(to), host: to, signIn: signInOf(to), category: "Website", checked: false, line: to }), note: `${r.host} is ${to} now.` };
      w = isFront(to, row.signIn) ? await way(to, i) : undefined;
    }
    if (w?.is === "signin") return { ...row, signIn: w.url };
    return leadsNowhere(w) ? { ...row, signIn: "", note: nowhereNote(w) } : row;
  }));
  return out.filter((r, i) => out.findIndex((x) => x.host === r.host) === i);
}
