/** THE DIRECTORY'S SITES OF EUROPE (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const EUROPE: readonly SiteEntry[] = [
  // ============================================================ United Kingdom
  e("amazon-uk", "Amazon", "amazon.co.uk", "Shopping", ["GB"], 99, { search: "https://www.amazon.co.uk/s?k={q}" }),
  e("asos", "ASOS", "asos.com", "Fashion", ["GB"], 70),
  e("next", "Next", "next.co.uk", "Fashion", ["GB"], 62),
  e("marksandspencer", "M&S", "marksandspencer.com", "Fashion", ["GB"], 64, { aliases: ["marks and spencer", "marks & spencer", "m and s", "mands"] }),
  e("tesco", "Tesco", "tesco.com", "Grocery", ["GB"], 86),
  e("sainsburys", "Sainsbury's", "sainsburys.co.uk", "Grocery", ["GB"], 72, { aliases: ["sainsburys"] }),
  e("asda", "Asda", "asda.com", "Grocery", ["GB"], 70),
  e("deliveroo-uk", "Deliveroo", "deliveroo.co.uk", "Food", ["GB"], 78),
  e("justeat-uk", "Just Eat", "just-eat.co.uk", "Food", ["GB"], 76, { aliases: ["justeat"] }),
  // ============================================================ Germany
  e("amazon-de", "Amazon", "amazon.de", "Shopping", ["DE"], 99, { search: "https://www.amazon.de/s?k={q}" }),
  e("zalando", "Zalando", "zalando.de", "Fashion", ["DE"], 76),
  e("lieferando", "Lieferando", "lieferando.de", "Food", ["DE"], 70),
  e("rewe", "REWE", "rewe.de", "Grocery", ["DE"], 58),
  // ============================================================ France
  e("amazon-fr", "Amazon", "amazon.fr", "Shopping", ["FR"], 99, { search: "https://www.amazon.fr/s?k={q}" }),
  e("carrefour-fr", "Carrefour", "carrefour.fr", "Grocery", ["FR"], 60),
  e("deliveroo-fr", "Deliveroo", "deliveroo.fr", "Food", ["FR"], 60),
  // ------------------------------------------------------------ United Kingdom: more
  e("primark", "Primark", "primark.com", "Fashion", ["GB", "IE"], 52),
  e("premierinn", "Premier Inn", "premierinn.com", "Stays", ["GB"], 50, { keywords: ["hotel"] }),
  e("travelodge", "Travelodge", "travelodge.co.uk", "Stays", ["GB"], 44, { keywords: ["hotel"] }),
  // ------------------------------------------------------------ Germany: more
  e("lidl-de", "Lidl", "lidl.de", "Grocery", ["DE"], 56),
  e("aboutyou", "ABOUT YOU", "aboutyou.de", "Fashion", ["DE"], 48),
  e("vinted-de", "Vinted", "vinted.de", "Fashion", ["DE"], 50),
  // ------------------------------------------------------------ France: more
  e("vinted-fr", "Vinted", "vinted.fr", "Fashion", ["FR"], 64),
  e("auchan", "Auchan", "auchan.fr", "Grocery", ["FR"], 50),
  e("leclerc", "E.Leclerc", "e.leclerc", "Grocery", ["FR"], 54, { aliases: ["leclerc"], signIn: "https://www.e.leclerc/" }),
  e("sephora-fr", "Sephora", "sephora.fr", "Fashion", ["FR"], 46, { keywords: ["beauty"] }),
  // ------------------------------------------------------------ Spain
  e("amazon-es", "Amazon", "amazon.es", "Shopping", ["ES"], 98, { search: "https://www.amazon.es/s?k={q}" }),
  e("carrefour-es", "Carrefour", "carrefour.es", "Grocery", ["ES"], 56),
  e("mercadona", "Mercadona", "mercadona.es", "Grocery", ["ES"], 58),
  e("justeat-es", "Just Eat", "just-eat.es", "Food", ["ES"], 52),
  // ------------------------------------------------------------ Italy
  e("amazon-it", "Amazon", "amazon.it", "Shopping", ["IT"], 98, { search: "https://www.amazon.it/s?k={q}" }),
  e("esselunga", "Esselunga", "esselunga.it", "Grocery", ["IT"], 50),
  e("justeat-it", "Just Eat", "justeat.it", "Food", ["IT"], 50),
  e("deliveroo-it", "Deliveroo", "deliveroo.it", "Food", ["IT"], 44),
  // ------------------------------------------------------------ Netherlands, Poland, Sweden, Ireland
  e("amazon-nl", "Amazon", "amazon.nl", "Shopping", ["NL"], 70, { search: "https://www.amazon.nl/s?k={q}" }),
  e("ah", "Albert Heijn", "ah.nl", "Grocery", ["NL"], 76, { aliases: ["ah", "appie"] }),
  e("jumbo-nl", "Jumbo", "jumbo.com", "Grocery", ["NL"], 60),
  e("thuisbezorgd", "Thuisbezorgd", "thuisbezorgd.nl", "Food", ["NL"], 66),
  e("amazon-pl", "Amazon", "amazon.pl", "Shopping", ["PL"], 60, { search: "https://www.amazon.pl/s?k={q}" }),
  e("pyszne", "Pyszne.pl", "pyszne.pl", "Food", ["PL"], 60, { aliases: ["pyszne"] }),
  e("amazon-se", "Amazon", "amazon.se", "Shopping", ["SE"], 60, { search: "https://www.amazon.se/s?k={q}" }),
  e("ica", "ICA", "ica.se", "Grocery", ["SE"], 62),
  e("foodora", "foodora", "foodora.se", "Food", ["SE"], 54),
  e("dunnes", "Dunnes Stores", "dunnesstores.com", "Grocery", ["IE"], 50, { aliases: ["dunnes"] }),
  e("tesco-ie", "Tesco", "tesco.ie", "Grocery", ["IE"], 66),
  e("deliveroo-ie", "Deliveroo", "deliveroo.ie", "Food", ["IE"], 50),
  // ------------------------------------------------------------ Türkiye
  e("amazon-tr", "Amazon", "amazon.com.tr", "Shopping", ["TR"], 66, { search: "https://www.amazon.com.tr/s?k={q}" }),
  e("yemeksepeti", "Yemeksepeti", "yemeksepeti.com", "Food", ["TR"], 80),
  e("getir", "Getir", "getir.com", "Grocery", ["TR"], 66),
  e("migros-tr", "Migros", "migros.com.tr", "Grocery", ["TR"], 54),
  // ============================================================ Netherlands (more)
  e("zalando-nl", "Zalando", "zalando.nl", "Fashion", ["NL"], 82),
  e("picnic", "Picnic", "picnic.app", "Grocery", ["NL", "DE", "BE"], 56),
  // ============================================================ Sweden (more)
  e("zalando-se", "Zalando", "zalando.se", "Fashion", ["SE"], 66),
  e("willys", "Willys", "willys.se", "Grocery", ["SE"], 56),
  e("coop-se", "Coop", "coop.se", "Grocery", ["SE"], 56),
  // ============================================================ Norway
  e("zalando-no", "Zalando", "zalando.no", "Fashion", ["NO"], 59),
  e("oda", "Oda", "oda.com", "Grocery", ["NO"], 62),
  e("foodora-no", "foodora", "foodora.no", "Food", ["NO"], 66),
  // ============================================================ Denmark
  e("zalando-dk", "Zalando", "zalando.dk", "Fashion", ["DK"], 56),
  e("nemlig", "Nemlig.com", "nemlig.com", "Grocery", ["DK"], 62, { aliases: ["nemlig"] }),
  e("justeat-dk", "Just Eat", "just-eat.dk", "Food", ["DK"], 66, { aliases: ["justeat"] }),
  // ============================================================ Finland
  e("zalando-fi", "Zalando", "zalando.fi", "Fashion", ["FI"], 53),
  e("skaupat", "S-kaupat", "s-kaupat.fi", "Grocery", ["FI"], 66, { aliases: ["s kaupat", "prisma"] }),
  e("kruoka", "K-Ruoka", "k-ruoka.fi", "Grocery", ["FI"], 62, { aliases: ["k ruoka", "k-market"] }),
  // ============================================================ Belgium
  e("delhaize", "Delhaize", "delhaize.be", "Grocery", ["BE"], 66),
  e("colruyt", "Colruyt", "colruyt.be", "Grocery", ["BE"], 62),
  e("takeaway-be", "Takeaway.com", "takeaway.com", "Food", ["BE"], 72, { aliases: ["takeaway"] }),
  e("deliveroo-be", "Deliveroo", "deliveroo.be", "Food", ["BE"], 59),
  e("zalando-be", "Zalando", "zalando.be", "Fashion", ["BE"], 56),
  // ============================================================ Austria
  e("zalando-at", "Zalando", "zalando.at", "Fashion", ["AT"], 66),
  e("billa", "BILLA", "billa.at", "Grocery", ["AT"], 62),
  e("gurkerl", "Gurkerl", "gurkerl.at", "Grocery", ["AT"], 50),
  e("foodora-at", "foodora", "foodora.at", "Food", ["AT"], 69, { aliases: ["mjam"] }),
  e("lieferando-at", "Lieferando", "lieferando.at", "Food", ["AT"], 66),
  // ============================================================ Switzerland
  e("zalando-ch", "Zalando", "zalando.ch", "Fashion", ["CH"], 62),
  e("migros", "Migros", "migros.ch", "Grocery", ["CH"], 75),
  e("coop-ch", "Coop", "coop.ch", "Grocery", ["CH"], 72),
  e("justeat-ch", "Just Eat", "just-eat.ch", "Food", ["CH"], 66, { aliases: ["justeat", "eat.ch"] }),
  // ============================================================ Portugal
  e("continente", "Continente", "continente.pt", "Grocery", ["PT"], 72),
  e("pingodoce", "Pingo Doce", "pingodoce.pt", "Grocery", ["PT"], 59),
  // ============================================================ Greece
  e("efood", "efood", "e-food.gr", "Food", ["GR"], 82, { aliases: ["e-food"] }),
  e("sklavenitis", "Sklavenitis", "sklavenitis.gr", "Grocery", ["GR"], 59),
  e("ab-gr", "AB Vassilopoulos", "ab.gr", "Grocery", ["GR"], 56, { aliases: ["ab"] }),
  // ============================================================ Czechia and Slovakia
  e("rohlik", "Rohlík", "rohlik.cz", "Grocery", ["CZ"], 72, { aliases: ["rohlik"] }),
  e("kosik", "Košík", "kosik.cz", "Grocery", ["CZ"], 56, { aliases: ["kosik"] }),
  e("foodora-cz", "foodora", "foodora.cz", "Food", ["CZ"], 62, { aliases: ["damejidlo"] }),
  // ============================================================ Hungary
  e("foodora-hu", "foodora", "foodora.hu", "Food", ["HU"], 62, { aliases: ["netpincer"] }),
  e("kifli", "Kifli.hu", "kifli.hu", "Grocery", ["HU"], 53, { aliases: ["kifli"] }),
  // ============================================================ Romania and Bulgaria
  e("fashiondays", "Fashion Days", "fashiondays.ro", "Fashion", ["RO"], 56),
  e("freshful", "Freshful", "freshful.ro", "Grocery", ["RO"], 56),
  e("carrefour-ro", "Carrefour", "carrefour.ro", "Grocery", ["RO"], 56),
  // ============================================================ Poland (more)
  e("zalando-pl", "Zalando", "zalando.pl", "Fashion", ["PL"], 62),
  e("reserved", "Reserved", "reserved.com", "Fashion", ["PL"], 62),
  e("modivo", "Modivo", "modivo.pl", "Fashion", ["PL"], 50),
  e("frisco", "Frisco", "frisco.pl", "Grocery", ["PL"], 56),
  // ============================================================ Ukraine
  e("silpo", "Silpo", "silpo.ua", "Grocery", ["UA"], 62),
  // ============================================================ Ireland (more)
  // ============================================================ Spain and Italy (more)
  e("mango", "Mango", "mango.com", "Fashion", ["ES"], 69),
  e("dia", "Dia", "dia.es", "Grocery", ["ES"], 56),
  e("zalando-it", "Zalando", "zalando.it", "Fashion", ["IT"], 62),
  e("yoox", "YOOX", "yoox.com", "Fashion", ["IT"], 62),
  e("carrefour-it", "Carrefour", "carrefour.it", "Grocery", ["IT"], 56),
  // ============================================================ Germany (more)
  e("flaschenpost", "flaschenpost", "flaschenpost.de", "Grocery", ["DE"], 59),
];
