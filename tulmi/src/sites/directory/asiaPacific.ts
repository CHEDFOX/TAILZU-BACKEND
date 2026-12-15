/** THE DIRECTORY'S SITES OF ASIA AND THE PACIFIC (src/sites/directory.ts says what an entry promises and how each is verified). */
import { e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const ASIA_PACIFIC: readonly SiteEntry[] = [
  // ============================================================ Australia
  e("amazon-au", "Amazon", "amazon.com.au", "Shopping", ["AU"], 92, { search: "https://www.amazon.com.au/s?k={q}" }),
  e("woolworths", "Woolworths", "woolworths.com.au", "Grocery", ["AU"], 82, { aliases: ["woolies"] }),
  e("coles", "Coles", "coles.com.au", "Grocery", ["AU"], 78),
  e("theiconic", "THE ICONIC", "theiconic.com.au", "Fashion", ["AU"], 54, { aliases: ["the iconic", "iconic"] }),
  e("menulog", "Menulog", "menulog.com.au", "Food", ["AU"], 54),
  // ============================================================ South-east Asia
  e("foodpanda-sg", "foodpanda", "foodpanda.sg", "Food", ["SG"], 66, { aliases: ["food panda"] }),
  e("foodpanda-my", "foodpanda", "foodpanda.my", "Food", ["MY"], 74, { aliases: ["food panda"] }),
  e("foodpanda-ph", "foodpanda", "foodpanda.ph", "Food", ["PH"], 76, { aliases: ["food panda"] }),
  e("foodpanda-pk", "foodpanda", "foodpanda.pk", "Food", ["PK"], 84, { aliases: ["food panda"] }),
  e("foodpanda-bd", "foodpanda", "foodpanda.com.bd", "Food", ["BD"], 80, { aliases: ["food panda"] }),
  e("foodpanda-tw", "foodpanda", "foodpanda.com.tw", "Food", ["TW"], 70, { aliases: ["food panda"] }),
  e("foodpanda-hk", "foodpanda", "foodpanda.hk", "Food", ["HK"], 70, { aliases: ["food panda"] }),
  e("fairprice", "FairPrice", "fairprice.com.sg", "Grocery", ["SG"], 64, { aliases: ["ntuc", "ntuc fairprice"] }),
  // ------------------------------------------------------------ Australia: more
  e("aldi-au", "ALDI", "aldi.com.au", "Grocery", ["AU"], 48),
  // ------------------------------------------------------------ New Zealand
  e("countdown", "Woolworths NZ", "woolworths.co.nz", "Grocery", ["NZ"], 72, { aliases: ["countdown", "woolworths"] }),
  e("newworld", "New World", "newworld.co.nz", "Grocery", ["NZ"], 56),
  e("paknsave", "PAK'nSAVE", "paknsave.co.nz", "Grocery", ["NZ"], 52, { aliases: ["pak n save", "paknsave"] }),
  // ------------------------------------------------------------ Japan
  e("amazon-jp", "Amazon", "amazon.co.jp", "Shopping", ["JP"], 98, { search: "https://www.amazon.co.jp/s?k={q}" }),
  e("zozotown", "ZOZOTOWN", "zozo.jp", "Fashion", ["JP"], 60, { aliases: ["zozo"] }),
  e("demaecan", "Demae-can", "demae-can.com", "Food", ["JP"], 56, { aliases: ["demaecan", "出前館"] }),
  e("tabelog", "Tabelog", "tabelog.com", "Food", ["JP"], 56, { aliases: ["食べログ"], keywords: ["restaurant", "reservation"] }),
  e("jalan", "Jalan", "jalan.net", "Stays", ["JP"], 52, { aliases: ["じゃらん"], keywords: ["hotel", "ryokan"] }),
  // ------------------------------------------------------------ South Korea
  e("musinsa", "MUSINSA", "musinsa.com", "Fashion", ["KR"], 58),
  e("baemin", "Baemin", "baemin.com", "Food", ["KR"], 80, { aliases: ["baedal minjok", "배달의민족", "배민"] }),
  e("yogiyo", "Yogiyo", "yogiyo.co.kr", "Food", ["KR"], 56, { aliases: ["요기요"] }),
  e("yanolja", "Yanolja", "yanolja.com", "Stays", ["KR"], 50, { aliases: ["nol", "interpark", "interpark ticket"], keywords: ["hotel", "tickets"] }),
  // ------------------------------------------------------------ Southeast Asia: more
  e("lineman", "LINE MAN", "lmwn.com", "Food", ["TH"], 64, { aliases: ["lineman", "line man", "line man wongnai"], signIn: "https://lmwn.com/lineman/" }),
  e("bigc", "Big C", "bigc.co.th", "Grocery", ["TH"], 48),
  e("zalora", "ZALORA", "zalora.com.my", "Fashion", ["MY", "SG", "PH", "ID"], 52),
  // ------------------------------------------------------------ Hong Kong, Taiwan
  // ------------------------------------------------------------ Pakistan, Bangladesh, Nepal, Sri Lanka
  e("chaldal", "Chaldal", "chaldal.com", "Grocery", ["BD"], 54),
  // ============================================================ Vietnam (more)
  e("shopeefood", "ShopeeFood", "shopeefood.vn", "Food", ["VN"], 78, { aliases: ["shopee food", "now"] }),
  e("bachhoaxanh", "Bách hoá XANH", "bachhoaxanh.com", "Grocery", ["VN"], 66, { aliases: ["bach hoa xanh"] }),
  // ============================================================ Thailand (more)
  e("lotuss-th", "Lotus's", "lotuss.com", "Grocery", ["TH"], 62, { aliases: ["lotus", "lotuss", "tesco lotus"] }),
  e("makro-th", "Makro", "makro.pro", "Grocery", ["TH"], 56),
  // ============================================================ Indonesia (more)
  e("klikindomaret", "Klik Indomaret", "klikindomaret.com", "Grocery", ["ID"], 62, { aliases: ["indomaret"] }),
  e("alfagift", "Alfagift", "alfagift.id", "Grocery", ["ID"], 59, { aliases: ["alfamart"] }),
  e("sayurbox", "Sayurbox", "sayurbox.com", "Grocery", ["ID"], 46),
  e("zalora-id", "Zalora", "zalora.co.id", "Fashion", ["ID"], 59),
  // ============================================================ Philippines (more)
  e("metromart", "MetroMart", "metromart.com", "Grocery", ["PH"], 50),
  e("smmarkets", "SM Markets", "smmarkets.ph", "Grocery", ["PH"], 53),
  e("zalora-ph", "Zalora", "zalora.com.ph", "Fashion", ["PH"], 56),
  // ============================================================ Malaysia and Singapore (more)
  e("lotuss-my", "Lotus's", "lotuss.com.my", "Grocery", ["MY"], 56, { aliases: ["lotus", "lotuss", "tesco"] }),
  e("amazon-sg", "Amazon", "amazon.sg", "Shopping", ["SG"], 88, { search: "https://www.amazon.sg/s?k={q}" }),
  e("zalora-sg", "Zalora", "zalora.sg", "Fashion", ["SG"], 56),
  e("deliveroo-sg", "Deliveroo", "deliveroo.com.sg", "Food", ["SG"], 66),
  // ============================================================ Taiwan and Hong Kong (more)
  e("deliveroo-hk", "Deliveroo", "deliveroo.hk", "Food", ["HK"], 66),
  e("keeta", "Keeta", "keeta.com", "Food", ["HK", "SA"], 62),
  e("wellcome", "Wellcome", "wellcome.com.hk", "Grocery", ["HK"], 59),
  e("parknshop", "PARKnSHOP", "pns.hk", "Grocery", ["HK"], 59, { aliases: ["park n shop"] }),
  // ============================================================ South Korea and Japan (more)
  e("kurly", "Kurly", "kurly.com", "Grocery", ["KR"], 72, { aliases: ["market kurly"] }),
  e("oisix", "Oisix", "oisix.com", "Grocery", ["JP"], 50),
  e("rakuten-travel", "楽天トラベル", "travel.rakuten.co.jp", "Stays", ["JP"], 66, { aliases: ["rakuten travel"], signIn: "https://travel.rakuten.co.jp/" }),
  // ============================================================ South Asia (more)
  e("khaadi", "Khaadi", "khaadi.com", "Fashion", ["PK"], 62),
  e("gulahmed", "Gul Ahmed", "gulahmedshop.com", "Fashion", ["PK"], 56),
  e("sapphire", "Sapphire", "pk.sapphireonline.pk", "Fashion", ["PK"], 53, { signIn: "https://pk.sapphireonline.pk/" }),
  e("naheed", "Naheed", "naheed.pk", "Grocery", ["PK"], 46),
  e("aarong", "Aarong", "aarong.com", "Fashion", ["BD"], 59),
  e("shwapno", "Shwapno", "shwapno.com", "Grocery", ["BD"], 53),
  e("keells", "Keells", "keellssuper.com", "Grocery", ["LK"], 59),
  e("cargills", "Cargills Online", "cargillsonline.com", "Grocery", ["LK"], 53, { aliases: ["cargills"] }),
  e("odel", "ODEL", "odel.lk", "Fashion", ["LK"], 50, { signIn: "https://odel.lk/" }),
  e("foodmandu", "Foodmandu", "foodmandu.com", "Food", ["NP"], 66),
  // ============================================================ New Zealand (more)
  e("farmers", "Farmers", "farmers.co.nz", "Fashion", ["NZ"], 53),
  e("delivereasy", "Delivereasy", "delivereasy.co.nz", "Food", ["NZ"], 50),
  // ============================================================ Central Asia
  e("arbuz", "Arbuz.kz", "arbuz.kz", "Grocery", ["KZ"], 50, { aliases: ["arbuz"] }),
];
