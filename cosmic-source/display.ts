import * as THREE from 'three';

export function createDisplay(renderer: THREE.WebGLRenderer, resolution: THREE.Vector2, mobile: boolean) {
  let scale = 1, ceiling = 1, floor = 1;
  let sampleStart = 0, count = 0, fastWindows = 0;
  let width = 0, height = 0;

  function apply(next: number) {
    scale = next;
    renderer.setDrawingBufferSize(width, height, scale);
    // Preserve the desktop shader's original CSS-pixel star sizing.
    if (mobile) renderer.getDrawingBufferSize(resolution);
    else resolution.set(width, height);
    reset();
  }
  function reset() {
    sampleStart = performance.now() + 600;
    count = fastWindows = 0;
  }
  return {
    reset,
    resize(w: number, h: number) {
      if (w === width && h === height) return;
      width = w;
      height = h;
      ceiling = Math.min(window.devicePixelRatio, 2, Math.sqrt(1250000 / (w * h)));
      floor = Math.min(1, ceiling);
      apply(mobile ? Math.min(1.5, ceiling) : Math.min(window.devicePixelRatio, w < 768 ? 0.72 : 0.88));
    },
    measure(now: number) {
      if (!mobile || now < sampleStart) return;
      count++;
      const elapsed = now - sampleStart;
      if (elapsed < 1600) return;
      const fps = count * 1000 / elapsed;
      count = 0;
      sampleStart = now;
      // Tolerate isolated stalls and steady 30 Hz low-power mode.
      fastWindows = fps > 54 ? fastWindows + 1 : 0;
      if (fps < 28 && scale > floor) apply(Math.max(floor, scale - 0.2));
      else if (fastWindows >= 2 && scale < ceiling) apply(Math.min(ceiling, scale + 0.125));
    },
  };
}
