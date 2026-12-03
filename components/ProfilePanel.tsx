'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import type { FeedItem, ProfileSummary } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import { CloseIcon, RefreshIcon, SlidersIcon, UserIcon } from './icons';

export interface ProfileCreator {
  id: string;
  name: string;
  handle: string;
  hue: number;
  followers: number;
}

interface ProfilePanelProps {
  open: boolean;
  onClose: () => void;
  profile: ProfileSummary | null;
  savedItems: FeedItem[];
  followingCreators: ProfileCreator[];
  onOpenPin: (item: FeedItem) => void;
  onTune: () => void;
  onRecalibrate: () => void;
}

export default function ProfilePanel({
  open,
  onClose,
  profile,
  savedItems,
  followingCreators,
  onOpenPin,
  onTune,
  onRecalibrate
}: ProfilePanelProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const readiness = profile ? Math.round(profile.readiness * 100) : 0;
  const topics = profile?.topTopics ?? [];
  const topWeight = topics[0]?.weight ?? 1;

  return (
    <div className="drawer-overlay" role="presentation" onMouseDown={onClose}>
      <aside
        className="tune-panel profile-panel"
        aria-label="Your profile"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="tune-head">
          <div>
            <p className="eyebrow">
              <UserIcon size={13} /> Your profile
            </p>
            <h2>
              Yours, <em>quietly.</em>
            </h2>
            <p className="tune-sub">Anonymous · kept on this device</p>
          </div>
          <button type="button" className="icon-btn bordered" onClick={onClose} aria-label="Close profile">
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="tune-scroll">
          <section className="tune-section">
            <div className="profile-identity">
              <span
                className="profile-avatar"
                style={{
                  background: `conic-gradient(var(--accent) ${Math.max(3, readiness * 3.6)}deg, var(--line) 0)`
                }}
              >
                <span className="avatar avatar-you">Y</span>
              </span>
              <div className="profile-identity-copy">
                <strong>{profile?.calibrated ? 'Taste calibrated' : 'Still learning your taste'}</strong>
                <span>{readiness}% signal strength · 0 of it shared with anyone</span>
              </div>
            </div>
            <div className="profile-stats">
              <div>
                <strong>{profile?.saves ?? 0}</strong>
                <span>Saved</span>
              </div>
              <div>
                <strong>{profile?.follows ?? 0}</strong>
                <span>Following</span>
              </div>
              <div>
                <strong>{readiness}%</strong>
                <span>Signal</span>
              </div>
            </div>
          </section>

          <section className="tune-section">
            <h3 className="tune-heading">What the feed has learned</h3>
            {topics.length > 0 ? (
              <div className="profile-topics">
                {topics.map((topic) => (
                  <div className="profile-topic" key={topic.topic}>
                    <span className="profile-topic-label">{TOPIC_LABEL[topic.topic] ?? topic.label}</span>
                    <span className="profile-topic-track" aria-hidden="true">
                      <span style={{ width: `${Math.max(4, (topic.weight / topWeight) * 100)}%` }} />
                    </span>
                    <span className="profile-topic-value">{Math.round(topic.weight * 100)}%</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="tune-empty">
                No signal yet. Calibrate, save a few pins or linger on what holds you and this section fills in.
              </p>
            )}
          </section>

          <section className="tune-section">
            <div className="profile-section-head">
              <h3 className="tune-heading">Saved pins</h3>
              <span className="profile-count">{savedItems.length}</span>
            </div>
            {savedItems.length > 0 ? (
              <div className="profile-grid">
                {savedItems.map((item) => {
                  const image = item.pin.image;
                  const srcSet = image.widths.map((width) => `${image.base}${width}.webp ${width}w`).join(', ');
                  return (
                    <button
                      type="button"
                      className="profile-tile"
                      key={item.pin.id}
                      onClick={() => onOpenPin(item)}
                      aria-label={`Open saved pin: ${item.pin.title}`}
                    >
                      <img
                        src={`${image.base}${image.widths[1] ?? image.widths[0]}.webp`}
                        srcSet={srcSet}
                        sizes="(max-width: 500px) 28vw, 128px"
                        alt={item.pin.title}
                        loading="lazy"
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="tune-empty">Tap Save on any pin and it lands here, ready to revisit.</p>
            )}
          </section>

          {followingCreators.length > 0 && (
            <section className="tune-section">
              <h3 className="tune-heading">Following</h3>
              <div className="profile-follows">
                {followingCreators.map((creator) => (
                  <Link
                    href={`/maker/${encodeURIComponent(creator.handle)}`}
                    className="profile-follow"
                    key={creator.id}
                    onClick={onClose}
                  >
                    <span
                      className="profile-follow-avatar"
                      style={{
                        background: `linear-gradient(135deg, hsl(${creator.hue} 38% 46%), hsl(${creator.hue + 24} 30% 30%))`
                      }}
                      aria-hidden="true"
                    >
                      {creator.name.slice(0, 1)}
                    </span>
                    <span className="profile-follow-copy">
                      <strong>{creator.name}</strong>
                      <em>@{creator.handle}</em>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="tune-section tune-actions">
            <button type="button" className="btn btn-secondary" onClick={onTune}>
              <SlidersIcon size={16} /> Tune your taste
            </button>
            <button type="button" className="btn btn-ghost" onClick={onRecalibrate}>
              <RefreshIcon size={16} /> Recalibrate
            </button>
          </section>
        </div>
      </aside>
    </div>
  );
}
