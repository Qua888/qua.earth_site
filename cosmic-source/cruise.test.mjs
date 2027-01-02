import assert from 'node:assert/strict';
import test from 'node:test';
import { centers, columns, isolated } from './amethyst.ts';
import { SPHERE_START, SPHERE_END, createCruise, closePassRadius, ENTRY_AZIMUTH, spherePassRadius, TURN_BEATS, PASS_BEATS } from './cruise.ts';

const outer = spherePassRadius(38, 6.85410196625);
const near = (a, b) => assert(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('Close magnification, outer distance, and turn duration', () => {
  const priorClose = 9.15 * 1318 / 3425 / (1.09 * 1.13 ** 2);
  near(priorClose / closePassRadius(3425, 1318), 1.20);
  near(outer / 465.11184902395286, 1.34);
  assert.equal(TURN_BEATS, 16 * 4);
  assert.equal(SPHERE_END - SPHERE_START, 2 * 4);
});

for (const [width, height] of [[3425, 1318], [1440, 900], [1664, 1284], [768, 1024], [390, 844]]) {
  const entry = 10.6 * Math.min(3.45, Math.max(1, 1.66 * height / width));
  const close = closePassRadius(width, height);
  test(`Smooth pullback and return at ${width} × ${height}`, () => {
    const cruise = createCruise(entry, outer, close);
    const steps = 64;
    let last = Math.log(entry), speed = 0, acceleration = 0;
    for (let frame = 0; frame <= 89 * steps; frame++) {
      const beat = frame / steps;
      const { radius } = cruise.advance(beat, entry, .084);
      const nextSpeed = (Math.log(radius) - last) * steps;
      const nextAcceleration = (nextSpeed - speed) * steps;
      if (beat === 41) near(radius, 38 + 14 * (entry - 10.6) / (10.6 * 2.45));
      if (beat === 71) near(radius, 38);
      if (beat > 0) assert(beat <= (SPHERE_START + SPHERE_END) / 2 ? nextSpeed > 0 : nextSpeed < 0, `unexpected reversal at ${beat}`);
      if (beat >= 40 && beat <= 80) {
        assert(Math.abs(nextAcceleration) < .08);
        assert(Math.abs(nextAcceleration - acceleration) < .003);
      }
      last = Math.log(radius);
      speed = nextSpeed;
      acceleration = nextAcceleration;
    }
  });

  test(`Two complete camera passes from radius ${entry}`, () => {
    const cruise = createCruise(entry, outer, close);
    near(close * width / height, 9.15 / (1.09 * 1.13 ** 2 * 1.20));
    let radius = entry, elevation = .084, azimuth = ENTRY_AZIMUTH;
    let high = 0, low = 0, distance = Infinity, roll = 0, turn = 0;
    const steps = 32;
    for (let frame = 0; frame <= 2 * PASS_BEATS * steps; frame++) {
      const beat = frame / steps, phase = beat % PASS_BEATS;
      const pose = cruise.advance(beat, radius, elevation, roll);
      const step = Math.atan2(Math.sin(pose.roll - roll), Math.cos(pose.roll - roll));
      assert(Math.abs(step) < .34 / steps);
      turn += step;
      roll = pose.roll;
      assert(Math.abs(Math.log(pose.radius / radius)) < .32 / steps);
      assert(Math.abs(pose.elevation - elevation) < .08 / steps);
      ({ radius, elevation } = pose);
      azimuth += pose.yaw;
      assert(radius >= close && radius > 1.55 && radius <= outer);
      if (phase === 100) near(radius, close);
      if (phase >= SPHERE_START && phase <= SPHERE_END) {
        assert(radius >= outer * .86 - 1e-6);
        if (phase === SPHERE_START + 4) {
          near(radius, outer);
          assert(Math.cos(roll) < -.98);
        }
      } else {
        assert(radius < outer * .86);
      }
      if (phase === 0) {
        near(radius, entry);
        near(azimuth, ENTRY_AZIMUTH);
        near(turn, beat / PASS_BEATS * Math.PI * 2);
      }
      if (frame) {
        const positive = phase > 0 && phase <= TURN_BEATS;
        assert(positive ? pose.yaw > 0 : pose.yaw < 0);
        const inTurn = phase % TURN_BEATS;
        if (inTurn > 4 && inTurn <= 60) near(Math.abs(pose.yaw) * steps, .04746 * 2 * 1.13 * .95);
      }
      high = Math.max(elevation, high);
      low = Math.min(elevation, low);
      if (Math.abs(elevation) < .04) assert(radius > 9);
      // Check both layers of the sphere cluster during the wider pass.
      for (const scale of [1, 6.85410196625]) {
        const r = radius / (23 * scale);
        if (r < 1.1 || r > 7) continue;
        for (const [x, y, z] of centers) {
          distance = Math.min(distance, Math.hypot(
            r * Math.cos(elevation) * Math.sin(azimuth) - x,
            r * Math.sin(elevation) - y,
            r * Math.cos(elevation) * Math.cos(azimuth) - z,
          ));
        }
      }
    }
    assert(high > .7 && low < -.6);
    assert(distance > 1.08);
  });
}
test('Resuming after manual steering starts at the chosen pose', () => {
  const path = createCruise(10.6, outer, closePassRadius(3425, 1318));
  path.advance(0, 10.6, .084);
  path.interrupt();
  const pose = path.advance(64, 6, -.2, -2.8);
  near(Math.atan2(Math.sin(pose.roll), Math.cos(pose.roll)), -2.8);
  near(pose.radius, 6);
  near(pose.elevation, -.2);
  near(pose.yaw, 0);
});

test('Motion carries through the closest pass and across the inner orbit reversal', () => {
  const path = createCruise(10.6, outer, closePassRadius(3425, 1318));
  const poses = [];
  for (let beat = 0; beat <= PASS_BEATS + 1; beat++) {
    poses.push(path.advance(beat, 10.6, .084));
  }
  assert(poses[99].elevation < poses[100].elevation);
  assert(poses[100].elevation < poses[101].elevation);
  const before = poses[PASS_BEATS - 1], turn = poses[PASS_BEATS], after = poses[PASS_BEATS + 1];
  assert(before.radius < turn.radius && turn.radius < after.radius);
  assert(before.elevation > turn.elevation && after.elevation > turn.elevation);
  assert(turn.yaw < -.02 && after.yaw > .02);
  near(turn.yaw, -after.yaw);
});

test('Original 19-sphere geometry with links only between vertical neighbors', () => {
  assert.equal(centers.length, 19);
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (Math.abs(x) + Math.abs(y) + Math.abs(z) > 2) continue;
    assert(centers.some(([a,b,c]) => a === x * 2.65 && b === y * 2.65 && c === z * 2.65));
  }
  assert.equal(columns.length, 5);
  for (const { x, z, rows } of columns) {
    assert.deepEqual(rows, [-2.65, 0, 2.65]);
    for (const y of rows) assert(centers.some(([a,b,c]) => a === x && b === y && c === z));
  }
});


test('Every unpaired sphere has its own open vertical beam', () => {
  assert.equal(isolated.length, 4);
  for (const {x, z, rows} of isolated) {
    assert.deepEqual(rows, [0]);
    assert.equal(Math.abs(x), 2.65);
    assert.equal(Math.abs(z), 2.65);
  }
  assert.equal([...columns, ...isolated].flatMap(c => c.rows).length, 19);
});
