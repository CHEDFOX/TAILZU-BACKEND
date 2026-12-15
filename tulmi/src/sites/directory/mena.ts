/** THE DIRECTORY'S SITES OF THE GULF, EGYPT AND THE REST OF THE MIDDLE EAST (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const MIDDLE_EAST: readonly SiteEntry[] = [
  // ============================================================ United Arab Emirates and Saudi Arabia
  e("amazon-ae", "Amazon", "amazon.ae", "Shopping", ["AE"], 96, { search: "https://www.amazon.ae/s?k={q}" }),
  e("amazon-sa", "Amazon", "amazon.sa", "Shopping", ["SA"], 94, { search: "https://www.amazon.sa/s?k={q}" }),
  e("namshi", "Namshi", "namshi.com", "Fashion", ["AE", "SA"], 62),
  e("talabat", "talabat", "talabat.com", "Food", ["AE", "KW", "QA", "BH", "OM", "EG", "JO", "IQ"], 88),
  e("deliveroo-ae", "Deliveroo", "deliveroo.ae", "Food", ["AE"], 64),
  e("carrefour-ae", "Carrefour", "carrefouruae.com", "Grocery", ["AE"], 66),
  e("hungerstation", "HungerStation", "hungerstation.com", "Food", ["SA"], 72, { aliases: ["hunger station"] }),
  // ------------------------------------------------------------ UAE: more
  e("instashop", "InstaShop", "instashop.com", "Grocery", ["AE", "EG", "QA", "KW", "BH", "OM"], 58, { aliases: ["insta shop"] }),
  e("lulu", "LuLu Hypermarket", "luluhypermarket.com", "Grocery", ["AE", "SA", "QA", "KW", "BH", "OM"], 58, { aliases: ["lulu"] }),
  e("ounass", "Ounass", "ounass.ae", "Fashion", ["AE"], 44, { keywords: ["luxury"] }),
  // ------------------------------------------------------------ Saudi Arabia: more
  e("jahez", "Jahez", "jahez.net", "Food", ["SA"], 66),
  e("nana", "Nana", "nana.sa", "Grocery", ["SA"], 50),
  e("panda", "Panda", "panda.sa", "Grocery", ["SA"], 46),
  // ------------------------------------------------------------ Egypt
  e("amazon-eg", "Amazon", "amazon.eg", "Shopping", ["EG"], 88, { search: "https://www.amazon.eg/s?k={q}" }),
  e("elmenus", "elmenus", "elmenus.com", "Food", ["EG"], 54),
  // ------------------------------------------------------------ Qatar, Kuwait, Bahrain, Oman, Jordan, Israel
  e("snoonu", "Snoonu", "snoonu.com", "Food", ["QA"], 56),
  e("terminalx", "Terminal X", "terminalx.com", "Fashion", ["IL"], 66, { aliases: ["terminalx"] }),
  e("shufersal", "Shufersal", "shufersal.co.il", "Grocery", ["IL"], 82),
  e("tenbis", "10bis", "10bis.co.il", "Food", ["IL"], 78, { aliases: ["ten bis", "tenbis"] }),
  // ============================================================ Gulf (more)
  e("carrefour-qa", "Carrefour", "carrefourqatar.com", "Grocery", ["QA"], 59),
  e("boutiqaat", "Boutiqaat", "boutiqaat.com", "Fashion", ["KW"], 53, { keywords: ["beauty"] }),
  // ============================================================ Egypt (more)
  e("rabbit", "Rabbit", "rabbitmart.com", "Grocery", ["EG"], 53),
  e("carrefour-eg", "Carrefour", "carrefouregypt.com", "Grocery", ["EG"], 56),
  // ============================================================ Jordan, Iraq and Lebanon
  e("toters", "Toters", "totersapp.com", "Food", ["IQ", "LB"], 56),
  // ============================================================ Morocco, Algeria and Tunisia
];
