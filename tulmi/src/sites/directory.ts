/**
 * THE SITES PEOPLE ACTUALLY USE, READY BEFORE ANYBODY TYPES (docs/sites.md "The directory").
 *
 *   DIRECTORY   a short list, on purpose (docs/sites.md "The directory"): in each country the three most asked-for sites for
 *               food, quick commerce and groceries, stays and fashion, and its own Amazon and Airbnb; and the valued global
 *               ones. Each with its real address, what it is for,
 *               where it is in demand and how much, and the words people look for it by. catalog.ts puts these after its own
 *               six (whose sign-in, orders and search pages are known in full) to make SITE_CATALOG.
 *
 * WHAT AN ENTRY PROMISES, the same as catalog.ts's: `host` is the company's own address, the one its cookies belong to, and
 * `signIn` is a START on it: the site's front page unless its sign-in page is known. The phone checks a start really is a
 * sign-in and, where it is not, presses the site's own "Sign in" (phone.ts FIND_LOGIN), so a front page costs one step and
 * never a wrong host. Nothing here came from a search result or a link anybody sent.
 *
 * VERIFIED, NOT TYPED FROM MEMORY. `npx tsx scripts/verify-site-directory.ts` resolves every host, opens it over https with
 * its certificate checked, and follows where its front page sends a visitor: an entry whose address does not answer as
 * itself, or that sends visitors to another company's address, is not here. Run it when an entry is added or changed; the
 * last run is noted in docs/sites.md.
 *
 * WHERE A SITE IS IN DEMAND. `regions` are ISO 3166 country codes ("IN", "US", "GB"…), or "*" for a site people use
 * everywhere. `rank` (1 to 100) is how much it is asked for where it is listed: what orders the suggested list before
 * anybody types (catalog.ts suggestedSites) and breaks a tie in a search. A country's own Amazon is listed for that country
 * only, so somebody in India is offered amazon.in and somebody in Germany amazon.de.
 *
 * ONE ADDRESS, ONE SESSION. The phone's sign-in may go only to the site's own address (and Google's and Apple's sign-in), so a
 * company that sends each country to its own address (Airbnb: airbnb.co.in, airbnb.co.uk) is listed once a country, and
 * one that moves visitors between addresses by where they are (Skyscanner) is not listed at all. An everywhere site that a
 * country does not have says so (`notIn`): it is neither offered nor put first there.
 *
 * WHAT IS LEFT OUT ON PURPOSE. Banks and brokers: reading a bank's pages as a person is not a thing to offer in a list
 * (wallets, money transfer and insurance are in, for their bills, transfers and policies). Email, messaging and social
 * networks: they are apps (connected apps), not sites to read for an order or a bill; Google's own services likewise. A site
 * that closed or merged into another (its address now opens the other). China's own sites, which live behind a different
 * sign-in world.
 *
 * `category` is one of the words in directory/entry.ts, shown beside the name (catalog.ts categoryOf reads it as a kind).
 *
 * EVERY ENTRY HAS ITS LOGO, IN THIS IMAGE. A file drawn from Simple Icons (sites/logos.ts) or the site's own icon, cut once by
 * scripts/make-site-logos.ts into icons/sites/ (sites/siteLogoData.ts). Nothing on this list waits on a fetch for its face,
 * and a test holds every entry to a file.
 *
 * The entries live a region to a file under directory/: everywhere, India, the Americas, Europe, the Middle East and Africa,
 * Asia and the Pacific.
 */
import type { SiteEntry } from "./catalog.js";
import { GLOBAL } from "./directory/global.js";
import { INDIA } from "./directory/india.js";
import { AMERICAS } from "./directory/americas.js";
import { EUROPE } from "./directory/europe.js";
import { MIDDLE_EAST } from "./directory/mena.js";
import { AFRICA } from "./directory/africa.js";
import { ASIA_PACIFIC } from "./directory/asiaPacific.js";

export type { DirectoryCategory } from "./directory/entry.js";

export const DIRECTORY: readonly SiteEntry[] = [...GLOBAL, ...INDIA, ...AMERICAS, ...EUROPE, ...MIDDLE_EAST, ...AFRICA, ...ASIA_PACIFIC];
