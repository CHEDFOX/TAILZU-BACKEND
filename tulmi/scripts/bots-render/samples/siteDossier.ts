/**
 * WHAT X0 KNOWS OF A SITE, AND RESEARCHING AN ORDER, for the render check (screens/sites/dossier.ts, research.ts, order.ts,
 * orderCard.ts; docs/site-portrait.md): Riya on Amazon, asking for a phone charger.
 *
 * What the routes would send is written out here, since a render must not reach a site or a model; what is drawn is made from
 * it by the real screens, through the same checks every payload goes through.
 */
import { orderToken } from "../../../src/sites/history/token.js";
import type { OrderOption } from "../../../src/sites/history/types.js";
import type { DossierView } from "../../../src/sites/dossier/types.js";
import { PORTRAIT_NOW } from "./sitePortrait.js";

const API = "/v1/botsapp/bots/sites";
const AMAZON = "amazon.in";
const TALK = { slug: "talk", name: "Talk", color: "#4A535C" };

const IMG = (n: string): string => `https://m.media-amazon.com/images/I/x0-sample-${n}.jpg`;

/** The best pick, and two alternatives, as the research would hand them over. */
export const CHARGER_OPTIONS: OrderOption[] = [
  {
    site: AMAZON, place: "Ambrane", area: "", items: [{ name: "Ambrane 65W GaN Fast Charger with Type-C Cable", qty: 1 }], price: 1299, rating: 4.4, ratings: 9120,
    why: "Charges a phone and a laptop from one plug, and it is the best rated under your usual ₹1,500.",
    said: "Runs my phone and my laptop at once and it never gets hot. Four months in, still as good as new.", host: "reddit.com",
    caveat: "The cable is a little short for a bed with the socket far away", looked: "Compared 12 on Amazon · read 5 reviews",
    url: "https://www.amazon.in/dp/B0X0SAMPLE1", image: IMG("charger-65w"), best: true,
  },
  {
    site: AMAZON, place: "Mi", area: "", items: [{ name: "Mi 33W SonicCharge 3.0 Charger", qty: 1 }], price: 899, rating: 4.2, ratings: 15340,
    why: "Cheaper and good for a phone alone.", url: "https://www.amazon.in/dp/B0X0SAMPLE2", image: IMG("charger-33w"),
  },
  {
    site: AMAZON, place: "Anker", area: "", items: [{ name: "Anker 20W Nano PD Charger", qty: 1 }], price: 1499, rating: 4.5, ratings: 2210,
    why: "Smallest of the three.", url: "https://www.amazon.in/dp/B0X0SAMPLE3", image: IMG("charger-20w"),
  },
];

const turns = (did: Record<string, string>) => [
  { id: "r1", role: "me", text: "buy the best phone charger on amazon", at: PORTRAIT_NOW - 90_000, opens: [], approvals: [], paise: 0 },
  {
    id: "r2", role: "bot", text: "Finding the best phone charger on Amazon for you. I'm looking at what Amazon has, then at what people who bought it say.",
    at: PORTRAIT_NOW - 89_000, opens: [], approvals: [], paise: 0, by: TALK, did,
  },
];

/** Talk with a research in one state: "reading" (the unseen read of the search page), "reviewing", or "done" (the best pick). */
export function talkResearchApi(state: "reading" | "reviewing" | "done"): Record<string, unknown> {
  return {
    "GET /v1/botsapp/talk?limit=40&window=1": { session: "s-talk-1", people: [], commands: [{ name: "new", line: "Start a new thread" }], turns: turns({ research: "res1" }) },
    [`GET ${API}/research/res1`]: {
      research: {
        id: "res1", site: AMAZON, state, want: "phone charger",
        options: state === "done" ? CHARGER_OPTIONS : [], ...(state === "done" ? { looked: "Compared 12 on Amazon · read 5 reviews" } : {}),
        ...(state === "reading" ? { reader: { site: AMAZON, url: "https://www.amazon.in/s?k=phone+charger" } } : {}),
      },
    },
  };
}

/** The order screen's params for the best pick, and how they chose to pay. */
export const chargerParams = (pay?: "cod" | "online"): Record<string, string> => ({ o: orderToken(CHARGER_OPTIONS.slice(0, 1)), ...(pay ? { pay } : {}) });

/** What is known of Amazon for Riya: where it delivers, how she can pay, what she saved and has in the cart, what is mapped. */
export const AMAZON_DOSSIER: DossierView = {
  site: AMAZON, name: "Amazon", category: "shopping", kind: "shopping", signedIn: true, canSearch: true, readAt: Date.now() - 3_600_000,
  near: "Koramangala Bengaluru", deliversTo: "Home · Koramangala, Bengaluru", pays: ["cod", "upi", "card"],
  saved: [{ name: "Sony WH-CH520 Wireless Headphones" }, { name: "Kindle Paperwhite 16 GB", price: 13999 }, { name: "Philips Hue Smart Bulb" }, { name: "Instant Pot Duo" }],
  cart: [{ name: "Ambrane 65W GaN Fast Charger with Type-C Cable", price: 1299 }],
  places: [
    { kind: "orders", label: "Your Orders", url: "https://www.amazon.in/gp/css/order-history" }, { kind: "cart", label: "Cart", url: "https://www.amazon.in/gp/cart/view.html" },
    { kind: "addresses", label: "Your Addresses", url: "https://www.amazon.in/a/addresses" }, { kind: "returns", label: "Returns", url: "https://www.amazon.in/gp/css/returns/homepage.html" },
    { kind: "help", label: "Customer Service", url: "https://www.amazon.in/gp/help/customer/display.html" },
  ],
};

/** A site just connected: nothing known yet, and its first pages still to be read. */
export const NEW_DOSSIER: DossierView = { site: "myntra.com", name: "Myntra", category: "fashion", kind: "shopping", signedIn: true, canSearch: false };

const reader = (site: string, page: string) => ({ site, page, url: `https://www.${site}/` });

/** The site's page: with a portrait it also draws the card; here with no orders, so the card is the page. */
export const dossierApi = (d: DossierView, readers: ReturnType<typeof reader>[] = []): Record<string, unknown> => ({
  [`GET ${API}/dossier/${d.site}`]: { dossier: d, readers },
});

/** The connected sites, grouped by what they are. */
export const DOSSIER_GROUPS = {
  groups: [
    { category: "food", title: "Food", sites: [{ site: "swiggy.com", name: "Swiggy", category: "food", kind: "food", signedIn: true, canSearch: true }] },
    { category: "shopping", title: "Shopping", sites: [AMAZON_DOSSIER] },
    { category: "fashion", title: "Fashion", sites: [NEW_DOSSIER] },
  ],
  readers: [],
};
