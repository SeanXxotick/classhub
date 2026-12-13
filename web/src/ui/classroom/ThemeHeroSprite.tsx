import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { tapHaptic } from '../../data/native';
import { activeTheme, useSettingsVersion } from '../settings';

interface Particle {
  id: number;
  dx: number;
  dy: number;
  rot: number;
  delay: number;
  scale: number;
  kind: 'pixel-heart' | 'spark' | 'leaf' | 'pixel-block' | 'xp-orb' | 'star' | 'note' | 'cursed';
  color: string;
  glyph?: string;
}

const SPRITE_PALETTES = new Set([
  'kawaii-pink',
  'claude-code',
  'matcha-ghibli',
  'minecraft',
  'synthwave',
  'spotify',
  'cursed',
]);

function makeBurst(palette: string, baseId: number): Particle[] {
  const spread = (i: number, total: number, radiusMin: number, radiusMax: number) => {
    const angle = -Math.PI * 0.92 + (i / Math.max(1, total - 1)) * Math.PI * 0.84 + (Math.random() - 0.5) * 0.28;
    const dist = radiusMin + Math.random() * (radiusMax - radiusMin);
    return {
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist - 14),
      rot: Math.round((Math.random() - 0.5) * 54),
      delay: i * 28,
      scale: Number((0.8 + Math.random() * 0.45).toFixed(2)),
    };
  };

  switch (palette) {
    case 'kawaii-pink': {
      const colors = ['#ec4899', '#f472b6', '#db2777', '#fb7185', '#f9a8d4', '#e879f9'];
      return Array.from({ length: 7 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 7, 36, 74),
        kind: i % 3 === 2 ? 'star' : 'pixel-heart',
        color: colors[i % colors.length],
      }));
    }
    case 'claude-code': {
      const glyphs = ['✳', '+', '*', '›', '·', '✦'];
      const colors = ['#d97757', '#e89b7c', '#f3ede4', '#d97757', '#f0b89c', '#d97757'];
      return Array.from({ length: 6 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 6, 34, 68),
        kind: 'spark',
        color: colors[i],
        glyph: glyphs[i],
      }));
    }
    case 'matcha-ghibli': {
      const colors = ['#3f7036', '#5b8c52', '#7cb369', '#a3c989', '#4f8246', '#8abf77'];
      return Array.from({ length: 6 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 6, 38, 76),
        kind: 'leaf',
        color: colors[i],
      }));
    }
    case 'minecraft': {
      const colors = ['#59b848', '#72cf5f', '#7c583d', '#a3e635', '#59b848', '#8c674a', '#bef264'];
      return Array.from({ length: 7 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 7, 34, 72),
        kind: i === 3 || i === 6 ? 'xp-orb' : 'pixel-block',
        color: colors[i],
      }));
    }
    case 'synthwave': {
      const colors = ['#ff7edb', '#36f9f6', '#fede5d', '#ff7edb', '#36f9f6', '#fede5d'];
      return Array.from({ length: 6 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 6, 38, 76),
        kind: 'star',
        color: colors[i],
      }));
    }
    case 'spotify': {
      const glyphs = ['♪', '♫', '♪', '♬', '♫'];
      const colors = ['#1ed760', '#4ade80', '#86efac', '#1ed760', '#4ade80'];
      return Array.from({ length: 5 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 5, 34, 68),
        kind: 'note',
        color: colors[i],
        glyph: glyphs[i],
      }));
    }
    case 'cursed': {
      const glyphs = ['👁', '?!', '★', '💀', '!', '?!', '👁'];
      const colors = ['#ff00cc', '#0000ff', '#c80064', '#2b0047', '#ff00cc', '#008800', '#c80064'];
      return Array.from({ length: 7 }, (_, i) => ({
        id: baseId + i,
        ...spread(i, 7, 42, 84),
        kind: 'cursed',
        color: colors[i],
        glyph: glyphs[i],
      }));
    }
    default:
      return [];
  }
}

function spriteMeta(palette: string): { label: string; title: string } {
  switch (palette) {
    case 'kawaii-pink':
      return { label: 'Pop pixel heart', title: 'Tap me!' };
    case 'claude-code':
      return { label: 'Trigger Claude sparkle', title: 'Tap to spark' };
    case 'matcha-ghibli':
      return { label: 'Rustle matcha leaves', title: 'Tap to rustle' };
    case 'minecraft':
      return { label: 'Tap grass block', title: 'Tap block' };
    case 'synthwave':
      return { label: 'Pulse synthwave sun', title: 'Tap sun' };
    case 'spotify':
      return { label: 'Drop the beat', title: 'Tap equalizer' };
    case 'cursed':
      return { label: 'Poke cursed smiley', title: 'DO NOT CLICK' };
    default:
      return { label: 'Theme sprite', title: 'Tap' };
  }
}

function ParticleGlyph({ p }: { p: Particle }) {
  if (p.kind === 'pixel-heart') {
    return (
      <svg width="13" height="12" viewBox="0 0 11 10" shapeRendering="crispEdges" aria-hidden>
        <rect x="1" y="1" width="3" height="1" fill={p.color} />
        <rect x="7" y="1" width="3" height="1" fill={p.color} />
        <rect x="0" y="2" width="5" height="2" fill={p.color} />
        <rect x="6" y="2" width="5" height="2" fill={p.color} />
        <rect x="5" y="3" width="1" height="1" fill={p.color} />
        <rect x="2" y="2" width="1" height="1" fill="#ffffff" />
        <rect x="1" y="4" width="9" height="2" fill={p.color} />
        <rect x="2" y="6" width="7" height="1" fill={p.color} />
        <rect x="3" y="7" width="5" height="1" fill={p.color} />
        <rect x="4" y="8" width="3" height="1" fill={p.color} />
        <rect x="5" y="9" width="1" height="1" fill={p.color} />
      </svg>
    );
  }
  if (p.kind === 'pixel-block') {
    return (
      <svg width="9" height="9" viewBox="0 0 4 4" shapeRendering="crispEdges" aria-hidden>
        <rect x="0" y="0" width="4" height="4" fill={p.color} />
        <rect x="0" y="0" width="2" height="1" fill="rgba(255,255,255,0.35)" />
        <rect x="2" y="3" width="2" height="1" fill="rgba(0,0,0,0.28)" />
      </svg>
    );
  }
  if (p.kind === 'xp-orb') {
    return (
      <svg width="10" height="10" viewBox="0 0 6 6" shapeRendering="crispEdges" aria-hidden>
        <rect x="2" y="0" width="2" height="6" fill={p.color} />
        <rect x="0" y="2" width="6" height="2" fill={p.color} />
        <rect x="1" y="1" width="4" height="4" fill={p.color} />
        <rect x="2" y="2" width="2" height="2" fill="#fef08a" />
      </svg>
    );
  }
  if (p.kind === 'leaf') {
    return (
      <svg width="14" height="12" viewBox="0 0 16 14" fill="none" aria-hidden>
        <path d="M2 12C4 6 8 2 14 2C13 8 9 12 2 12Z" fill={p.color} />
        <path d="M2.5 11.5L11 4.5" stroke="#fbfcf7" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (p.kind === 'star') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d="M6 0L7.4 4.6L12 6L7.4 7.4L6 12L4.6 7.4L0 6L4.6 4.6L6 0Z" fill={p.color} />
      </svg>
    );
  }
  return (
    <span style={{ color: p.color, fontWeight: 800, fontSize: p.kind === 'cursed' ? 15 : 14, lineHeight: 1 }}>
      {p.glyph}
    </span>
  );
}

function SpriteArtwork({ palette }: { palette: string }) {
  switch (palette) {
    case 'kawaii-pink':
      return (
        <svg className="theme-sprite-svg pixel" viewBox="0 0 26 20" shapeRendering="crispEdges" aria-hidden>
          <rect x="5" y="4" width="4" height="2" fill="#f472b6" />
          <rect x="13" y="4" width="4" height="2" fill="#f472b6" />
          <rect x="3" y="6" width="8" height="2" fill="#f472b6" />
          <rect x="11" y="6" width="8" height="2" fill="#f472b6" />
          <rect x="3" y="8" width="16" height="3" fill="#ec4899" />
          <rect x="5" y="6" width="2" height="2" fill="#ffffff" />
          <rect x="5" y="11" width="12" height="2" fill="#ec4899" />
          <rect x="7" y="13" width="8" height="2" fill="#db2777" />
          <rect x="9" y="15" width="4" height="2" fill="#db2777" />
          <rect x="10" y="17" width="2" height="1" fill="#be185d" />
          <g className="theme-sprite-twinkle">
            <rect x="21" y="2" width="1" height="3" fill="#f472b6" />
            <rect x="20" y="3" width="3" height="1" fill="#f472b6" />
          </g>
          <g className="theme-sprite-twinkle delay">
            <rect x="1" y="14" width="1" height="3" fill="#f9a8d4" />
            <rect x="0" y="15" width="3" height="1" fill="#f9a8d4" />
          </g>
        </svg>
      );
    case 'claude-code':
      return (
        <svg className="theme-sprite-svg" viewBox="0 0 64 64" fill="none" aria-hidden>
          <g stroke="#d97757" strokeWidth="5.2" strokeLinecap="round">
            <line x1="32" y1="8" x2="32" y2="56" />
            <line x1="8" y1="32" x2="56" y2="32" />
            <line x1="15" y1="15" x2="49" y2="49" />
            <line x1="49" y1="15" x2="15" y2="49" />
          </g>
        </svg>
      );
    case 'matcha-ghibli':
      return (
        <svg className="theme-sprite-svg" viewBox="0 0 80 68" fill="none" aria-hidden>
          <path d="M12 58C24 44 40 30 66 14" stroke="#3f7036" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M36 38C25 34 21 22 27 14C37 16 43 26 36 38Z" fill="#5b8c52" />
          <path d="M48 27C55 18 66 17 72 24C66 34 55 35 48 27Z" fill="#3f7036" />
          <path d="M25 46C34 42 44 45 47 54C37 58 28 54 25 46Z" fill="#6fa063" />
        </svg>
      );
    case 'minecraft':
      return (
        <svg className="theme-sprite-svg pixel" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden>
          <rect x="0" y="0" width="12" height="3" fill="#59b848" />
          <rect x="2" y="0" width="2" height="2" fill="#72cf5f" />
          <rect x="8" y="1" width="2" height="2" fill="#439636" />
          <rect x="1" y="3" width="2" height="2" fill="#59b848" />
          <rect x="5" y="3" width="2" height="1" fill="#439636" />
          <rect x="9" y="3" width="2" height="2" fill="#59b848" />
          <rect x="0" y="3" width="1" height="9" fill="#6b4c35" />
          <rect x="1" y="5" width="2" height="7" fill="#7c583d" />
          <rect x="3" y="3" width="2" height="9" fill="#6b4c35" />
          <rect x="5" y="4" width="2" height="8" fill="#7c583d" />
          <rect x="7" y="3" width="2" height="9" fill="#6b4c35" />
          <rect x="9" y="5" width="2" height="7" fill="#7c583d" />
          <rect x="11" y="3" width="1" height="9" fill="#5a3f2b" />
          <rect x="2" y="7" width="2" height="2" fill="#5a3f2b" />
          <rect x="7" y="8" width="2" height="2" fill="#5a3f2b" />
          <rect x="5" y="6" width="1" height="1" fill="#8c674a" />
        </svg>
      );
    case 'synthwave':
      return (
        <svg className="theme-sprite-svg" viewBox="0 0 64 64" fill="none" aria-hidden>
          <defs>
            <linearGradient id="sw-sun" x1="32" y1="8" x2="32" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fede5d" />
              <stop offset="52%" stopColor="#ff7edb" />
              <stop offset="100%" stopColor="#c92fa5" />
            </linearGradient>
            <clipPath id="sw-sun-clip">
              <rect x="6" y="8" width="52" height="22" />
              <rect x="6" y="33" width="52" height="5" />
              <rect x="6" y="41" width="52" height="4" />
              <rect x="6" y="48" width="52" height="3.5" />
              <rect x="6" y="54" width="52" height="3" />
            </clipPath>
          </defs>
          <circle cx="32" cy="32" r="24" fill="url(#sw-sun)" clipPath="url(#sw-sun-clip)" />
        </svg>
      );
    case 'spotify':
      return (
        <span className="theme-sprite-eq" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
      );
    case 'cursed':
      return (
        <svg className="theme-sprite-svg" viewBox="0 0 64 64" aria-hidden>
          <circle cx="32" cy="32" r="28" fill="#fffb00" stroke="#ff00cc" strokeWidth="4" strokeDasharray="6 3" />
          <circle cx="21" cy="24" r="9" fill="#ffffff" stroke="#0000ff" strokeWidth="3" />
          <circle cx="24" cy="27" r="4" fill="#000000" />
          <circle cx="44" cy="21" r="6" fill="#ffffff" stroke="#0000ff" strokeWidth="3" />
          <circle cx="42" cy="19" r="2.5" fill="#000000" />
          <path d="M16 42 Q24 56 33 44 Q42 57 50 39" fill="none" stroke="#c80064" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    default:
      return null;
  }
}

/**
 * Interactive animated hero sprite for Pop & Signature themes.
 * Idles softly in the corner of the Home hero and triggers a playful animation + particle burst on tap.
 */
export function ThemeHeroSprite() {
  useSettingsVersion();
  const palette = activeTheme().palette;
  const [popKey, setPopKey] = useState(0);
  const [particles, setParticles] = useState<Particle[]>([]);
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    // Clear bursts when switching themes.
    setParticles([]);
    setPopKey(0);
  }, [palette]);

  useEffect(() => {
    return () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current = [];
    };
  }, []);

  if (!SPRITE_PALETTES.has(palette)) return null;

  const meta = spriteMeta(palette);

  const onTap = () => {
    tapHaptic('light');
    setPopKey((k) => k + 1);
    const batch = makeBurst(palette, nextId.current);
    nextId.current += batch.length + 1;
    const batchIds = new Set(batch.map((p) => p.id));
    setParticles((prev) => [...prev.slice(-21), ...batch]);
    const tid = window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => !batchIds.has(p.id)));
      timers.current = timers.current.filter((x) => x !== tid);
    }, 950);
    timers.current.push(tid);
  };

  return (
    <div className={`theme-sprite-anchor sprite-${palette}`}>
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label={meta.label}
        title={meta.title}
        onClick={onTap}
      >
        <span key={popKey} className={'theme-sprite-body' + (popKey > 0 ? ' popping' : '')}>
          <SpriteArtwork palette={palette} />
        </span>
      </button>
      {particles.length > 0 && (
        <span className="theme-sprite-particles" aria-hidden>
          {particles.map((p) => (
            <span
              key={p.id}
              className="theme-sprite-particle"
              style={
                {
                  '--dx': `${p.dx}px`,
                  '--dy': `${p.dy}px`,
                  '--rot': `${p.rot}deg`,
                  '--scale': p.scale,
                  animationDelay: `${p.delay}ms`,
                } as CSSProperties
              }
            >
              <ParticleGlyph p={p} />
            </span>
          ))}
        </span>
      )}
    </div>
  );
}
