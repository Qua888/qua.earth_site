// The first downbeat clears the entry tunnel. The closing swell spans
// the inner hole and the three-second return tunnel, followed by its echo.
export const RED_SECONDS = 37.728;
export const RED_ENTRY = 3.4;
export const RED_HOLE = 31.55;
export const RED_TRAVEL = RED_HOLE - RED_ENTRY;
export const HOME_START = 33.55;
export const redProgressAt = (t: number) =>
  Math.max(0, Math.min(1, (t - RED_ENTRY) / RED_TRAVEL));
export const INNER_RADIUS = 1.24;

export function redDistance(start: number, from: number, progress: number) {
  if (progress >= 1) return INNER_RADIUS;
  const span = Math.max(.000001, 1 - from);
  const t = Math.max(0, progress - from);
  // One short ease, then constant travel in log space. Integrating velocity
  // here avoids a frame-dependent camera lag at the inner sphere.
  const ramp = Math.min(.48 / RED_TRAVEL, span / 2);
  const x = t / ramp;
  const travel = t < ramp ? ramp*x*x*x*(1-x/2) : t - ramp/2;
  return start * (INNER_RADIUS / start) ** (travel / (span - ramp/2));
}
