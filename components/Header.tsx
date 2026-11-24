'use client';

import { useEffect, useRef } from 'react';
import type { ProfileSummary } from '@/lib/feed/types';
import { CloseIcon, CompassIcon, SearchIcon, SlidersIcon, UsersIcon } from './icons';
import KineticText from './KineticText';
import ThemeToggle from './ThemeToggle';

interface HeaderProps {
  tab: 'discover' | 'following';
  onTab: (tab: 'discover' | 'following') => void;
  query: string;
  onQuery: (query: string) => void;
  onTune: () => void;
  onProfile: () => void;
  profile: ProfileSummary | null;
  followingCount: number;
  onHome: () => void;
}

export default function Header({ tab, onTab, query, onQuery, onTune, onProfile, profile, followingCount, onHome }: HeaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const readiness = profile?.readiness ?? 0;

  return (
    <header className="site-header">
      <div className="header-inner">
        <button type="button" className="brand" onClick={onHome} aria-label="Visualize home">
          <KineticText text="visualize" className="brand-word" />
          <span className="brand-dot" aria-hidden="true">
            .
          </span>
        </button>

        <nav className="main-tabs" aria-label="Feed views">
          <button
            type="button"
            className={`main-tab${tab === 'discover' ? ' is-active' : ''}`}
            aria-label="Discover"
            onClick={() => onTab('discover')}
          >
            <CompassIcon size={16} />
            <span>Discover</span>
          </button>
          <button
            type="button"
            className={`main-tab${tab === 'following' ? ' is-active' : ''}`}
            aria-label="Following"
            onClick={() => onTab('following')}
          >
            <UsersIcon size={16} />
            <span>Following</span>
            {followingCount > 0 && <span className="tab-count">{followingCount}</span>}
          </button>
        </nav>

        <div className="search-wrap">
          <SearchIcon size={17} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Search mood, material, maker..."
            aria-label="Search the feed"
            spellCheck={false}
          />
          {query ? (
            <button type="button" className="search-clear" onClick={() => onQuery('')} aria-label="Clear search">
              <CloseIcon size={14} />
            </button>
          ) : (
            <kbd className="search-hint" aria-hidden="true">/</kbd>
          )}
        </div>

        <div className="header-actions">
          <button type="button" className="tune-btn" onClick={onTune} aria-label="Tune feed">
            <SlidersIcon size={16} />
            <span>Tune feed</span>
          </button>
          <ThemeToggle />
          <button
            type="button"
            className="avatar-ring"
            onClick={onProfile}
            aria-label={`Open your profile. ${Math.round(readiness * 100)} percent calibrated.`}
            title="Your profile"
            style={{
              background: `conic-gradient(var(--accent) ${Math.max(3, readiness * 360)}deg, var(--line) 0)`
            }}
          >
            <span className="avatar avatar-lg avatar-you">Y</span>
          </button>
        </div>
      </div>
    </header>
  );
}
