/**
 * THE SITES PEOPLE ACTUALLY USE, READY BEFORE ANYBODY TYPES (docs/sites.md "The directory").
 *
 *   DIRECTORY   the high-demand sites and apps, worldwide and country by country: each with its real address, what it is for,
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
 * WHAT IS LEFT OUT ON PURPOSE. Banks, brokers and anything that holds money other than a wallet's bill payments: reading a
 * bank's pages as a person is not a thing to offer in a list. Email and social networks: they are apps (connected apps),
 * not sites to read for an order or a bill. A site that closed or merged into another (its address now opens the other).
 *
 * `category` is one of the words below, shown beside the name. All but "Streaming" are what sites/known.ts calls a kind of
 * site (lower-cased); "Streaming" (films, shows, music: subscriptions to keep an eye on) is "other" to the rest of sites
 * (catalog.ts categoryOf).
 */
import type { SiteEntry } from "./catalog.js";

export type DirectoryCategory =
  | "Food" | "Grocery" | "Shopping" | "Fashion" | "Pharmacy" | "Travel" | "Stays" | "Tickets" | "Parcels"
  | "Bills" | "Finance" | "Learning" | "Streaming";

interface Row {
  aliases?: string[];
  /** Countries an everywhere site is not open in, or sends to another company's address (Temu and AliExpress in India; AliExpress sends the US to aliexpress.us). */
  notIn?: string[];
  keywords?: string[];
  signIn?: string;
  orders?: string;
  search?: string;
}

/** One entry. The front page is the start unless `signIn` says otherwise; aliases always hold the name itself, lower-cased. */
function e(id: string, name: string, host: string, category: DirectoryCategory, regions: string[], rank: number, o: Row = {}): SiteEntry {
  const own = name.toLowerCase();
  const aliases = [...new Set([own, ...(o.aliases ?? [])])];
  return {
    id, name, host, category, regions, rank, aliases,
    signIn: o.signIn ?? `https://www.${host}/`,
    ...(o.keywords?.length ? { keywords: o.keywords } : {}),
    ...(o.notIn?.length ? { notIn: o.notIn } : {}),
    ...(o.orders ? { orders: o.orders } : {}),
    ...(o.search ? { search: o.search } : {}),
  };
}

const ALL = ["*"];

export const DIRECTORY: readonly SiteEntry[] = [
  // ============================================================ everywhere
  e("aliexpress", "AliExpress", "aliexpress.com", "Shopping", ALL, 80, { aliases: ["ali express"], notIn: ["IN", "US"] }),
  e("temu", "Temu", "temu.com", "Shopping", ALL, 82, { notIn: ["IN"] }),
  e("shein", "SHEIN", "shein.com", "Fashion", ALL, 80, { aliases: ["shein"], notIn: ["IN"] }),
  e("etsy", "Etsy", "etsy.com", "Shopping", ALL, 65, { keywords: ["handmade", "gifts", "vintage"] }),
  e("ikea", "IKEA", "ikea.com", "Shopping", ALL, 66, { keywords: ["furniture", "home decor"] }),
  e("apple", "Apple", "apple.com", "Shopping", ALL, 70, { keywords: ["iphone", "mac", "ipad", "apple store"] }),
  e("samsung", "Samsung", "samsung.com", "Shopping", ALL, 60, { keywords: ["galaxy", "phone", "tv"] }),
  e("zara", "Zara", "zara.com", "Fashion", ALL, 64),
  e("hm", "H&M", "hm.com", "Fashion", ALL, 64, { aliases: ["h and m", "hm", "h&m"] }),
  e("nike", "Nike", "nike.com", "Fashion", ALL, 66, { keywords: ["sneakers", "shoes", "running"] }),
  e("adidas", "adidas", "adidas.com", "Fashion", ["US"], 52, { keywords: ["sneakers", "shoes"] }),
  e("uniqlo", "Uniqlo", "uniqlo.com", "Fashion", ALL, 52),
  e("netflix", "Netflix", "netflix.com", "Streaming", ALL, 92, { keywords: ["movies", "series", "shows", "subscription"] }),
  e("primevideo", "Prime Video", "primevideo.com", "Streaming", ALL, 78, { aliases: ["amazon prime video", "prime"], keywords: ["movies", "series"] }),
  e("disneyplus", "Disney+", "disneyplus.com", "Streaming", ALL, 74, { aliases: ["disney plus", "disney"], keywords: ["movies", "series", "kids"], notIn: ["IN"] }),
  e("spotify", "Spotify", "spotify.com", "Streaming", ALL, 88, { keywords: ["music", "songs", "podcasts", "playlist"] }),
  e("youtube", "YouTube", "youtube.com", "Streaming", ALL, 90, { aliases: ["yt", "youtube premium"], keywords: ["videos", "music", "premium"] }),
  e("booking", "Booking.com", "booking.com", "Stays", ALL, 88, { aliases: ["booking", "booking com"] }),
  e("airbnb", "Airbnb", "airbnb.com", "Stays", ["US"], 80, { aliases: ["air bnb"] }),
  e("airbnb-in", "Airbnb", "airbnb.co.in", "Stays", ["IN"], 62, { aliases: ["air bnb"] }),
  e("airbnb-uk", "Airbnb", "airbnb.co.uk", "Stays", ["GB"], 74, { aliases: ["air bnb"] }),
  e("airbnb-au", "Airbnb", "airbnb.com.au", "Stays", ["AU"], 72, { aliases: ["air bnb"] }),
  e("airbnb-ca", "Airbnb", "airbnb.ca", "Stays", ["CA"], 72, { aliases: ["air bnb"] }),
  e("airbnb-de", "Airbnb", "airbnb.de", "Stays", ["DE"], 70, { aliases: ["air bnb"] }),
  e("airbnb-fr", "Airbnb", "airbnb.fr", "Stays", ["FR"], 72, { aliases: ["air bnb"] }),
  e("agoda", "Agoda", "agoda.com", "Stays", ALL, 72),
  e("expedia", "Expedia", "expedia.com", "Travel", ["US"], 66),
  e("hotels", "Hotels.com", "hotels.com", "Stays", ALL, 60, { aliases: ["hotels com"] }),
  e("tripadvisor", "Tripadvisor", "tripadvisor.com", "Travel", ["US"], 52, { aliases: ["trip advisor"] }),
  e("tripcom", "Trip.com", "trip.com", "Travel", ALL, 64, { aliases: ["trip com", "ctrip"] }),
  e("uber", "Uber", "uber.com", "Travel", ALL, 90, { keywords: ["cab", "taxi", "ride", "rides"] }),
  e("ubereats", "Uber Eats", "ubereats.com", "Food", ALL, 80, { aliases: ["ubereats"] }),
  e("emirates", "Emirates", "emirates.com", "Travel", ALL, 66, { keywords: ["airline", "flights", "skywards"] }),
  e("qatarairways", "Qatar Airways", "qatarairways.com", "Travel", ALL, 62, { aliases: ["qatar"], keywords: ["airline", "flights"] }),
  e("dhl", "DHL", "dhl.com", "Parcels", ALL, 72, { keywords: ["courier", "tracking", "express"] }),
  e("fedex", "FedEx", "fedex.com", "Parcels", ALL, 70, { aliases: ["fed ex"], keywords: ["courier", "tracking"] }),
  e("ups", "UPS", "ups.com", "Parcels", ALL, 68, { keywords: ["courier", "tracking"] }),
  e("paypal", "PayPal", "paypal.com", "Finance", ALL, 78, { aliases: ["pay pal"], keywords: ["payments", "wallet"] }),
  e("coursera", "Coursera", "coursera.org", "Learning", ALL, 62),
  e("udemy", "Udemy", "udemy.com", "Learning", ALL, 62),
  e("duolingo", "Duolingo", "duolingo.com", "Learning", ALL, 64, { keywords: ["language", "english", "spanish"] }),

  // ============================================================ India
  e("myntra", "Myntra", "myntra.com", "Fashion", ["IN"], 88),
  e("ajio", "AJIO", "ajio.com", "Fashion", ["IN"], 74),
  e("meesho", "Meesho", "meesho.com", "Shopping", ["IN"], 82),
  e("nykaa", "Nykaa", "nykaa.com", "Fashion", ["IN"], 76, { keywords: ["beauty", "makeup", "skincare", "cosmetics"] }),
  e("tatacliq", "Tata CLiQ", "tatacliq.com", "Shopping", ["IN"], 54, { aliases: ["tata cliq", "cliq"] }),
  e("snapdeal", "Snapdeal", "snapdeal.com", "Shopping", ["IN"], 48),
  e("croma", "Croma", "croma.com", "Shopping", ["IN"], 56, { keywords: ["electronics", "appliances"] }),
  e("reliancedigital", "Reliance Digital", "reliancedigital.in", "Shopping", ["IN"], 50, { keywords: ["electronics", "appliances"] }),
  e("lenskart", "Lenskart", "lenskart.com", "Shopping", ["IN"], 56, { keywords: ["glasses", "spectacles", "lenses", "eyewear"] }),
  e("firstcry", "FirstCry", "firstcry.com", "Shopping", ["IN"], 50, { aliases: ["first cry"], keywords: ["baby", "kids", "diapers"] }),
  e("pepperfry", "Pepperfry", "pepperfry.com", "Shopping", ["IN"], 44, { keywords: ["furniture"] }),
  e("jiomart", "JioMart", "jiomart.com", "Grocery", ["IN"], 66, { aliases: ["jio mart"] }),
  e("bigbasket", "BigBasket", "bigbasket.com", "Grocery", ["IN"], 76, { aliases: ["big basket", "bb"] }),
  e("blinkit", "Blinkit", "blinkit.com", "Grocery", ["IN"], 84, { aliases: ["grofers"], keywords: ["10 minute delivery", "instant"] }),
  e("zepto", "Zepto", "zeptonow.com", "Grocery", ["IN"], 82, { aliases: ["zeptonow"], keywords: ["10 minute delivery", "instant"] }),
  e("dmart", "DMart Ready", "dmart.in", "Grocery", ["IN"], 52, { aliases: ["dmart", "d mart"] }),
  e("licious", "Licious", "licious.in", "Grocery", ["IN"], 44, { keywords: ["meat", "chicken", "fish"] }),
  e("dominos-in", "Domino's", "dominos.co.in", "Food", ["IN"], 66, { aliases: ["dominos", "dominoes"], keywords: ["pizza"] }),
  e("pharmeasy", "PharmEasy", "pharmeasy.in", "Pharmacy", ["IN"], 64, { aliases: ["pharm easy"] }),
  e("tata1mg", "Tata 1mg", "1mg.com", "Pharmacy", ["IN"], 64, { aliases: ["1mg", "one mg"] }),
  e("netmeds", "Netmeds", "netmeds.com", "Pharmacy", ["IN"], 50, { aliases: ["net meds"] }),
  e("apollo247", "Apollo 24|7", "apollo247.com", "Pharmacy", ["IN"], 56, { aliases: ["apollo", "apollo pharmacy", "apollo 247"], keywords: ["doctor", "lab tests"] }),
  e("makemytrip", "MakeMyTrip", "makemytrip.com", "Travel", ["IN"], 86, { aliases: ["mmt", "make my trip"], keywords: ["flights", "hotels", "holidays"] }),
  e("goibibo", "Goibibo", "goibibo.com", "Travel", ["IN"], 66, { aliases: ["go ibibo"] }),
  e("cleartrip", "Cleartrip", "cleartrip.com", "Travel", ["IN"], 56, { aliases: ["clear trip"] }),
  e("ixigo", "ixigo", "ixigo.com", "Travel", ["IN"], 60, { keywords: ["train", "pnr", "flights"] }),
  e("yatra", "Yatra", "yatra.com", "Travel", ["IN"], 44),
  e("redbus", "redBus", "redbus.in", "Travel", ["IN"], 70, { aliases: ["red bus"], keywords: ["bus", "bus tickets"] }),
  e("ola", "Ola", "olacabs.com", "Travel", ["IN"], 72, { aliases: ["ola cabs", "olacabs"], keywords: ["cab", "taxi", "auto", "ride"] }),
  e("rapido", "Rapido", "rapido.bike", "Travel", ["IN"], 64, { keywords: ["bike taxi", "auto", "cab", "ride"] }),
  e("indigo", "IndiGo", "goindigo.in", "Travel", ["IN"], 74, { aliases: ["indigo airlines", "6e"], keywords: ["airline", "flights", "web check-in"] }),
  e("airindia", "Air India", "airindia.com", "Travel", ["IN"], 64, { aliases: ["airindia"], keywords: ["airline", "flights"] }),
  e("oyo", "OYO", "oyorooms.com", "Stays", ["IN"], 66, { aliases: ["oyo rooms"] }),
  e("bookmyshow", "BookMyShow", "bookmyshow.com", "Tickets", ["IN"], 80, { aliases: ["bms", "book my show"], keywords: ["movies", "events"] }),
  e("paytm", "Paytm", "paytm.com", "Bills", ["IN"], 80, { aliases: ["pay tm"], keywords: ["recharge", "upi", "wallet"] }),
  e("phonepe", "PhonePe", "phonepe.com", "Bills", ["IN"], 70, { aliases: ["phone pe"], keywords: ["recharge", "upi"] }),
  e("jio", "Jio", "jio.com", "Bills", ["IN"], 76, { aliases: ["reliance jio", "myjio"], keywords: ["recharge", "mobile", "fiber"] }),
  e("airtel", "Airtel", "airtel.in", "Bills", ["IN"], 72, { aliases: ["bharti airtel"], keywords: ["recharge", "mobile", "broadband"] }),
  e("vi", "Vi", "myvi.in", "Bills", ["IN"], 50, { aliases: ["vodafone idea", "vodafone", "idea", "myvi"], keywords: ["recharge", "mobile"] }),
  e("tataplay", "Tata Play", "tataplay.com", "Bills", ["IN"], 50, { aliases: ["tata sky", "tataplay"], keywords: ["dth", "recharge"] }),
  e("jiohotstar", "JioHotstar", "jiohotstar.com", "Streaming", ["IN"], 84, { aliases: ["hotstar", "disney hotstar", "jio cinema", "jiocinema"], keywords: ["cricket", "ipl", "movies", "series"] }),
  e("sonyliv", "Sony LIV", "sonyliv.com", "Streaming", ["IN"], 54, { aliases: ["sonyliv"] }),
  e("zee5", "ZEE5", "zee5.com", "Streaming", ["IN"], 50, { aliases: ["zee 5", "zee"] }),
  e("delhivery", "Delhivery", "delhivery.com", "Parcels", ["IN"], 60, { keywords: ["courier", "tracking"] }),
  e("dtdc", "DTDC", "dtdc.com", "Parcels", ["IN"], 54, { signIn: "https://www.dtdc.com/in/", keywords: ["courier", "tracking"] }),
  e("urbancompany", "Urban Company", "urbancompany.com", "Shopping", ["IN"], 58, { aliases: ["urbanclap", "urban clap"], keywords: ["salon", "cleaning", "repair", "home services"] }),
  e("pw", "Physics Wallah", "pw.live", "Learning", ["IN"], 50, { aliases: ["pw", "physicswallah"], keywords: ["jee", "neet"] }),

  // ============================================================ United States
  e("amazon-us", "Amazon", "amazon.com", "Shopping", ["US"], 99, { search: "https://www.amazon.com/s?k={q}", keywords: ["prime"] }),
  e("walmart", "Walmart", "walmart.com", "Shopping", ["US"], 92, { search: "https://www.walmart.com/search?q={q}" }),
  e("target", "Target", "target.com", "Shopping", ["US"], 84, { search: "https://www.target.com/s?searchTerm={q}" }),
  e("costco", "Costco", "costco.com", "Shopping", ["US"], 78),
  e("bestbuy", "Best Buy", "bestbuy.com", "Shopping", ["US"], 74, { aliases: ["bestbuy"], keywords: ["electronics"] }),
  e("ebay-us", "eBay", "ebay.com", "Shopping", ["US"], 80),
  e("homedepot", "The Home Depot", "homedepot.com", "Shopping", ["US"], 70, { aliases: ["home depot"], keywords: ["hardware", "tools"] }),
  e("lowes", "Lowe's", "lowes.com", "Shopping", ["US"], 62, { aliases: ["lowes"], keywords: ["hardware", "tools"] }),
  e("wayfair", "Wayfair", "wayfair.com", "Shopping", ["US"], 56, { keywords: ["furniture"] }),
  e("chewy", "Chewy", "chewy.com", "Shopping", ["US"], 54, { keywords: ["pet", "dog food", "cat food"] }),
  e("macys", "Macy's", "macys.com", "Fashion", ["US"], 58, { aliases: ["macys"] }),
  e("nordstrom", "Nordstrom", "nordstrom.com", "Fashion", ["US"], 50),
  e("sephora-us", "Sephora", "sephora.com", "Fashion", ["US"], 60, { keywords: ["beauty", "makeup", "skincare"] }),
  e("ulta", "Ulta Beauty", "ulta.com", "Fashion", ["US"], 52, { aliases: ["ulta"], keywords: ["beauty", "makeup"] }),
  e("instacart", "Instacart", "instacart.com", "Grocery", ["US", "CA"], 74),
  e("doordash", "DoorDash", "doordash.com", "Food", ["US", "CA", "AU"], 86, { aliases: ["door dash"] }),
  e("grubhub", "Grubhub", "grubhub.com", "Food", ["US"], 56, { aliases: ["grub hub"] }),
  e("starbucks", "Starbucks", "starbucks.com", "Food", ["US"], 58, { keywords: ["coffee"] }),
  e("cvs", "CVS Pharmacy", "cvs.com", "Pharmacy", ["US"], 66, { aliases: ["cvs"] }),
  e("walgreens", "Walgreens", "walgreens.com", "Pharmacy", ["US"], 62),
  e("delta", "Delta", "delta.com", "Travel", ["US"], 62, { aliases: ["delta air lines"], keywords: ["airline", "flights"] }),
  e("united", "United Airlines", "united.com", "Travel", ["US"], 58, { aliases: ["united"], keywords: ["airline", "flights"] }),
  e("american", "American Airlines", "aa.com", "Travel", ["US"], 58, { aliases: ["american", "aa"], keywords: ["airline", "flights"] }),
  e("southwest", "Southwest", "southwest.com", "Travel", ["US"], 54, { keywords: ["airline", "flights"] }),
  e("kayak", "Kayak", "kayak.com", "Travel", ["US"], 52),
  e("lyft", "Lyft", "lyft.com", "Travel", ["US", "CA"], 62, { keywords: ["ride", "cab", "taxi"] }),
  e("ticketmaster", "Ticketmaster", "ticketmaster.com", "Tickets", ["US"], 66, { aliases: ["ticket master"], keywords: ["concerts", "events"] }),
  e("fandango", "Fandango", "fandango.com", "Tickets", ["US"], 50, { keywords: ["movies", "showtimes"] }),
  e("usps", "USPS", "usps.com", "Parcels", ["US"], 70, { aliases: ["us postal service", "post office"], keywords: ["mail", "tracking"] }),
  e("hulu", "Hulu", "hulu.com", "Streaming", ["US"], 66),
  e("hbomax", "HBO Max", "hbomax.com", "Streaming", ["US"], 64, { aliases: ["hbo", "max", "hbo max"] }),
  e("peacock", "Peacock", "peacocktv.com", "Streaming", ["US"], 50),
  e("verizon", "Verizon", "verizon.com", "Bills", ["US"], 64, { keywords: ["phone bill", "wireless", "fios"] }),
  e("att", "AT&T", "att.com", "Bills", ["US"], 62, { aliases: ["att", "at and t"], keywords: ["phone bill", "wireless"] }),
  e("tmobile", "T-Mobile", "t-mobile.com", "Bills", ["US"], 60, { aliases: ["t mobile", "tmobile"], keywords: ["phone bill", "wireless"] }),
  e("xfinity", "Xfinity", "xfinity.com", "Bills", ["US"], 56, { aliases: ["comcast"], keywords: ["internet", "cable"] }),
  e("venmo", "Venmo", "venmo.com", "Finance", ["US"], 52, { keywords: ["payments"] }),

  // ============================================================ United Kingdom
  e("amazon-uk", "Amazon", "amazon.co.uk", "Shopping", ["GB"], 99, { search: "https://www.amazon.co.uk/s?k={q}" }),
  e("ebay-uk", "eBay", "ebay.co.uk", "Shopping", ["GB"], 80),
  e("argos", "Argos", "argos.co.uk", "Shopping", ["GB"], 72),
  e("johnlewis", "John Lewis", "johnlewis.com", "Shopping", ["GB"], 60),
  e("currys", "Currys", "currys.co.uk", "Shopping", ["GB"], 56, { keywords: ["electronics"] }),
  e("asos", "ASOS", "asos.com", "Fashion", ["GB"], 70),
  e("next", "Next", "next.co.uk", "Fashion", ["GB"], 62),
  e("marksandspencer", "M&S", "marksandspencer.com", "Fashion", ["GB"], 64, { aliases: ["marks and spencer", "marks & spencer", "m and s", "mands"] }),
  e("tesco", "Tesco", "tesco.com", "Grocery", ["GB"], 86),
  e("sainsburys", "Sainsbury's", "sainsburys.co.uk", "Grocery", ["GB"], 72, { aliases: ["sainsburys"] }),
  e("asda", "Asda", "asda.com", "Grocery", ["GB"], 70),
  e("ocado", "Ocado", "ocado.com", "Grocery", ["GB"], 56),
  e("deliveroo-uk", "Deliveroo", "deliveroo.co.uk", "Food", ["GB"], 78),
  e("justeat-uk", "Just Eat", "just-eat.co.uk", "Food", ["GB"], 76, { aliases: ["justeat"] }),
  e("boots", "Boots", "boots.com", "Pharmacy", ["GB"], 64),
  e("trainline", "Trainline", "thetrainline.com", "Travel", ["GB"], 70, { aliases: ["the trainline"], keywords: ["train", "rail"] }),
  e("britishairways", "British Airways", "britishairways.com", "Travel", ["GB"], 64, { aliases: ["ba"], keywords: ["airline", "flights"] }),
  e("easyjet", "easyJet", "easyjet.com", "Travel", ["GB"], 62, { aliases: ["easy jet"], keywords: ["airline", "flights"] }),
  e("ryanair", "Ryanair", "ryanair.com", "Travel", ["GB", "DE", "FR"], 62, { keywords: ["airline", "flights"] }),
  e("royalmail", "Royal Mail", "royalmail.com", "Parcels", ["GB"], 66, { keywords: ["post", "tracking"] }),
  e("evri", "Evri", "evri.com", "Parcels", ["GB"], 56, { aliases: ["hermes"], keywords: ["parcel", "tracking"] }),
  e("bt", "BT", "bt.com", "Bills", ["GB"], 58, { aliases: ["british telecom"], keywords: ["broadband", "phone bill"] }),

  // ============================================================ Germany
  e("amazon-de", "Amazon", "amazon.de", "Shopping", ["DE"], 99, { search: "https://www.amazon.de/s?k={q}" }),
  e("ebay-de", "eBay", "ebay.de", "Shopping", ["DE"], 78),
  e("otto", "OTTO", "otto.de", "Shopping", ["DE"], 70),
  e("zalando", "Zalando", "zalando.de", "Fashion", ["DE"], 76),
  e("mediamarkt", "MediaMarkt", "mediamarkt.de", "Shopping", ["DE"], 60, { aliases: ["media markt"], keywords: ["electronics"] }),
  e("lieferando", "Lieferando", "lieferando.de", "Food", ["DE"], 70),
  e("rewe", "REWE", "rewe.de", "Grocery", ["DE"], 58),
  e("dm", "dm", "dm.de", "Pharmacy", ["DE"], 56, { aliases: ["dm drogerie"] }),
  e("bahn", "Deutsche Bahn", "bahn.de", "Travel", ["DE"], 70, { aliases: ["db", "bahn"], keywords: ["train", "rail"] }),
  e("lufthansa", "Lufthansa", "lufthansa.com", "Travel", ["DE"], 60, { keywords: ["airline", "flights"] }),
  e("dhl-de", "DHL Paket", "dhl.de", "Parcels", ["DE"], 66, { aliases: ["dhl paket", "dhl de"] }),

  // ============================================================ France
  e("amazon-fr", "Amazon", "amazon.fr", "Shopping", ["FR"], 99, { search: "https://www.amazon.fr/s?k={q}" }),
  e("cdiscount", "Cdiscount", "cdiscount.com", "Shopping", ["FR"], 66),
  e("fnac", "Fnac", "fnac.com", "Shopping", ["FR"], 60),
  e("leboncoin", "leboncoin", "leboncoin.fr", "Shopping", ["FR"], 68, { aliases: ["le bon coin"] }),
  e("carrefour-fr", "Carrefour", "carrefour.fr", "Grocery", ["FR"], 60),
  e("sncf", "SNCF Connect", "sncf-connect.com", "Travel", ["FR"], 70, { aliases: ["sncf"], keywords: ["train", "tgv"] }),
  e("airfrance", "Air France", "airfrance.fr", "Travel", ["FR"], 56, { keywords: ["airline", "flights"] }),
  e("laposte", "La Poste", "laposte.fr", "Parcels", ["FR"], 56, { aliases: ["colissimo"] }),
  e("deliveroo-fr", "Deliveroo", "deliveroo.fr", "Food", ["FR"], 60),

  // ============================================================ United Arab Emirates and Saudi Arabia
  e("amazon-ae", "Amazon", "amazon.ae", "Shopping", ["AE"], 96, { search: "https://www.amazon.ae/s?k={q}" }),
  e("amazon-sa", "Amazon", "amazon.sa", "Shopping", ["SA"], 94, { search: "https://www.amazon.sa/s?k={q}" }),
  e("noon", "noon", "noon.com", "Shopping", ["AE", "SA", "EG"], 92),
  e("namshi", "Namshi", "namshi.com", "Fashion", ["AE", "SA"], 62),
  e("talabat", "talabat", "talabat.com", "Food", ["AE", "KW", "QA", "BH", "OM", "EG"], 88),
  e("careem", "Careem", "careem.com", "Travel", ["AE", "SA"], 76, { keywords: ["ride", "cab", "taxi", "food"] }),
  e("deliveroo-ae", "Deliveroo", "deliveroo.ae", "Food", ["AE"], 64),
  e("carrefour-ae", "Carrefour", "carrefouruae.com", "Grocery", ["AE"], 66),
  e("etihad", "Etihad", "etihad.com", "Travel", ["AE"], 60, { keywords: ["airline", "flights"] }),
  e("flydubai", "flydubai", "flydubai.com", "Travel", ["AE"], 54, { aliases: ["fly dubai"], keywords: ["airline", "flights"] }),
  e("du", "du", "du.ae", "Bills", ["AE"], 56, { keywords: ["mobile", "recharge"] }),
  e("eand", "e& (Etisalat)", "eand.ae", "Bills", ["AE"], 58, { aliases: ["etisalat", "e&", "eand", "e and"], keywords: ["mobile", "recharge"] }),
  e("aramex", "Aramex", "aramex.com", "Parcels", ["AE", "SA"], 58, { keywords: ["courier", "tracking"] }),
  e("hungerstation", "HungerStation", "hungerstation.com", "Food", ["SA"], 72, { aliases: ["hunger station"] }),
  e("jarir", "Jarir", "jarir.com", "Shopping", ["SA"], 58, { keywords: ["electronics", "books"] }),
  e("saudia", "Saudia", "saudia.com", "Travel", ["SA"], 60, { keywords: ["airline", "flights"] }),
  e("flynas", "flynas", "flynas.com", "Travel", ["SA"], 52, { keywords: ["airline", "flights"] }),
  e("stc", "stc", "stc.com.sa", "Bills", ["SA"], 60, { keywords: ["mobile", "recharge"] }),

  // ============================================================ Canada and Australia
  e("amazon-ca", "Amazon", "amazon.ca", "Shopping", ["CA"], 98, { search: "https://www.amazon.ca/s?k={q}" }),
  e("walmart-ca", "Walmart", "walmart.ca", "Shopping", ["CA"], 80),
  e("canadiantire", "Canadian Tire", "canadiantire.ca", "Shopping", ["CA"], 62),
  e("bestbuy-ca", "Best Buy", "bestbuy.ca", "Shopping", ["CA"], 60, { keywords: ["electronics"] }),
  e("skipthedishes", "SkipTheDishes", "skipthedishes.com", "Food", ["CA"], 62, { aliases: ["skip the dishes", "skip"] }),
  e("shoppers", "Shoppers Drug Mart", "shoppersdrugmart.ca", "Pharmacy", ["CA"], 54, { aliases: ["shoppers"] }),
  e("aircanada", "Air Canada", "aircanada.com", "Travel", ["CA"], 60, { keywords: ["airline", "flights"] }),
  e("canadapost", "Canada Post", "canadapost-postescanada.ca", "Parcels", ["CA"], 58, { keywords: ["mail", "tracking"] }),
  e("rogers", "Rogers", "rogers.com", "Bills", ["CA"], 54, { keywords: ["mobile", "internet"] }),
  e("amazon-au", "Amazon", "amazon.com.au", "Shopping", ["AU"], 92, { search: "https://www.amazon.com.au/s?k={q}" }),
  e("woolworths", "Woolworths", "woolworths.com.au", "Grocery", ["AU"], 82, { aliases: ["woolies"] }),
  e("coles", "Coles", "coles.com.au", "Grocery", ["AU"], 78),
  e("bunnings", "Bunnings", "bunnings.com.au", "Shopping", ["AU"], 64, { keywords: ["hardware", "tools"] }),
  e("jbhifi", "JB Hi-Fi", "jbhifi.com.au", "Shopping", ["AU"], 60, { aliases: ["jb hifi", "jb"], keywords: ["electronics"] }),
  e("kmart-au", "Kmart", "kmart.com.au", "Shopping", ["AU"], 62),
  e("theiconic", "THE ICONIC", "theiconic.com.au", "Fashion", ["AU"], 54, { aliases: ["the iconic", "iconic"] }),
  e("menulog", "Menulog", "menulog.com.au", "Food", ["AU"], 54),
  e("chemistwarehouse", "Chemist Warehouse", "chemistwarehouse.com.au", "Pharmacy", ["AU"], 60),
  e("qantas", "Qantas", "qantas.com", "Travel", ["AU"], 66, { keywords: ["airline", "flights"] }),
  e("auspost", "Australia Post", "auspost.com.au", "Parcels", ["AU"], 64, { aliases: ["auspost", "aus post"], keywords: ["tracking"] }),
  e("telstra", "Telstra", "telstra.com.au", "Bills", ["AU"], 58, { keywords: ["mobile", "internet"] }),

  // ============================================================ South-east Asia
  e("shopee-sg", "Shopee", "shopee.sg", "Shopping", ["SG"], 86),
  e("shopee-id", "Shopee", "shopee.co.id", "Shopping", ["ID"], 94),
  e("shopee-my", "Shopee", "shopee.com.my", "Shopping", ["MY"], 92),
  e("shopee-ph", "Shopee", "shopee.ph", "Shopping", ["PH"], 92),
  e("shopee-br", "Shopee", "shopee.com.br", "Shopping", ["BR"], 80),
  e("lazada-sg", "Lazada", "lazada.sg", "Shopping", ["SG"], 76),
  e("lazada-id", "Lazada", "lazada.co.id", "Shopping", ["ID"], 70),
  e("lazada-my", "Lazada", "lazada.com.my", "Shopping", ["MY"], 80),
  e("lazada-ph", "Lazada", "lazada.com.ph", "Shopping", ["PH"], 82),
  e("tokopedia", "Tokopedia", "tokopedia.com", "Shopping", ["ID"], 86, { aliases: ["tokped"] }),
  e("blibli", "Blibli", "blibli.com", "Shopping", ["ID"], 56),
  e("grab", "Grab", "grab.com", "Travel", ["SG", "MY", "ID", "PH", "TH", "VN"], 88, { keywords: ["ride", "taxi", "food", "grabfood"] }),
  e("gojek", "Gojek", "gojek.com", "Travel", ["ID", "SG"], 74, { aliases: ["go jek", "gofood"], keywords: ["ride", "food"] }),
  e("foodpanda", "foodpanda", "foodpanda.com", "Food", ["SG", "MY", "PH", "TH", "PK", "BD", "TW"], 72, { aliases: ["food panda"] }),
  e("traveloka", "Traveloka", "traveloka.com", "Travel", ["ID", "SG", "MY", "PH", "TH", "VN"], 72),
  e("fairprice", "FairPrice", "fairprice.com.sg", "Grocery", ["SG"], 64, { aliases: ["ntuc", "ntuc fairprice"] }),
  e("singaporeair", "Singapore Airlines", "singaporeair.com", "Travel", ["SG"], 64, { aliases: ["sia", "singapore air"], keywords: ["airline", "flights"] }),
  e("airasia", "AirAsia", "airasia.com", "Travel", ["MY", "ID", "PH", "TH", "SG"], 66, { aliases: ["air asia"], keywords: ["airline", "flights"] }),

  // ============================================================ Latin America
  e("mercadolivre", "Mercado Livre", "mercadolivre.com.br", "Shopping", ["BR"], 96, { aliases: ["mercado livre", "mercadolivre", "meli"] }),
  e("mercadolibre-mx", "Mercado Libre", "mercadolibre.com.mx", "Shopping", ["MX"], 96, { aliases: ["mercado libre", "mercadolibre", "meli"] }),
  e("mercadolibre-ar", "Mercado Libre", "mercadolibre.com.ar", "Shopping", ["AR"], 96, { aliases: ["mercado libre", "mercadolibre", "meli"] }),
  e("amazon-br", "Amazon", "amazon.com.br", "Shopping", ["BR"], 86, { search: "https://www.amazon.com.br/s?k={q}" }),
  e("amazon-mx", "Amazon", "amazon.com.mx", "Shopping", ["MX"], 88, { search: "https://www.amazon.com.mx/s?k={q}" }),
  e("magalu", "Magalu", "magazineluiza.com.br", "Shopping", ["BR"], 76, { aliases: ["magazine luiza", "magazineluiza"] }),
  e("casasbahia", "Casas Bahia", "casasbahia.com.br", "Shopping", ["BR"], 62),
  e("ifood", "iFood", "ifood.com.br", "Food", ["BR"], 88),
  e("rappi", "Rappi", "rappi.com.mx", "Food", ["MX"], 70),
  e("liverpool", "Liverpool", "liverpool.com.mx", "Shopping", ["MX"], 60),
  e("walmart-mx", "Walmart", "walmart.com.mx", "Shopping", ["MX"], 66),
  e("latam", "LATAM Airlines", "latamairlines.com", "Travel", ["BR", "CL", "PE", "CO", "AR"], 60, { aliases: ["latam"], keywords: ["airline", "flights"] }),
  e("correios", "Correios", "correios.com.br", "Parcels", ["BR"], 62, { keywords: ["rastreamento", "tracking"] }),
];
