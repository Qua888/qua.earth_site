import * as THREE from 'three';

// Shared by the full-resolution renderer and the radial lookup pass.
export const gravityShader = /* glsl */ `
  void traceGravity(vec3 pos, inout vec3 rd, out float closest, out float swallowed) {
    closest = 1000.0;
    swallowed = 0.0;
    for (int i = 0; i < 58; i++) {
      float r = length(pos);
      closest = min(closest, r);
      if (r < 0.73) {
        swallowed = 1.0;
        break;
      }
      if (r > 13.5 && dot(pos, rd) > 0.0) break;
      float midStepBlend = smoothstep(5.4, 6.2, r);
      float farStepBlend = smoothstep(12.5, 14.5, r);
      float stepRatio = mix(0.055, 0.09, farStepBlend);
      float stepCap = mix(0.28, 0.58, midStepBlend);
      stepCap = mix(stepCap, 3.0, farStepBlend);
      float dt = clamp(r * stepRatio, 0.025, stepCap);
      vec3 transverse = pos - rd * dot(pos, rd);
      rd = normalize(rd - transverse * (1.28 / (r * r * r + 0.045)) * dt);
      pos += rd * dt;
    }
  }
`;

// Gravity is radially symmetric. All rays with the same angle to the center
// follow the same path in their own plane, even when the camera banks.
// Trace one row of angles and rotate the result back per pixel on mobile.
export function createGravityTable(renderer: THREE.WebGLRenderer, geometry: THREE.PlaneGeometry) {
  if (!renderer.extensions.has('EXT_color_buffer_float') &&
      !renderer.extensions.has('EXT_color_buffer_half_float')) return null;

  const target = new THREE.WebGLRenderTarget(2048, 1, {
    type: THREE.HalfFloatType, depthBuffer: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const distance = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { uDistance: distance },
    depthTest: false, depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uDistance;
      ${gravityShader}
      void main() {
        float angle = gl_FragCoord.x / 2048.0 * 1.6;
        vec3 ray = vec3(sin(angle), 0.0, -cos(angle));
        float closest, swallowed;
        traceGravity(vec3(0.0, 0.0, uDistance), ray, closest, swallowed);
        gl_FragColor = vec4(ray.x, -ray.z, closest, swallowed);
      }
    `,
  });
  const plane = new THREE.Mesh(geometry, material);
  plane.frustumCulled = false;
  return {
    texture: target.texture,
    update(radius: number, camera: THREE.Camera) {
      distance.value = radius;
      renderer.setRenderTarget(target);
      renderer.render(plane, camera);
      renderer.setRenderTarget(null);
    },
    dispose() {
      material.dispose();
      target.dispose();
    },
  };
}
