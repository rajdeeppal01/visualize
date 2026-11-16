'use client';

import type { ContractStats } from '@/lib/feed/types';
import { TOPICS } from '@/lib/feed/topics';

interface TopicBarProps {
  topic: string | null;
  onTopic: (topic: string | null) => void;
  contract: ContractStats | null;
  onOpenContract: () => void;
}

export default function TopicBar({ topic, onTopic, contract, onOpenContract }: TopicBarProps) {
  const scoped = contract?.scoped ?? false;
  const healthy = Boolean(contract && (contract.pass || scoped));
  const label = contract ? (scoped ? 'Scoped view' : contract.pass ? 'Contract passing' : 'Contract adjusted') : '';
  const metrics = contract
    ? scoped
      ? `${Math.round(contract.semanticPct * 100)}% semantic · ${contract.duplicatesOnPage} repeats`
      : `${Math.round(contract.followPct * 100)}% following · ${Math.round(contract.freshPct * 100)}% fresh · ${
          contract.duplicatesOnPage
        } repeats`
    : '';

  return (
    <div className="topic-wrap">
      <div className="topic-bar" role="tablist" aria-label="Topics">
        <button
          type="button"
          role="tab"
          aria-selected={topic === null}
          className={`chip${topic === null ? ' is-active' : ''}`}
          onClick={() => onTopic(null)}
        >
          For you
        </button>
        {TOPICS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={topic === item.id}
            className={`chip${topic === item.id ? ' is-active' : ''}`}
            onClick={() => onTopic(topic === item.id ? null : item.id)}
            title={item.blurb}
          >
            {item.label}
          </button>
        ))}
      </div>

      {contract && (
        <button
          type="button"
          className="contract-strip"
          onClick={onOpenContract}
          title={scoped ? 'Floors relax in a scoped view; creator caps, topic caps and dedupe still hold' : 'Open the feed contract'}
        >
          <span className={`status-dot ${healthy ? 'is-ok' : 'is-warn'}`} />
          <span className="contract-strip-label">{label}</span>
          <span className="contract-strip-metrics">{metrics}</span>
        </button>
      )}
    </div>
  );
}
