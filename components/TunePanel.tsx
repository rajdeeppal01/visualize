'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { ContractStats, ProfileSummary, TuneState } from '@/lib/feed/types';
import { TOPIC_LABEL } from '@/lib/feed/topics';
import { CloseIcon, RefreshIcon, SlidersIcon } from './icons';

interface TunePanelProps {
  open: boolean;
  onClose: () => void;
  tune: TuneState;
  onTune: (next: TuneState) => void;
  profile: ProfileSummary | null;
  contract: ContractStats | null;
  onRecalibrate: () => void;
  onReset: () => void;
}

function describe(value: number, low: string, mid: string, high: string): string {
  if (value < 0.55) return low;
  if (value < 1.15) return mid;
  if (value < 1.65) return high;
  return 'Maximum';
}

function TuneSlider({
  label,
  note,
  low,
  high,
  value,
  onChange
}: {
  label: string;
  note: string;
  low: string;
  high: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="tune-control">
      <span className="tune-control-head">
        <span className="tune-control-label">{label}</span>
        <span className="tune-control-value">{describe(value, low, 'Balanced', high)}</span>
      </span>
      <input
        type="range"
        min={0}
        max={2}
        step={0.1}
        value={value}
        aria-label={label}
        style={{ '--p': `${(value / 2) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="tune-control-scale">
        <span>{low}</span>
        <span>{high}</span>
      </span>
      <span className="tune-control-note">{note}</span>
    </label>
  );
}

export default function TunePanel({
  open,
  onClose,
  tune,
  onTune,
  profile,
  contract,
  onRecalibrate,
  onReset
}: TunePanelProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = setTimeout(() => setConfirmReset(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmReset]);

  if (!open) return null;

  const update = (patch: Partial<TuneState>) => onTune({ ...tune, ...patch });

  return (
    <div className="drawer-overlay" role="presentation" onMouseDown={onClose}>
      <aside
        className="tune-panel"
        aria-label="Tune your feed"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="tune-head">
          <div>
            <p className="eyebrow">
              <SlidersIcon size={13} /> Controls
            </p>
            <h2>Tune your feed</h2>
            <p className="tune-sub">You set the mix. The contract still holds.</p>
          </div>
          <button type="button" className="icon-btn bordered" onClick={onClose} aria-label="Close tuning panel">
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="tune-scroll">
          <section className="tune-section">
            <div className="tune-grid">
              <TuneSlider
                label="Taste match"
                note="Weight of visual similarity to what you save and linger on."
                low="Discovery"
                high="Your taste"
                value={tune.interest}
                onChange={(value) => update({ interest: value })}
              />
              <TuneSlider
                label="People you follow"
                note="How much the follow graph shapes the page."
                low="Less"
                high="More"
                value={tune.following}
                onChange={(value) => update({ following: value })}
              />
              <TuneSlider
                label="Freshness"
                note="Pins published in the last 72 hours carry a bonus."
                low="Evergreen"
                high="Just posted"
                value={tune.fresh}
                onChange={(value) => update({ fresh: value })}
              />
              <TuneSlider
                label="Surprise"
                note="Exploration budget outside your top interest clusters."
                low="Familiar"
                high="Adventurous"
                value={tune.surprise}
                onChange={(value) => update({ surprise: value })}
              />
              <TuneSlider
                label="Visual variety"
                note="Spreads palettes and compositions across the page."
                low="Cohesive"
                high="Spread out"
                value={tune.diversity}
                onChange={(value) => update({ diversity: value })}
              />
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={tune.includeSeen}
              className={`switch-row${tune.includeSeen ? ' is-on' : ''}`}
              onClick={() => update({ includeSeen: !tune.includeSeen })}
            >
              <span>
                <strong>Include pins you have seen</strong>
                <em>Off by default: seen this session is set aside; seen today ranks lower.</em>
              </span>
              <span className="switch" aria-hidden="true" />
            </button>
          </section>

          <section className="tune-section">
            <h3 className="tune-heading">What Visualize believes about your taste</h3>
            {profile ? (
              <>
                <div className="readiness">
                  <div className="readiness-row">
                    <span>Signal strength</span>
                    <span>{Math.round(profile.readiness * 100)}%</span>
                  </div>
                  <div className="readiness-track">
                    <span style={{ width: `${Math.max(3, profile.readiness * 100)}%` }} />
                  </div>
                </div>
                <div className="taste-tags">
                  {profile.topTopics.length > 0 ? (
                    profile.topTopics.map((topic) => (
                      <span className="tag" key={topic.topic}>
                        {TOPIC_LABEL[topic.topic]} · {Math.round(topic.weight * 100)}%
                      </span>
                    ))
                  ) : (
                    <span className="tune-empty">No taste signal yet. Calibrate or save a few pins.</span>
                  )}
                </div>
                <div className="tune-stats">
                  <span>
                    <strong>{profile.follows}</strong> following
                  </span>
                  <span>
                    <strong>{profile.saves}</strong> saved
                  </span>
                  <span>
                    <strong>{profile.calibrated ? 'Yes' : 'No'}</strong> calibrated
                  </span>
                </div>
              </>
            ) : (
              <p className="tune-empty">Profile loading.</p>
            )}
          </section>

          <section className="tune-section">
            <div className="contract-card">
              <div className="contract-card-head">
                <h3 className="tune-heading">Feed contract · v1</h3>
                <span className={`contract-pill ${contract?.pass || contract?.scoped ? 'is-ok' : 'is-warn'}`}>
                  {contract?.scoped ? 'Scoped' : contract?.pass ? 'Passing' : 'Adjusted'}
                </span>
              </div>
              {contract ? (
                <>
                  <div className="contract-metrics">
                    <div>
                      <span>Following floor</span>
                      <strong>{Math.round(contract.followPct * 100)}%</strong>
                    </div>
                    <div>
                      <span>Fresh floor</span>
                      <strong>{Math.round(contract.freshPct * 100)}%</strong>
                    </div>
                    <div>
                      <span>Exploration</span>
                      <strong>{Math.round(contract.explorationPct * 100)}%</strong>
                    </div>
                    <div>
                      <span>Max / creator</span>
                      <strong>{contract.maxPerCreator}</strong>
                    </div>
                    <div>
                      <span>Max / topic</span>
                      <strong>{Math.round(contract.maxTopicPct * 100)}%</strong>
                    </div>
                    <div>
                      <span>Duplicates</span>
                      <strong>{contract.duplicatesOnPage}</strong>
                    </div>
                    <div>
                      <span>Semantic reasons</span>
                      <strong>{Math.round(contract.semanticPct * 100)}%</strong>
                    </div>
                    <div>
                      <span>Floors</span>
                      <strong>{contract.scoped ? 'Scoped' : 'Strict'}</strong>
                    </div>
                  </div>
                  {contract.notes.length > 0 && (
                    <ul className="contract-notes">
                      {contract.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  )}
                  <p className="contract-explainer">
                    Sliders change scores. Floors, creator caps, topic caps and duplicate suppression are applied after
                    ranking and cannot be tuned away.
                  </p>
                </>
              ) : (
                <p className="tune-empty">Load the feed to inspect this page’s contract.</p>
              )}
            </div>
          </section>

          <section className="tune-section tune-actions">
            <button type="button" className="btn btn-secondary" onClick={onRecalibrate}>
              <RefreshIcon size={16} /> Recalibrate taste
            </button>
            <button
              type="button"
              className={`btn btn-ghost${confirmReset ? ' is-confirm' : ''}`}
              onClick={() => {
                if (confirmReset) {
                  onReset();
                  setConfirmReset(false);
                } else {
                  setConfirmReset(true);
                }
              }}
            >
              {confirmReset ? 'Tap again to reset everything' : 'Reset demo user'}
            </button>
          </section>
        </div>
      </aside>
    </div>
  );
}
