/**
 * Tuned bootstrap values that make the phone's pages and opening animation smoother. They replace the knob manifest's defaults
 * (appKnobsData.ts) in withAppKnobs, below the catalog (a flag the bootstrap already sets is left alone) and below any control
 * console rule (a rule still overrides them).
 */
export const SMOOTH_FLAGS: Readonly<Record<string, number>> = {
  // On the phone each poll writes three values into the screen's state and (on today's screens) every write redraws the whole
  // page: at 1500 ms that is a redraw of the open chat every 1.5 s. The phone also re-checks whenever the app comes back to the
  // front, so 10 s loses nothing when returning from Settings.
  "device.signalsPollMs": 10000,
  // The warm pass (prefetch + cache refresh) used to start 600 ms after the first screen was ready, in the middle of the opening
  // animation; 4000 puts it after.
  "app.warmDelayMs": 4000,
};
