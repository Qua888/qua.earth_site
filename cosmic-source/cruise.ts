// A full pass is 32 bars of 4/4. Measure everything in audio beats, so the
// turns stay on the bar even when the GPU drops frames or playback pauses.
export const TURN_BEATS = 64;
export const PASS_BEATS = TURN_BEATS * 2;
export const SPHERE_START = 68;
export const SPHERE_END = SPHERE_START + 2 * 4;
const SPHERE_MID = (SPHERE_START + SPHERE_END) / 2;
const INNER_EASE = 3;
const OUTER_EASE = 4;
const TURN_RATE = 0.04746 * 2 * 1.13 * 0.95; // double-time orbit, still measured in 116 BPM beats
// Align the faster orbit with the gap between the first two crystals.
export const ENTRY_AZIMUTH = 0.558;
// The disk shader scales the view by height. Keep the framing
// responsive and magnify the closest approach on both wide and tall screens.
const PEAK_ZOOM = 1.20;
export function closePassRadius(width: number, height: number) {
  return Math.min(22, Math.max(3.5, 9.15 * height / width)) / (1.09 * 1.13 ** 2 * PEAK_ZOOM);
}
export function spherePassRadius(detailRadius: number, scale: number) {
  // Preserve the previous framing as the reference for the wider flyby.
  const previous = detailRadius * scale ** 0.73 * 1.23 * 1.13 * 1.34 * 1.16 * 1.13 * 1.23;
  return previous * 1.34;
}

function smooth(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// At the inner reversal, integrate a cubic velocity curve. The camera
// accelerates continuously through zero speed instead of hanging there.
// Leave the four-beat easing on the way to the spheres unchanged.
function turn(beat: number) {
  const t = Math.min(beat, PASS_BEATS - beat);
  if (t < INNER_EASE) {
    const x = t / INNER_EASE;
    return TURN_RATE * INNER_EASE * x * x * (0.75 - 0.125 * x * x);
  }
  const lag = INNER_EASE * 3 / 8;
  if (t > TURN_BEATS - OUTER_EASE) {
    const x = (TURN_BEATS - t) / OUTER_EASE;
    const ramp = OUTER_EASE * x * x * x * (1 - 0.5 * x);
    return TURN_RATE * (TURN_BEATS - lag - OUTER_EASE / 2 - ramp);
  }
  return TURN_RATE * (t - lag);
}

// Interpolate log distance with continuous velocity. Weighted slopes
// prevent overshoot at the close pass and where we coast past the spheres.
function radialPath(entry: number, outer: number, close: number) {
  const baseClose = close * PEAK_ZOOM;
  const zoomGain = Math.log(PEAK_ZOOM);
  const beats = [0, 14, 22, 28, 34, 44, 51, 57, 62, SPHERE_START, SPHERE_MID, SPHERE_END, 82, 87, 90, 104, 116, 128];
  // Scale both shoulders with the closest approach so a portrait pass
  // never overshoots its framing or flattens out before the turn.
  const approach = (fraction: number) => entry * (baseClose / entry) ** fraction;
  const retreat = (fraction: number) => baseClose * (29 / baseClose) ** fraction;
  // Cross the disk/sphere boundary (radius 38) at beats 57 and 87.
  // Spread the extra travel across both shoulders of the two-bar arc.
  const radii = [entry, approach(.25), approach(.66), baseClose,
    retreat(.20), retreat(.585), retreat(.80), 38, 142,
    outer * .86, outer, outer * .86, 136, 38, 30.5,
    13 * (entry / 10.6) ** .65, 11 * (entry / 10.6) ** .85, entry];
  const values = radii.map(Math.log);
  const rates = beats.slice(1).map((t, i) => (values[i+1] - values[i]) / (t - beats[i]));
  const slopes = beats.map((_, i) => {
    // The last and first knots are the same point on a continuous ride.
    const a = rates[(i + rates.length - 1) % rates.length], b = rates[i % rates.length];
    return a * b > 0 ? 2 * a * b / (a + b) : 0;
  });
  // Solve for the internal tangents of a clamped cubic spline. Match
  // acceleration at the scale changes without shifting the two-bar arc.
  function smoothPass(start: number, end: number) {
    const weights: number[] = [];
    for (let i = start + 1; i < end; i++) {
      const left = beats[i] - beats[i - 1], right = beats[i + 1] - beats[i];
      const divisor = 2 * (left + right) - right * (weights[i - 1] ?? 0);
      weights[i] = left / divisor;
      slopes[i] = (3 * (right * rates[i - 1] + left * rates[i]) - right * slopes[i - 1]) / divisor;
    }
    for (let i = end - 1; i > start; i--) slopes[i] -= weights[i] * slopes[i + 1];
  }
  const mid = beats.indexOf(SPHERE_MID);
  smoothPass(beats.indexOf(44), mid);
  smoothPass(mid, beats.indexOf(90));
  return (beat: number) => {
    const i = beats.findIndex(t => t > beat) - 1;
    const length = beats[i + 1] - beats[i];
    const t = (beat - beats[i]) / length;
    // Ease in the extra magnification for the near pass only. Rejoin the
    // original path before the camera crosses the plane of the disk.
    const peak = smooth(1 - Math.abs(beat - 28) / 14);
    return values[i] - zoomGain * peak + (values[i + 1] - values[i]) * smooth(t)
      + length * t * (1 - t) * ((1 - t) * slopes[i] - t * slopes[i + 1]);
  };
}

function flightPath(entry: number, outer: number, close: number) {
  const distance = radialPath(entry, outer, close);
  return (musicBeat: number) => {
    const beat = musicBeat % PASS_BEATS;
    // Cross the bright disk plane well outside its rim, never through it.
    // Carry the climb across the inner turn with a matching slope on both
    // sides. Start descending just before the zoom reverses at beat 28.
    const rise = Math.min(1, beat / 16);
    const climbRate = 0.022;
    // Join the next climb one beat early to carry momentum through the turn.
    const descent = Math.min(1, Math.max(0, (beat - 117) / 10));
    const elevation = 0.084 + 0.66 * smooth(rise)
      + climbRate * 16 * rise * (1 - rise) ** 2
      - 1.38 * smooth((beat - 24) / 36)
      + 0.16 * smooth((beat - 61) / 14)
      // Skim over the nearer crystal as the second layer comes into view.
      - 0.05 * smooth((beat - 46) / 9) + 0.145 * smooth((beat - 54) / 6.5) - 0.095 * smooth((beat - 71) / 9)
      + 0.946 * smooth((beat - 86) / 26)
      - (0.386 + climbRate) * smooth(descent)
      - climbRate * 10 * descent ** 2 * (1 - descent)
      + climbRate * Math.max(0, beat - 127);
    // Spread each half-roll over the approach and departure so the
    // shorter visit never speeds up the camera roll.
    const roll = -0.23 * smooth((beat - 46) / 10)
      + (Math.PI + 0.23) * smooth((beat - (SPHERE_MID - 16)) / 16)
      + 0.22 * smooth((beat - 66) / 12)
      + (Math.PI - 0.22) * smooth((beat - SPHERE_MID) / 16);
    return { turn: turn(beat), logRadius: distance(beat), elevation, roll };
  };
}

export function createCruise(entry: number, outer: number, close: number) {
  const sample = flightPath(entry, outer, close);
  let previous: ReturnType<typeof sample> | null = null;
  let lastBeat = 0, joinBeat = 0, joinLength = 0;
  let radialOffset = 0, heightOffset = 0, rollOffset = 0;
  return {
    interrupt() { previous = null; },
    advance(beat: number, radius: number, elevation: number, roll = 0) {
      const pose = sample(beat);
      // Dragging, pausing, and returning to a backgrounded tab should never
      // teleport the viewer to a position further along the route.
      if (!previous || beat < lastBeat || beat - lastBeat > 1) {
        previous = pose;
        joinBeat = beat;
        radialOffset = Math.log(radius) - pose.logRadius;
        heightOffset = Math.atan2(Math.sin(elevation - pose.elevation), Math.cos(elevation - pose.elevation));
        rollOffset = Math.atan2(Math.sin(roll - pose.roll), Math.cos(roll - pose.roll));
        joinLength = Math.max(12, Math.abs(radialOffset) * 9, Math.abs(heightOffset) * 13, Math.abs(rollOffset) * 6);
      }
      const offset = 1 - smooth((beat - joinBeat) / joinLength);
      const yaw = pose.turn - previous.turn;
      previous = pose;
      lastBeat = beat;
      return {
        yaw,
        roll: pose.roll + rollOffset * offset,
        radius: Math.min(outer, Math.max(close, Math.exp(pose.logRadius + radialOffset * offset))),
        elevation: pose.elevation + heightOffset * offset,
      };
    },
  };
}
