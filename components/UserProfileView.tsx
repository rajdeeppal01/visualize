'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PublicAccount } from '@/lib/feed/auth';
import type { Creator, FeedItem, ProfileSummary, TopicId } from '@/lib/feed/types';
import { TOPIC_LABEL, TOPICS } from '@/lib/feed/topics';
import MasonryFeed from './MasonryFeed';
import PinModal from './PinModal';
import ThemeToggle from './ThemeToggle';
import Toasts, { type ToastItem } from './Toasts';
import { LinkIcon, SparkIcon } from './icons';

interface ProfileUser {
  handle: string;
  displayName: string;
  bio: string;
  hue: number;
  createdAt: number;
}

interface UserProfileViewProps {
  initialUser: ProfileUser;
  isOwner: boolean;
  profile: ProfileSummary;
  initialSavedItems: FeedItem[];
  initialUploadedItems: FeedItem[];
  initialFollowingCreators: Creator[];
}

const HUE_SWATCHES = [
  { label: 'Terracotta', hue: 18 },
  { label: 'Ochre', hue: 38 },
  { label: 'Sage', hue: 112 },
  { label: 'Slate', hue: 205 },
  { label: 'Indigo', hue: 242 },
  { label: 'Plum', hue: 292 },
  { label: 'Rose', hue: 342 },
  { label: 'Teal', hue: 174 }
];

function getOrCreateUid(): string {
  try {
    const existing = window.localStorage.getItem('visualize.uid');
    if (existing) return existing;
    const fresh = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    window.localStorage.setItem('visualize.uid', fresh);
    return fresh;
  } catch {
    return 'u_session';
  }
}

function formatJoined(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric' }).format(new Date(ts));
  } catch {
    return '';
  }
}

export default function UserProfileView({
  initialUser,
  isOwner,
  profile,
  initialSavedItems,
  initialUploadedItems,
  initialFollowingCreators
}: UserProfileViewProps) {
  const router = useRouter();
  const uidRef = useRef('');
  const sidRef = useRef('user-' + Math.random().toString(36).slice(2, 8));
  const toastIdRef = useRef(0);

  const [user, setUser] = useState<ProfileUser>(initialUser);
  const [activeTab, setActiveTab] = useState<'uploads' | 'saved' | 'following'>(
    initialUploadedItems.length > 0 ? 'uploads' : 'saved'
  );
  const [uploadedItems, setUploadedItems] = useState<FeedItem[]>(initialUploadedItems);
  const [savedItems, setSavedItems] = useState<FeedItem[]>(initialSavedItems);
  const [followingCreators, setFollowingCreators] = useState<Creator[]>(initialFollowingCreators);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadTopic, setUploadTopic] = useState<TopicId>('sports');
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [viewerProfile, setViewerProfile] = useState<ProfileSummary | null>(isOwner ? profile : null);
  const [viewerSavedIds, setViewerSavedIds] = useState<Set<string>>(
    () => new Set(isOwner ? initialSavedItems.map((i) => i.pin.id) : [])
  );
  const [viewerFollows, setViewerFollows] = useState<Set<string>>(
    () => new Set(isOwner ? initialFollowingCreators.map((c) => c.id) : [])
  );

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(initialUser.displayName);
  const [draftBio, setDraftBio] = useState(initialUser.bio);
  const [draftHue, setDraftHue] = useState(initialUser.hue);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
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
    fetch(`/api/me?uid=${encodeURIComponent(uid)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { profile?: ProfileSummary; savedPinIds?: string[]; follows?: string[] } | null) => {
        if (!data) return;
        if (data.profile) setViewerProfile(data.profile);
        if (data.savedPinIds) setViewerSavedIds(new Set(data.savedPinIds));
        if (data.follows) setViewerFollows(new Set(data.follows));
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
      if (data.profile) setViewerProfile(data.profile);
      return data.profile ?? null;
    } catch {
      return null;
    }
  }, []);

  const toggleSave = useCallback(
    (item: FeedItem) => {
      const wasSaved = viewerSavedIds.has(item.pin.id);
      setViewerSavedIds((current) => {
        const next = new Set(current);
        if (wasSaved) next.delete(item.pin.id);
        else next.add(item.pin.id);
        return next;
      });
      if (isOwner && wasSaved) {
        setSavedItems((current) => current.filter((candidate) => candidate.pin.id !== item.pin.id));
      } else if (isOwner && !wasSaved) {
        setSavedItems((current) =>
          current.some((c) => c.pin.id === item.pin.id) ? current : [item, ...current]
        );
      }
      pushToast(wasSaved ? 'Removed from your saves' : 'Saved — this sharpens your taste signal');
      void feedback({ action: wasSaved ? 'unsave' : 'save', pinId: item.pin.id });
    },
    [feedback, isOwner, pushToast, viewerSavedIds]
  );

  const toggleFollow = useCallback(
    (item: FeedItem, next: boolean) => {
      setViewerFollows((current) => {
        const set = new Set(current);
        if (next) set.add(item.creator.id);
        else set.delete(item.creator.id);
        return set;
      });
      if (isOwner && !next) {
        setFollowingCreators((current) => current.filter((c) => c.id !== item.creator.id));
      }
      pushToast(next ? `Following ${item.creator.name}` : `Unfollowed ${item.creator.name}`);
      void feedback({ action: next ? 'follow' : 'unfollow', creatorId: item.creator.id, pinId: item.pin.id });
    },
    [feedback, isOwner, pushToast]
  );

  const moreLike = useCallback(
    (item: FeedItem) => {
      setViewerSavedIds((current) => new Set([...current, item.pin.id]));
      pushToast('Noted — more like this, with the contract still intact');
      void feedback({ action: 'more', pinId: item.pin.id, reason: item.reason.code });
    },
    [feedback, pushToast]
  );

  const lessLike = useCallback(
    (item: FeedItem) => {
      setModal((current) => (current?.pin.id === item.pin.id ? null : current));
      pushToast('Weakened — this visual cluster moves down');
      void feedback({ action: 'less', pinId: item.pin.id, reason: item.reason.code });
    },
    [feedback, pushToast]
  );

  const hideItem = useCallback(
    (item: FeedItem, scope: 'pin' | 'creator' | 'topic') => {
      setModal((current) => (current?.pin.id === item.pin.id ? null : current));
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
      body: JSON.stringify({ uid, sessionId: sidRef.current, type: 'impression', pinId, surface: 'feed' })
    }).catch(() => undefined);
  }, []);

  const saveEdits = async (event: FormEvent) => {
    event.preventDefault();
    setSavingProfile(true);
    setEditError(null);
    try {
      const response = await fetch('/api/account', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: draftName,
          bio: draftBio,
          hue: draftHue
        })
      });
      const data = (await response.json()) as { account?: PublicAccount; error?: string };
      if (!response.ok || !data.account) {
        setEditError(data.error ?? 'Could not save profile.');
        return;
      }
      setUser((current) => ({
        ...current,
        displayName: data.account!.displayName,
        bio: data.account!.bio,
        hue: data.account!.hue
      }));
      setEditing(false);
      pushToast('Profile updated');
    } catch {
      setEditError('Could not reach the server.');
    } finally {
      setSavingProfile(false);
    }
  };

  useEffect(() => {
    if (isOwner && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('upload') === '1') {
        setUploadOpen(true);
        setActiveTab('uploads');
      }
    }
  }, [isOwner]);

  useEffect(() => {
    if (!uploadFile) {
      setUploadPreview(null);
      return;
    }
    const url = URL.createObjectURL(uploadFile);
    setUploadPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [uploadFile]);

  const submitUpload = async (event: FormEvent) => {
    event.preventDefault();
    if (!uploadFile) {
      setUploadError('Choose an image file first.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('file', uploadFile);
      form.append('title', uploadTitle.trim());
      form.append('topic', uploadTopic);
      if (uploadDesc.trim()) form.append('description', uploadDesc.trim());

      const response = await fetch('/api/uploads', { method: 'POST', body: form });
      const data = (await response.json()) as { item?: FeedItem; error?: string };
      if (!response.ok || !data.item) {
        setUploadError(data.error ?? 'Upload failed — try again.');
        return;
      }
      setUploadedItems((current) => [data.item!, ...current]);
      setUploadFile(null);
      setUploadTitle('');
      setUploadDesc('');
      setUploadOpen(false);
      setActiveTab('uploads');
      pushToast(`Published to ${TOPIC_LABEL[uploadTopic]} & your profile`);
    } catch {
      setUploadError('Could not reach the server.');
    } finally {
      setUploading(false);
    }
  };

  const deleteUpload = async (pinId: string) => {
    const response = await fetch(`/api/uploads/${encodeURIComponent(pinId)}`, { method: 'DELETE' });
    if (!response.ok) {
      pushToast('Could not remove upload');
      return;
    }
    setUploadedItems((current) => current.filter((item) => item.pin.id !== pinId));
    setSavedItems((current) => current.filter((item) => item.pin.id !== pinId));
    setModal((current) => (current?.pin.id === pinId ? null : current));
    pushToast('Upload removed');
  };

  const copyShareUrl = () => {
    const url = `${window.location.origin}/u/${encodeURIComponent(user.handle)}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => pushToast('Profile link copied'))
      .catch(() => pushToast(url));
  };

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    try {
      const fresh = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      window.localStorage.setItem('visualize.uid', fresh);
    } catch {
      // ignore
    }
    router.push('/');
    router.refresh();
  };

  const activeHue = editing ? draftHue : user.hue;
  const activeName = editing && draftName.trim() ? draftName.trim() : user.displayName;
  const readiness = Math.round(profile.readiness * 100);
  const joined = useMemo(() => formatJoined(user.createdAt), [user.createdAt]);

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
        <section className="maker-hero" aria-label={`Profile for ${user.displayName}`}>
          <div className="maker-identity">
            <span
              className="maker-avatar"
              style={{
                background: `linear-gradient(135deg, hsl(${activeHue} 44% 48%), hsl(${(activeHue + 26) % 360} 34% 30%))`
              }}
              aria-hidden="true"
            >
              {activeName.charAt(0).toUpperCase()}
            </span>
            <div className="maker-copy">
              <p className="eyebrow">{isOwner ? 'Your profile' : 'Member profile'}</p>
              <h1 className="maker-name">{user.displayName}</h1>
              <p className="maker-handle">
                @{user.handle} · {uploadedItems.length} uploads · {savedItems.length} saved · {followingCreators.length}{' '}
                following · {readiness}% taste signal{joined ? ` · joined ${joined}` : ''}
              </p>
              {user.bio ? (
                <p className="maker-bio">{user.bio}</p>
              ) : isOwner && !editing ? (
                <p className="maker-bio user-bio-empty">Add a short bio to describe what catches your eye.</p>
              ) : null}
              {profile.topTopics.length > 0 && (
                <div className="user-taste-pills" aria-label="Top visual affinities">
                  {profile.topTopics.map((t) => (
                    <span className="user-taste-pill" key={t.topic}>
                      {TOPIC_LABEL[t.topic] ?? t.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="maker-actions user-hero-actions">
            {isOwner && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditing(false);
                  setUploadError(null);
                  setUploadOpen((open) => !open);
                }}
              >
                {uploadOpen ? 'Close upload' : '+ Upload pin'}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={copyShareUrl}>
              <LinkIcon size={14} /> Share
            </button>
            {isOwner && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setUploadOpen(false);
                    setDraftName(user.displayName);
                    setDraftBio(user.bio);
                    setDraftHue(user.hue);
                    setEditError(null);
                    setEditing((open) => !open);
                  }}
                >
                  {editing ? 'Cancel' : 'Edit profile'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
                  Sign out
                </button>
              </>
            )}
          </div>
        </section>

        {isOwner && uploadOpen && (
          <form className="user-edit-card user-upload-card" onSubmit={(e) => void submitUpload(e)}>
            <div className="user-upload-layout">
              <label className="user-upload-drop">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setUploadFile(f);
                    setUploadError(null);
                    if (f && !uploadTitle) {
                      setUploadTitle(f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 60));
                    }
                  }}
                />
                {uploadPreview ? (
                  <img src={uploadPreview} alt="Upload preview" className="user-upload-preview" />
                ) : (
                  <div className="user-upload-placeholder">
                    <strong>Choose a photo</strong>
                    <span>JPEG, PNG, or WebP · up to 10 MB</span>
                  </div>
                )}
              </label>

              <div className="user-upload-fields">
                <label className="auth-field">
                  <span>Title</span>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="e.g. Sunset court in Brooklyn"
                    required
                    minLength={2}
                    maxLength={80}
                  />
                </label>

                <label className="auth-field">
                  <span>Topic</span>
                  <select
                    value={uploadTopic}
                    onChange={(e) => setUploadTopic(e.target.value as TopicId)}
                  >
                    {TOPICS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="auth-field">
                  <span>Note (optional)</span>
                  <textarea
                    rows={2}
                    value={uploadDesc}
                    onChange={(e) => setUploadDesc(e.target.value)}
                    placeholder="Camera, place, or what caught your eye…"
                    maxLength={200}
                  />
                </label>

                {uploadError && (
                  <p className="auth-error" role="alert">
                    {uploadError}
                  </p>
                )}

                <div className="user-edit-actions">
                  <button type="submit" className="btn btn-primary" disabled={uploading || !uploadFile}>
                    {uploading ? 'Publishing…' : 'Publish to feed'}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => setUploadOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {isOwner && editing && (
          <form className="user-edit-card" onSubmit={(e) => void saveEdits(e)}>
            <div className="user-edit-grid">
              <label className="auth-field">
                <span>Display name</span>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={40}
                  required
                />
              </label>

              <label className="auth-field">
                <span>Bio ({draftBio.length}/180)</span>
                <textarea
                  rows={2}
                  value={draftBio}
                  onChange={(e) => setDraftBio(e.target.value)}
                  placeholder="Light, ceramics, quiet rooms, classic steel…"
                  maxLength={180}
                />
              </label>
            </div>

            <div className="user-hue-picker">
              <span className="user-hue-label">Avatar color</span>
              <div className="user-swatches">
                {HUE_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.hue}
                    type="button"
                    className={`user-swatch${Math.abs(draftHue - swatch.hue) <= 4 ? ' is-active' : ''}`}
                    style={{
                      background: `linear-gradient(135deg, hsl(${swatch.hue} 44% 48%), hsl(${(swatch.hue + 26) % 360} 34% 30%))`
                    }}
                    title={swatch.label}
                    aria-label={swatch.label}
                    onClick={() => setDraftHue(swatch.hue)}
                  />
                ))}
                <input
                  type="range"
                  min={0}
                  max={359}
                  value={draftHue}
                  onChange={(e) => setDraftHue(Number(e.target.value))}
                  aria-label="Custom avatar hue"
                  className="user-hue-slider"
                />
              </div>
            </div>

            {editError && (
              <p className="auth-error" role="alert">
                {editError}
              </p>
            )}

            <div className="user-edit-actions">
              <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save changes'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="maker-topics" role="tablist" aria-label="Profile sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'uploads'}
            className={`topic-chip${activeTab === 'uploads' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('uploads')}
          >
            Uploads ({uploadedItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            className={`topic-chip${activeTab === 'saved' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('saved')}
          >
            Saved ({savedItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'following'}
            className={`topic-chip${activeTab === 'following' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('following')}
          >
            Following ({followingCreators.length})
          </button>
        </div>

        {activeTab === 'uploads' ? (
          uploadedItems.length > 0 ? (
            <>
              <MasonryFeed
                items={uploadedItems}
                loading={false}
                savedIds={viewerSavedIds}
                onOpen={setModal}
                onSave={toggleSave}
                onMoreLike={moreLike}
                onHide={hideItem}
                onImpression={onImpression}
              />
              {isOwner && (
                <div className="user-manage-uploads">
                  <span className="user-hue-label">Manage uploads</span>
                  <div className="user-manage-list">
                    {uploadedItems.map((item) => (
                      <div key={item.pin.id} className="user-manage-pill">
                        <span>{item.pin.title}</span>
                        <button
                          type="button"
                          onClick={() => void deleteUpload(item.pin.id)}
                          aria-label={`Delete ${item.pin.title}`}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="end-card">
              <p className="eyebrow">
                <SparkIcon size={13} /> Your gallery
              </p>
              <h2>{isOwner ? 'No uploads yet.' : `${user.displayName} hasn't uploaded pins yet.`}</h2>
              <p>
                {isOwner
                  ? 'Upload photos you love — they get indexed into the live feed and your profile automatically.'
                  : 'Check back once they share their own frames.'}
              </p>
              {isOwner && (
                <div className="empty-actions">
                  <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
                    + Upload your first pin
                  </button>
                </div>
              )}
            </div>
          )
        ) : activeTab === 'saved' ? (
          savedItems.length > 0 ? (
            <MasonryFeed
              items={savedItems}
              loading={false}
              savedIds={viewerSavedIds}
              onOpen={setModal}
              onSave={toggleSave}
              onMoreLike={moreLike}
              onHide={hideItem}
              onImpression={onImpression}
            />
          ) : (
            <div className="end-card">
              <p className="eyebrow">
                <SparkIcon size={13} /> Empty shelf
              </p>
              <h2>{isOwner ? 'No saved pins yet.' : `${user.displayName} hasn't saved pins yet.`}</h2>
              <p>
                {isOwner
                  ? 'Tap Save on any image in the feed and it lands here, synced to your account.'
                  : 'Check back once they start collecting.'}
              </p>
              <div className="empty-actions">
                <Link href="/" className="btn btn-primary">
                  Explore the feed
                </Link>
              </div>
            </div>
          )
        ) : followingCreators.length > 0 ? (
          <div className="user-following-grid">
            {followingCreators.map((creator) => (
              <div key={creator.id} className="user-maker-card">
                <Link
                  href={`/maker/${encodeURIComponent(creator.handle)}`}
                  className="user-maker-link"
                >
                  <span
                    className="avatar avatar-md"
                    style={{
                      background: `linear-gradient(135deg, hsl(${creator.hue} 38% 46%), hsl(${creator.hue + 24} 30% 30%))`
                    }}
                    aria-hidden="true"
                  >
                    {creator.name.charAt(0)}
                  </span>
                  <div className="user-maker-copy">
                    <strong>{creator.name}</strong>
                    <span>@{creator.handle}</span>
                    {creator.bio && <p>{creator.bio}</p>}
                  </div>
                </Link>
                {isOwner && (
                  <button
                    type="button"
                    className="profile-unfollow-btn"
                    onClick={() => {
                      setViewerFollows((current) => {
                        const set = new Set(current);
                        set.delete(creator.id);
                        return set;
                      });
                      setFollowingCreators((current) => current.filter((c) => c.id !== creator.id));
                      pushToast(`Unfollowed ${creator.name}`);
                      void feedback({ action: 'unfollow', creatorId: creator.id });
                    }}
                  >
                    Unfollow
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="end-card">
            <p className="eyebrow">
              <SparkIcon size={13} /> Following
            </p>
            <h2>{isOwner ? 'You are not following any makers yet.' : 'Not following anyone yet.'}</h2>
            <p>Follow makers you like from any pin or maker page to keep them in your mix.</p>
            <div className="empty-actions">
              <Link href="/" className="btn btn-primary">
                Find makers in the feed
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
          profile={viewerProfile}
          saved={viewerSavedIds.has(modal.pin.id)}
          following={viewerFollows.has(modal.creator.id)}
          uid={uidRef.current}
          sessionId={sidRef.current}
          onClose={() => setModal(null)}
          onSave={toggleSave}
          onFollow={toggleFollow}
          onHide={hideItem}
          onLessLike={lessLike}
          onOpenSimilar={setModal}
          onCreator={(item) => {
            setModal(null);
            const target = item.creator.id.startsWith('user:')
              ? `/u/${encodeURIComponent(item.creator.handle)}`
              : `/maker/${encodeURIComponent(item.creator.handle)}`;
            router.push(target);
          }}
        />
      )}

      <Toasts toasts={toasts} />
    </div>
  );
}
