/** THE DIRECTORY'S SITES OF INDIA (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const INDIA: readonly SiteEntry[] = [
  // ============================================================ India
  e("myntra", "Myntra", "myntra.com", "Fashion", ["IN"], 88),
  e("ajio", "AJIO", "ajio.com", "Fashion", ["IN"], 74),
  e("nykaa", "Nykaa", "nykaa.com", "Fashion", ["IN"], 76, { keywords: ["beauty", "makeup", "skincare", "cosmetics"] }),
  e("bigbasket", "BigBasket", "bigbasket.com", "Grocery", ["IN"], 76, { aliases: ["big basket", "bb"] }),
  e("blinkit", "Blinkit", "blinkit.com", "Grocery", ["IN"], 84, { aliases: ["grofers"], keywords: ["10 minute delivery", "instant"] }),
  e("zepto", "Zepto", "zeptonow.com", "Grocery", ["IN"], 82, { aliases: ["zeptonow"], keywords: ["10 minute delivery", "instant"] }),
  e("dominos-in", "Domino's", "dominos.co.in", "Food", ["IN"], 66, { aliases: ["dominos", "dominoes"], keywords: ["pizza"] }),
  e("oyo", "OYO", "oyorooms.com", "Stays", ["IN"], 66, { aliases: ["oyo rooms"] }),
  // ------------------------------------------------------------ India: more shops
  e("meesho", "Meesho", "meesho.com", "Shopping", ["IN"], 82),
  // ------------------------------------------------------------ India: food
  e("pizzahut-in", "Pizza Hut", "pizzahut.co.in", "Food", ["IN"], 50, { keywords: ["pizza"] }),
  e("mcdonalds-in", "McDonald's", "mcdelivery.co.in", "Food", ["IN"], 50, { aliases: ["mcdonalds", "mcd", "mcdelivery"], keywords: ["burger"] }),
  // ------------------------------------------------------------ India: health
  // ------------------------------------------------------------ India: travel and stays
  e("taj", "Taj Hotels", "tajhotels.com", "Stays", ["IN"], 40, { aliases: ["taj", "ihcl"] }),
  // ------------------------------------------------------------ India: bills, utilities, money
  // ------------------------------------------------------------ India: government
  // ------------------------------------------------------------ India: learning, streaming, parcels, news
];
