/** THE DIRECTORY'S SITES OF AFRICA SOUTH OF EGYPT AND THE MAGHREB (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const AFRICA: readonly SiteEntry[] = [
  // ============================================================ Nigeria
  e("jumia-ng", "Jumia", "jumia.com.ng", "Shopping", ["NG"], 90),
  e("konga", "Konga", "konga.com", "Shopping", ["NG"], 66),
  e("chowdeck", "Chowdeck", "chowdeck.com", "Food", ["NG"], 54),
  e("airpeace", "Air Peace", "flyairpeace.com", "Travel", ["NG"], 52, { keywords: ["airline", "flights"] }),
  e("showmax", "Showmax", "showmax.com", "Streaming", ["NG", "ZA", "KE", "GH"], 54),
  e("jiji-ng", "Jiji", "jiji.ng", "Shopping", ["NG"], 60, { keywords: ["classifieds", "used"] }),
  e("gig", "GIG Logistics", "giglogistics.com", "Parcels", ["NG", "GH"], 42, { aliases: ["gigl", "gig"], keywords: ["courier", "tracking"] }),
  e("paystack", "Paystack", "paystack.com", "Finance", ["NG", "GH", "ZA", "KE"], 40, { keywords: ["payments"] }),
  // ============================================================ Kenya
  e("jumia-ke", "Jumia", "jumia.co.ke", "Shopping", ["KE"], 84),
  e("kilimall", "Kilimall", "kilimall.co.ke", "Shopping", ["KE"], 56),
  e("kenyaairways", "Kenya Airways", "kenya-airways.com", "Travel", ["KE"], 56, { aliases: ["kq"], keywords: ["airline", "flights"] }),
  e("sgr", "Madaraka Express", "metickets.krc.co.ke", "Travel", ["KE"], 40, { aliases: ["sgr", "madaraka"], keywords: ["train"], signIn: "https://metickets.krc.co.ke/" }),
  e("jiji-ke", "Jiji", "jiji.co.ke", "Shopping", ["KE"], 52, { keywords: ["classifieds"] }),
  e("naivas", "Naivas", "naivas.online", "Grocery", ["KE"], 46, { signIn: "https://naivas.online/" }),
  // ============================================================ South Africa
  e("takealot", "Takealot", "takealot.com", "Shopping", ["ZA"], 92, { aliases: ["take a lot"] }),
  e("amazon-za", "Amazon", "amazon.co.za", "Shopping", ["ZA"], 70, { search: "https://www.amazon.co.za/s?k={q}" }),
  e("checkers", "Checkers Sixty60", "checkers.co.za", "Grocery", ["ZA"], 72, { aliases: ["checkers", "sixty60"] }),
  e("pnp", "Pick n Pay", "pnp.co.za", "Grocery", ["ZA"], 66, { aliases: ["pick n pay", "pnp"] }),
  e("woolworths-za", "Woolworths", "woolworths.co.za", "Grocery", ["ZA"], 62, { aliases: ["woolies"] }),
  e("makro-za", "Makro", "makro.co.za", "Shopping", ["ZA"], 52),
  e("superbalist", "Superbalist", "superbalist.com", "Fashion", ["ZA"], 48),
  e("mrd", "Mr D", "mrd.com", "Food", ["ZA"], 62, { aliases: ["mr d food", "mrd"] }),
  e("dischem", "Dis-Chem", "dischem.co.za", "Pharmacy", ["ZA"], 54, { aliases: ["dischem"] }),
  e("clicks", "Clicks", "clicks.co.za", "Pharmacy", ["ZA"], 54),
  e("flysafair", "FlySafair", "flysafair.co.za", "Travel", ["ZA"], 56, { aliases: ["safair"], keywords: ["airline", "flights"] }),
  e("computicket", "Computicket", "computicket.com", "Tickets", ["ZA"], 48, { keywords: ["events", "bus"] }),
  // ============================================================ Ghana, Morocco and the rest
  e("jumia-gh", "Jumia", "jumia.com.gh", "Shopping", ["GH"], 76),
  e("jumia-ma", "Jumia", "jumia.ma", "Shopping", ["MA"], 72),
  e("avito-ma", "Avito", "avito.ma", "Shopping", ["MA"], 60, { keywords: ["classifieds"] }),
  e("royalairmaroc", "Royal Air Maroc", "royalairmaroc.com", "Travel", ["MA"], 52, { aliases: ["ram"], keywords: ["airline", "flights"] }),
  e("oncf", "ONCF", "oncf.ma", "Travel", ["MA"], 46, { keywords: ["train", "al boraq"] }),
  e("ethiopian", "Ethiopian Airlines", "ethiopianairlines.com", "Travel", ["ET", "KE", "NG", "GH"], 52, { aliases: ["ethiopian"], keywords: ["airline", "flights"] }),
];
