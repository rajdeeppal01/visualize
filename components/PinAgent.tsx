'use client';

import type { FeedItem, ProfileSummary } from '@/lib/feed/types';
import DotChat from './DotChat';

interface PinAgentProps {
  item: FeedItem;
  profile: ProfileSummary | null;
}

export default function PinAgent({ item, profile }: PinAgentProps) {
  return (
    <section className="pin-agent" aria-label={`Ask Dot about ${item.pin.title}`}>
      <DotChat item={item} profile={profile} variant="inline" />
    </section>
  );
}
