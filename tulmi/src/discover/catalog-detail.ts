/**
 * WHAT A PERSON ACTUALLY NEEDS TO KNOW BEFORE THEY GO.
 *
 * Kept beside the catalogue rather than in it (PHOTOS does the same) so a row stays one line to read and one line
 * to add, and so this can be filled in over time without touching the rows.
 *
 * Three questions, and only three, because they are the ones that decide whether somebody can really do a thing:
 *
 *   takes    how long it costs them — a morning, four days underground, twenty-five days with no road out
 *   getting  how they physically reach it, in one line
 *   need     the thing that can stop them: a permit, a cap, a lead time, a boat that sails nine times a year
 *
 * A FIELD IS LEFT OUT RATHER THAN GUESSED. Every one of these is shown to somebody deciding how to spend a week
 * and a lot of money, so a line that is only probably right is worse than no line. Prices and quotas move; where
 * one is given it is dated by the card's own wording, not stated as current.
 */

export interface Detail {
  /** "four days underground", "a morning", "twenty-five days". */
  takes?: string;
  /** One line on physically reaching it. */
  getting?: string;
  /** The permit, cap, lead time or condition that decides whether it happens at all. */
  need?: string;
  /**
   * HOW MANY DAYS OF A TRIP IT EATS, on the ground, not counting reaching the country.
   *
   * The same fact as `takes`, as a number a planner can add up: `takes` is a sentence for a person ("Four days
   * underground, six on the trip"), this is 6. Parsing the sentence was the obvious alternative and is exactly
   * the kind of guess the rest of this module refuses — "A day, or three" has two numbers in it and neither is
   * the answer. One day means one day of the trip, however few hours are spent on the thing itself.
   */
  days?: number;
  /**
   * HOW FAR AHEAD IT HAS TO BE ARRANGED, in days. The same fact as `need`, as a number a planner can refuse on:
   * `need` is for a person to read, this is for the code to act on, and a plan that puts Son Doong in next month
   * is a lie however well it is worded. Absent means turn up.
   *
   * Deliberately generous and round. These are "you have already missed it if you are inside this" numbers, not
   * quotes: a cap that sells out in a morning and a boat that sails nine times a year both land here.
   */
  leadDays?: number;
}

export const DETAIL: Readonly<Record<string, Detail>> = {
  // ---- the older catalogue -----------------------------------------------------------------------
  "lofoten-blue-hour": { takes: "Three or four days, to catch one clear one", getting: "Fly to Bodø or Evenes, then the E10 by car", need: "A car. The light happens where the buses do not go" , days: 4 },
  "hamnoy-bridge-dawn": { takes: "An hour, standing still in the cold", getting: "Reine, on the E10; the bridge itself is the viewpoint", need: "It is a working road — stand on the footway, not the carriageway" , days: 1 },
  "vestrahorn-black-sand": { takes: "A morning", getting: "Ring Road to Höfn, then the track out to Stokksnes", need: "A small landowner's fee at the café gate; the beach is private land" , days: 1 },
  "tre-cime-circuit": { takes: "Four to five hours on foot", getting: "The toll road up to Rifugio Auronzo, from Misurina", need: "The toll road shuts with the first snow and reopens around June" , days: 1 },
  "erg-chebbi-silence": { takes: "A night in the dunes", getting: "Merzouga, then camel or 4x4 into the erg", need: "A guide. The dunes move and there is nothing to navigate by" , days: 2 },
  "machu-picchu-first-light": { takes: "Half a day on the site", getting: "Train from Cusco to Aguas Calientes, then the shuttle bus", need: "A timed ticket on a named circuit, bought well ahead — they sell out" , leadDays: 60 , days: 1 },
  "wanaka-roys-peak": { takes: "Five to six hours return", getting: "Twenty minutes from Wanaka on the Mount Aspiring road", need: "1,200m of climbing, and a start before four to have it to yourself" , days: 1 },
  "angkor-wat": { takes: "A full day, or three", getting: "Fly to Siem Reap; tuk-tuk to the moat", need: "A park pass — one, three or seven days, bought at the ticket office" , days: 2 },
  "bagan-temple-plain": { takes: "Two or three days", getting: "Overland or by air to Nyaung-U", need: "An archaeological zone fee. Climbing the temples is no longer allowed" , days: 3 },
  "petra-siq-dawn": { takes: "A long day, two to see it properly", getting: "Two and a half hours by road from Amman", need: "A ticket; the Jordan Pass is cheaper if you are flying in anyway" , days: 2 },
  "borobudur-mist": { takes: "A morning", getting: "An hour from Yogyakarta", need: "Numbers on the upper terraces are capped — book the slot, not just the gate" , days: 1 },
  "hampi-boulders": { takes: "Two days", getting: "Overnight train or bus from Bengaluru to Hospet, then 30 minutes", need: "A bicycle or a scooter; the ruins run for miles" , days: 2 },
  "taj-first-light": { takes: "Two hours, at opening", getting: "Agra, by the Gatimaan from Delhi in under two hours", need: "A ticket timed to sunrise, and Friday it is closed" , days: 1 },
  "jiankou-wild-wall": { takes: "A long day from Beijing", getting: "Two to three hours out to Xizhazi village", need: "This section is unrestored and genuinely dangerous in places" , days: 1 },
  "ajanta-lamplight": { takes: "Half a day", getting: "Two hours from Aurangabad by road", need: "Closed Mondays. Photography inside is restricted to protect the paint" , days: 1 },
  "meteora-monasteries": { takes: "A day, or two to walk between them", getting: "Train from Athens or Thessaloniki to Kalambaka", need: "Each monastery keeps its own closing day, and a dress code" , days: 2 },
  "gobekli-tepe": { takes: "Half a day", getting: "Forty minutes from Şanlıurfa", need: "Shade and water — the site is a roofed shelter on an open hill" , days: 1 },
  "lalibela-bete-giyorgis": { takes: "Two days for the eleven churches", getting: "Fly to Lalibela from Addis Ababa", need: "A site pass, a local guide, and shoes you can take off repeatedly" , days: 2 },
  "great-zimbabwe": { takes: "Half a day", getting: "Thirty minutes from Masvingo", need: "A guide is worth it; almost nothing on site is signposted" , days: 1 },
  "karnak-hypostyle": { takes: "Three hours", getting: "Luxor east bank, a short drive from the centre", need: "Go at opening. By ten the hall is full and the light is flat" , days: 1 },
  "tikal-temple-four": { takes: "A day, or stay inside the park", getting: "An hour from Flores, which has the nearest airport", need: "A sunrise ticket is sold separately and lets you in before dawn" , days: 2 },
  "teotihuacan-dawn": { takes: "A morning", getting: "An hour from Mexico City by bus from Terminal Norte", need: "The pyramids are no longer climbable; the view is from the Calzada" , days: 1 },
  "rapa-nui-tongariki": { takes: "Three days to see the island", getting: "Five hours by air from Santiago — the only route", need: "A national park ticket, and most sites may be visited only once on it" , days: 3 },
  "uyuni-mirror": { takes: "A day trip, or three days across the altiplano", getting: "Fly or overnight bus to Uyuni from La Paz", need: "The mirror needs rain. Operators will tell you honestly if there is none" , days: 3 },
  "uluru-sunrise": { takes: "Two days", getting: "Fly to Ayers Rock, or five hours from Alice Springs", need: "A park pass. Climbing has been closed since 2019 at the owners' request" , days: 2 },
  "alhambra-nasrid": { takes: "Half a day", getting: "Granada, walkable uphill from the city", need: "The Nasrid Palaces are timed to the half hour and sell out weeks ahead" , leadDays: 30 , days: 1 },

  // ---- the exceptional list ----------------------------------------------------------------------
  "luxor-eclipse": { takes: "Six minutes twenty-three seconds, and a week around it", getting: "Fly to Luxor, or the sleeper from Cairo", need: "Accommodation on the centre line was going years ahead. Certified eclipse glasses" , leadDays: 365 , days: 7 },
  "sardine-run": { takes: "Seven to ten days, to get two or three in the water", getting: "Fly to Durban or East London, then down to Port St Johns", need: "Open-water certification, a strong stomach for the launch, and the honesty to accept it may not happen" , days: 9 },
  "monarch-michoacan": { takes: "Half a day at the sanctuary", getting: "Three hours from Mexico City to Angangueo or Ocampo", need: "A guide is compulsory. The groves are at 3,000m and the walk up is steep" , days: 1 },
  "smokies-fireflies": { takes: "One evening", getting: "Gatlinburg, Tennessee, then the shuttle to Elkmont", need: "A parking pass by lottery, drawn weeks before the dates are even known" , leadDays: 60 , days: 1 },
  "christmas-island-crabs": { takes: "A week, to be there when it starts", getting: "Fly from Perth — about four hours, a few flights a week", need: "The migration follows the first rain, so it cannot be booked to a date" , leadDays: 60 , days: 7 },
  "mara-balloon": { takes: "An hour aloft, and three or four days for a crossing", getting: "Light aircraft from Nairobi Wilson to an airstrip in the reserve", need: "Balloons lift before dawn and cancel on wind. Crossings are unscheduled" , leadDays: 60 , days: 4 },
  "snow-hill-emperors": { takes: "Ten to twelve days from Ushuaia", getting: "An icebreaker out of Ushuaia, then helicopter to the fast ice", need: "A handful of sailings a season, booked a year or two out, and they are cancelled outright when the ice is wrong" , leadDays: 365 , days: 11 },
  "skjervoy-orca": { takes: "Four or five days, for the weather", getting: "Fly to Tromsø, then three hours north by road or the coastal boat", need: "A drysuit for in-water trips, and about four hours of usable light a day" , days: 5 },
  "san-ignacio-greys": { takes: "Three days at the lagoon", getting: "Fly to Loreto or Guerrero Negro, then hours of dirt road", need: "A permit held by the camps inside the biosphere reserve; numbers on the water are capped" , leadDays: 90 , days: 3 },
  "silfra": { takes: "Two hours, including kitting up", getting: "Forty minutes from Reykjavík to Þingvellir", need: "A drysuit certification to dive it; snorkelling needs none" , days: 1 },
  "dominica-sperm-whales": { takes: "A week, for two or three encounters", getting: "Fly via Barbados, Antigua or Guadeloupe to Douglas-Charles", need: "One of a small number of government permits, held by licensed operators" , leadDays: 90 , days: 7 },
  "tonga-humpbacks": { takes: "A week on the water", getting: "Fly to Tongatapu, then the hop to Vava'u", need: "A licensed swim operator; four swimmers at a time is the legal limit" , leadDays: 90 , days: 7 },
  "ningaloo-whale-sharks": { takes: "A day on the boat", getting: "Fly to Exmouth or Learmonth from Perth", need: "A licensed tour, since spotter aircraft are how they are found at all" , days: 1 },
  "raja-ampat": { takes: "Ten days on a liveaboard", getting: "Fly to Sorong via Jakarta or Makassar, then the boat", need: "A marine park entry tag, and advanced certification for the current-swept sites" , leadDays: 180 , days: 10 },
  "kona-mantas": { takes: "Two hours after dark", getting: "Kailua-Kona on the Big Island; the sites are minutes offshore", need: "Nothing but a wetsuit and the willingness to kneel still on the sand" , days: 1 },
  "son-doong": { takes: "Four days underground, six on the trip", getting: "Fly to Dong Hoi, then an hour to Phong Nha", need: "One of roughly a thousand permits a year, through the single licensed operator, with a waiting list over a year" , leadDays: 400 , days: 6 },
  "deadvlei": { takes: "A morning, and a night nearby to be there at sunrise", getting: "Fly to Windhoek, then five hours to Sesriem; 4x4 for the last five kilometres", need: "A park permit, and staying inside the gate to be on the pan at first light" , days: 2 },
  "lencois": { takes: "Three days", getting: "Fly to São Luís, then four hours to Barreirinhas", need: "A 4x4 and a guide; there are no roads across the dunes" , days: 3 },
  "tsingy-bemaraha": { takes: "Three days, plus two to get there", getting: "Morondava, then eight hours of track and two river ferries", need: "A harness and a compulsory guide. The whole park closes in the rains" , leadDays: 60 , days: 5 },
  "ijen-blue-fire": { takes: "One night, starting at one in the morning", getting: "Banyuwangi, East Java, reachable by overnight train from Surabaya", need: "A proper gas mask, not the cloth ones sold at the gate" , days: 1 },
  "mt-yasur": { takes: "An evening", getting: "Fly to Tanna from Port Vila, then an hour by 4x4", need: "The volcano has an activity level posted daily, and it closes the rim without notice" , days: 1 },
  "kolmanskop": { takes: "Two hours", getting: "Ten minutes from Lüderitz, in the restricted diamond area", need: "A permit, and a separate sunrise permit if you want it empty" , days: 1 },
  "svalbard-polar-night": { takes: "Four or five days", getting: "Direct flights to Longyearbyen from Oslo and Tromsø", need: "Outside the settlement you are required to carry a rifle, because of the bears" , days: 5 },
  "vatnajokull-ice-cave": { takes: "Three hours", getting: "Jökulsárlón on the Ring Road, five hours from Reykjavík", need: "A guided trip only. Which caves are safe is decided week by week" , days: 1 },
  "chugach-heliski": { takes: "A week, to fly three or four days of it", getting: "Fly to Anchorage, then Valdez or Girdwood", need: "You pay for the week whether it flies or not, and must ski steep terrain in variable snow" , leadDays: 90 , days: 7 },
  "haute-route": { takes: "Six days hut to hut", getting: "Chamonix by train or bus from Geneva", need: "Glacier travel skills, crevasse rescue, and the fitness to skin 1,000m a day with a pack" , leadDays: 90 , days: 6 },
  "snowman-trek": { takes: "Twenty-five days", getting: "Fly to Paro, then the road to Gasa", need: "A licensed Bhutanese operator and the daily levy. Weather closes the route most years" , leadDays: 120 , days: 25 },
  "naadam": { takes: "Three days", getting: "Fly to Ulaanbaatar, then hours by road to a provincial festival", need: "Nothing but transport. The countryside festivals are free and still mostly local" , days: 3 },
  "oaxaca-muertos": { takes: "Three nights", getting: "Fly to Oaxaca direct from Mexico City", need: "Beds in the city are gone months ahead. The village cemeteries are where it stays real" , leadDays: 150 , days: 3 },
  "yi-peng": { takes: "Two nights", getting: "Fly to Chiang Mai", need: "The date moves with the lunar calendar and is confirmed only a few months out" , days: 2 },
  "hornbill-nagaland": { takes: "Four days", getting: "Fly to Dimapur, then three hours up to Kohima", need: "An Inner Line Permit for Nagaland, arranged before you travel" , leadDays: 45 , days: 4 },
  "up-helly-aa": { takes: "One very long night", getting: "Fly or overnight ferry to Lerwick from Aberdeen", need: "The whole island books out a year ahead for it" , leadDays: 300 , days: 1 },
  "kumano-kodo": { takes: "Four to five days walking", getting: "Train to Kii-Tanabe from Osaka, then the bus to Takijiri", need: "Nothing but a booking in each onsen town; your bag is moved on for you" , days: 5 },
  "gorilla-trek": { takes: "One hour with them, a day on your feet", getting: "Two hours from Kigali to Musanze", need: "A permit — about $1,500 in Rwanda, $800 in Uganda — capped by design, and that cap is what keeps the gorillas" , leadDays: 120 , days: 1 },
  "socotra": { takes: "Eight days, set by the flight", getting: "A weekly Yemenia flight from Jeddah, booked through an operator", need: "A permit and a licensed operator. Yemen carries a Do Not Travel advisory" , leadDays: 60 , days: 8 },
  "tristan-da-cunha": { takes: "Three weeks at least, set by the boat", getting: "A fishing vessel from Cape Town — six days each way, about nine sailings a year", need: "Permission from the island council before you sail, and nowhere to stay but a resident's house" , leadDays: 180 , days: 21 },
  "pamir-highway": { takes: "Eight to ten days driving", getting: "Start at Osh in Kyrgyzstan or Dushanbe in Tajikistan", need: "A GBAO permit on top of the visa, and fuel carried for 200km stretches" , leadDays: 45 , days: 9 },
  "atacama-sky": { takes: "Two nights", getting: "Fly to Calama, then an hour to San Pedro", need: "A moonless week. Altitude is 2,400m and the nights are genuinely cold" , days: 2 },
};

export const detailOf = (slug: string): Detail => DETAIL[slug] ?? {};
