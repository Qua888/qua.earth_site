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
    vec3 color = accretionColor(heat);
    if (uCloseDetail > 0.0) {
      // Preserve variation across the hot band. The old palette reached
      // its final white swatch long before the brightest gas strands.
      vec2 fibers = vec2(uv.x * 6.0 - drift * 1.35, inward * 14.0 + gas.y * 0.26);
      float detail = textureGrad(uDiskNoise, fibers, dx * vec2(6.0, 14.0), dy * vec2(6.0, 14.0)).r;
      float filament = dot(gas, vec4(0.11, -0.10, 0.075, 0.06)) + (detail - 0.5) * 0.32;
      float temp = (0.80 * inward + 0.21 * length(gas) + filament) * falloff;
      vec3 closeColor = mix(vec3(0.23, 0.025, 1.85), vec3(1.45, 0.016, 1.05), smoothstep(0.25, 0.65, temp));
      closeColor = mix(closeColor, vec3(3.4, 0.06, 0.26), smoothstep(0.58, 0.80, temp));
      closeColor = mix(closeColor, vec3(4.6, 0.97, 0.06), smoothstep(0.76, 0.93, temp));
      closeColor = mix(closeColor, vec3(5.8, 4.4, 3.8), smoothstep(0.89, 1.05, temp));
      // The shimmer belongs to the orbiting gas. Use its own distorted
      // coordinates and opacity so the black aperture stays untouched.
      if (uMist > 0.0) {
        // As the lens fills the screen, carry the blue and green up to
        // the gold rim. The innermost strand keeps its original heat.
        float nearPass = 1.0 - smoothstep(2.15, 5.60, eyeDistance);
        float phase = uv.x * 12.566371 - uCosmicBeat * 0.17;
        float fold = inward + 0.022 * gas.x + 0.014 * gas.y + 0.016 * sin(phase);
        float band = fold - nearPass * 0.066;
        float outer = smoothstep(0.06, 0.29, inward) * (1.0 - smoothstep(0.77, 0.905, band));
        float cloud = smoothstep(-0.39, 0.39, 0.66 * gas.x - 0.46 * gas.y + 0.32 * gas.z + 0.38 * (detail - 0.5));
        float glint = smoothstep(0.37, 0.74, detail) * (0.5 + 0.5 * sin(fold * 96.0 - uCosmicBeat * 1.4));
        float wave = sin(band * 23.0 + phase + 0.85 * gas.z + 1.45 * gas.x)
                   + 0.54 * sin(band * 45.0 - phase + gas.y + uCosmicBeat * 0.16);
        float crest = smoothstep(-0.50, 0.87, wave + 0.46 * gas.y);
        vec3 cool = mix(vec3(0.04, 0.24, 2.85), vec3(0.016, 1.96, 0.64), crest);
        cool *= 0.30 + 0.92 * cloud + 1.2 * glint;
        float amount = uMist * outer * (0.52 + 0.48 * cloud);
        vec3 glow = mix(sqrt(closeColor), sqrt(cool), amount);
        closeColor = glow * glow;
      }
      color = mix(color, closeColor, uCloseDetail);
    }
    return vec4(color * alpha, alpha);
  }
`;
