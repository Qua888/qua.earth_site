// Measured fallback for the supplied master. Prefer the decoder's duration
// (MP3 padding may vary) and keep the exit tied to the final sample.
export const RED_SECONDS = 30.864;
export const INNER_RADIUS = 1.24;

export function redDistance(start: number, from: number, progress: number) {
  if (progress >= 1) return INNER_RADIUS;
  const span = Math.max(.000001, 1 - from);
  const t = Math.max(0, progress - from);
  // One short ease, then constant travel in log space. Integrating velocity
  // here avoids a frame-dependent camera lag at the inner sphere.
  const ramp = Math.min(.48 / RED_SECONDS, span / 2);
  const x = t / ramp;
  const travel = t < ramp ? ramp*x*x*x*(1-x/2) : t - ramp/2;
  return start * (INNER_RADIUS / start) ** (travel / (span - ramp/2));
}
