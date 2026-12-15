/** THE DIRECTORY'S SITES OF THE UNITED STATES, CANADA AND LATIN AMERICA (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const AMERICAS: readonly SiteEntry[] = [
  // ============================================================ United States
  e("amazon-us", "Amazon", "amazon.com", "Shopping", ["US"], 99, { search: "https://www.amazon.com/s?k={q}", keywords: ["prime"] }),
  e("macys", "Macy's", "macys.com", "Fashion", ["US"], 58, { aliases: ["macys"] }),
  e("sephora-us", "Sephora", "sephora.com", "Fashion", ["US"], 60, { keywords: ["beauty", "makeup", "skincare"] }),
  e("instacart", "Instacart", "instacart.com", "Grocery", ["US", "CA"], 74),
  e("doordash", "DoorDash", "doordash.com", "Food", ["US", "CA", "AU"], 86, { aliases: ["door dash"] }),
  e("starbucks", "Starbucks", "starbucks.com", "Food", ["US"], 58, { keywords: ["coffee"] }),
  // ============================================================ Canada
  e("amazon-ca", "Amazon", "amazon.ca", "Shopping", ["CA"], 98, { search: "https://www.amazon.ca/s?k={q}" }),
  e("skipthedishes", "SkipTheDishes", "skipthedishes.com", "Food", ["CA"], 62, { aliases: ["skip the dishes", "skip"] }),
  // ============================================================ Latin America
  e("amazon-br", "Amazon", "amazon.com.br", "Shopping", ["BR"], 86, { search: "https://www.amazon.com.br/s?k={q}" }),
  e("amazon-mx", "Amazon", "amazon.com.mx", "Shopping", ["MX"], 88, { search: "https://www.amazon.com.mx/s?k={q}" }),
  e("ifood", "iFood", "ifood.com.br", "Food", ["BR"], 88),
  e("rappi", "Rappi", "rappi.com.mx", "Food", ["MX"], 70),
  // ------------------------------------------------------------ United States: more
  e("kohls", "Kohl's", "kohls.com", "Fashion", ["US"], 54, { aliases: ["kohls"] }),
  e("kroger", "Kroger", "kroger.com", "Grocery", ["US"], 62),
  e("safeway", "Safeway", "safeway.com", "Grocery", ["US"], 48),
  e("lululemon", "lululemon", "lululemon.com", "Fashion", ["US", "CA"], 44),
  e("dominos-us", "Domino's", "dominos.com", "Food", ["US"], 60, { aliases: ["dominos", "dominoes"], keywords: ["pizza"] }),
  e("vrbo", "Vrbo", "vrbo.com", "Stays", ["US"], 50, { aliases: ["homeaway"], keywords: ["vacation rental"] }),
  // ------------------------------------------------------------ Canada: more
  e("pcexpress", "PC Express", "pcexpress.ca", "Grocery", ["CA"], 52, { aliases: ["loblaws", "pc optimum", "real canadian superstore", "no frills"] }),
  // ------------------------------------------------------------ Latin America: more
  e("netshoes", "Netshoes", "netshoes.com.br", "Fashion", ["BR"], 44, { keywords: ["sneakers", "sports"] }),
  e("rappi-br", "Rappi", "rappi.com.br", "Food", ["BR"], 54),
  e("zedelivery", "Zé Delivery", "ze.delivery", "Food", ["BR"], 44, { aliases: ["ze delivery"], keywords: ["beer", "drinks"], signIn: "https://www.ze.delivery/" }),
  e("soriana", "Soriana", "soriana.com", "Grocery", ["MX"], 44),
  e("chedraui", "Chedraui", "chedraui.com.mx", "Grocery", ["MX"], 42),
  e("palaciodehierro", "El Palacio de Hierro", "elpalaciodehierro.com", "Fashion", ["MX"], 38, { aliases: ["palacio de hierro"] }),
  e("rappi-ar", "Rappi", "rappi.com.ar", "Food", ["AR"], 46),
  e("pedidosya", "PedidosYa", "pedidosya.com", "Food", ["AR", "UY", "CL", "PY", "BO", "PE", "EC", "CR", "DO", "GT", "HN", "NI", "PA", "SV", "VE"], 66, { aliases: ["pedidos ya"] }),
  e("exito", "Éxito", "exito.com", "Grocery", ["CO"], 58, { aliases: ["exito"] }),
  e("rappi-co", "Rappi", "rappi.com.co", "Food", ["CO"], 76),
  e("rappi-pe", "Rappi", "rappi.com.pe", "Food", ["PE"], 56),
  e("rappi-cl", "Rappi", "rappi.cl", "Food", ["CL"], 52),
  e("lider", "Líder", "lider.cl", "Grocery", ["CL"], 56, { aliases: ["lider"] }),
  e("plazavea", "plazaVea", "plazavea.com.pe", "Grocery", ["PE"], 46, { aliases: ["plaza vea"] }),
  // ============================================================ Latin America (more)
  e("supermaxi", "Supermaxi", "supermaxi.com", "Grocery", ["EC"], 56),
  e("rappi-ec", "Rappi", "rappi.com.ec", "Food", ["EC"], 59),
  e("tiendainglesa", "Tienda Inglesa", "tiendainglesa.com.uy", "Grocery", ["UY"], 56),
  e("paodeacucar", "Pão de Açúcar", "paodeacucar.com", "Grocery", ["BR"], 62, { aliases: ["pao de acucar"] }),
  e("carrefour-br", "Carrefour", "carrefour.com.br", "Grocery", ["BR"], 66),
  e("jumbo-cl", "Jumbo", "jumbo.cl", "Grocery", ["CL"], 66),
  e("wong", "Wong", "wong.pe", "Grocery", ["PE"], 56),
  e("carrefour-ar", "Carrefour", "carrefour.com.ar", "Grocery", ["AR"], 59),
  e("carulla", "Carulla", "carulla.com", "Grocery", ["CO"], 50),
];
