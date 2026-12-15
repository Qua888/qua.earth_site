import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three';

// A small, periodic gradient-noise tile supplies the gas texture at four
// scales. Generate it once so the disk also works offline without a fetch.
export function createAccretionNoise() {
  const size = 128, cells = 8;
  const gradients = new Float32Array(cells * cells * 2);
  let seed = 12873;
  for (let i = 0; i < gradients.length; i += 2) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const angle = seed / 4294967296 * Math.PI * 2;
    gradients[i] = Math.cos(angle);
    gradients[i + 1] = Math.sin(angle);
  }
  const at = (x: number, y: number, dx: number, dy: number) => {
    const i = 2 * ((y % cells) * cells + (x % cells));
    return gradients[i] * dx + gradients[i + 1] * dy;
  };
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) * cells / size, v = (y + 0.5) * cells / size;
      const i = Math.floor(u), j = Math.floor(v);
      const a = u - i, b = v - j;
      const s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
      const low = (1 - s) * at(i, j, a, b) + s * at(i + 1, j, a - 1, b);
      const high = (1 - s) * at(i, j + 1, a, b - 1) + s * at(i + 1, j + 1, a - 1, b - 1);
      data[y * size + x] = Math.round(127.5 + 158 * ((1 - t) * low + t * high));
    }
  }
  const map = new DataTexture(data, size, size, RedFormat);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export const accretionShader = /* glsl */ `
  uniform sampler2D uDiskNoise;

  vec3 accretionColor(float heat) {
    vec3 c = mix(vec3(0.32, 0.028, 1.10), vec3(1.05, 0.035, 0.89), smoothstep(0.18, 0.54, heat));
    c = mix(c, vec3(2.05, 0.065, 0.41), smoothstep(0.49, 0.72, heat));
    c = mix(c, vec3(2.9, 0.59, 0.085), smoothstep(0.68, 0.89, heat));
    return mix(c, vec3(5.0, 4.15, 3.5), smoothstep(0.86, 1.015, heat));
  }

  vec4 accretionDisk(vec3 eye, vec3 ray) {
    vec3 forward = -normalize(eye);
    // Project onto the lens plane, then sample the *same* annulus through
    // it. The front half masks the lens; its far half curls into two images.
    vec3 slope = (ray / max(dot(ray, forward), 0.001) - forward) * 0.52;
    float eyeDistance = length(eye);
    float imageRadius = eyeDistance * length(slope);
    vec3 straight = forward + slope;
    // A paper-thin disk still has a small visible cross section edge-on.
    float side = eye.y < 0.0 ? -1.0 : 1.0;
    float eyeHeight = side * max(abs(eye.y), eyeDistance * 0.006);
    straight.y += (eye.y - eyeHeight) / eyeDistance;
    float depth = -eyeHeight / (abs(straight.y) < 0.00001 ? side * 0.00001 : straight.y);
    float lens = 1.0 - smoothstep(0.80, 2.0, imageRadius);
    if (depth > 0.0 && depth < eyeDistance) {
      float radius = length(eye.xz + depth * straight.xz);
      float frontCoverage = 1.0 - smoothstep(4.8, 6.0, radius);
      lens = mix(lens, 1.0 - smoothstep(0.80, 2.0, radius), frontCoverage);
    }
    vec3 warped = forward + slope * (1.0 - lens);
    warped.y += (eye.y - eyeHeight) / eyeDistance;
    if (eyeHeight * warped.y >= 0.0 || abs(warped.y) < 0.00001) return vec4(0.0);
    vec2 hit = eye.xz - warped.xz * (eyeHeight / warped.y);
    float r = length(hit);
    float inward = (6.0 - r) / 4.5;
    vec2 uv = vec2(atan(hit.y, hit.x) * 0.15915494, inward);
    // The azimuth wraps by a whole turn. Filter across that seam with the
    // short angular difference, or a dark dashed spoke appears on the disk.
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5);
    dy.x -= floor(dy.x + 0.5);
    if (r <= 1.5 || r >= 6.0) return vec4(0.0);
    float drift = uCosmicBeat * 0.014;
    vec4 gas = vec4(
      textureGrad(uDiskNoise, uv + vec2(-drift, 0.13), dx, dy).r,
      textureGrad(uDiskNoise, uv * 2.0 + vec2(drift * 1.3, 0.37), dx * 2.0, dy * 2.0).r,
      textureGrad(uDiskNoise, uv * 4.0 - vec2(drift * 1.7, 0.19), dx * 4.0, dy * 4.0).r,
      textureGrad(uDiskNoise, uv * 8.0 + vec2(drift * 2.1, 0.53), dx * 8.0, dy * 8.0).r
    ) * 2.0 - 1.0;
    float falloff = smoothstep(0.0, 0.40, inward) * (1.0 - smoothstep(0.95, 1.0, inward));
    float heat = (inward + 0.48 * length(gas)) * falloff;
    float alpha = smoothstep(0.0, 0.94, heat);
    // Let the cooler, more transparent gas carry color before it dissolves.
    alpha += (1.0 - alpha) * 0.21 * smoothstep(0.0, 0.28, heat);
    return vec4(accretionColor(heat) * alpha, alpha);
  }
`;
