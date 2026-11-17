'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeedItem } from '@/lib/feed/types';
import { ArrowDownIcon, BookmarkIcon, CheckIcon, MoreIcon, SparkIcon } from './icons';

interface LandingProps {
  savedIds: Set<string>;
  onSave: (item: FeedItem) => void;
  onEnter: () => void;
}

type Status = 'loading' | 'ready' | 'error';

export default function Landing({ savedIds, onSave, onEnter }: LandingProps) {
  const [item, setItem] = useState<FeedItem | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [loaded, setLoaded] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const whyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/landing', { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<{ item?: FeedItem }>) : null))
      .then((data) => {
        if (!alive) return;
        if (data?.item) {
          setItem(data.item);
          setStatus('ready');
        } else {
          setStatus('error');
        }
      })
      .catch(() => {
        if (alive) setStatus('error');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!whyOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (whyRef.current && !whyRef.current.contains(event.target as Node)) setWhyOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWhyOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [whyOpen]);

  const image = item?.pin.image;
  const srcSet = image?.widths.map((w) => `${image.base}${w}.webp ${w}w`).join(', ');
  const saved = item ? savedIds.has(item.pin.id) : false;

  return (
    <section className="landing" aria-labelledby="landing-title">
      <p className="landing-eyebrow">
        <SparkIcon size={12} /> A five-minute visual feed
      </p>
      <h1 className="landing-title" id="landing-title">
        Beautiful things,{' '}
        <br />
        <em>on purpose.</em>
      </h1>

      <div className="landing-stage">
        {status === 'loading' && <div className="skeleton-card landing-skeleton" aria-hidden="true" />}

        {status === 'ready' && item && image && (
          <article className={`pin-card landing-card${loaded ? ' is-loaded' : ''}${whyOpen ? ' is-menu-open' : ''}`}>
            <div className="pin-frame" ref={whyRef} style={{ aspectRatio: `${image.aspect}` }}>
              <div
                className="pin-lqip"
                style={{ backgroundImage: `url(${image.lqip})`, backgroundColor: image.dominant }}
              />
              <button
                type="button"
                className="pin-media"
                onClick={onEnter}
                aria-label={`Start looking — open the feed, beginning with ${item.pin.title} by ${item.creator.name}`}
              >
                <img
                  src={`${image.base}${image.widths[1] ?? image.widths[0]}.webp`}
                  srcSet={srcSet}
                  sizes="(max-width: 760px) 68vw, 340px"
                  width={image.width}
                  height={image.height}
                  alt={item.pin.title}
                  loading="eager"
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
                    aria-label={`Why this pin. ${item.reason.label}`}
                    aria-expanded={whyOpen}
                    onClick={() => setWhyOpen((open) => !open)}
                  >
                    <MoreIcon size={18} />
                  </button>
                  <button
                    type="button"
                    className={`save-btn${saved ? ' is-saved' : ''}`}
                    aria-label={saved ? `Remove ${item.pin.title} from saves` : `Save ${item.pin.title}`}
                    aria-pressed={saved}
                    onClick={() => onSave(item)}
                  >
                    {saved ? <CheckIcon size={14} /> : <BookmarkIcon size={14} />}
                    <span>{saved ? 'Saved' : 'Save'}</span>
                  </button>
                </div>
              </div>

              {whyOpen && (
                <div className="landing-why">
                  <span className="pin-why-kicker">
                    <SparkIcon size={11} /> Why this pin
                  </span>
                  <p>{item.reason.label}</p>
                </div>
              )}
            </div>
          </article>
        )}
      </div>

      <p className="landing-sub">Hover the pin. Save what you like. Scroll when you’re ready.</p>
      <button type="button" className="landing-cta" onClick={onEnter}>
        Start looking <ArrowDownIcon size={16} />
      </button>
    </section>
  );
}
