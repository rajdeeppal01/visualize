'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Creator, FeedItem, ProfileSummary, TopicId } from '@/lib/feed/types';
import type { MakerTopicSummary } from '@/lib/feed/data';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import MasonryFeed from './MasonryFeed';
import PinModal from './PinModal';
import ThemeToggle from './ThemeToggle';
import Toasts, { type ToastItem } from './Toasts';
import { SparkIcon } from './icons';

interface MakerViewProps {
  creator: Creator;
  topics: MakerTopicSummary[];
  initialItems: FeedItem[];
}

function getOrCreateUid(): string {
  try {
    const existing = window.localStorage.getItem('visualize.uid');
    if (existing) return existing;
    const fresh = 'v-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    window.localStorage.setItem('visualize.uid', fresh);
    return fresh;
  } catch {
    return 'v-session';
  }
}

export default function MakerView({ creator, topics, initialItems }: MakerViewProps) {
  const router = useRouter();
  const uidRef = useRef('');
  const sidRef = useRef('maker-' + Math.random().toString(36).slice(2, 8));
  const toastIdRef = useRef(0);

  const [items, setItems] = useState<FeedItem[]>(initialItems);
  const [selectedTopic, setSelectedTopic] = useState<TopicId | null>(null);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<FeedItem | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string) => {
    const id = ++toastIdRef.current;
    setToasts((current) => [...current.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  useEffect(() => {
    const uid = getOrCreateUid();
    uidRef.current = uid;
    fetch(`/api/me?uid=${encodeURIComponent(uid)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { profile?: ProfileSummary; savedPinIds?: string[] } | null) => {
        if (!data) return;
        if (data.profile) setProfile(data.profile);
        if (data.savedPinIds) setSavedIds(new Set(data.savedPinIds));
      })
      .catch(() => undefined);
  }, []);

  const feedback = useCallback(async (payload: Record<string, unknown>): Promise<ProfileSummary | null> => {
    const uid = uidRef.current;
    if (!uid) return null;
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uid, sessionId: sidRef.current, ...payload })
      });
      if (!response.ok) return null;
      const data = (await response.json()) as { profile?: ProfileSummary };
      if (data.profile) setProfile(data.profile);
      return data.profile ?? null;
    } catch {
      return null;
    }
  }, []);

  const toggleSave = useCallback(
    (item: FeedItem) => {
      const wasSaved = savedIds.has(item.pin.id);
      setSavedIds((current) => {
        const next = new Set(current);
        if (wasSaved) next.delete(item.pin.id);
        else next.add(item.pin.id);
        return next;
      });
      pushToast(wasSaved ? 'Removed from your saves' : 'Saved — this sharpens your taste signal');
      void feedback({ action: wasSaved ? 'unsave' : 'save', pinId: item.pin.id }).then((nextProfile) => {
        if (nextProfile) return;
        setSavedIds((current) => {
          const revert = new Set(current);
          if (wasSaved) revert.add(item.pin.id);
          else revert.delete(item.pin.id);
          return revert;
        });
        setToasts([]);
        pushToast('That change did not stick — try again');
      });
    },
    [feedback, pushToast, savedIds]
  );

  const moreLike = useCallback(
    (item: FeedItem) => {
      setSavedIds((current) => new Set([...current, item.pin.id]));
      pushToast('Noted — more like this, with the contract still intact');
      void feedback({ action: 'more', pinId: item.pin.id, reason: item.reason.code });
    },
    [feedback, pushToast]
  );

  const lessLike = useCallback(
    (item: FeedItem) => {
      setItems((current) => current.filter((candidate) => candidate.pin.id !== item.pin.id));
      setModal((current) => (current?.pin.id === item.pin.id ? null : current));
      setSavedIds((current) => {
        const next = new Set(current);
        next.delete(item.pin.id);
        return next;
      });
      pushToast('Weakened — this visual cluster moves down');
      void feedback({ action: 'less', pinId: item.pin.id, reason: item.reason.code });
    },
    [feedback, pushToast]
  );

  const hideItem = useCallback(
    (item: FeedItem, scope: 'pin' | 'creator' | 'topic') => {
      setItems((current) =>
        current.filter((candidate) => {
          if (scope === 'pin') return candidate.pin.id !== item.pin.id;
          if (scope === 'creator') return candidate.creator.id !== item.creator.id;
          return candidate.pin.topic !== item.pin.topic;
        })
      );
      setModal((current) => {
        if (!current) return current;
        if (scope === 'pin') return current.pin.id === item.pin.id ? null : current;
        if (scope === 'creator') return current.creator.id === item.creator.id ? null : current;
        return current.pin.topic === item.pin.topic ? null : current;
      });
      pushToast(
        scope === 'creator'
          ? `Hiding ${item.creator.name} from your feed`
          : scope === 'topic'
            ? `Hiding ${TOPIC_LABEL[item.pin.topic]} for 30 days`
            : 'Noted — this pin and its visual family are out'
      );
      void feedback({
        action: 'hide',
        scope,
        pinId: item.pin.id,
        creatorId: item.creator.id,
        reason: item.reason.code
      });
    },
    [feedback, pushToast]
  );

  const onImpression = useCallback((pinId: string) => {
    const uid = uidRef.current;
    if (!uid) return;
    fetch('/api/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid, sessionId: sidRef.current, type: 'impression', pinId, surface: 'maker' })
    }).catch(() => undefined);
  }, []);

  const visibleItems = useMemo(() => {
    return selectedTopic ? items.filter((item) => item.pin.topic === selectedTopic) : items;
  }, [items, selectedTopic]);

  return (
    <div className="app-shell">
      <header className="maker-topbar">
        <div className="maker-topbar-inner">
          <Link href="/" className="maker-back">
            <span aria-hidden="true">←</span>
            <span className="brand">
              visualize<span className="brand-dot">.</span>
            </span>
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="app-main">
        <section className="maker-hero" aria-label={`Maker profile for ${creator.name}`}>
          <div className="maker-identity">
            <span
              className="maker-avatar"
              style={{
                background: `linear-gradient(135deg, hsl(${creator.hue} 38% 46%), hsl(${creator.hue + 24} 30% 30%))`
              }}
              aria-hidden="true"
            >
              {creator.name.charAt(0)}
            </span>
            <div className="maker-copy">
              <p className="eyebrow">Maker</p>
              <h1 className="maker-name">{creator.name}</h1>
              <p className="maker-handle">
                @{creator.handle} · {items.length} {items.length === 1 ? 'pin' : 'pins'}
              </p>
              {creator.bio && <p className="maker-bio">{creator.bio}</p>}
            </div>
          </div>
        </section>

        {topics.length > 1 && (
          <div className="maker-topics" role="tablist" aria-label="Filter by topic">
            <button
              type="button"
              role="tab"
              aria-selected={selectedTopic === null}
              className={`topic-chip${selectedTopic === null ? ' is-active' : ''}`}
              onClick={() => setSelectedTopic(null)}
            >
              All ({items.length})
            </button>
            {topics.map((t) => (
              <button
                key={t.topic}
                type="button"
                role="tab"
                aria-selected={selectedTopic === t.topic}
                className={`topic-chip${selectedTopic === t.topic ? ' is-active' : ''}`}
                onClick={() => setSelectedTopic((cur) => (cur === t.topic ? null : t.topic))}
              >
                {t.label} ({t.count})
              </button>
            ))}
          </div>
        )}

        {visibleItems.length > 0 ? (
          <MasonryFeed
            items={visibleItems}
            loading={false}
            savedIds={savedIds}
            onOpen={setModal}
            onSave={toggleSave}
            onMoreLike={moreLike}
            onHide={hideItem}
            onImpression={onImpression}
          />
        ) : (
          <div className="end-card">
            <p className="eyebrow">
              <SparkIcon size={13} /> Quiet shelf
            </p>
            <h2>Nothing left in this view.</h2>
            <p>You hid the pins here, or this filter is empty.</p>
            <div className="empty-actions">
              {selectedTopic && (
                <button type="button" className="btn btn-secondary" onClick={() => setSelectedTopic(null)}>
                  Show all by {creator.name}
                </button>
              )}
              <Link href="/" className="btn btn-primary">
                Back to feed
              </Link>
            </div>
          </div>
        )}

        {visibleItems.length > 0 && (
          <div className="end-card">
            <p className="eyebrow">
              <SparkIcon size={13} /> End of maker archive
            </p>
            <h2>That&apos;s everything from {creator.name}.</h2>
            <p>Save what resonates to sharpen your feed with more like this.</p>
            <div className="empty-actions">
              <Link href="/" className="btn btn-primary">
                Back to feed
              </Link>
            </div>
          </div>
        )}

        <footer className="site-footer">
          <Link href="/" className="brand">
            visualize<span className="brand-dot">.</span>
          </Link>
        </footer>
      </main>

      {modal && (
        <PinModal
          key={modal.pin.id}
          item={modal}
          profile={profile}
          saved={savedIds.has(modal.pin.id)}
          uid={uidRef.current}
          sessionId={sidRef.current}
          onClose={() => setModal(null)}
          onSave={toggleSave}
          onHide={hideItem}
          onLessLike={lessLike}
          onOpenSimilar={setModal}
          onCreator={(item) => {
            setModal(null);
            if (item.creator.id.startsWith('user:')) {
              router.push(`/u/${encodeURIComponent(item.creator.handle)}`);
            } else if (item.creator.handle !== creator.handle) {
              router.push(`/maker/${encodeURIComponent(item.creator.handle)}`);
            }
          }}
        />
      )}

      <Toasts toasts={toasts} />
    </div>
  );
}
