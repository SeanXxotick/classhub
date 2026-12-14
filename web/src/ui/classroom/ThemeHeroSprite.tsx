import { useEffect, useRef, useState } from 'react';
import { tapHaptic } from '../../data/native';
import { activeTheme, useSettingsVersion } from '../settings';
import {
  playCalicoChomp,
  playCalicoFishDrop,
  playCalicoPurr,
  playClaudeDone,
  playClaudeThink,
  playCursedGlitch,
  playGothEclipse,
  playKawaiiTap,
  playMatchaBreeze,
  playMinecraftBreak,
  playMinecraftHit,
  playSpotifyBeat,
  playSynthwavePulse,
} from './spriteSounds';

const SPRITE_PALETTES = new Set([
  'kawaii-pink',
  'calico-cat',
  'claude-code',
  'matcha-ghibli',
  'minecraft',
  'synthwave',
  'spotify',
  'goth',
  'cursed',
]);

const CLAUDE_VERBS = [
  'Combobulating…',
  'Percolating…',
  'Deliberating…',
  'Ruminating…',
  'Manifesting…',
  'Brewing…',
  'Pondering…',
  'Synthesizing…',
];

const SPOTIFY_TRACKS = [
  'Lo-fi Study Beats',
  'Cramming at 2 AM',
  'Coffee Shop Rain',
  'Midnight Math Mix',
  'Deadline Energy',
  'Focus Flow Radio',
];

const CURSED_LINES = [
  'STOP POKING ME',
  'GRAPHIC DESIGN IS MY PASSION',
  'ERROR 404: TASTE',
  'MY EYES!!',
  'PLS SWITCH BACK',
  'WHY DID U CLICK',
];

/**
 * Interactive hero sprite for Pop & Signature themes.
 * Each theme has its own bespoke idle animation and click interaction (no generic shared burst).
 */
export function ThemeHeroSprite() {
  useSettingsVersion();
  const palette = activeTheme().palette;

  if (!SPRITE_PALETTES.has(palette)) return null;

  switch (palette) {
    case 'kawaii-pink':
      return <KawaiiHeartSprite />;
    case 'calico-cat':
      return <CalicoCatSprite />;
    case 'claude-code':
      return <ClaudeSparkSprite />;
    case 'matcha-ghibli':
      return <MatchaBreezeSprite />;
    case 'minecraft':
      return <MinecraftBlockSprite />;
    case 'synthwave':
      return <SynthwaveSunSprite />;
    case 'spotify':
      return <SpotifyEqSprite />;
    case 'goth':
      return <GothMoonSprite />;
    case 'cursed':
      return <CursedSmileySprite />;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ 1. Kawaii Pink
 * Tap to blush + increment a cute combo pill while 2 dreamy pixel hearts sway upward. */
function KawaiiHeartSprite() {
  const [combo, setCombo] = useState(0);
  const [blushing, setBlushing] = useState(false);
  const [popKey, setPopKey] = useState(0);
  const [floaters, setFloaters] = useState<number[]>([]);
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current = timers.current.filter((x) => x !== id);
      fn();
    }, ms);
    timers.current.push(id);
  };

  const onTap = () => {
    tapHaptic('light');
    const nextCombo = combo + 1;
    playKawaiiTap(nextCombo);
    setCombo(nextCombo);
    setPopKey((k) => k + 1);
    setBlushing(true);
    const idA = nextId.current++;
    const idB = nextId.current++;
    setFloaters((prev) => [...prev.slice(-6), idA, idB]);
    later(() => setBlushing(false), 1100);
    later(() => setFloaters((prev) => prev.filter((x) => x !== idA && x !== idB)), 1500);
  };

  return (
    <div className="theme-sprite-anchor sprite-kawaii-pink">
      {combo > 0 && (
        <span key={popKey} className="sprite-kawaii-combo" aria-hidden>
          {combo >= 10 ? `MAX ♡ ×${combo}` : `♡ ×${combo}`}
        </span>
      )}
      <button type="button" className="theme-sprite-btn" aria-label="Tap pixel heart" title="Tap me!" onClick={onTap}>
        <span key={popKey} className={'theme-sprite-body' + (popKey > 0 ? ' popping' : '')}>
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
            {blushing && (
              <>
                {/* Cute kawaii eyes + rosy blush cheeks */}
                <rect x="7" y="8" width="1" height="2" fill="#4a102b" />
                <rect x="14" y="8" width="1" height="2" fill="#4a102b" />
                <rect x="5" y="10" width="2" height="1" fill="#fda4af" />
                <rect x="15" y="10" width="2" height="1" fill="#fda4af" />
                <rect x="10" y="10" width="2" height="1" fill="#4a102b" />
              </>
            )}
            <g className="theme-sprite-twinkle">
              <rect x="21" y="2" width="1" height="3" fill="#f472b6" />
              <rect x="20" y="3" width="3" height="1" fill="#f472b6" />
            </g>
            <g className="theme-sprite-twinkle delay">
              <rect x="1" y="14" width="1" height="3" fill="#f9a8d4" />
              <rect x="0" y="15" width="3" height="1" fill="#f9a8d4" />
            </g>
          </svg>
        </span>
      </button>
      {floaters.length > 0 && (
        <span className="sprite-kawaii-drift-layer" aria-hidden>
          {floaters.map((id, idx) => (
            <svg
              key={id}
              className={'sprite-kawaii-floater' + (idx % 2 === 1 ? ' alt' : '')}
              width="12"
              height="11"
              viewBox="0 0 11 10"
              shapeRendering="crispEdges"
            >
              <rect x="1" y="1" width="3" height="1" fill="#f472b6" />
              <rect x="7" y="1" width="3" height="1" fill="#f472b6" />
              <rect x="0" y="2" width="5" height="2" fill="#ec4899" />
              <rect x="6" y="2" width="5" height="2" fill="#ec4899" />
              <rect x="5" y="3" width="1" height="1" fill="#ec4899" />
              <rect x="2" y="2" width="1" height="1" fill="#ffffff" />
              <rect x="1" y="4" width="9" height="2" fill="#db2777" />
              <rect x="2" y="6" width="7" height="1" fill="#db2777" />
              <rect x="3" y="7" width="5" height="1" fill="#be185d" />
              <rect x="4" y="8" width="3" height="1" fill="#be185d" />
              <rect x="5" y="9" width="1" height="1" fill="#be185d" />
            </svg>
          ))}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 1b. Calico Cat
 * Idle: randomly grooms face with paw or stretches into a big sleepy yawn.
 * Tap: first tap drops a pixel fish; tapping again makes kitty chomp it bite by bite until gone! */
type CalicoIdleAct = 'none' | 'groom' | 'yawn';

const CALICO_BITE_LABELS = ['Chomp!', 'Nom!', 'Munch!'];

function CalicoCatSprite() {
  const [idleAct, setIdleAct] = useState<CalicoIdleAct>('none');
  const [groomFrame, setGroomFrame] = useState(0);
  const [blinking, setBlinking] = useState(false);
  const [fishBites, setFishBites] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [chomping, setChomping] = useState(false);
  const [happy, setHappy] = useState(false);
  const [biteKey, setBiteKey] = useState(0);
  const [pill, setPill] = useState<{ key: number; text: string } | null>(null);
  const [hearts, setHearts] = useState<number[]>([]);

  const firstIdle = useRef(true);
  const lastIdleAct = useRef<CalicoIdleAct>('none');
  const sameActStreak = useRef(0);
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current = timers.current.filter((x) => x !== id);
      fn();
    }, ms);
    timers.current.push(id);
    return id;
  };

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Random-interval idle scheduler: grooms or yawns naturally when no fish is waiting
  useEffect(() => {
    if (fishBites > 0 || happy || idleAct !== 'none') return;
    const delay = firstIdle.current
      ? 2800 + Math.random() * 2400
      : 4800 + Math.random() * 4600;
    firstIdle.current = false;

    const tid = window.setTimeout(() => {
      let next: CalicoIdleAct = Math.random() < 0.55 ? 'groom' : 'yawn';
      if (next === lastIdleAct.current && sameActStreak.current >= 2) {
        next = next === 'groom' ? 'yawn' : 'groom';
      }
      if (next === lastIdleAct.current) {
        sameActStreak.current += 1;
      } else {
        lastIdleAct.current = next;
        sameActStreak.current = 1;
      }
      setIdleAct(next);
    }, delay);

    return () => window.clearTimeout(tid);
  }, [fishBites, happy, idleAct]);

  // Occasional subtle blink while resting in normal idle
  useEffect(() => {
    if (fishBites > 0 || happy || idleAct !== 'none') {
      setBlinking(false);
      return;
    }
    let blinkEnd: number | null = null;
    const tid = window.setTimeout(() => {
      setBlinking(true);
      blinkEnd = window.setTimeout(() => setBlinking(false), 150);
    }, 1800 + Math.random() * 2200);
    return () => {
      window.clearTimeout(tid);
      if (blinkEnd !== null) window.clearTimeout(blinkEnd);
    };
  }, [fishBites, happy, idleAct, blinking]);

  // Run groom paw frames or yawn duration, then return to calm idle
  useEffect(() => {
    if (idleAct === 'none') return;
    if (idleAct === 'groom') {
      setGroomFrame(0);
      const iv = window.setInterval(() => setGroomFrame((f) => (f === 0 ? 1 : 0)), 270);
      const end = window.setTimeout(() => {
        window.clearInterval(iv);
        setIdleAct('none');
      }, 2400);
      return () => {
        window.clearInterval(iv);
        window.clearTimeout(end);
      };
    }
    // Yawn lasts ~2.1s
    const end = window.setTimeout(() => setIdleAct('none'), 2100);
    return () => window.clearTimeout(end);
  }, [idleAct]);

  const showPill = (text: string, duration = 1280) => {
    const k = nextId.current++;
    setPill({ key: k, text });
    later(() => setPill((cur) => (cur && cur.key === k ? null : cur)), duration);
  };

  const onTap = () => {
    tapHaptic('light');
    setIdleAct('none');
    setBlinking(false);

    if (fishBites === 0) {
      // First tap: give the calico cat a fresh pixel fish
      playCalicoFishDrop();
      setHappy(false);
      setChomping(false);
      setFishBites(4);
      setBiteKey((k) => k + 1);
      showPill('Fish!', 1150);
      return;
    }

    // Subsequent taps: chomp the fish bite by bite until it's gone
    const nextBites = (fishBites - 1) as 0 | 1 | 2 | 3;
    const curKey = nextId.current++;
    setBiteKey(curKey);
    setFishBites(nextBites);
    setChomping(true);
    playCalicoChomp(nextBites);
    later(() => setChomping(false), 320);

    if (nextBites > 0) {
      const label = CALICO_BITE_LABELS[(4 - nextBites - 1) % CALICO_BITE_LABELS.length];
      showPill(label, 900);
    } else {
      // Finished the whole fish: happy purr + floating pixel hearts
      setHappy(true);
      later(() => playCalicoPurr(), 110);
      showPill('Purr~ ♡', 1600);
      const hA = nextId.current++;
      const hB = nextId.current++;
      setHearts((prev) => [...prev.slice(-4), hA, hB]);
      later(() => setHearts((prev) => prev.filter((x) => x !== hA && x !== hB)), 1600);
      later(() => setHappy(false), 2300);
    }
  };

  const isLookingAtFish = fishBites > 0 && !chomping;
  const wrapClass =
    'sprite-calico-body-wrap' +
    (chomping ? ' chomping' : happy ? ' happy' : idleAct === 'yawn' ? ' yawning' : '');
  const tailClass = 'sprite-calico-tail' + (happy || fishBites > 0 ? ' excited' : '');

  const ariaLabel =
    fishBites === 0
      ? 'Give calico cat a fish'
      : `Feed calico cat (${fishBites} ${fishBites === 1 ? 'bite' : 'bites'} left)`;

  return (
    <div className="theme-sprite-anchor sprite-calico-cat">
      {pill && (
        <span key={pill.key} className="sprite-calico-pill" aria-hidden>
          {pill.text}
        </span>
      )}
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label={ariaLabel}
        title={fishBites === 0 ? 'Tap to give a fish!' : 'Tap to let kitty eat!'}
        onClick={onTap}
      >
        <span className="theme-sprite-body">
          <svg className="theme-sprite-svg pixel" viewBox="0 0 42 26" shapeRendering="crispEdges" aria-hidden>
            {/* Soft ground shadows */}
            <rect x="19" y="24" width="16" height="1" fill="rgba(53,32,20,0.13)" />
            {fishBites > 0 && (
              <rect
                x="3"
                y="24"
                width={fishBites === 4 ? 11 : fishBites === 3 ? 8 : fishBites === 2 ? 6 : 4}
                height="1"
                fill="rgba(53,32,20,0.1)"
              />
            )}

            {/* Pixel fish in front of kitty (4 bite stages until gone) */}
            {fishBites > 0 && (
              <g key={`fish-${biteKey}`} className={'sprite-calico-fish' + (fishBites < 4 ? ' nibbled' : '')}>
                {/* Forked tail fin (present in all 4 stages) */}
                <rect x="2" y="18" width="2" height="1" fill="#0369a1" />
                <rect x="2" y="22" width="2" height="1" fill="#0369a1" />
                <rect x="3" y="19" width="2" height="3" fill="#0369a1" />
                <rect x="2" y="19" width="1" height="1" fill="#38bdf8" />
                <rect x="2" y="21" width="1" height="1" fill="#38bdf8" />
                <rect x="3" y="20" width="2" height="1" fill="#7dd3fc" />

                {fishBites === 1 && (
                  /* Tiny remaining stub right by the tail */
                  <>
                    <rect x="5" y="19" width="2" height="3" fill="#0369a1" />
                    <rect x="5" y="20" width="2" height="1" fill="#ffe4e6" />
                  </>
                )}

                {fishBites >= 2 && (
                  /* Back half of fish body */
                  <>
                    <rect x="5" y="18" width="4" height="5" fill="#0369a1" />
                    <rect x="5" y="19" width="3" height="3" fill="#38bdf8" />
                    <rect x="6" y="21" width="2" height="1" fill="#bae6fd" />
                    {fishBites === 2 && (
                      <>
                        <rect x="8" y="19" width="1" height="1" fill="#ffe4e6" />
                        <rect x="8" y="21" width="1" height="1" fill="#ffe4e6" />
                      </>
                    )}
                  </>
                )}

                {fishBites >= 3 && (
                  /* Mid-body + dorsal fin */
                  <>
                    <rect x="7" y="17" width="3" height="1" fill="#0284c7" />
                    <rect x="8" y="18" width="3" height="5" fill="#0369a1" />
                    <rect x="8" y="19" width="3" height="3" fill="#38bdf8" />
                    <rect x="8" y="21" width="2" height="1" fill="#bae6fd" />
                    {fishBites === 3 && (
                      <>
                        <rect x="10" y="19" width="1" height="1" fill="#ffe4e6" />
                        <rect x="10" y="21" width="1" height="1" fill="#ffe4e6" />
                      </>
                    )}
                  </>
                )}

                {fishBites === 4 && (
                  /* Full fish head, gill & cute dark eye facing kitty */
                  <>
                    <rect x="11" y="18" width="3" height="5" fill="#0369a1" />
                    <rect x="14" y="19" width="1" height="3" fill="#0369a1" />
                    <rect x="11" y="19" width="3" height="3" fill="#38bdf8" />
                    <rect x="11" y="21" width="2" height="1" fill="#bae6fd" />
                    <rect x="11" y="19" width="1" height="2" fill="#0284c7" />
                    <rect x="13" y="19" width="1" height="1" fill="#1e293b" />
                  </>
                )}
              </g>
            )}

            {/* Sitting Calico Cat */}
            <g className={wrapClass}>
              {/* Curled calico tail (ginger base + white ring + dark espresso tip) */}
              <g className={tailClass}>
                <rect x="34" y="20" width="4" height="3" fill="#382216" />
                <rect x="37" y="18" width="3" height="4" fill="#382216" />
                <rect x="38" y="14" width="3" height="5" fill="#382216" />
                <rect x="37" y="12" width="3" height="3" fill="#382216" />
                <rect x="35" y="21" width="2" height="1" fill="#e87a2e" />
                <rect x="37" y="19" width="2" height="2" fill="#e87a2e" />
                <rect x="38" y="15" width="2" height="4" fill="#fffaf2" />
                <rect x="38" y="13" width="2" height="2" fill="#4a3225" />
              </g>

              {/* Plump loaf body + paws */}
              <rect x="20" y="15" width="14" height="1" fill="#382216" />
              <rect x="19" y="16" width="16" height="6" fill="#382216" />
              <rect x="20" y="22" width="15" height="2" fill="#382216" />
              <rect x="20" y="16" width="14" height="6" fill="#fffaf2" />
              <rect x="21" y="22" width="3" height="1" fill="#fffaf2" />
              <rect x="25" y="22" width="3" height="1" fill="#fffaf2" />
              <rect x="29" y="22" width="5" height="1" fill="#f3e3d0" />
              <rect x="24" y="22" width="1" height="2" fill="#382216" />
              <rect x="28" y="22" width="1" height="2" fill="#382216" />
              <rect x="21" y="16" width="5" height="1" fill="#f3e3d0" />

              {/* Calico coat patches on body (ginger back + espresso flank) */}
              <rect x="27" y="16" width="6" height="3" fill="#e87a2e" />
              <rect x="28" y="19" width="3" height="1" fill="#e87a2e" />
              <rect x="28" y="16" width="2" height="1" fill="#f59e56" />
              <rect x="30" y="18" width="4" height="4" fill="#4a3225" />
              <rect x="31" y="17" width="2" height="1" fill="#4a3225" />
              <rect x="31" y="19" width="1" height="1" fill="#634636" />

              {/* Left ear (ginger patch) */}
              <rect x="19" y="4" width="2" height="1" fill="#382216" />
              <rect x="18" y="5" width="4" height="2" fill="#382216" />
              <rect x="19" y="5" width="2" height="2" fill="#e87a2e" />
              <rect x="20" y="6" width="1" height="1" fill="#f48fa8" />

              {/* Right ear (espresso patch) */}
              <rect x="28" y="4" width="2" height="1" fill="#382216" />
              <rect x="27" y="5" width="4" height="2" fill="#382216" />
              <rect x="28" y="5" width="2" height="2" fill="#4a3225" />
              <rect x="28" y="6" width="1" height="1" fill="#f48fa8" />

              {/* Head silhouette & warm cream base */}
              <rect x="19" y="6" width="11" height="1" fill="#382216" />
              <rect x="18" y="7" width="13" height="8" fill="#382216" />
              <rect x="17" y="9" width="15" height="5" fill="#382216" />
              <rect x="19" y="15" width="11" height="1" fill="#382216" />
              <rect x="19" y="7" width="11" height="8" fill="#fffaf2" />
              <rect x="18" y="9" width="13" height="5" fill="#fffaf2" />

              {/* Calico forehead patches (ginger left, espresso right) */}
              <rect x="19" y="7" width="5" height="3" fill="#e87a2e" />
              <rect x="18" y="9" width="3" height="2" fill="#e87a2e" />
              <rect x="20" y="7" width="2" height="1" fill="#f59e56" />
              <rect x="26" y="7" width="4" height="3" fill="#4a3225" />
              <rect x="28" y="9" width="3" height="2" fill="#4a3225" />
              <rect x="27" y="8" width="1" height="1" fill="#634636" />

              {/* Tiny whiskers */}
              <rect x="16" y="11" width="1" height="1" fill="#8a6955" />
              <rect x="16" y="13" width="1" height="1" fill="#8a6955" />
              <rect x="32" y="11" width="1" height="1" fill="#8a6955" />
              <rect x="32" y="13" width="1" height="1" fill="#8a6955" />

              {/* Pink pixel nose */}
              <rect x={isLookingAtFish || chomping ? 23 : 24} y="12" width="1" height="1" fill="#f48fa8" />

              {/* Eyes & Mouth by live state */}
              {chomping ? (
                <>
                  {/* Chomping squint + open nom mouth */}
                  <rect x="20" y="11" width="2" height="1" fill="#352014" />
                  <rect x="25" y="11" width="2" height="1" fill="#352014" />
                  <rect x="22" y="13" width="3" height="2" fill="#352014" />
                  <rect x="23" y="13" width="1" height="1" fill="#f48fa8" />
                </>
              ) : happy ? (
                <>
                  {/* Happy ^ ^ eyes + rosy cheeks + cozy smile */}
                  <rect x="20" y="11" width="1" height="1" fill="#352014" />
                  <rect x="21" y="10" width="1" height="1" fill="#352014" />
                  <rect x="22" y="11" width="1" height="1" fill="#352014" />
                  <rect x="26" y="11" width="1" height="1" fill="#352014" />
                  <rect x="27" y="10" width="1" height="1" fill="#352014" />
                  <rect x="28" y="11" width="1" height="1" fill="#352014" />
                  <rect x="19" y="12" width="2" height="1" fill="#fda4af" />
                  <rect x="28" y="12" width="2" height="1" fill="#fda4af" />
                  <rect x="23" y="13" width="1" height="1" fill="#7c5a46" />
                  <rect x="25" y="13" width="1" height="1" fill="#7c5a46" />
                </>
              ) : isLookingAtFish ? (
                <>
                  {/* Wide eager eyes focused left on the fish */}
                  <rect x="20" y="10" width="2" height="2" fill="#352014" />
                  <rect x="20" y="10" width="1" height="1" fill="#ffffff" />
                  <rect x="25" y="10" width="2" height="2" fill="#352014" />
                  <rect x="25" y="10" width="1" height="1" fill="#ffffff" />
                  <rect x="23" y="13" width="1" height="1" fill="#f48fa8" />
                </>
              ) : idleAct === 'yawn' ? (
                <>
                  {/* Big sleepy yawn: tight > < squint + wide pink open mouth */}
                  <rect x="20" y="10" width="1" height="1" fill="#352014" />
                  <rect x="21" y="11" width="1" height="1" fill="#352014" />
                  <rect x="20" y="12" width="1" height="1" fill="#352014" />
                  <rect x="28" y="10" width="1" height="1" fill="#352014" />
                  <rect x="27" y="11" width="1" height="1" fill="#352014" />
                  <rect x="28" y="12" width="1" height="1" fill="#352014" />
                  <rect x="22" y="12" width="5" height="3" fill="#352014" />
                  <rect x="23" y="15" width="3" height="1" fill="#352014" />
                  <rect x="23" y="12" width="3" height="2" fill="#be3455" />
                  <rect x="23" y="14" width="3" height="1" fill="#fda4af" />
                </>
              ) : idleAct === 'groom' ? (
                <>
                  {/* Content closed eyes while grooming cheek with raised paw */}
                  <rect x="21" y="11" width="2" height="1" fill="#352014" />
                  <rect x="26" y="11" width="2" height="1" fill="#352014" />
                  <rect x="28" y="12" width="2" height="1" fill="#fda4af" />
                  {groomFrame === 0 ? (
                    <>
                      {/* Frame 0: pink tongue licks raised white paw */}
                      <rect x="23" y="13" width="2" height="1" fill="#f48fa8" />
                      <rect x="19" y="12" width="4" height="4" fill="#382216" />
                      <rect x="20" y="13" width="2" height="2" fill="#fffaf2" />
                      <rect x="21" y="13" width="1" height="1" fill="#f48fa8" />
                      <rect x="15" y="8" width="1" height="1" fill="#e87a2e" />
                    </>
                  ) : (
                    <>
                      {/* Frame 1: paw wipes up over ginger cheek/ear */}
                      <rect x="18" y="9" width="4" height="4" fill="#382216" />
                      <rect x="19" y="10" width="2" height="2" fill="#fffaf2" />
                      <rect x="20" y="11" width="1" height="1" fill="#f48fa8" />
                      <rect x="15" y="10" width="1" height="1" fill="#f48fa8" />
                    </>
                  )}
                </>
              ) : (
                <>
                  {/* Calm resting idle with occasional blink */}
                  {blinking ? (
                    <>
                      <rect x="21" y="11" width="2" height="1" fill="#352014" />
                      <rect x="26" y="11" width="2" height="1" fill="#352014" />
                    </>
                  ) : (
                    <>
                      <rect x="21" y="10" width="2" height="2" fill="#352014" />
                      <rect x="21" y="10" width="1" height="1" fill="#ffffff" />
                      <rect x="26" y="10" width="2" height="2" fill="#352014" />
                      <rect x="26" y="10" width="1" height="1" fill="#ffffff" />
                    </>
                  )}
                  <rect x="23" y="13" width="1" height="1" fill="#7c5a46" />
                  <rect x="25" y="13" width="1" height="1" fill="#7c5a46" />
                </>
              )}
            </g>

            {/* Cute little yawn puff drifting softly during a yawn */}
            {idleAct === 'yawn' && (
              <g className="sprite-calico-yawn-puff">
                <rect x="14" y="10" width="1" height="1" fill="#e87a2e" opacity="0.7" />
                <rect x="12" y="9" width="2" height="1" fill="#f48fa8" opacity="0.75" />
                <rect x="11" y="8" width="1" height="1" fill="#e87a2e" opacity="0.55" />
              </g>
            )}
          </svg>
        </span>
      </button>

      {/* Pixel crumbs burst on every fish chomp */}
      {chomping && (
        <span key={`crumbs-${biteKey}`} className="sprite-calico-crumbs" aria-hidden>
          <i className="c1" />
          <i className="c2" />
          <i className="c3" />
        </span>
      )}

      {/* Swaying pixel hearts when kitty finishes the whole fish */}
      {hearts.length > 0 && (
        <span className="sprite-calico-hearts" aria-hidden>
          {hearts.map((id, i) => (
            <svg
              key={id}
              className={'sprite-kawaii-floater' + (i % 2 === 1 ? ' alt' : '')}
              width="14"
              height="13"
              viewBox="0 0 11 10"
              shapeRendering="crispEdges"
            >
              <rect x="1" y="1" width="3" height="1" fill="#f48fa8" />
              <rect x="7" y="1" width="3" height="1" fill="#f48fa8" />
              <rect x="0" y="2" width="5" height="2" fill="#e87a2e" />
              <rect x="6" y="2" width="5" height="2" fill="#e87a2e" />
              <rect x="5" y="3" width="1" height="1" fill="#e87a2e" />
              <rect x="2" y="2" width="1" height="1" fill="#ffffff" />
              <rect x="1" y="4" width="9" height="2" fill="#e87a2e" />
              <rect x="2" y="6" width="7" height="1" fill="#c95b17" />
              <rect x="3" y="7" width="5" height="1" fill="#c95b17" />
              <rect x="4" y="8" width="3" height="1" fill="#b84d18" />
              <rect x="5" y="9" width="1" height="1" fill="#b84d18" />
            </svg>
          ))}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Claude Code
 * Tap to run an authentic Claude Code CLI thinking status cycle (spin + verb -> ✓ Done). */
function ClaudeSparkSprite() {
  const [phase, setPhase] = useState<'idle' | 'thinking' | 'done'>('idle');
  const [verbIdx, setVerbIdx] = useState(0);
  const [elapsed, setElapsed] = useState('0.4s');
  const timers = useRef<number[]>([]);

  const clearAll = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => clearAll, []);

  const onTap = () => {
    tapHaptic('light');
    playClaudeThink();
    clearAll();
    const first = (verbIdx + 1) % CLAUDE_VERBS.length;
    const second = (first + 1) % CLAUDE_VERBS.length;
    setVerbIdx(first);
    setPhase('thinking');
    setElapsed(`${(0.3 + Math.random() * 0.9).toFixed(1)}s`);

    timers.current.push(
      window.setTimeout(() => setVerbIdx(second), 900),
      window.setTimeout(() => {
        setPhase('done');
        playClaudeDone();
      }, 1850),
      window.setTimeout(() => setPhase('idle'), 3400),
    );
  };

  return (
    <div className="theme-sprite-anchor sprite-claude-code">
      {phase !== 'idle' && (
        <span className={'sprite-claude-pill ' + phase} role="status" aria-live="polite">
          {phase === 'thinking' ? (
            <>
              <span className="sprite-claude-dot" aria-hidden>✳</span>
              <span>{CLAUDE_VERBS[verbIdx]}</span>
            </>
          ) : (
            <>
              <span className="sprite-claude-ok" aria-hidden>✓</span>
              <span>{`Done (${elapsed})`}</span>
            </>
          )}
        </span>
      )}
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label="Run Claude thinking spinner"
        title="Tap to think"
        onClick={onTap}
      >
        <span className={'theme-sprite-body' + (phase === 'thinking' ? ' thinking' : phase === 'done' ? ' done' : '')}>
          <svg className="theme-sprite-svg" viewBox="0 0 64 64" fill="none" aria-hidden>
            <g stroke="#d97757" strokeWidth="5.2" strokeLinecap="round">
              <line x1="32" y1="8" x2="32" y2="56" />
              <line x1="8" y1="32" x2="56" y2="32" />
              <line x1="15" y1="15" x2="49" y2="49" />
              <line x1="49" y1="15" x2="15" y2="49" />
            </g>
          </svg>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 3. Matcha Ghibli
 * Tap to send a soft hand-drawn Ghibli breeze curl sweeping left while 3 leaves glide gently. */
function MatchaBreezeSprite() {
  const [gustKey, setGustKey] = useState(0);
  const [gusting, setGusting] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    tapHaptic('light');
    playMatchaBreeze();
    if (timer.current !== null) window.clearTimeout(timer.current);
    setGustKey((k) => k + 1);
    setGusting(true);
    timer.current = window.setTimeout(() => setGusting(false), 1850);
  };

  return (
    <div className="theme-sprite-anchor sprite-matcha-ghibli">
      {gusting && (
        <span key={gustKey} className="sprite-ghibli-wind" aria-hidden>
          <svg className="sprite-ghibli-curl" viewBox="0 0 140 52" fill="none">
            <path
              d="M134 34 C 98 34, 72 22, 42 26 C 24 28, 16 18, 24 10 C 31 4, 42 10, 38 18"
              stroke="#5b8c52"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray="165"
            />
            <path
              d="M126 44 C 94 45, 76 38, 52 41"
              stroke="#8abf77"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="90"
            />
          </svg>
          <svg className="sprite-ghibli-leaf l1" width="15" height="12" viewBox="0 0 16 14" fill="none">
            <path d="M2 12C4 6 8 2 14 2C13 8 9 12 2 12Z" fill="#5b8c52" />
            <path d="M2.5 11.5L11 4.5" stroke="#fbfcf7" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <svg className="sprite-ghibli-leaf l2" width="12" height="10" viewBox="0 0 16 14" fill="none">
            <path d="M2 12C4 6 8 2 14 2C13 8 9 12 2 12Z" fill="#7cb369" />
          </svg>
          <svg className="sprite-ghibli-leaf l3" width="13" height="11" viewBox="0 0 16 14" fill="none">
            <path d="M2 12C4 6 8 2 14 2C13 8 9 12 2 12Z" fill="#3f7036" />
          </svg>
        </span>
      )}
      <button type="button" className="theme-sprite-btn" aria-label="Rustle matcha leaves" title="Tap for a breeze" onClick={onTap}>
        <span key={gustKey} className={'theme-sprite-body' + (gustKey > 0 ? ' gusting' : '')}>
          <svg className="theme-sprite-svg" viewBox="0 0 80 68" fill="none" aria-hidden>
            <path d="M12 58C24 44 40 30 66 14" stroke="#3f7036" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M36 38C25 34 21 22 27 14C37 16 43 26 36 38Z" fill="#5b8c52" />
            <path d="M48 27C55 18 66 17 72 24C66 34 55 35 48 27Z" fill="#3f7036" />
            <path d="M25 46C34 42 44 45 47 54C37 58 28 54 25 46Z" fill="#6fa063" />
          </svg>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 4. Minecraft
 * Authentic 3-tap mining: Crack 1 -> Crack 2 -> Block shatters with falling crumbs + "+1 XP" -> respawns! */
function MinecraftBlockSprite() {
  const [stage, setStage] = useState<0 | 1 | 2 | 3>(0); // 0=intact, 1=crack1, 2=crack2, 3=broken
  const [hitKey, setHitKey] = useState(0);
  const [respawnKey, setRespawnKey] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    if (stage === 3) return;
    tapHaptic(stage === 2 ? 'confirm' : 'light');
    setHitKey((k) => k + 1);
    if (stage < 2) {
      playMinecraftHit(stage);
      setStage((s) => (s + 1) as 1 | 2);
      return;
    }
    // 3rd hit: break block and respawn after a moment
    playMinecraftBreak();
    setStage(3);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setStage(0);
      setRespawnKey((k) => k + 1);
    }, 1250);
  };

  return (
    <div className="theme-sprite-anchor sprite-minecraft">
      {stage === 3 && (
        <span key={hitKey} className="sprite-mc-break" aria-hidden>
          <span className="sprite-mc-xp">+1 XP</span>
          <i className="sprite-mc-crumb c1" style={{ background: '#59b848' }} />
          <i className="sprite-mc-crumb c2" style={{ background: '#7c583d' }} />
          <i className="sprite-mc-crumb c3" style={{ background: '#6b4c35' }} />
          <i className="sprite-mc-crumb c4" style={{ background: '#72cf5f' }} />
          <i className="sprite-mc-crumb c5" style={{ background: '#5a3f2b' }} />
        </span>
      )}
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label={stage === 0 ? 'Mine grass block' : stage === 1 ? 'Keep mining block' : 'Break grass block'}
        title={stage === 0 ? 'Tap 3× to mine!' : stage === 1 ? '2 more hits…' : '1 more hit!'}
        onClick={onTap}
      >
        <span
          key={`${hitKey}-${respawnKey}`}
          className={
            'theme-sprite-body' +
            (stage === 3 ? ' broken' : hitKey > 0 && stage > 0 ? ' hit' : respawnKey > 0 ? ' respawning' : '')
          }
        >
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
            {/* Stage 1 pixel crack */}
            {stage >= 1 && (
              <g fill="#121411" opacity="0.82">
                <rect x="5" y="4" width="1" height="2" />
                <rect x="6" y="6" width="2" height="1" />
                <rect x="4" y="6" width="1" height="1" />
              </g>
            )}
            {/* Stage 2 heavy pixel shatter lines */}
            {stage >= 2 && (
              <g fill="#0c0e0b" opacity="0.9">
                <rect x="4" y="2" width="1" height="2" />
                <rect x="7" y="3" width="1" height="2" />
                <rect x="3" y="7" width="1" height="2" />
                <rect x="6" y="7" width="1" height="3" />
                <rect x="8" y="6" width="2" height="1" />
                <rect x="9" y="7" width="1" height="2" />
                <rect x="2" y="5" width="2" height="1" />
              </g>
            )}
          </svg>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 5. Synthwave '84
 * Tap to fire expanding neon cyan/magenta radar shockwave rings + laser scanline sweep (no particles). */
function SynthwaveSunSprite() {
  const [pulseKey, setPulseKey] = useState(0);
  const [pulsing, setPulsing] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    tapHaptic('light');
    playSynthwavePulse();
    if (timer.current !== null) window.clearTimeout(timer.current);
    setPulseKey((k) => k + 1);
    setPulsing(true);
    timer.current = window.setTimeout(() => setPulsing(false), 1000);
  };

  return (
    <div className="theme-sprite-anchor sprite-synthwave">
      <button type="button" className="theme-sprite-btn" aria-label="Pulse synthwave sun" title="Tap for overdrive" onClick={onTap}>
        {pulsing && (
          <span key={pulseKey} className="sprite-sw-rings" aria-hidden>
            <i className="sprite-sw-ring r1" />
            <i className="sprite-sw-ring r2" />
          </span>
        )}
        <span key={pulseKey} className={'theme-sprite-body' + (pulsing ? ' overdrive' : '')}>
          <svg className="theme-sprite-svg" viewBox="0 0 64 64" fill="none" aria-hidden>
            <defs>
              <linearGradient id="sw-sun-grad" x1="32" y1="8" x2="32" y2="56" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={pulsing ? '#36f9f6' : '#fede5d'} />
                <stop offset="52%" stopColor="#ff7edb" />
                <stop offset="100%" stopColor="#c92fa5" />
              </linearGradient>
              <clipPath id="sw-sun-stripes">
                <rect x="6" y="8" width="52" height="22" />
                <rect x="6" y="33" width="52" height="5" />
                <rect x="6" y="41" width="52" height="4" />
                <rect x="6" y="48" width="52" height="3.5" />
                <rect x="6" y="54" width="52" height="3" />
              </clipPath>
            </defs>
            <circle cx="32" cy="32" r="24" fill="url(#sw-sun-grad)" clipPath="url(#sw-sun-stripes)" />
            {pulsing && <rect className="sprite-sw-scan" x="6" y="10" width="52" height="3" rx="1.5" fill="#36f9f6" />}
          </svg>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 6. Spotify
 * Tap to switch tempo / drop the beat and slide out a mini Now Playing student track pill. */
function SpotifyEqSprite() {
  const [hyped, setHyped] = useState(false);
  const [trackIdx, setTrackIdx] = useState(-1);
  const [showPill, setShowPill] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    tapHaptic('light');
    if (timer.current !== null) window.clearTimeout(timer.current);
    const nextHyped = !hyped;
    playSpotifyBeat(nextHyped);
    setHyped(nextHyped);
    setTrackIdx((i) => (i + 1) % SPOTIFY_TRACKS.length);
    setShowPill(true);
    timer.current = window.setTimeout(() => setShowPill(false), 3000);
  };

  return (
    <div className="theme-sprite-anchor sprite-spotify">
      {showPill && trackIdx >= 0 && (
        <span key={trackIdx} className="sprite-spotify-pill" role="status" aria-live="polite">
          <span className="sprite-spotify-dot" aria-hidden />
          <span>{SPOTIFY_TRACKS[trackIdx]}</span>
        </span>
      )}
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label="Switch studio beat"
        title={hyped ? 'Chill tempo' : 'Drop the beat'}
        onClick={onTap}
      >
        <span className={'theme-sprite-body' + (hyped ? ' hyped' : '')}>
          <span className="theme-sprite-eq" aria-hidden>
            <i />
            <i />
            <i />
            <i />
          </span>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 7. Goth
 * Tap to trigger a Blood-Moon Eclipse as 3 silhouette bats swoop across the moonlit hero. */
function GothMoonSprite() {
  const [eclipseKey, setEclipseKey] = useState(0);
  const [eclipsing, setEclipsing] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    tapHaptic('light');
    playGothEclipse();
    if (timer.current !== null) window.clearTimeout(timer.current);
    setEclipseKey((k) => k + 1);
    setEclipsing(true);
    timer.current = window.setTimeout(() => setEclipsing(false), 2300);
  };

  return (
    <div className="theme-sprite-anchor sprite-goth">
      {eclipsing && (
        <span key={eclipseKey} className="sprite-goth-bats" aria-hidden>
          {[1, 2, 3].map((n) => (
            <svg key={n} className={`sprite-goth-bat b${n}`} viewBox="0 0 28 14" fill="none">
              <path
                className="sprite-goth-wings"
                d="M14 8 C11 3, 6 2, 1 6 C4 7, 5 10, 7 11 C9 9, 11 9, 13 10 L14 11 L15 10 C17 9, 19 9, 21 11 C23 10, 24 7, 27 6 C22 2, 17 3, 14 8 Z"
                fill="#c81d42"
              />
            </svg>
          ))}
        </span>
      )}
      <button
        type="button"
        className="theme-sprite-btn"
        aria-label="Trigger blood moon eclipse"
        title="Tap for eclipse"
        onClick={onTap}
      >
        <span key={eclipseKey} className={'theme-sprite-body' + (eclipsing ? ' eclipsing' : '')}>
          <svg className="theme-sprite-svg" viewBox="0 0 64 64" fill="none" aria-hidden>
            <defs>
              <mask id="goth-crescent-mask">
                <rect width="64" height="64" fill="#ffffff" />
                <circle className="sprite-goth-cutout" cx="42" cy="24" r="18" fill="#000000" />
              </mask>
            </defs>
            {/* Outer eclipse corona ring */}
            <circle
              className="sprite-goth-corona"
              cx="32"
              cy="32"
              r="22"
              stroke={eclipsing ? '#e11d48' : '#d8ced8'}
              strokeWidth={eclipsing ? '2.2' : '1'}
              opacity={eclipsing ? '0.85' : '0.22'}
            />
            {/* Moon disc -> crescent when idle, blood-red eclipse when tapped */}
            <circle
              cx="32"
              cy="32"
              r="20"
              fill={eclipsing ? '#9f1239' : '#e7dde2'}
              mask={eclipsing ? undefined : 'url(#goth-crescent-mask)'}
            />
            {eclipsing && <circle className="sprite-goth-umbra" cx="32" cy="32" r="16.5" fill="#0b090d" />}
            {/* Subtle gothic 4-point star */}
            <path
              className="sprite-goth-star"
              d="M49 12 L50.2 15.8 L54 17 L50.2 18.2 L49 22 L47.8 18.2 L44 17 L47.8 15.8 Z"
              fill={eclipsing ? '#fb7185' : '#e7dde2'}
            />
          </svg>
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ 8. Cursed
 * Tap to RGB-glitch, go cross-eyed, and pop an unhinged MS-Paint comic speech bubble. */
function CursedSmileySprite() {
  const [lineIdx, setLineIdx] = useState(-1);
  const [freaking, setFreaking] = useState(false);
  const [glitchKey, setGlitchKey] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const onTap = () => {
    tapHaptic('confirm');
    if (timer.current !== null) window.clearTimeout(timer.current);
    const nextIdx = (lineIdx + 1) % CURSED_LINES.length;
    playCursedGlitch(nextIdx);
    setGlitchKey((k) => k + 1);
    setLineIdx(nextIdx);
    setFreaking(true);
    timer.current = window.setTimeout(() => setFreaking(false), 2400);
  };

  return (
    <div className="theme-sprite-anchor sprite-cursed">
      {freaking && lineIdx >= 0 && (
        <span key={glitchKey} className="sprite-cursed-bubble" role="status">
          {CURSED_LINES[lineIdx]}
        </span>
      )}
      <button type="button" className="theme-sprite-btn" aria-label="Poke cursed smiley" title="DO NOT CLICK" onClick={onTap}>
        <span key={glitchKey} className={'theme-sprite-body' + (freaking ? ' glitching' : '')}>
          <svg className="theme-sprite-svg" viewBox="0 0 64 64" aria-hidden>
            <circle cx="32" cy="32" r="28" fill="#fffb00" stroke="#ff00cc" strokeWidth="4" strokeDasharray="6 3" />
            <circle cx="21" cy="24" r="9" fill="#ffffff" stroke="#0000ff" strokeWidth="3" />
            <circle cx={freaking ? 26 : 24} cy={freaking ? 25 : 27} r="4" fill="#000000" />
            <circle cx="44" cy="21" r="6" fill="#ffffff" stroke="#0000ff" strokeWidth="3" />
            <circle cx={freaking ? 40 : 42} cy={freaking ? 23 : 19} r="2.5" fill="#000000" />
            {freaking ? (
              <ellipse cx="33" cy="45" rx="9" ry="7" fill="#c80064" stroke="#2b0047" strokeWidth="3" />
            ) : (
              <path d="M16 42 Q24 56 33 44 Q42 57 50 39" fill="none" stroke="#c80064" strokeWidth="4" strokeLinecap="round" />
            )}
          </svg>
        </span>
      </button>
    </div>
  );
}
