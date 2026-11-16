'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeedCreator, FeedItem, Pin } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import { formatCount, relativeTime } from '@/lib/feed/util';
import { BookmarkIcon, CheckIcon, CloseIcon, MoreIcon, SparkIcon } from './icons';

interface SimilarItem {
  pin: Pin;
  creator: FeedCreator;
}

interface PinModalProps {
  item: FeedItem;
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
}

export default function PinModal({
  item,
  saved,
  following,
  uid,
  sessionId,
  onClose,
  onSave,
  onFollow,
  onHide,
  onLessLike,
  onOpenSimilar
}: PinModalProps) {
  const [similar, setSimilar] = useState<SimilarItem[]>([]);
  const [similarLoading, setSimilarLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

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
    fetch(`/api/similar?uid=${encodeURIComponent(uid)}&pinId=${encodeURIComponent(item.pin.id)}&limit=6`, {
      signal: controller.signal
    })
      .then((response) => response.json())
      .then((data: { items?: SimilarItem[] }) => setSimilar(data.items ?? []))
      .catch(() => undefined)
      .finally(() => setSimilarLoading(false));
    return () => controller.abort();
  }, [item.pin.id, uid]);

  const image = item.pin.image;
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
    <div className="modal-overlay" role="presentation" onMouseDown={onClose}>
      <div
        className="pin-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${item.pin.title} by ${item.pin.creatorName}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button ref={closeRef} type="button" className="modal-close" onClick={onClose} aria-label="Close pin">
          <CloseIcon size={18} />
        </button>

        <div className="modal-media-wrap" style={{ backgroundColor: image.dominant }}>
          <div
            className="modal-media-bg"
            aria-hidden="true"
            style={{ backgroundImage: `url(${image.base}${image.widths[image.widths.length - 1]}.webp)` }}
          />
          <img
            className="modal-media"
            src={`${image.base}${image.widths[image.widths.length - 1]}.webp`}
            srcSet={image.widths.map((w) => `${image.base}${w}.webp ${w}w`).join(', ')}
            sizes="(max-width: 900px) 92vw, 60vw"
            width={image.width}
            height={image.height}
            alt={item.pin.title}
            decoding="async"
          />
        </div>

        <div className="modal-side">
          <div className="modal-topline">
            <span className="modal-topic">
              {TOPIC_LABEL[item.pin.topic]} <span aria-hidden="true">·</span> {relativeTime(item.pin.createdAt)}
            </span>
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

          <h2 className="modal-title">{item.pin.title}</h2>
          <p className="modal-desc">{item.pin.description}</p>

          <div className="modal-creator">
            <span
              className="avatar avatar-md"
              style={{
                background: `linear-gradient(135deg, hsl(${item.creator.hue} 38% 46%), hsl(${item.creator.hue + 24} 30% 30%))`
              }}
            >
              {item.creator.name.charAt(0)}
            </span>
            <div className="modal-creator-text">
              <strong>{item.creator.name}</strong>
              <span>
                @{item.creator.handle} · {formatCount(item.creator.followers)} followers
              </span>
            </div>
            <button
              type="button"
              className={`follow-btn${following ? ' is-following' : ''}`}
              onClick={() => onFollow(item, !following)}
            >
              {following ? 'Following' : 'Follow'}
            </button>
          </div>

          <div className="modal-tags">
            {item.pin.styleTags.map((tag) => (
              <span className="tag" key={tag}>
                {tag}
              </span>
            ))}
          </div>

          <div className="why-card">
            <div className="why-head">
              <SparkIcon size={15} />
              Why this pin
            </div>
            <p>{item.reason.label}</p>
            <div className="why-meta">
              Ranked from {item.source}
              {item.score > 0 ? ` · match ${Math.round(item.score * 100)}%` : ''} · reason code:{' '}
              <code>{item.reason.code}</code>
            </div>
          </div>

          <div className="modal-stats">
            <span>
              <strong>{formatCount(item.pin.stats.saves)}</strong> saves
            </span>
            <span>
              <strong>{formatCount(item.pin.stats.views)}</strong> views
            </span>
            <span>
              <strong>{formatCount(item.pin.stats.likes)}</strong> likes
            </span>
          </div>

          <div className="similar">
            <div className="similar-head">
              <span>More like this</span>
              <span className="similar-sub">nearest in visual space</span>
            </div>
            <div className="similar-grid">
              {similarLoading &&
                Array.from({ length: 6 }, (_, index) => <div className="similar-skeleton" key={index} />)}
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
                    <span>{pin.title}</span>
                  </button>
                ))}
            </div>
          </div>

          <p className="modal-footnote">
            Hidden pins suppress their whole visual family, not just one image. Every card carries a reason you can
            read before you tap.
          </p>
        </div>
      </div>
    </div>
  );
}
