'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeedItem } from '@/lib/feed/types';
import { BookmarkIcon, CheckIcon, EyeIcon, MoreIcon, SparkIcon } from './icons';

interface PinCardProps {
  item: FeedItem;
  saved: boolean;
  index: number;
  onOpen: (item: FeedItem) => void;
  onSave: (item: FeedItem) => void;
  onMoreLike: (item: FeedItem) => void;
  onHide: (item: FeedItem, scope: 'pin' | 'creator' | 'topic') => void;
  onImpression: (pinId: string) => void;
  onPeek?: (item: FeedItem | null) => void;
}

export default function PinCard({
  item,
  saved,
  index,
  onOpen,
  onSave,
  onMoreLike,
  onHide,
  onImpression,
  onPeek
}: PinCardProps) {
  const ref = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onImpression(item.pin.id);
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [item.pin.id, onImpression]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const image = item.pin.image;
  const srcSet = image.widths.map((w) => `${image.base}${w}.webp ${w}w`).join(', ');
  const delay = Math.min(index * 22, 420);

  return (
    <article
      ref={ref}
      data-pin-id={item.pin.id}
      data-creator-id={item.creator.id}
      className={`pin-card${loaded ? ' is-loaded' : ''}${item.seen ? ' is-seen' : ''}${
        menuOpen ? ' is-menu-open' : ''
      }`}
      style={{ animationDelay: `${delay}ms` }}
      onMouseEnter={() => onPeek?.(item)}
      onMouseLeave={() => onPeek?.(null)}
    >
      <div className="pin-frame" style={{ aspectRatio: `${image.aspect}` }}>
        <div className="pin-lqip" style={{ backgroundImage: `url(${image.lqip})`, backgroundColor: image.dominant }} />
        <button
          type="button"
          className="pin-media"
          onClick={() => onOpen(item)}
          aria-label={`Open ${item.pin.title} by ${item.pin.creatorName}`}
        >
          <img
            src={`${image.base}${image.widths[1] ?? image.widths[0]}.webp`}
            srcSet={srcSet}
            sizes="(max-width: 760px) 46vw, (max-width: 1100px) 31vw, (max-width: 1440px) 23vw, 18vw"
            width={image.width}
            height={image.height}
            alt={item.pin.title}
            loading={index < 8 ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
          />
        </button>

        <div className="pin-top">
          <div className="pin-actions">
            <button
              type="button"
              className="icon-btn glass"
              aria-label={`Pin options. ${item.reason.label}`}
              aria-expanded={menuOpen}
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen((open) => !open);
              }}
            >
              <MoreIcon size={18} />
            </button>
            <button
              type="button"
              className={`save-btn${saved ? ' is-saved' : ''}`}
              aria-label={saved ? `Remove ${item.pin.title} from saves` : `Save ${item.pin.title}`}
              aria-pressed={saved}
              onClick={(event) => {
                event.stopPropagation();
                onSave(item);
              }}
            >
              {saved ? <CheckIcon size={14} /> : <BookmarkIcon size={14} />}
              <span>{saved ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        </div>
      </div>

      {menuOpen && (
        <div className="pin-menu" ref={menuRef} role="menu" aria-label="Pin options">
          <div className="pin-why">
            <span className="pin-why-kicker">
              <SparkIcon size={11} /> Why this pin
            </span>
            <p className="pin-why-text">{item.reason.label}</p>
            {item.seen && (
              <span className="pin-why-seen">
                <EyeIcon size={11} /> Seen before
              </span>
            )}
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onMoreLike(item);
            }}
          >
            <span className="menu-title">More like this</span>
            <span className="menu-sub">Strengthens this taste signal</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onHide(item, 'pin');
            }}
          >
            <span className="menu-title">Hide this pin</span>
            <span className="menu-sub">Suppressed for 30 days</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onHide(item, 'creator');
            }}
          >
            <span className="menu-title">Hide {item.creator.name}</span>
            <span className="menu-sub">No more pins from this creator</span>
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
            <span className="menu-sub">Hides {item.pin.topic} for 30 days</span>
          </button>
        </div>
      )}
    </article>
  );
}
