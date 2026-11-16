'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from '@/components/Header';
import TopicBar from '@/components/TopicBar';
import MasonryFeed from '@/components/MasonryFeed';
import PinModal from '@/components/PinModal';
import TunePanel from '@/components/TunePanel';
import Calibration from '@/components/Calibration';
import Toasts, { type ToastItem } from '@/components/Toasts';
import { ArrowRightIcon, RefreshIcon, SparkIcon } from '@/components/icons';
import { DEFAULT_TUNE, type FeedItem, type FeedResponse, type ProfileSummary, type TuneState } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';

type Tab = 'discover' | 'following';

const PAGE_SIZE = 20;
const MORE_SIZE = 18;

interface MeResponse {
  profile?: ProfileSummary;
  calibrationSkipped?: boolean;
  follows?: string[];
  savedPinIds?: string[];
}

const SOURCE_LABELS: Record<string, string> = {
  interest: 'Taste match',
  visual: 'Visual match',
  following: 'Following',
  fresh: 'Fresh',
  trending: 'Saving fast',
  editorial: 'Editors',
  exploration: 'Exploration',
  calibration: 'Calibration',
  search: 'Search'
};

function randomId(prefix: string): string {
  const suffix =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${suffix}`;
}

function storageId(storage: Storage, key: string, prefix: string, legacyKey?: string): string {
  try {
    const existing = storage.getItem(key);
    if (existing) return existing;
    // Carry a profile across the Muse → Visualize rename instead of resetting it.
    const legacy = legacyKey ? storage.getItem(legacyKey) : null;
    if (legacy) {
      storage.setItem(key, legacy);
      return legacy;
    }
    const next = randomId(prefix);
    storage.setItem(key, next);
    return next;
  } catch {
    return randomId(prefix);
  }
}

function feedParams(args: {
  uid: string;
  sessionId: string;
  tab: Tab;
  topic: string | null;
  q: string;
  tune: TuneState;
  limit: number;
}): URLSearchParams {
  const params = new URLSearchParams({
    uid: args.uid,
    sid: args.sessionId,
    mode: args.tab,
    limit: String(args.limit),
    interest: String(args.tune.interest),
    following: String(args.tune.following),
    fresh: String(args.tune.fresh),
    surprise: String(args.tune.surprise),
    diversity: String(args.tune.diversity),
    includeSeen: String(args.tune.includeSeen)
  });
  if (args.topic) params.set('topic', args.topic);
  if (args.q) params.set('q', args.q);
  return params;
}

export default function Home() {
  const uidRef = useRef('');
  const sidRef = useRef('');
  const loadedIdsRef = useRef<string[]>([]);
  const requestRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const impressRef = useRef<Set<string>>(new Set());
  const toastIdRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [booted, setBooted] = useState(false);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [follows, setFollows] = useState<Set<string>>(new Set());

  const [tab, setTab] = useState<Tab>('discover');
  const [topic, setTopic] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [tune, setTune] = useState<TuneState>(DEFAULT_TUNE);
  const [appliedTune, setAppliedTune] = useState<TuneState>(DEFAULT_TUNE);
  const [tuneOpen, setTuneOpen] = useState(false);
  const tuneLoggedRef = useRef(JSON.stringify(DEFAULT_TUNE));

  const [items, setItems] = useState<FeedItem[]>([]);
  const [meta, setMeta] = useState<FeedResponse['meta'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [modal, setModal] = useState<FeedItem | null>(null);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string) => {
    const id = ++toastIdRef.current;
    setToasts((current) => [...current.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 3400);
  }, []);

  const refreshMe = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid) return;
    try {
      const response = await fetch(`/api/me?uid=${encodeURIComponent(uid)}`, { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as MeResponse;
      if (data.profile) setProfile(data.profile);
      if (data.follows) setFollows(new Set(data.follows));
      if (data.savedPinIds) setSavedIds(new Set(data.savedPinIds));
    } catch {
      // A failed hydration leaves the optimistic state in place.
    }
  }, []);

  // Boot: stable anonymous identity, then hydrate taste state.
  useEffect(() => {
    uidRef.current = storageId(window.localStorage, 'visualize.uid', 'u', 'muse.uid');
    sidRef.current = storageId(window.sessionStorage, 'visualize.sid', 's', 'muse.sid');
    let cancelled = false;
    refreshMe()
      .then(() => undefined)
      .finally(() => {
        if (!cancelled) setBooted(true);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshMe]);

  // First-run calibration decision needs the raw flags, not just the profile.
  useEffect(() => {
    const uid = uidRef.current;
    if (!uid) return;
    let cancelled = false;
    fetch(`/api/me?uid=${encodeURIComponent(uid)}`, { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<MeResponse>) : null))
      .then((data) => {
        if (cancelled || !data?.profile) return;
        if (!data.profile.calibrated && !data.calibrationSkipped) setCalibrationOpen(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Search intent debounce.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 340);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Slider debounce. The contract is re-applied on every fetch.
  useEffect(() => {
    const nextKey = JSON.stringify(tune);
    const timer = window.setTimeout(() => {
      setAppliedTune((previous) => (JSON.stringify(previous) === nextKey ? previous : tune));
    }, 380);
    return () => window.clearTimeout(timer);
  }, [tune]);

  // Log tuning intent and search intent.
  useEffect(() => {
    const key = JSON.stringify(appliedTune);
    if (key === tuneLoggedRef.current) return;
    tuneLoggedRef.current = key;
    const uid = uidRef.current;
    if (!uid) return;
    void fetch('/api/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid, sessionId: sidRef.current, type: 'tune', meta: { tune: appliedTune } })
    }).catch(() => undefined);
  }, [appliedTune]);

  useEffect(() => {
    if (!debouncedQuery) return;
    const uid = uidRef.current;
    if (!uid) return;
    void fetch('/api/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid, sessionId: sidRef.current, type: 'search', meta: { q: debouncedQuery } })
    }).catch(() => undefined);
  }, [debouncedQuery]);

  const followingCount = tab === 'following' ? follows.size : 0;

  // First page: every control change re-runs ranking, never the contract.
  useEffect(() => {
    if (!booted || calibrationOpen) return;
    const uid = uidRef.current;
    if (!uid) return;
    if (tab === 'following' && follows.size === 0) {
      requestRef.current++;
      setItems([]);
      setMeta(null);
      setLoading(false);
      setLoadingMore(false);
      setExhausted(true);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const requestId = ++requestRef.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setExhausted(false);
    setItems([]);

    const params = feedParams({
      uid,
      sessionId: sidRef.current,
      tab,
      topic,
      q: debouncedQuery,
      tune: appliedTune,
      limit: PAGE_SIZE
    });

    fetch(`/api/feed?${params.toString()}`, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`The feed could not be ranked (${response.status}).`);
        return (await response.json()) as FeedResponse;
      })
      .then((data) => {
        if (requestId !== requestRef.current) return;
        setItems(data.items);
        setMeta(data.meta);
        setProfile(data.profile);
        loadedIdsRef.current = data.items.map((item) => item.pin.id);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestId !== requestRef.current) return;
        setError(err instanceof Error ? err.message : 'The feed could not be loaded.');
        setLoading(false);
      });

    return () => controller.abort();
  }, [booted, calibrationOpen, tab, topic, debouncedQuery, appliedTune, reloadKey, follows.size, followingCount]);

  const hasMore = Boolean(meta?.nextCursor) && !exhausted;

  const loadMore = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid || loadingMoreRef.current || !meta?.nextCursor) {
      if (!meta?.nextCursor) setExhausted(true);
      return;
    }
    const requestId = requestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const params = feedParams({
        uid,
        sessionId: sidRef.current,
        tab,
        topic,
        q: debouncedQuery,
        tune: appliedTune,
        limit: MORE_SIZE
      });
      params.set('cursor', '0');
      params.set('exclude', loadedIdsRef.current.slice(-220).join(','));
      const response = await fetch(`/api/feed?${params.toString()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('more');
      const data = (await response.json()) as FeedResponse;
      // A tab, topic, query or tune change starts a new first page. Drop any
      // page that was already in flight so the old scope cannot leak in.
      if (requestId !== requestRef.current) return;
      const known = new Set(loadedIdsRef.current);
      const next = data.items.filter((item) => !known.has(item.pin.id));
      if (next.length === 0) {
        setExhausted(true);
      } else {
        loadedIdsRef.current = [...loadedIdsRef.current, ...next.map((item) => item.pin.id)];
        setItems((current) => [...current, ...next]);
        setMeta(data.meta);
        setProfile(data.profile);
        if (!data.meta.nextCursor) setExhausted(true);
      }
    } catch {
      if (requestId === requestRef.current) setExhausted(true);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [meta?.nextCursor, tab, topic, debouncedQuery, appliedTune]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || loading || loadingMore || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: '700px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, loadingMore, hasMore, loadMore]);

  useEffect(() => {
    if (!tuneOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [tuneOpen]);

  const onImpression = useCallback((pinId: string) => {
    if (impressRef.current.has(pinId)) return;
    impressRef.current.add(pinId);
    const uid = uidRef.current;
    if (!uid) return;
    void fetch('/api/event', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid, sessionId: sidRef.current, type: 'impression', pinId, surface: 'feed' })
    }).catch(() => undefined);
  }, []);

  const feedback = useCallback(
    async (body: Record<string, unknown>): Promise<ProfileSummary | null> => {
      const uid = uidRef.current;
      if (!uid) return null;
      try {
        const response = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ uid, ...body })
        });
        if (!response.ok) return null;
        const data = (await response.json()) as { profile?: ProfileSummary };
        if (data.profile) setProfile(data.profile);
        return data.profile ?? null;
      } catch {
        return null;
      }
    },
    []
  );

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
      void feedback({ action: wasSaved ? 'unsave' : 'save', pinId: item.pin.id }).then((next) => {
        if (!next) {
          setSavedIds((current) => {
            const revert = new Set(current);
            if (wasSaved) revert.add(item.pin.id);
            else revert.delete(item.pin.id);
            return revert;
          });
          pushToast('That change did not stick — try again');
        }
      });
    },
    [feedback, pushToast, savedIds]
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
          ? `Hiding ${item.creator.name} from this feed`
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

  const toggleFollow = useCallback(
    (item: FeedItem, next: boolean) => {
      setFollows((current) => {
        const set = new Set(current);
        if (next) set.add(item.creator.id);
        else set.delete(item.creator.id);
        return set;
      });
      pushToast(next ? `Following ${item.creator.name}` : `Unfollowed ${item.creator.name}`);
      void feedback({ action: next ? 'follow' : 'unfollow', creatorId: item.creator.id, pinId: item.pin.id });
    },
    [feedback, pushToast]
  );

  const handleCalibrationComplete = useCallback(
    (nextProfile: ProfileSummary) => {
      setProfile(nextProfile);
      setCalibrationOpen(false);
      setReloadKey((key) => key + 1);
      pushToast('Taste calibrated. Your first page is being rebuilt from it');
      window.setTimeout(() => void refreshMe(), 400);
    },
    [pushToast, refreshMe]
  );

  const handleCalibrationClose = useCallback(() => {
    setCalibrationOpen(false);
    setReloadKey((key) => key + 1);
  }, []);

  const resetDemo = useCallback(async () => {
    const uid = uidRef.current;
    if (!uid) return;
    await fetch('/api/reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uid })
    }).catch(() => undefined);
    setProfile(null);
    setSavedIds(new Set());
    setFollows(new Set());
    setTune(DEFAULT_TUNE);
    setAppliedTune(DEFAULT_TUNE);
    tuneLoggedRef.current = JSON.stringify(DEFAULT_TUNE);
    setTab('discover');
    setTopic(null);
    setQuery('');
    setDebouncedQuery('');
    setItems([]);
    setMeta(null);
    impressRef.current = new Set();
    setTuneOpen(false);
    setCalibrationOpen(true);
    pushToast('Demo user cleared. Let’s rebuild your taste');
  }, [pushToast]);

  const openItem = useCallback((item: FeedItem) => setModal(item), []);

  const sourceMix = useMemo(() => {
    if (!meta) return [];
    return Object.entries(meta.sourceMix)
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [meta]);

  const contract = meta?.contract ?? null;
  const readinessPct = profile ? Math.round(profile.readiness * 100) : null;
  const scoped = contract?.scoped ?? false;

  const heroStats = [
    { label: 'Taste signal', value: readinessPct === null ? '—' : `${readinessPct}%`, fill: profile?.readiness ?? 0 },
    { label: 'Following', value: contract ? `${Math.round(contract.followPct * 100)}%` : '—', fill: contract?.followPct ?? 0 },
    { label: 'Fresh', value: contract ? `${Math.round(contract.freshPct * 100)}%` : '—', fill: contract?.freshPct ?? 0 },
    { label: 'Surprise', value: contract ? `${Math.round(contract.explorationPct * 100)}%` : '—', fill: contract?.explorationPct ?? 0 }
  ];

  const followingEmpty = tab === 'following' && follows.size === 0;
  const isEmpty = !loading && !error && items.length === 0 && !followingEmpty;
  const emptyTitle = debouncedQuery
    ? `Nothing matches “${debouncedQuery}” yet.`
    : topic
      ? `${TOPIC_LABEL[topic as keyof typeof TOPIC_LABEL] ?? topic} is quiet on this page.`
      : tab === 'following'
        ? 'Nothing new from your people.'
        : 'This page of the feed is spent.';
  const emptyBody = debouncedQuery
    ? 'Search reads titles, materials, moods and makers. Try a broader mood or clear the search to return to your taste-ranked feed.'
    : topic
      ? 'The topic cap and dedupe rules can leave a narrow view thin. Clear the topic to let the full contract rebalance the page.'
      : tab === 'following'
        ? 'You follow makers, but the pins that remain are already seen, hidden, or filtered by the contract. Discover still has room.'
        : 'Seen pins rest for the session, so a full refresh is how Visualize learns to show you something new. Reload for a new page.';

  const endTitle = scoped
    ? debouncedQuery
      ? `That’s everything for “${debouncedQuery}”.`
      : topic
        ? `That’s ${TOPIC_LABEL[topic as keyof typeof TOPIC_LABEL] ?? topic}, for now.`
        : tab === 'following'
          ? 'That’s your circle, for now.'
          : 'That’s this page.'
    : 'You’ve seen the shape of your taste.';
  const endBody = scoped
    ? 'Floors are best-effort in a scoped view. Creator caps, the 30% topic cap, duplicate suppression and reason codes still hold.'
    : contract
      ? `This page ran ${Math.round(contract.followPct * 100)}% following, ${Math.round(
          contract.freshPct * 100
        )}% fresh and ${Math.round(contract.explorationPct * 100)}% outside your usual — with ${
          contract.duplicatesOnPage
        } repeats.`
      : 'Reload for a new page ranked against what you have saved and lingered on.';

  return (
    <div className="app-shell">
      <Header
        tab={tab}
        onTab={(next) => {
          setTab(next);
          setModal(null);
        }}
        query={query}
        onQuery={setQuery}
        onTune={() => setTuneOpen(true)}
        profile={profile}
        onHome={() => {
          setTab('discover');
          setTopic(null);
          setQuery('');
          setModal(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      <main className="app-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              A feed contract, not a slot machine
            </p>
            <h1 id="hero-title">
              Beautiful things, <em>on purpose.</em>
            </h1>
            <p className="hero-sub">
              Visualize ranks by the colour, light and composition you gravitate toward — then applies the rules that keep a
              page varied, repeat-free and visibly yours. The grid stays quiet; every pin explains itself when you ask.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setTuneOpen(true)}>
                Inspect this page’s contract
                <ArrowRightIcon size={16} />
              </button>
              <span className="hero-proof">
                <SparkIcon size={13} />
                Every pin’s reason is one tap away
              </span>
            </div>
          </div>

          <div className="hero-ledger" aria-label="This page's live contract">
            <div className="ledger-head">
              <span>This page</span>
              <span className={`status-dot ${contract?.pass ? 'is-ok' : 'is-warn'}`} />
            </div>
            <div className="ledger-stats">
              {heroStats.map((stat) => (
                <div className="ledger-stat" key={stat.label}>
                  <span className="ledger-label">{stat.label}</span>
                  <strong>{stat.value}</strong>
                  <span className="ledger-bar" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.min(100, stat.fill * 100))}%` }} />
                  </span>
                </div>
              ))}
            </div>
            <p className="ledger-foot">
              {contract
                ? `${contract.duplicatesOnPage} repeated visual families · max ${contract.maxPerCreator} per creator · ${Math.round(contract.semanticPct * 100)}% semantic reasons`
                : 'Ranking the first page…'}
            </p>
          </div>
        </section>

        <TopicBar
          topic={topic}
          onTopic={(next) => {
            setTopic(next);
            setModal(null);
          }}
          contract={contract}
          onOpenContract={() => setTuneOpen(true)}
        />

        {error && (
          <div className="feed-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-secondary" onClick={() => setReloadKey((key) => key + 1)}>
              <RefreshIcon size={15} /> Retry
            </button>
          </div>
        )}

        {followingEmpty ? (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">
              <SparkIcon size={22} />
            </span>
            <h2>Your following feed is waiting.</h2>
            <p>
              Follow at least one maker and this tab becomes a quieter stream with its own contract: no duplicate
              families, two pins per creator, and seen pins resting for 24 hours.
            </p>
            <div className="empty-actions">
              <button type="button" className="btn btn-primary" onClick={() => setTab('discover')}>
                Find makers in Discover
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setTuneOpen(true)}>
                See the contract
              </button>
            </div>
          </div>
        ) : isEmpty ? (
          <div className="empty-state">
            <span className="empty-icon" aria-hidden="true">
              <SparkIcon size={22} />
            </span>
            <h2>{emptyTitle}</h2>
            <p>{emptyBody}</p>
            <div className="empty-actions">
              {debouncedQuery ? (
                <button type="button" className="btn btn-primary" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : topic ? (
                <button type="button" className="btn btn-primary" onClick={() => setTopic(null)}>
                  Back to your mix
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => setReloadKey((key) => key + 1)}>
                  <RefreshIcon size={15} /> Reload the feed
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => setTuneOpen(true)}>
                Tune the mix
              </button>
            </div>
          </div>
        ) : (
          <MasonryFeed
            items={items}
            loading={loading}
            savedIds={savedIds}
            onOpen={openItem}
            onSave={toggleSave}
            onMoreLike={moreLike}
            onHide={hideItem}
            onImpression={onImpression}
          />
        )}

        {loadingMore && (
          <div className="feed-loading-row" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            Finding the next shape of your taste…
          </div>
        )}

        {!loading && items.length > 0 && !hasMore && !followingEmpty && (
          <div className="end-card">
            <p className="eyebrow">
              <SparkIcon size={13} /> {scoped ? 'End of scoped view' : 'End of this page'}
            </p>
            <h2>{endTitle}</h2>
            <p>{endBody}</p>
            <div className="empty-actions">
              {scoped ? (
                debouncedQuery ? (
                  <button type="button" className="btn btn-secondary" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                ) : topic ? (
                  <button type="button" className="btn btn-secondary" onClick={() => setTopic(null)}>
                    Back to your mix
                  </button>
                ) : (
                  <button type="button" className="btn btn-secondary" onClick={() => setTab('discover')}>
                    Find more makers
                  </button>
                )
              ) : (
                <button type="button" className="btn btn-secondary" onClick={() => setTuneOpen(true)}>
                  Adjust the mix
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => (scoped ? setTuneOpen(true) : setCalibrationOpen(true))}
              >
                {scoped ? 'Tune the mix' : 'Recalibrate taste'}
              </button>
            </div>
          </div>
        )}

        <div ref={sentinelRef} className="feed-sentinel" aria-hidden="true" />

        <footer className="site-footer">
          <div className="footer-brand">
            <span className="brand">
              visualize<span className="brand-dot">.</span>
            </span>
            <p>The order is personal. The rules are not.</p>
          </div>
          {sourceMix.length > 0 && (
            <div className="source-mix" aria-label="Where this page's pins came from">
              <span className="source-mix-title">This page came from</span>
              <div className="source-mix-items">
                {sourceMix.map(([source, value]) => (
                  <span className="source-mix-item" key={source}>
                    <span className="source-mix-label">{SOURCE_LABELS[source] ?? source}</span>
                    <span className="source-mix-value">{Math.round(value * 100)}%</span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <p className="footer-note">
            Feed contract v1 · duplicate families suppressed · creator cap 2 · topic cap 30% · seen this session rests,
            seen today ranks lower. Sliders change scores; the contract survives them.
          </p>
        </footer>
      </main>

      {modal && (
        <PinModal
          key={modal.pin.id}
          item={modal}
          saved={savedIds.has(modal.pin.id)}
          following={follows.has(modal.creator.id)}
          uid={uidRef.current}
          sessionId={sidRef.current}
          onClose={() => setModal(null)}
          onSave={toggleSave}
          onFollow={toggleFollow}
          onHide={hideItem}
          onLessLike={lessLike}
          onOpenSimilar={openItem}
        />
      )}

      <TunePanel
        open={tuneOpen}
        onClose={() => setTuneOpen(false)}
        tune={tune}
        onTune={setTune}
        profile={profile}
        contract={contract}
        onRecalibrate={() => {
          setTuneOpen(false);
          setCalibrationOpen(true);
        }}
        onReset={resetDemo}
      />

      <Calibration
        open={calibrationOpen}
        uid={uidRef.current}
        onClose={handleCalibrationClose}
        onComplete={handleCalibrationComplete}
      />

      <Toasts toasts={toasts} />
    </div>
  );
}
