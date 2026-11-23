'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeedCreator, FeedItem, Pin, ProfileSummary } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import { ArrowDownIcon, BookmarkIcon, CheckIcon, CloseIcon, LinkIcon, MoreIcon } from './icons';
import DotChat from './DotChat';
import DotFace from './DotFace';

interface SimilarItem {
  pin: Pin;
  creator: FeedCreator;
}

interface PinModalProps {
  item: FeedItem;
  profile: ProfileSummary | null;
  saved: boolean;
  following: boolean;
  uid: string;
  sessionId: string;
  onClose: () => void;
  onSave: (item: FeedItem) => void;
  onFollow: (item: FeedItem, next: boolean) => void;
  onHide: (item: FeedItem, scope: 'pin' | 'creator' | 'topic') => void;
  onLessLike: (item: FeedItem) => void;
  onOpenSimilar: (item: FeedItem) => void;
  onCreator: (item: FeedItem) => void;
}

export default function PinModal({
  item,
  profile,
  saved,
  following,
  uid,
  sessionId,
  onClose,
  onSave,
  onFollow,
  onHide,
  onLessLike,
  onOpenSimilar,
  onCreator
}: PinModalProps) {
  const [similar, setSimilar] = useState<SimilarItem[]>([]);
  const [similarLoading, setSimilarLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dotOpen, setDotOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Escape unwinds one layer at a time: the Dot sheet, then the menu, then the pin.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (dotOpen) setDotOpen(false);
      else if (menuOpen) setMenuOpen(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dotOpen, menuOpen, onClose]);

  // The overlay is the scroller now, so it must reset when a related pin replaces this one.
  useEffect(() => {
    overlayRef.current?.scrollTo(0, 0);
  }, [item.pin.id]);

  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const onScroll = () => overlay.classList.toggle('is-scrolled', overlay.scrollTop > 40);
    overlay.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => overlay.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [menuOpen]);

  useEffect(() => {
    const started = Date.now();
    const send = (type: string, extra: Record<string, unknown> = {}) =>
      fetch('/api/event', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uid, sessionId, type, pinId: item.pin.id, surface: 'overlay', ...extra })
      }).catch(() => undefined);

    void send('open');
    return () => {
      const dwellMs = Date.now() - started;
      if (dwellMs > 600) void send('dwell', { dwellMs });
      void send('close');
    };
  }, [item.pin.id, uid, sessionId]);

  useEffect(() => {
    const controller = new AbortController();
    setSimilarLoading(true);
    fetch(`/api/similar?uid=${encodeURIComponent(uid)}&pinId=${encodeURIComponent(item.pin.id)}&limit=12`, {
      signal: controller.signal
    })
      .then((response) => response.json())
      .then((data: { items?: SimilarItem[] }) => setSimilar(data.items ?? []))
      .catch(() => undefined)
      .finally(() => setSimilarLoading(false));
    return () => controller.abort();
  }, [item.pin.id, uid]);

  const image = item.pin.image;
  const hero = `${image.base}${image.widths[image.widths.length - 1]}.webp`;
  const openingSimilar = (pin: Pin, creator: FeedCreator) => {
    onOpenSimilar({
      pin,
      creator,
      reason: { code: 'visual', label: 'Visually similar to the pin you opened', semantic: true },
      source: 'visual',
      seen: false,
      score: 0
    });
  };

  return (
    <div className="modal-overlay" role="presentation" ref={overlayRef} onMouseDown={onClose}>
      <div
        className="pin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${item.pin.title} by ${item.pin.creatorName}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-chrome">
          <button ref={closeRef} type="button" className="modal-close" onClick={onClose} aria-label="Close pin">
            <CloseIcon size={18} />
          </button>

          <div className="modal-top-actions">
            <button
              type="button"
              className={`save-btn save-btn-lg${saved ? ' is-saved' : ''}`}
              aria-label={saved ? `Remove ${item.pin.title} from saves` : `Save ${item.pin.title}`}
              aria-pressed={saved}
              onClick={() => onSave(item)}
            >
              {saved ? <CheckIcon size={15} /> : <BookmarkIcon size={15} />}
              <span>{saved ? 'Saved' : 'Save'}</span>
            </button>
            <div className="modal-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="icon-btn bordered"
                aria-label="More actions"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <MoreIcon size={18} />
              </button>
              {menuOpen && (
                <div className="modal-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onLessLike(item);
                    }}
                  >
                    <span className="menu-title">Less like this</span>
                    <span className="menu-sub">Weakens this visual cluster</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onHide(item, 'pin');
                    }}
                  >
                    <span className="menu-title">Not for me</span>
                    <span className="menu-sub">Hide this pin for 30 days</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onHide(item, 'creator');
                    }}
                  >
                    <span className="menu-title">Hide this creator</span>
                    <span className="menu-sub">No more pins from {item.creator.name}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onHide(item, 'topic');
                    }}
                  >
                    <span className="menu-title">Hide this topic</span>
                    <span className="menu-sub">Fewer {TOPIC_LABEL[item.pin.topic]} pins</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-stage">
          <img
            className="modal-media"
            src={hero}
            srcSet={image.widths.map((w) => `${image.base}${w}.webp ${w}w`).join(', ')}
            sizes="100vw"
            width={image.width}
            height={image.height}
            alt={item.pin.title}
            decoding="async"
          />
          <div className="modal-scroll-hint" aria-hidden="true">
            <span>the story</span>
            <ArrowDownIcon size={14} />
          </div>
        </div>

        <div className="modal-body">
          <p className="modal-desc">{item.pin.description}</p>

          <div className="modal-creator">
            <button
              type="button"
              className="modal-creator-link"
              onClick={() => onCreator(item)}
              aria-label={`${item.creator.name} on the net`}
            >
              <span
                className="avatar avatar-md"
                style={{
                  background: `linear-gradient(135deg, hsl(${item.creator.hue} 38% 46%), hsl(${item.creator.hue + 24} 30% 30%))`
                }}
              >
                {item.creator.name.charAt(0)}
              </span>
              <span className="modal-creator-text">
                <strong>{item.creator.name}</strong>
                <span>
                  @{item.creator.handle}
                  <em className="creator-net">
                    <LinkIcon size={10} /> on the net
                  </em>
                </span>
              </span>
            </button>
            <button
              type="button"
              className={`follow-btn${following ? ' is-following' : ''}`}
              onClick={() => onFollow(item, !following)}
            >
              {following ? 'Following' : 'Follow'}
            </button>
          </div>

          <section className="similar" aria-label="Related pins">
            <h2 className="similar-title">More like this</h2>
            <div className="similar-grid">
              {similarLoading &&
                Array.from({ length: 12 }, (_, index) => <div className="similar-skeleton" key={index} />)}
              {!similarLoading &&
                similar.map(({ pin, creator }) => (
                  <button
                    type="button"
                    className="similar-tile"
                    key={pin.id}
                    onClick={() => openingSimilar(pin, creator)}
                    aria-label={`Open ${pin.title}`}
                  >
                    <img
                      src={`${pin.image.base}${pin.image.widths[0]}.webp`}
                      alt={pin.title}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                ))}
            </div>
          </section>
        </div>

        {dotOpen ? (
          <section className="modal-dot-panel" id="modal-dot-panel" aria-label={`Dot on ${item.pin.title}`}>
            <header className="modal-dot-head">
              <DotFace size={30} mood="idle" delay="0.4s" />
              <div className="modal-dot-copy">
                <strong>dot</strong>
                <span>about “{item.pin.title}”</span>
              </div>
              <button
                type="button"
                className="icon-btn bordered"
                onClick={() => setDotOpen(false)}
                aria-label="Close Dot"
              >
                <CloseIcon size={15} />
              </button>
            </header>
            <DotChat item={item} profile={profile} variant="sheet" />
          </section>
        ) : (
          <button
            type="button"
            className="modal-dot-btn"
            aria-expanded={false}
            aria-controls="modal-dot-panel"
            aria-label={`Ask Dot about ${item.pin.title}`}
            onClick={() => setDotOpen(true)}
          >
            <DotFace size={40} mood="idle" delay="1.9s" />
            <span>ask dot</span>
          </button>
        )}
      </div>
    </div>
  );
}
