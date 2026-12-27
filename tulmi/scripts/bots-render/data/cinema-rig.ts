/**
 * A small film for the render check: two people, two places, four shots.
 */
import { blankShot } from "../../../src/cinema/flow.js";
import type { Bible, Film, ShotCard } from "../../../src/cinema/types.js";

export const bible = (over: Partial<Bible> = {}): Bible => ({
  title: "Chai in the Rain",
  logline: "A chai seller's stall becomes the street's shelter in the first monsoon rain.",
  genre: "ad",
  tone: "warm",
  style: "live",
  language: "hi",
  look: {
    palette: "amber, teal, wet asphalt grey, marigold yellow", light: "overcast monsoon daylight with warm tungsten practicals", lens: "anamorphic, gentle oval bokeh",
    stock: "35mm film", grade: "warm highlights, teal shadows, soft contrast, lifted blacks", texture: "fine grain, soft halation around the bulbs",
  },
  characters: [
    { key: "ravi", name: "Ravi", look: "a man of 55, warm brown skin, deep-set kind eyes, grey stubble, a small scar on his left eyebrow, slim, slightly stooped", wardrobe: "a faded indigo cotton kurta with rolled sleeves, a checked gamcha over his shoulder, worn leather chappals", voice: "low, warm, unhurried Mumbai Hindi", ref: null },
    { key: "meera", name: "Meera", look: "a 20-year-old student, light brown skin, short curly black hair, round wire glasses, freckles", wardrobe: "a bright yellow PVC raincoat over a white tee and blue jeans, white canvas sneakers", voice: "quick, bright, a little breathless", ref: null },
  ],
  places: [
    { key: "stall", name: "the chai stall", look: "a tin-roofed wooden stall on a Mumbai street corner, a dented aluminium kettle on a blue flame, glass tumblers on a steel tray, steam rising", ref: null },
    { key: "street", name: "the street", look: "a narrow lane of peeling blue and ochre walls, puddles reflecting shop signs, parked scooters under plastic covers", ref: null },
  ],
  music: "slow tabla and strings",
  lookRef: null,
  ...over,
});

export const card = (n: number, over: Partial<ShotCard> = {}): ShotCard => ({
  n,
  beat: "the rain arrives",
  intent: "the viewer feels the comfort of a hot chai as the rain begins",
  size: "wide",
  angle: "eye",
  move: "static",
  lens: 35,
  cast: ["ravi"],
  place: "stall",
  action: "Ravi pours chai as the first drops hit the tin roof",
  performance: "he glances up at the roof, a small smile; his wrist lifts the kettle high so the chai froths",
  camera: "a slow push-in from medium to medium-close over the shot, focus holding on his hands then racking to his face",
  frame: "Ravi behind the counter, steam rising, the street behind him",
  composition: "the kettle and tumblers in the foreground left, Ravi on the right third, the rain-dark street soft behind",
  atmosphere: "steam curling from the kettle, the first fat raindrops streaking past the bulb",
  end: "Ravi looks up at the rain, smiling",
  light: "soft cool daylight from the street behind, a bare 3200K bulb over the counter as the warm key from above left, a faint rim on his shoulders",
  seconds: 5,
  lines: [],
  vo: null,
  sound: "rain on tin, kettle",
  link: "cut",
  motion: 1,
  physics: false,
  crowd: false,
  text: null,
  pin: null,
  ...over,
});

export const shots = (): ShotCard[] => [
  card(1, { size: "extreme-wide", cast: [], place: "street", action: "Rain sweeps down the lane", frame: "The empty lane under dark clouds", physics: true, move: "drone", vo: "Har baarish ki ek kahani hoti hai." }),
  card(2),
  card(3, { size: "close", cast: ["meera"], place: "street", action: "Meera runs through the rain towards the stall", motion: 3, move: "tracking", physics: true }),
  card(4, { size: "medium", cast: ["ravi", "meera"], lines: [{ who: "ravi", text: "Andar aa jao, beta." }], action: "Ravi hands Meera a glass of chai", link: "cut" }),
];

export const film = (over: Partial<Film> = {}): Film => {
  const s = shots();
  return {
    id: "f1",
    ownerId: "u1",
    status: "boarding",
    hold: null,
    idea: "a 20 second ad for my chai stall in the Mumbai rain",
    aspect: "16:9",
    tier: "standard",
    length: 20,
    voice: "nova",
    budgetPaise: 0,
    spentPaise: 0,
    script: { bible: bible(), shots: s },
    shots: s.map((c) => blankShot(c.n)),
    takes: [],
    cut: { video: null, srt: null, seconds: 0, of: null },
    notes: [],
    error: null,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
};


