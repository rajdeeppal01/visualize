'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { PublicAccount } from '@/lib/feed/auth';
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
  account: PublicAccount | null;
  anonymousUid: string;
  onAuthChange: (account: PublicAccount | null) => void;
  profile: ProfileSummary | null;
  savedItems: FeedItem[];
  followingCreators: ProfileCreator[];
  onUnfollowCreator?: (creator: ProfileCreator) => void;
  onOpenPin: (item: FeedItem) => void;
  onTune: () => void;
  onRecalibrate: () => void;
}

export default function ProfilePanel({
  open,
  onClose,
  account,
  anonymousUid,
  onAuthChange,
  profile,
  savedItems,
  followingCreators,
  onUnfollowCreator,
  onOpenPin,
  onTune,
  onRecalibrate
}: ProfilePanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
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
  const avatarLetter = account ? account.displayName.charAt(0).toUpperCase() : 'Y';

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const endpoint = authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        authMode === 'register'
          ? { handle, password, displayName: displayName.trim() || undefined, anonymousUid }
          : { handle, password };
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = (await response.json()) as { account?: PublicAccount; error?: string };
      if (!response.ok || !data.account) {
        setAuthError(data.error ?? 'Something went wrong — try again.');
        return;
      }
      setHandle('');
      setDisplayName('');
      setPassword('');
      onAuthChange(data.account);
    } catch {
      setAuthError('Could not reach the server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      onAuthChange(null);
    } finally {
      setAuthBusy(false);
    }
  };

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
              {account ? account.displayName : <>Yours, <em>quietly.</em></>}
            </h2>
            <p className="tune-sub">
              {account ? `Signed in as @${account.handle} · synced across devices` : 'Anonymous · kept on this device'}
            </p>
          </div>
          <button type="button" className="icon-btn bordered" onClick={onClose} aria-label="Close profile">
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="tune-scroll">
          <section className="tune-section">
            {account ? (
              <div className="auth-signed-in">
                <div className="profile-identity">
                  <span
                    className="profile-avatar"
                    style={{
                      background: `conic-gradient(var(--accent) ${Math.max(3, readiness * 3.6)}deg, var(--line) 0)`
                    }}
                  >
                    <span
                      className="avatar avatar-you"
                      style={{
                        background: `linear-gradient(135deg, hsl(${account.hue} 44% 48%), hsl(${(account.hue + 26) % 360} 34% 30%))`,
                        color: '#ffffff'
                      }}
                    >
                      {avatarLetter}
                    </span>
                  </span>
                  <div className="profile-identity-copy">
                    <strong>{account.displayName}</strong>
                    <span>
                      @{account.handle} · {readiness}% signal strength
                    </span>
                  </div>
                </div>
                {account.bio && <p className="tune-empty">{account.bio}</p>}
                <div className="profile-account-links">
                  <Link
                    href={`/u/${encodeURIComponent(account.handle)}`}
                    className="btn btn-primary profile-open-link"
                    onClick={onClose}
                  >
                    Full profile →
                  </Link>
                  <Link
                    href={`/u/${encodeURIComponent(account.handle)}?upload=1`}
                    className="btn btn-secondary"
                    onClick={onClose}
                  >
                    + Upload
                  </Link>
                  <button type="button" className="btn btn-ghost" disabled={authBusy} onClick={() => void signOut()}>
                    {authBusy ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              </div>
            ) : (
              <form className="auth-form" onSubmit={(e) => void submitAuth(e)}>
                <div className="auth-tabs" role="tablist" aria-label="Account mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === 'register'}
                    className={`auth-tab${authMode === 'register' ? ' is-active' : ''}`}
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                    }}
                  >
                    Create account
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === 'login'}
                    className={`auth-tab${authMode === 'login' ? ' is-active' : ''}`}
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                    }}
                  >
                    Sign in
                  </button>
                </div>
                <p className="tune-empty">
                  {authMode === 'register'
                    ? 'Claim a @handle for a full profile page and keep your saves, follows, and taste across devices.'
                    : 'Load your saved profile on this browser.'}
                </p>
                <label className="auth-field">
                  <span>Handle</span>
                  <input
                    type="text"
                    name="handle"
                    autoComplete="username"
                    placeholder="e.g. maya"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    required
                    minLength={3}
                    maxLength={24}
                  />
                </label>
                {authMode === 'register' && (
                  <label className="auth-field">
                    <span>Display name (optional)</span>
                    <input
                      type="text"
                      name="displayName"
                      autoComplete="name"
                      placeholder="Maya"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={40}
                    />
                  </label>
                )}
                <label className="auth-field">
                  <span>Password</span>
                  <input
                    type="password"
                    name="password"
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
                    maxLength={128}
                  />
                </label>
                {authError && (
                  <p className="auth-error" role="alert">
                    {authError}
                  </p>
                )}
                <button type="submit" className="btn btn-primary" disabled={authBusy}>
                  {authBusy ? 'Working…' : authMode === 'register' ? 'Create profile & save taste' : 'Sign in'}
                </button>
              </form>
            )}
          </section>

          <section className="tune-section">
            {!account && (
              <div className="profile-identity">
                <span
                  className="profile-avatar"
                  style={{
                    background: `conic-gradient(var(--accent) ${Math.max(3, readiness * 3.6)}deg, var(--line) 0)`
                  }}
                >
                  <span className="avatar avatar-you">{avatarLetter}</span>
                </span>
                <div className="profile-identity-copy">
                  <strong>{profile?.calibrated ? 'Taste calibrated' : 'Still learning your taste'}</strong>
                  <span>{readiness}% signal strength · kept on this device</span>
                </div>
              </div>
            )}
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
                  <div className="profile-follow-row" key={creator.id}>
                    <Link
                      href={`/maker/${encodeURIComponent(creator.handle)}`}
                      className="profile-follow"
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
                    {onUnfollowCreator && (
                      <button
                        type="button"
                        className="profile-unfollow-btn"
                        onClick={() => onUnfollowCreator(creator)}
                        aria-label={`Unfollow ${creator.name}`}
                      >
                        Unfollow
                      </button>
                    )}
                  </div>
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
