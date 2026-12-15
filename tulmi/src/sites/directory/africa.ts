/** THE DIRECTORY'S SITES OF AFRICA SOUTH OF EGYPT AND THE MAGHREB (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const AFRICA: readonly SiteEntry[] = [
  // ============================================================ Nigeria
  e("chowdeck", "Chowdeck", "chowdeck.com", "Food", ["NG"], 54),
  // ============================================================ Kenya
  e("naivas", "Naivas", "naivas.online", "Grocery", ["KE"], 46, { signIn: "https://naivas.online/" }),
  // ============================================================ South Africa
  e("amazon-za", "Amazon", "amazon.co.za", "Shopping", ["ZA"], 70, { search: "https://www.amazon.co.za/s?k={q}" }),
  e("checkers", "Checkers Sixty60", "checkers.co.za", "Grocery", ["ZA"], 72, { aliases: ["checkers", "sixty60"] }),
  e("pnp", "Pick n Pay", "pnp.co.za", "Grocery", ["ZA"], 66, { aliases: ["pick n pay", "pnp"] }),
  e("woolworths-za", "Woolworths", "woolworths.co.za", "Grocery", ["ZA"], 62, { aliases: ["woolies"] }),
  e("superbalist", "Superbalist", "superbalist.com", "Fashion", ["ZA"], 48),
  e("mrd", "Mr D", "mrd.com", "Food", ["ZA"], 62, { aliases: ["mr d food", "mrd"] }),
  // ============================================================ Ghana, Morocco and the rest
  // ============================================================ Nigeria, Ghana and West Africa (more)
  e("heyfood", "Heyfood", "heyfood.africa", "Food", ["NG"], 46),
  e("supermart", "Supermart.ng", "supermart.ng", "Grocery", ["NG"], 46, { aliases: ["supermart"] }),
  // ============================================================ East Africa (more)
  e("carrefour-ke", "Carrefour", "carrefour.ke", "Grocery", ["KE"], 53),
  // ============================================================ South Africa (more)
  e("mrprice", "Mr Price", "mrp.com", "Fashion", ["ZA"], 62),
  e("bash", "Bash", "bash.com", "Fashion", ["ZA"], 53),
];
