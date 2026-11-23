'use client';

import { useEffect } from 'react';
import type { ContractStats } from '@/lib/feed/types';
import { CloseIcon, SlidersIcon, SparkIcon } from './icons';

interface AboutPanelProps {
  open: boolean;
  onClose: () => void;
  onTune: () => void;
  contract: ContractStats | null;
  readiness: number | null;
}

export default function AboutPanel({ open, onClose, onTune, contract, readiness }: AboutPanelProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const stats = [
    { label: 'Taste signal', value: readiness === null ? '—' : `${readiness}%`, fill: (readiness ?? 0) / 100 },
    { label: 'Following', value: contract ? `${Math.round(contract.followPct * 100)}%` : '—', fill: contract?.followPct ?? 0 },
    { label: 'Fresh', value: contract ? `${Math.round(contract.freshPct * 100)}%` : '—', fill: contract?.freshPct ?? 0 },
    { label: 'Surprise', value: contract ? `${Math.round(contract.explorationPct * 100)}%` : '—', fill: contract?.explorationPct ?? 0 }
  ];

  return (
    <div className="drawer-overlay" role="presentation" onMouseDown={onClose}>
      <aside
        className="tune-panel about-panel"
        aria-label="About this page"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="tune-head">
          <div>
            <p className="eyebrow">
              <SparkIcon size={13} /> About this page
            </p>
            <h2>
              Beautiful things, <em>on purpose.</em>
            </h2>
          </div>
          <button type="button" className="icon-btn bordered" onClick={onClose} aria-label="Close about panel">
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="tune-scroll">
          <section className="tune-section">
            <p className="about-copy">
              Visualize ranks by the colour, light and composition you gravitate toward — then applies the rules that keep
              a page varied, repeat-free and visibly yours.
            </p>
            <p className="about-copy">
              The grid stays quiet. Every pin explains itself when you ask. A page has an end, and so does the visit.
            </p>
          </section>

          <section className="tune-section">
            <div className="about-ledger" aria-label="This page's live contract">
              <div className="ledger-head">
                <span>This page</span>
                <span className={`status-dot ${contract?.pass || contract?.scoped ? 'is-ok' : 'is-warn'}`} />
              </div>
              <div className="ledger-stats">
                {stats.map((stat) => (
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
                  ? `${contract.duplicatesOnPage} repeated visual families · max ${contract.maxPerCreator} per creator · ${Math.round(
                      contract.semanticPct * 100
                    )}% semantic reasons`
                  : 'Ranking the first page…'}
              </p>
            </div>
          </section>

          <section className="tune-section tune-actions">
            <button type="button" className="btn btn-secondary" onClick={onTune}>
              <SlidersIcon size={16} /> Tune the mix
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Back to the visuals
            </button>
          </section>

          <p className="about-note">
            Feed contract v1 · duplicate families always suppressed · on Discover, at most two pins per creator and 30%
            per topic · a topic, a search or the Following tab drops those variety caps because you asked for that
            slice · seen this session rests, seen today ranks lower.
          </p>
        </div>
      </aside>
    </div>
  );
}
