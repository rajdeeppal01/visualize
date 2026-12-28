'use client';

import { useEffect, useRef } from 'react';
import type { FeedItem, ProfileSummary } from '@/lib/feed/types';
import DotChat from './DotChat';
import DotFace from './DotFace';
import { CloseIcon } from './icons';

interface DotDockProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  peek: FeedItem | null;
  profile: ProfileSummary | null;
  bubble: string | null;
  muted: boolean;
  onToggleMute: () => void;
  busy: boolean;
  hidden: boolean;
}

export default function DotDock({
  open,
  onOpenChange,
  peek,
  profile,
  bubble,
  muted,
  onToggleMute,
  busy,
  hidden
}: DotDockProps) {
  const lastPeekRef = useRef<FeedItem | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (peek) lastPeekRef.current = peek;
  }, [peek]);

  useEffect(() => {
    if (hidden && open) onOpenChange(false);
  }, [hidden, open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    if (!window.matchMedia('(hover: hover)').matches) return;
    const timer = window.setTimeout(() => {
      panelRef.current?.querySelector('input')?.focus();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (hidden) return null;

  const target = peek ?? lastPeekRef.current;
  // A retained target came from an earlier hover, not from a pin the visitor
  // opened — say so, or Dot looks like it picked a subject on its own.
  const retained = !peek && lastPeekRef.current !== null;
  const mood = muted ? 'asleep' : busy ? 'thinking' : open ? 'pleased' : 'idle';

  return (
    <div className={`dot-dock${open ? ' is-open' : ''}`}>
      {open && (
        <section className="dot-panel" id="dot-panel" ref={panelRef} aria-label="Dot, the feed companion">
          <header className="dot-panel-head">
            <DotFace size={34} mood={mood === 'asleep' ? 'asleep' : 'idle'} delay="0.6s" />
            <div className="dot-panel-copy">
              <strong>dot</strong>
              <span>
                {target
                  ? `about “${target.pin.title}”${retained ? ' · last pin under your cursor' : ''}`
                  : 'the feed’s little critic'}
              </span>
            </div>
            <button type="button" className="icon-btn bordered" onClick={() => onOpenChange(false)} aria-label="Close Dot">
              <CloseIcon size={15} />
            </button>
          </header>

          {target ? (
            <DotChat key={target.pin.id} item={target} profile={profile} variant="panel" />
          ) : (
            <p className="dot-empty">
              Hover a pin and I’ll take questions about it. Or open one — the same ask box lives inside the pin.
            </p>
          )}

          <footer className="dot-panel-foot">
            <button type="button" className="dot-rest" onClick={onToggleMute} aria-pressed={muted}>
              {muted ? 'wake dot' : 'let dot rest'}
            </button>
            <span>{muted ? 'quiet · still here' : 'comments on'}</span>
          </footer>
        </section>
      )}

      {!open && bubble && (
        <button type="button" className="dot-bubble" onClick={() => onOpenChange(true)} aria-label="Open Dot">
          <span role="status" aria-live="polite">
            {bubble}
          </span>
        </button>
      )}

      <button
        type="button"
        className="dot-pet"
        aria-label={open ? 'Close Dot' : target ? `Ask Dot about ${target.pin.title}` : 'Open Dot, the feed companion'}
        aria-expanded={open}
        aria-controls="dot-panel"
        onClick={() => onOpenChange(!open)}
      >
        <DotFace size={open ? 38 : 46} mood={mood} delay="2.2s" />
      </button>
    </div>
  );
}
