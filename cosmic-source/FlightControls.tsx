import { useRef } from 'react';

// Reuse the original geometric letter cuts at their native proportions.
// The tapered strokes and ribbon surround the three solid sunset forms.
export function VerticalQua() {
  return (
    <svg className="qua-spire" viewBox="0 0 268 916" aria-hidden="true">
      <defs>
        <linearGradient id="qua-ink" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#ffb565"/>
          <stop offset=".46" stopColor="#f56b4d"/>
          <stop offset=".77" stopColor="#db4769"/>
          <stop offset="1" stopColor="#ad325d"/>
        </linearGradient>
        <linearGradient id="spire-gold" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="#ff8b30"/><stop offset=".18" stopColor="#ffe298"/>
          <stop offset=".42" stopColor="#ff883d"/><stop offset=".7" stopColor="#ff604f"/>
          <stop offset=".9" stopColor="#ff236a"/><stop offset="1" stopColor="#96074e"/>
        </linearGradient>
        <linearGradient id="silk" x2="1" y2=".18">
          <stop stopColor="#f34043"/><stop offset=".29" stopColor="#ffc15b"/>
          <stop offset=".48" stopColor="#fff0ad"/><stop offset=".79" stopColor="#ff883d"/>
          <stop offset="1" stopColor="#ff4480"/>
        </linearGradient>
        <g id="qua-cut" fillRule="evenodd" fill="url(#qua-ink)">
          <path transform="translate(39 116)" d="M4 10H186V192H4ZM156 101A61 61 0 1 0 34 101A61 61 0 1 0 156 101Z"/>
          <path transform="translate(39 116)" fill="#c83e60" d="M136 192H176L156 226.6410161514Z"/>
          <path transform="translate(-157 361)" d="M207 10H251V108A40 40 0 0 0 331 108V10H375V192H207Z"/>
          <path transform="translate(-341 404)" d="M475 196L566 380H384ZM467 342A27 27 0 1 1 483 342V380H467Z"/>
        </g>
      </defs>
      <g fill="none" stroke="url(#silk)" strokeWidth="3">
        <path d="M134 31C325 162 -101 104 54 279S347 408 99 532S300 686 144 802Q99 837 134 889" opacity=".68"/>
        <path d="M134 41C265 189 -82 70 40 251S358 416 123 520S263 683 142 784" opacity=".32"/>
      </g>
      <path fill="url(#spire-gold)" d="
        M134 0C142 118 138 118 214 126H54C124 118 125 119 134 0Z
        M19 128Q43 120 43 101V145Q42 127 19 128Z
        M205 126Q231 127 251 98Q224 135 225 157Z
        M43 282Q44 307 15 319Q43 310 63 308Z
        M26 380Q51 369 65 343L60 381ZM201 371Q224 370 243 347L218 400Z
        M50 533Q50 552 24 565Q42 555 67 553Z
        M218 525Q218 552 238 560L202 553Z
        M73 553Q130 556 134 605Q139 558 201 553Z
        M79 784Q50 785 14 777Q45 780 61 747Z
        M189 784Q218 785 254 777Q223 780 207 747Z
        M85 784Q132 784 134 915Q138 784 183 784H142L134 809L126 784Z"/>
      <use href="#qua-cut"/>
      <path stroke="url(#silk)" strokeWidth="3.6" fill="none" d="M22 198Q27 163 89 130M241 408Q247 451 183 484L96 531Q30 567 54 610M212 692Q246 746 162 791Q99 829 130 868"/>
    </svg>
  );
}

function Crystal() {
  return (
    <svg className="egg-glass" viewBox="0 0 148 192" aria-hidden="true">
      <defs>
        <path id="egg-oval" d="M74 3C110 3 145 68 145 115C145 160 115 189 74 189S3 160 3 115C3 68 38 3 74 3Z"/>
        <clipPath id="egg-cut"><use href="#egg-oval"/></clipPath>
        <radialGradient id="egg-depth" cx=".46" cy=".53" r=".56">
          <stop stopColor="#090216" stopOpacity=".58"/>
          <stop offset=".6" stopColor="#170f29" stopOpacity=".72"/>
          <stop offset=".81" stopColor="#3e294e" stopOpacity=".65"/>
          <stop offset=".91" stopColor="#9478c2" stopOpacity=".54"/>
          <stop offset="1" stopColor="#292341" stopOpacity=".78"/>
        </radialGradient>
        <linearGradient id="egg-rim" x1="0" x2=".86" y1="0" y2="1">
          <stop stopColor="#8d74de"/><stop offset=".18" stopColor="#fff7dd"/>
          <stop offset=".3" stopColor="#ffdaaf"/><stop offset=".46" stopColor="#ab80ef"/>
          <stop offset=".62" stopColor="#7054a0"/><stop offset=".83" stopColor="#ffadbb"/>
          <stop offset=".94" stopColor="#f3deff"/><stop offset="1" stopColor="#696ef0"/>
        </linearGradient>
        <linearGradient id="egg-fire" x1=".1" x2=".8" y2="1">
          <stop stopColor="#fff7cd"/><stop offset=".32" stopColor="#d691ff"/>
          <stop offset=".5" stopColor="#6943aa" stopOpacity=".1"/>
          <stop offset=".85" stopColor="#fe6fa6"/><stop offset="1" stopColor="#ffcc7f"/>
        </linearGradient>
        <radialGradient id="egg-flare">
          <stop stopColor="#fff"/><stop offset=".25" stopColor="#ffdacc" stopOpacity=".75"/>
          <stop offset="1" stopColor="#db85ff" stopOpacity="0"/>
        </radialGradient>
        <g id="egg-facets">
          <path fill="url(#egg-fire)" opacity=".46" d="M74 1L45 37L29 29L18 73L2 80L11 139L0 136L23 169L33 153L48 182L74 190L31 180L-8 148L-6 29Z"/>
          <path fill="#e4c8ff" opacity=".24" d="M74 4L47 17L45 37ZM29 29L18 73L8 77ZM2 81L9 130L20 100ZM14 143L42 174L26 147ZM44 178L74 190L57 176Z"/>
          <path fill="#fff6db" opacity=".3" d="M28 31L53 6L39 27ZM4 119L10 93L13 137ZM42 182L74 187L48 185Z"/>
          <path fill="none" stroke="url(#egg-rim)" strokeWidth=".7" opacity=".53" d="M74 4L45 37L18 73L20 118L33 153L74 184M29 29L45 37L74 15M3 91L18 73L27 46M4 134L20 118L9 82M16 157L33 153L50 180M42 181L23 143"/>
        </g>
      </defs>
      <use href="#egg-oval" fill="url(#egg-depth)"/>
      <g clipPath="url(#egg-cut)">
        <use href="#egg-facets"/>
        <use href="#egg-facets" transform="translate(148 0) scale(-1 1)" opacity=".72"/>
        <path fill="none" stroke="url(#egg-rim)" strokeWidth="2" opacity=".65" d="M11 110C18 35 69 -19 106 32M136 129Q119 186 64 181"/>
        <path fill="#fff2dc" opacity=".78" d="M19 64Q38 12 65 10Q39 21 19 64Z"/>
        <path fill="#e2c0ff" opacity=".63" d="M132 151Q109 193 53 183Q106 188 132 151Z"/>
        <ellipse fill="url(#egg-flare)" cx="38" cy="31" rx="20" ry="6" transform="rotate(-52 38 31)"/>
        <ellipse fill="url(#egg-flare)" cx="120" cy="166" rx="14" ry="4" transform="rotate(-39 120 166)"/>
      </g>
      <use href="#egg-oval" fill="none" stroke="url(#egg-rim)" strokeWidth="1.2"/>
      <path d="M38 19L39 30L48 31L39 32L38 43L37 32L28 31L37 30Z" fill="#fff6e3"/>
      <path d="M47 103H101" stroke="url(#egg-rim)" opacity=".52"/>
    </svg>
  );
}

export type FlightCommand = 'left' | 'right' | 'up' | 'down' | 'out' | 'enter';
export type FlightHandler = (direction: FlightCommand, phase: 'start' | 'end' | 'tap' | 'cancel') => void;

export function CrystalEgg({ steer, entering }: { steer: FlightHandler; entering: boolean }) {
  const pointer = useRef<number | null>(null);
  return (
    <div className="crystal-egg" role="group" aria-label="Flight controls">
      <Crystal />
      {(['up', 'left', 'enter', 'right', 'out', 'down'] as const).map(command => {
        const arrow = command !== 'enter' && command !== 'out';
        const label = arrow ? 'Orbit ' + command : command === 'out' ? 'Zoom out' : entering ? 'Stop approach' : 'Enter';
        return (
          <button type="button" key={command} className={'egg-' + command}
            aria-label={label} title={label}
            onPointerDown={event => {
              if (event.button !== 0 || pointer.current !== null) return;
              pointer.current = event.pointerId;
              event.currentTarget.setPointerCapture(event.pointerId);
              steer(command, 'start');
            }}
            onPointerUp={event => {
              if (pointer.current !== event.pointerId) return;
              pointer.current = null;
              steer(command, 'end');
            }}
            onLostPointerCapture={event => {
              if (pointer.current !== event.pointerId) return;
              pointer.current = null;
              steer(command, 'cancel');
            }}
            onClick={event => { if (event.detail === 0) steer(command, 'tap'); }}>
            {arrow ? <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M12 21V3M4.5 10.5L12 3l7.5 7.5" stroke="currentColor" fill="none" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
            </svg> : command === 'out' ? 'Out' : entering ? 'Stop' : 'Enter'}
          </button>
        );
      })}
    </div>
  );
}
