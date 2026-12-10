/**
 * WHICH SITE IS WHICH LOGO: the well-known sites whose logo is a file in this image (tulmi/icons/<id>.png, drawn by
 * scripts/make-app-icons.ts from Simple Icons, like the apps' — experience/appIcons.ts). A site here never needs the
 * site's own favicon, which big shops often refuse a server (sites/icon.ts looks for that, then a favicon service, for
 * every other site).
 *
 * Matched on the site's name and any name under it: "in.bookmyshow.com" is BookMyShow, "swiggy.com.evil.net" is not
 * Swiggy. Amazon, Flipkart, IRCTC and Blue Dart are not here: Simple Icons has no glyph for them (their own favicons, or
 * the favicon service's, are looked for instead).
 */
const LOGOS: Record<string, readonly string[]> = {
  swiggy: ["swiggy.com"],
  zomato: ["zomato.com"],
  bigbasket: ["bigbasket.com"],
  paytm: ["paytm.com"],
  phonepe: ["phonepe.com"],
  bookmyshow: ["bookmyshow.com"],
  dunzo: ["dunzo.com"],
  netflix: ["netflix.com"],
  airbnb: ["airbnb.com", "airbnb.co.in", "airbnb.co.uk", "airbnb.com.au", "airbnb.ca", "airbnb.de", "airbnb.fr"],
  ikea: ["ikea.com"],
  zara: ["zara.com"],
  nike: ["nike.com"],
  adidas: ["adidas.com", "adidas.co.in"],
  puma: ["puma.com"],
  uniqlo: ["uniqlo.com"],
  expedia: ["expedia.com", "expedia.co.in"],
  tripadvisor: ["tripadvisor.com", "tripadvisor.in"],
  trivago: ["trivago.com", "trivago.in"],
  hotelsdotcom: ["hotels.com"],
  oyo: ["oyorooms.com"],
  marriott: ["marriott.com"],
  hilton: ["hilton.com"],
  indigo: ["goindigo.in"],
  airindia: ["airindia.com", "airindia.in"],
  emirates: ["emirates.com"],
  qatarairways: ["qatarairways.com"],
  ebay: ["ebay.com"],
  etsy: ["etsy.com"],
  aliexpress: ["aliexpress.com"],
  starbucks: ["starbucks.com", "starbucks.in"],
  mcdonalds: ["mcdonalds.com", "mcdonaldsindia.com"],
  kfc: ["kfc.com", "kfc.co.in"],
  burgerking: ["burgerking.in", "bk.com"],
  ubereats: ["ubereats.com"],
  uber: ["uber.com"],
  booking: ["booking.com"],
  spotify: ["spotify.com"],
  youtube: ["youtube.com"],
  jio: ["jio.com"],
  airtel: ["airtel.in"],
  paypal: ["paypal.com"],
  coursera: ["coursera.org"],
  udemy: ["udemy.com"],
  duolingo: ["duolingo.com"],
  audible: ["audible.com", "audible.in"],
  boat: ["boat-lifestyle.com"],
  apple: ["apple.com"],
  samsung: ["samsung.com"],
  xiaomi: ["mi.com", "xiaomi.com"],
  oneplus: ["oneplus.com", "oneplus.in"],
  // The directory's (src/sites/directory.ts), drawn by the same script.
  handm: ["hm.com"],
  tripdotcom: ["trip.com"],
  fedex: ["fedex.com"],
  ups: ["ups.com"],
  target: ["target.com"],
  macys: ["macys.com"],
  instacart: ["instacart.com"],
  doordash: ["doordash.com"],
  delta: ["delta.com"],
  unitedairlines: ["united.com"],
  americanairlines: ["aa.com"],
  lyft: ["lyft.com"],
  ticketmaster: ["ticketmaster.com"],
  fandango: ["fandango.com"],
  usps: ["usps.com"],
  hbomax: ["hbomax.com"],
  verizon: ["verizon.com"],
  atandt: ["att.com"],
  venmo: ["venmo.com"],
  argos: ["argos.co.uk"],
  tesco: ["tesco.com"],
  asda: ["asda.com"],
  deliveroo: ["deliveroo.co.uk", "deliveroo.fr", "deliveroo.ae"],
  justeat: ["just-eat.co.uk"],
  boots: ["boots.com"],
  britishairways: ["britishairways.com"],
  easyjet: ["easyjet.com"],
  ryanair: ["ryanair.com"],
  bt: ["bt.com"],
  otto: ["otto.de"],
  zalando: ["zalando.de"],
  mediamarkt: ["mediamarkt.de"],
  rewe: ["rewe.de"],
  dm: ["dm.de"],
  deutschebahn: ["bahn.de"],
  lufthansa: ["lufthansa.com"],
  carrefour: ["carrefour.fr", "carrefouruae.com"],
  sncf: ["sncf-connect.com"],
  airfrance: ["airfrance.fr"],
  saudia: ["saudia.com"],
  aircanada: ["aircanada.com"],
  qantas: ["qantas.com"],
  shopee: ["shopee.sg", "shopee.co.id", "shopee.com.my", "shopee.ph", "shopee.com.br"],
  blibli: ["blibli.com"],
  grab: ["grab.com"],
  gojek: ["gojek.com"],
  foodpanda: ["foodpanda.sg", "foodpanda.my", "foodpanda.ph", "foodpanda.co.th", "foodpanda.pk", "foodpanda.com.bd", "foodpanda.com.tw", "foodpanda.hk"],
  airasia: ["airasia.com"],
  ifood: ["ifood.com.br"],
};

const BY_HOST = new Map(Object.entries(LOGOS).flatMap(([id, hosts]) => hosts.map((h) => [h, id] as const)));

/** The logo file for a site, when it is one of these: its own name, or a name under it. */
export function bundledLogo(host: string): string | undefined {
  let h = String(host ?? "").trim().toLowerCase().replace(/\.$/, "");
  while (h.includes(".")) {
    const id = BY_HOST.get(h);
    if (id) return id;
    h = h.slice(h.indexOf(".") + 1);
  }
  return undefined;
}

/** Every logo id this file names (a test holds each to a file that exists). */
export const BUNDLED_LOGO_IDS: readonly string[] = Object.keys(LOGOS);
