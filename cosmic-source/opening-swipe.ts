// Safari and Chrome on iPhone minimize their bars on a real page scroll.
// Give the first upward drag to the viewport while the scene stays fixed.
export function openingSwipe(canvas: HTMLCanvasElement, onTouch: () => void) {
  if (!/iPhone|iPod/.test(navigator.userAgent) ||
      matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone) return;

  const root = document.documentElement;
  const events = new AbortController();
  const { signal } = events;
  let startX = 0, startY = 0;
  let direction: 'pending' | 'scroll' | 'camera' = 'pending';

  function finish() {
    events.abort();
    root.classList.remove('opening-swipe');
    // Keep the scroll offset after a swipe. Resetting it brings the bars back.
    if (direction !== 'scroll') root.classList.remove('scrollable-sky');
    direction = 'camera';
  }

  root.classList.add('scrollable-sky', 'opening-swipe');
  document.addEventListener('touchstart', event => {
    if (event.target !== canvas || event.touches.length !== 1) return finish();
    onTouch();
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  }, { signal, capture: true, passive: true });
  canvas.addEventListener('touchmove', event => {
    if (direction === 'pending') {
      const dx = event.touches[0].clientX - startX;
      const dy = event.touches[0].clientY - startY;
      direction = -dy > Math.abs(dx) ? 'scroll' : 'camera';
    }
    if (direction === 'camera' && event.cancelable) event.preventDefault();
  }, { signal, passive: false });
  canvas.addEventListener('touchend', finish, { signal });
  canvas.addEventListener('touchcancel', finish, { signal });

  return {
    ownsTouch: () => direction !== 'camera',
    dispose() {
      finish();
      root.classList.remove('scrollable-sky');
    },
  };
}
