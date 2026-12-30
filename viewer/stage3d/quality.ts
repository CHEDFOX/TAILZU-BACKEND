/**
 * KEEPING IT SMOOTH: which quality to draw at, decided from how long the frames really take.
 *
 * A page is made once and opened on everything from a desktop with a graphics card to an old phone, and its writer sees none of them. So the stage
 * starts high and watches: slow frames step it down (fewer pixels first, then the costly effects), and it tries one step up again after a long smooth
 * stretch. Two things keep it honest:
 *
 *   - a step up that turns out slow is taken back and never tried again, so it does not pump up and down;
 *   - a screen that is simply capped (a phone saving power shows 30 frames a second whatever it draws) is recognised, because drawing less changes
 *     nothing there. Then the quality goes back up and stays.
 *
 * No three and no page here: time in, a level out, which the unit tests drive.
 */

export interface Level {
  /** Most pixels drawn per CSS pixel. */
  pixels: number;
  /** Samples for smooth edges. */
  samples: number;
  shadowMap: number;
  /** Many samples in a shadow's soft edge, or few. */
  softShadows: boolean;
  /** Shading where surfaces meet. */
  corners: boolean;
  /** How finely an out-of-focus blur is sampled: larger is coarser. */
  blurStep: number;
  /** Glass sees the scene behind it at this share of the resolution. */
  glass: number;
  /** Redraw the shadow under things every n frames. */
  contactEvery: number;
}

export const LEVELS: readonly Level[] = [
  { pixels: 2, samples: 4, shadowMap: 2048, softShadows: true, corners: true, blurStep: 2, glass: 1, contactEvery: 1 },
  { pixels: 1.5, samples: 4, shadowMap: 2048, softShadows: true, corners: true, blurStep: 2.4, glass: 0.75, contactEvery: 1 },
  { pixels: 1.25, samples: 4, shadowMap: 1024, softShadows: true, corners: false, blurStep: 3, glass: 0.5, contactEvery: 2 },
  { pixels: 1, samples: 4, shadowMap: 1024, softShadows: false, corners: false, blurStep: 3.8, glass: 0.5, contactEvery: 3 },
  { pixels: 0.75, samples: 2, shadowMap: 1024, softShadows: false, corners: false, blurStep: 4.8, glass: 0.35, contactEvery: 6 },
  { pixels: 0.5, samples: 0, shadowMap: 512, softShadows: false, corners: false, blurStep: 6, glass: 0.25, contactEvery: 12 },
];

const SLOW_MS = 24; // under about 42 frames a second it stops looking smooth
const SMOOTH_MS = 18.5;
const WINDOW = 24;
const CLIMB_AFTER_MS = 8000;
/** A pause this long is not a slow frame: the page was hidden, or nothing was being drawn. */
const GAP_MS = 1500;

export interface Governor {
  readonly level: number;
  /** One drawn frame that followed another directly. Returns true when the level changed. */
  frame(ms: number): boolean;
}

const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1]!;

export function createGovernor(start = 0, levels = LEVELS.length): Governor {
  const last = levels - 1;
  let level = Math.min(Math.max(0, start), last);
  /** The best level still worth trying. */
  let best = 0;
  let times: number[] = [];
  let smoothFor = 0;
  /** What the last steps down brought: the frame time before each, and where it started. */
  let before = 0;
  let fell = 0;
  let from = level;
  let capped = false;
  let climbed = false;

  const set = (to: number): boolean => {
    times = [];
    smoothFor = 0;
    if (to === level) return false;
    level = to;
    return true;
  };

  return {
    get level() {
      return level;
    },
    frame(ms) {
      if (!(ms > 0) || ms > GAP_MS) return false;
      times.push(ms);
      // A frame that takes a tenth of a second needs no long look: three of them settle it.
      const crawling = times.length >= 3 && Math.min(...times.slice(-3)) > 100;
      if (times.length < WINDOW && !crawling) return false;
      const now = median(crawling ? times.slice(-3) : times);

      if (now > SLOW_MS) {
        smoothFor = 0;
        if (climbed) {
          // The step up did not hold: back down for good.
          climbed = false;
          best = level + 1;
          return set(Math.min(level + 1, last));
        }
        if (capped) return set(level);
        // A quarter of the pixels and not a bit faster, at a speed a screen can be held to: it is the screen (or the page's own code), not the drawing.
        if (fell >= 3 && now < 60 && now > before * 0.92) {
          capped = true;
          best = from;
          return set(from);
        }
        if (level >= last) return set(level);
        if (fell === 0) {
          from = level;
          before = now;
        }
        const step = now > 90 ? 2 : 1;
        fell += step;
        return set(Math.min(level + step, last));
      }

      const spent = times.reduce((a, b) => a + b, 0);
      times = [];
      climbed = false;
      fell = 0;
      capped = false;
      smoothFor = now < SMOOTH_MS ? smoothFor + spent : 0;
      if (level > best && smoothFor > CLIMB_AFTER_MS) {
        climbed = true;
        return set(level - 1);
      }
      return false;
    },
  };
}
