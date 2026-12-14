import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { tapHaptic } from '../data/native';
import { activeTheme, useSettingsVersion } from './settings';

export type CreateFxKind =
  | 'content'
  | 'schedule'
  | 'announcement'
  | 'poll'
  | 'grouping'
  | 'meeting'
  | 'record'
  | 'course'
  | 'role'
  | 'class';

interface FxEvent {
  id: number;
  kind: CreateFxKind;
  label: string;
}

const DEFAULT_LABELS: Record<CreateFxKind, string> = {
  content: 'Content added',
  schedule: 'Added to schedule',
  announcement: 'Announcement posted',
  poll: 'Poll live',
  grouping: 'Grouping created',
  meeting: 'Meeting scheduled',
  record: 'Record saved',
  course: 'Course added',
  role: 'Role created',
  class: 'Class created',
};

const listeners = new Set<(ev: FxEvent) => void>();
let seq = 1;

/**
 * Fires a lightweight, non-intrusive theme-aware celebration stamp when a user creates
 * a new item (content, schedule, announcement, poll, grouping, meeting, record, etc.).
 * Intentionally NOT used for commenting or forum replies.
 */
export function celebrateCreate(kind: CreateFxKind, label?: string) {
  tapHaptic('confirm');
  const ev: FxEvent = { id: seq++, kind, label: label ?? DEFAULT_LABELS[kind] };
  listeners.forEach((fn) => fn(ev));
}

function ThemeCreateGlyph({ palette }: { palette: string }) {
  switch (palette) {
    case 'kawaii-pink':
      return (
        <svg className="fx-create-glyph pixel" width="16" height="15" viewBox="0 0 11 10" shapeRendering="crispEdges" aria-hidden>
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
      );
    case 'calico-cat':
      return (
        <svg className="fx-create-glyph pixel" width="16" height="15" viewBox="0 0 11 10" shapeRendering="crispEdges" aria-hidden>
          <rect x="1" y="3" width="2" height="2" fill="#e87a2e" />
          <rect x="3" y="1" width="2" height="2" fill="#4a3225" />
          <rect x="6" y="1" width="2" height="2" fill="#e87a2e" />
          <rect x="8" y="3" width="2" height="2" fill="#4a3225" />
          <rect x="3" y="5" width="5" height="3" fill="#352014" />
          <rect x="4" y="8" width="3" height="1" fill="#352014" />
          <rect x="4" y="6" width="3" height="2" fill="#f48fa8" />
        </svg>
      );
    case 'claude-code':
      return <span className="fx-create-glyph claude" aria-hidden>✳</span>;
    case 'matcha-ghibli':
      return (
        <svg className="fx-create-glyph" width="16" height="14" viewBox="0 0 16 14" fill="none" aria-hidden>
          <path d="M2 12C4 6 8 2 14 2C13 8 9 12 2 12Z" fill="#3f7036" />
          <path d="M2.5 11.5L11 4.5" stroke="#fbfcf7" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case 'minecraft':
      return <span className="fx-create-glyph mc" aria-hidden>+XP</span>;
    case 'synthwave':
      return <span className="fx-create-glyph sw" aria-hidden>✦</span>;
    case 'goth':
      return (
        <svg className="fx-create-glyph" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z" fill="#fb7185" />
        </svg>
      );
    case 'cursed':
      return <span className="fx-create-glyph cursed" aria-hidden>★</span>;
    default:
      return (
        <svg className="fx-create-glyph" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden>
          <path d="M3 8.5L6.5 12L13 4.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}

/** Portal overlay rendering the brief create-action celebration pill + subtle sparks. */
export function CreateCelebrationLayer() {
  useSettingsVersion();
  const palette = activeTheme().palette;
  const [active, setActive] = useState<FxEvent | null>(null);

  useEffect(() => {
    let tid: number | null = null;
    const onEvent = (ev: FxEvent) => {
      setActive(ev);
      if (tid !== null) window.clearTimeout(tid);
      tid = window.setTimeout(() => setActive(null), 1350);
    };
    listeners.add(onEvent);
    return () => {
      listeners.delete(onEvent);
      if (tid !== null) window.clearTimeout(tid);
    };
  }, []);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div key={active.id} className={`fx-create-host palette-${palette}`} aria-hidden>
      <div className="fx-create-pill">
        <span className="fx-create-badge">
          <ThemeCreateGlyph palette={palette} />
        </span>
        <span className="fx-create-text">{active.label}</span>
        <span className="fx-create-shimmer" />
      </div>
      <span className="fx-create-sparks">
        <i className="s1" />
        <i className="s2" />
        <i className="s3" />
        <i className="s4" />
        <i className="s5" />
        <i className="s6" />
      </span>
    </div>,
    document.body,
  );
}
