'use client';

import { useEffect, useRef, useState } from 'react';
import type { Creator, Pin, ProfileSummary } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import { CheckIcon, CloseIcon, SparkIcon } from './icons';

interface CalibrationItem {
  pin: Pin;
  creator: Creator;
}

interface CalibrationProps {
  open: boolean;
  uid: string;
  onClose: (skipped: boolean) => void;
  onComplete: (profile: ProfileSummary) => void;
}

const MIN_PICKS = 3;

export default function Calibration({ open, uid, onClose, onComplete }: CalibrationProps) {
  const [items, setItems] = useState<CalibrationItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    fetch('/api/calibration', { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { items?: CalibrationItem[] }) => setItems(data.items ?? []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose(true);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const toggle = (pinId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(pinId)) next.delete(pinId);
      else if (next.size < 12) next.add(pinId);
      return next;
    });
  };

  const submit = async () => {
    if (selected.size < MIN_PICKS || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch('/api/calibrate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uid, pinIds: [...selected] })
      });
      // A failed write can come back with no body, so never let response.json()
      // decide what the visitor reads.
      const data = response.ok ? ((await response.json().catch(() => null)) as { profile?: ProfileSummary; error?: string } | null) : null;
      if (!response.ok || !data?.profile) {
        throw new Error(data?.error ?? 'Could not save your picks. Try again.');
      }
      onComplete(data.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setSubmitting(false);
    }
  };

  const skip = async () => {
    onClose(true);
    void fetch('/api/calibrate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid, skip: true })
    }).catch(() => undefined);
  };

  return (
    <div className="calibration">
      <div className="calibration-inner">
        <div className="calibration-top">
          <span className="brand calibration-brand">
            visualize<span className="brand-dot">.</span>
          </span>
          <button ref={closeRef} type="button" className="calibration-skip" onClick={skip}>
            Skip for now <CloseIcon size={14} />
          </button>
        </div>

        <div className="calibration-head">
          <p className="eyebrow">
            <SparkIcon size={13} /> First things first
          </p>
          <h1>
            What feels like <em>you?</em>
          </h1>
          <p className="calibration-sub">
            Pick at least three. Visualize reads colour, light and composition from your choices — never your contacts or
            browsing history. Your feed contract is built on top.
          </p>
        </div>

        <div className="calibration-grid" role="group" aria-label="Choose images that feel like your taste">
          {loading &&
            Array.from({ length: 12 }, (_, index) => <div className="calibration-skeleton" key={index} aria-hidden="true" />)}
          {!loading &&
            items.map(({ pin, creator }, index) => {
              const active = selected.has(pin.id);
              return (
                <button
                  type="button"
                  key={pin.id}
                  className={`calibration-tile${active ? ' is-selected' : ''}`}
                  aria-pressed={active}
                  aria-label={`${pin.title} — ${TOPIC_LABEL[pin.topic]} by ${creator.name}`}
                  onClick={() => toggle(pin.id)}
                >
                  <img
                    src={`${pin.image.base}${pin.image.widths[0]}.webp`}
                    alt=""
                    loading={index < 8 ? 'eager' : 'lazy'}
                    decoding="async"
                  />
                  <span className="calibration-tile-meta">
                    <span>{TOPIC_LABEL[pin.topic]}</span>
                    <span>{creator.name}</span>
                  </span>
                  <span className="calibration-check" aria-hidden="true">
                    {active && <CheckIcon size={15} />}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="calibration-foot">
          <div className="calibration-count">
            <strong>{selected.size}</strong> selected
            <span>{selected.size < MIN_PICKS ? ` · pick ${MIN_PICKS - selected.size} more` : ' · ready when you are'}</span>
          </div>
          {error && <div className="calibration-error">{error}</div>}
          <button
            type="button"
            className="btn btn-primary calibration-submit"
            disabled={selected.size < MIN_PICKS || submitting}
            onClick={submit}
          >
            {submitting ? 'Building your feed...' : 'Build my feed'}
          </button>
        </div>
      </div>
    </div>
  );
}
