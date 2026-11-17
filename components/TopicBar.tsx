'use client';

import type { ContractStats } from '@/lib/feed/types';
import { TOPICS } from '@/lib/feed/topics';
import { InfoIcon } from './icons';

interface TopicBarProps {
  topic: string | null;
  onTopic: (topic: string | null) => void;
  contract: ContractStats | null;
  onOpenAbout: () => void;
}

export default function TopicBar({ topic, onTopic, contract, onOpenAbout }: TopicBarProps) {
  const scoped = contract?.scoped ?? false;
  const healthy = Boolean(contract && (contract.pass || scoped));
  const status = contract ? (scoped ? 'Scoped view' : contract.pass ? 'Contract passing' : 'Contract adjusted') : 'Loading';

  return (
    <div className="topic-wrap">
      <div className="topic-row">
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

        <button
          type="button"
          className="about-btn"
          onClick={onOpenAbout}
          aria-label={`About this page. ${status}.`}
          title="About this page"
          data-contract={contract ? (scoped ? 'scoped' : contract.pass ? 'passing' : 'adjusted') : 'loading'}
        >
          <InfoIcon size={17} />
          <span className={`status-dot ${healthy ? 'is-ok' : 'is-warn'}`} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
