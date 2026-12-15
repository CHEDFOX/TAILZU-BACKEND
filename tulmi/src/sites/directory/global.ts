/** THE DIRECTORY'S SITES OF EVERYWHERE: THE SITES PEOPLE USE IN EVERY COUNTRY (src/sites/directory.ts says what an entry promises and how each is verified). */
import { ALL, e } from "./entry.js";
import type { SiteEntry } from "../catalog.js";

export const GLOBAL: readonly SiteEntry[] = [
  // ============================================================ everywhere
  e("shein", "SHEIN", "shein.com", "Fashion", ALL, 80, { aliases: ["shein"], notIn: ["IN"] }),
  e("apple", "Apple", "apple.com", "Shopping", ALL, 70, { keywords: ["iphone", "mac", "ipad", "apple store"] }),
  e("zara", "Zara", "zara.com", "Fashion", ALL, 64),
  e("hm", "H&M", "hm.com", "Fashion", ALL, 64, { aliases: ["h and m", "hm", "h&m"] }),
  e("nike", "Nike", "nike.com", "Fashion", ALL, 66, { keywords: ["sneakers", "shoes", "running"] }),
  e("netflix", "Netflix", "netflix.com", "Streaming", ALL, 92, { keywords: ["movies", "series", "shows", "subscription"] }),
  e("primevideo", "Prime Video", "primevideo.com", "Streaming", ALL, 78, { aliases: ["amazon prime video", "prime"], keywords: ["movies", "series"] }),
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
  e("uber", "Uber", "uber.com", "Travel", ALL, 90, { keywords: ["cab", "taxi", "ride", "rides"], notIn: ["VN", "TH", "ID", "PH", "MY", "SG", "PK", "DZ", "TN", "IQ"] }),
  e("ubereats", "Uber Eats", "ubereats.com", "Food", ALL, 80, { aliases: ["ubereats"], notIn: ["IN", "KE", "NG", "EG", "SA", "AE", "PK", "BD", "ID", "MY", "PH", "SG", "TH", "VN", "KR", "CZ", "RO", "UA", "UY", "AR", "DZ", "TN", "IQ", "LB", "JO", "MA", "KZ"] }),
  e("dhl", "DHL", "dhl.com", "Parcels", ALL, 72, { keywords: ["courier", "tracking", "express"] }),
  // ------------------------------------------------------------ everywhere: more
  e("wolt", "Wolt", "wolt.com", "Food", ["DE", "PL", "SE", "DK", "NO", "FI", "JP", "IL", "GR", "CZ", "AT", "HU", "RO", "HR", "CY", "EE", "LV", "LT", "SK", "RS", "AZ", "GE", "KZ"], 52, { signIn: "https://wolt.com/" }),
  e("glovo", "Glovo", "glovoapp.com", "Food", ["ES", "IT", "PT", "PL", "RO", "UA", "KE", "NG", "GH", "MA", "UG", "CI", "GE", "KZ"], 50),
  // ============================================================ Everywhere (more)
];
