import { useEffect, useRef, useState } from 'react';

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
  const [native, setNative] = useState(isFullscreen);
  const [clean, setClean] = useState(false);
  const [showTip, setShowTip] = useState(false);
  const tipSeen = useRef(false);
  const active = native || clean;

  useEffect(() => {
    const sync = () => {
      setNative(isFullscreen());
      setClean(false);
    };
    doc.addEventListener('fullscreenchange', sync);
    doc.addEventListener('webkitfullscreenchange', sync);
    window.addEventListener('pageshow', sync);
    return () => {
      doc.removeEventListener('fullscreenchange', sync);
      doc.removeEventListener('webkitfullscreenchange', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, []);

  useEffect(() => {
    if (!clean) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setClean(false);
      }
    };
    window.addEventListener('keydown', escape, true);
    const timeout = window.setTimeout(() => setShowTip(false), 5200);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.clearTimeout(timeout);
    };
  }, [clean]);

  const toggle = async () => {
    if (clean) {
      setClean(false);
      return;
    }
    if (isFullscreen()) {
      try {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else doc.webkitExitFullscreen?.();
      } catch { setNative(isFullscreen()); }
      return;
    }
    unlockSound();
    try {
      if (doc.fullscreenEnabled && root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' });
        return;
      }
      if (doc.webkitFullscreenEnabled && root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Some embedded browsers expose the API but deny the request.
    }
    // On phones without page fullscreen, give the whole available
    // viewport to the scene. The same corner button restores the controls.
    setClean(true);
    const standalone = matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone;
    setShowTip(!tipSeen.current && !standalone && /iPhone|iPod/.test(navigator.userAgent));
    tipSeen.current = true;
  };

  const label = clean ? 'Show controls' : native ? 'Exit fullscreen' : 'Enter fullscreen';
  return (
    <div className="screen-mode" data-clean={clean || undefined}>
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
      {clean && showTip && <p className="screen-tip" role="status">
        In Safari, choose Share → Add to Home Screen. Open QUA from there to hide the browser bars.
      </p>}
    </div>
  );
}
