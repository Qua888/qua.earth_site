// Original cuboctahedral cluster: a center, six axial neighbors and twelve
// edge neighbors. Links only join centers with the same x and z.
export const spacing = 2.65;
const grid = [-1, 0, 1];
const cells = grid.flatMap(x => grid.flatMap(y => grid
  .filter(z => Math.abs(x) + Math.abs(y) + Math.abs(z) <= 2)
  .map(z => [x, y, z])));
export const centers = cells.map(cell => cell.map(v => v * spacing));
const stacks = centers
  .filter(([, y]) => y === 0)
  .map(([x, , z]) => ({
    x, z, rows: centers.filter(([a, , c]) => a === x && c === z).map(([, y]) => y),
  }));
export const columns = stacks.filter(({ rows }) => rows.length > 1);
export const isolated = stacks.filter(({ rows }) => rows.length === 1);
// Keep existing columns first so their vapor animation retains its phase.
const beams = [...columns, ...isolated];

const glsl = (v: number) => v.toFixed(7);
export const amethystShader = /* glsl */ `
  const float crystalSpacing = ${glsl(spacing)};
  const vec3 crystals[${centers.length}] = vec3[](
    ${cells.map(c => `vec3(${c.map(glsl).join(', ')})`).join(',\n    ')}
  );
  const vec3 pillars[${beams.length}] = vec3[](
    ${beams.map(({ x, z, rows }) => `vec3(${glsl(x)}, ${glsl(z)}, ${glsl(rows[rows.length - 1])})`).join(',\n    ')}
  );

  vec3 crystalJet(vec3 origin, vec3 ray, float surface, vec3 pillar, float seed) {
    vec2 local = origin.xz - pillar.xy;
    float side2 = dot(ray.xz, ray.xz);
    float across = dot(local, vec2(-ray.z, ray.x));
    if (side2 < 0.0001 || across * across > 0.16 * side2) return vec3(0.0);
    float depth = -dot(local, ray.xz) / side2;
    if (depth < 0.01 || depth > surface + 1.1) return vec3(0.0);
    float h = origin.y + ray.y * depth;
    // The third component is the height of the last sphere on either
    // side of the equator. Isolated spheres have two open poles at y=0.
    float beyond = abs(h) - pillar.z;
    float end = beyond > 0.0 ? beyond : min(abs(h), -beyond);
    if (beyond >= 3.5) return vec3(0.0);
    if (end <= 0.1) return vec3(0.0);
    float mask = smoothstep(0.1, 0.82, end)
      * (1.0 - smoothstep(0.18, 1.1, depth - surface))
      * smoothstep(0.15, 0.85, depth) * smoothstep(0.01, 0.14, side2);
    float tail = smoothstep(0.83, 3.5, beyond);
    mask *= (1.0 - tail) * (1.0 - 0.46 * tail);
    float x = across * inversesqrt(side2);
    mask *= 1.0 - smoothstep(0.29, 0.40, abs(x));
    float phase = h * 6.5 - uCosmicBeat * 0.68 + seed;
    float drift = h - uCosmicBeat * 0.11;
    // Reuse the periodic disk noise for two scales of rising vapor.
    vec2 uv = vec2(x * 0.93 + seed + 0.05 * sin(phase), drift * 0.31);
    float fog = textureLod(uDiskNoise, uv, 0.0).r;
    vec2 eddy = uv * 2.48 + vec2(fog * 0.28, drift * 0.08);
    float vapor = textureLod(uDiskNoise, eddy, 0.0).r;
    float cloud = smoothstep(0.26, 0.74, fog * 0.65 + vapor * 0.35);
    float flare = exp(-48.0 * (end - 1.0) * (end - 1.0));
    float width = 1.0 + flare * 0.45 - 0.32 * tail;
    float d = x / width;
    float pixel = depth / uResolution.y;
    float coreWidth = max(0.012, pixel * 0.94);
    float core = exp(-d * d / (coreWidth * coreWidth)) * (0.012 / coreWidth);
    float strand = d + 0.048 * sin(phase + 1.1) + 0.025 * (vapor - 0.5);
    float wisp = exp(-strand * strand * 1480.0);
    float steam = d + (fog - 0.5) * 0.23 + 0.033 * sin(phase * 0.73);
    float veil = exp(-steam * steam * 36.0) * (0.06 + 1.24 * cloud * cloud);
    float curl = steam - 0.09 * cos(phase * 1.23 + vapor * 2.4);
    veil += 0.46 * exp(-curl * curl * 510.0) * cloud;
    vec3 amethyst = vec3(0.49, 0.16, 1.0);
    vec3 light = vec3(1.0) * core * (1.31 + 0.65 * cloud);
    light += amethyst * (veil * 0.68 + wisp * 0.48 + exp(-d * d * 335.0) * 0.61);
    light += vec3(0.85, 0.69, 1.0) * flare * exp(-d * d * 93.0) * 0.52;
    return light * mask;
  }

  vec3 crystalLinks(vec3 origin, vec3 ray, float surface) {
    float fade = smoothstep(0.10, 0.40, uMacroZoom) * (1.0 - smoothstep(0.0, 0.55, uAscension));
    if (fade <= 0.0) return vec3(0.0);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < ${beams.length}; i++) {
      glow += crystalJet(origin, ray, surface, pillars[i], float(i) * 2.37);
    }
    return glow * fade;
  }
`;
