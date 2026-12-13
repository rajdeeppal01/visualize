'use client';

import { useEffect, useRef } from 'react';
import type { PublicAccount } from '@/lib/feed/auth';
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
  account: PublicAccount | null;
  profile: ProfileSummary | null;
  followingCount: number;
  onHome: () => void;
}

export default function Header({ tab, onTab, query, onQuery, onTune, onProfile, account, profile, followingCount, onHome }: HeaderProps) {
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
          {!account && (
            <button type="button" className="header-signin-btn" onClick={onProfile}>
              Sign in
            </button>
          )}
          <button
            type="button"
            className="avatar-ring"
            onClick={onProfile}
            aria-label={
              account
                ? `Open profile for ${account.displayName} (@${account.handle})`
                : `Open your profile. ${Math.round(readiness * 100)} percent calibrated.`
            }
            title={account ? `${account.displayName} (@${account.handle})` : 'Your profile'}
            style={{
              background: `conic-gradient(var(--accent) ${Math.max(3, readiness * 360)}deg, var(--line) 0)`
            }}
          >
            <span
              className="avatar avatar-lg avatar-you"
              style={
                account
                  ? {
                      background: `linear-gradient(135deg, hsl(${account.hue} 44% 48%), hsl(${(account.hue + 26) % 360} 34% 30%))`,
                      color: '#ffffff'
                    }
                  : undefined
              }
            >
              {account ? account.displayName.charAt(0).toUpperCase() : 'Y'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
