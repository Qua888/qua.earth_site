import { useEffect, useState } from 'react';

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => void;
};
type FullscreenRoot = HTMLElement & { webkitRequestFullscreen?: () => void };

export function FullscreenControl({ unlockSound }: { unlockSound: () => void }) {
  const doc = document as FullscreenDocument;
  const root = doc.documentElement as FullscreenRoot;
  const isFullscreen = () => Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
  const standard = doc.fullscreenEnabled && typeof root.requestFullscreen === 'function'
    && typeof doc.exitFullscreen === 'function';
  const webkit = doc.webkitFullscreenEnabled && typeof root.webkitRequestFullscreen === 'function'
    && typeof doc.webkitExitFullscreen === 'function';
  const [active, setActive] = useState(isFullscreen);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    const sync = () => setActive(isFullscreen());
    const fail = () => setDenied(true);
    doc.addEventListener('fullscreenchange', sync);
    doc.addEventListener('webkitfullscreenchange', sync);
    doc.addEventListener('webkitfullscreenerror', fail);
    window.addEventListener('pageshow', sync);
    return () => {
      doc.removeEventListener('fullscreenchange', sync);
      doc.removeEventListener('webkitfullscreenchange', sync);
      doc.removeEventListener('webkitfullscreenerror', fail);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  if (!active && (denied || (!standard && !webkit))) return null;

  const toggle = async () => {
    try {
      if (isFullscreen()) {
        if (doc.fullscreenElement) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
        return;
      }
      unlockSound();
      if (standard) await root.requestFullscreen({ navigationUI: 'hide' });
      else root.webkitRequestFullscreen?.();
    } catch {
      // A browser can expose the API but reject fullscreen in this context.
      if (!isFullscreen()) setDenied(true);
    }
  };

  const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
  return (
    <div className="screen-mode">
      <button type="button" className="screen-toggle" onClick={toggle}
        title={label} aria-label={label} aria-pressed={active}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d={active
            ? 'M3 8h5V3m8 0v5h5m0 8h-5v5m-8 0v-5H3'
            : 'M3 9V4a1 1 0 0 1 1-1h5m6 0h5a1 1 0 0 1 1 1v5m0 6v5a1 1 0 0 1-1 1h-5m-6 0H4a1 1 0 0 1-1-1v-5'}
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M12 8.5Q12.4 11.6 15.5 12Q12.4 12.4 12 15.5Q11.6 12.4 8.5 12Q11.6 11.6 12 8.5Z" fill="#ffb57e"/>
        </svg>
      </button>
    </div>
  );
}
