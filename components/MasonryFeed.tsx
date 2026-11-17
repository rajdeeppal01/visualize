'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { FeedItem } from '@/lib/feed/types';
import PinCard from './PinCard';

interface MasonryFeedProps {
  items: FeedItem[];
  loading: boolean;
  savedIds: Set<string>;
  onOpen: (item: FeedItem) => void;
  onSave: (item: FeedItem) => void;
  onMoreLike: (item: FeedItem) => void;
  onHide: (item: FeedItem, scope: 'pin' | 'creator' | 'topic') => void;
  onImpression: (pinId: string) => void;
  onPeek?: (item: FeedItem | null) => void;
}

const SKELETON_ASPECTS = [1.26, 0.76, 1.0, 0.68, 1.48, 0.82, 1.12, 0.72, 1.34, 0.92, 0.78, 1.2];

function columnCountFor(width: number): number {
  if (width >= 1460) return 5;
  if (width >= 1120) return 4;
  if (width >= 760) return 3;
  return 2;
}

export default function MasonryFeed({
  items,
  loading,
  savedIds,
  onOpen,
  onSave,
  onMoreLike,
  onHide,
  onImpression,
  onPeek
}: MasonryFeedProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [colCount, setColCount] = useState(4);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const update = () => setColCount(columnCountFor(node.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const columns = useMemo(() => {
    const displayCols = items.length > 0 ? Math.min(colCount, Math.max(2, Math.ceil(items.length / 2))) : colCount;
    const buckets: { item: FeedItem; index: number }[][] = Array.from({ length: displayCols }, () => []);
    const heights = new Array<number>(displayCols).fill(0);
    items.forEach((item, index) => {
      let shortest = 0;
      for (let i = 1; i < displayCols; i++) {
        if (heights[i] < heights[shortest]) shortest = i;
      }
      buckets[shortest].push({ item, index });
      heights[shortest] += 1 / Math.max(0.4, item.pin.image.aspect) + 0.04;
    });
    return buckets;
  }, [items, colCount]);

  const displayCols = columns.length;

  const skeletons = useMemo(() => {
    if (items.length > 0 || !loading) return [];
    return Array.from({ length: 12 }, (_, index) => ({
      aspect: SKELETON_ASPECTS[index % SKELETON_ASPECTS.length],
      index
    }));
  }, [items.length, loading]);

  return (
    <div
      ref={containerRef}
      className="masonry"
      style={{ gridTemplateColumns: `repeat(${displayCols}, minmax(0, 1fr))` }}
      aria-busy={loading}
    >
      {columns.map((column, columnIndex) => (
        <div className="masonry-col" key={columnIndex}>
          {column.map(({ item, index }) => (
            <PinCard
              key={item.pin.id}
              item={item}
              index={index}
              saved={savedIds.has(item.pin.id)}
              onOpen={onOpen}
              onSave={onSave}
              onMoreLike={onMoreLike}
              onHide={onHide}
              onImpression={onImpression}
              onPeek={onPeek}
            />
          ))}
          {skeletons
            .filter((_, index) => index % colCount === columnIndex)
            .map((skeleton) => (
              <div
                className="skeleton-card"
                key={`skeleton-${skeleton.index}`}
                style={{ aspectRatio: `${skeleton.aspect}` }}
                aria-hidden="true"
              />
            ))}
        </div>
      ))}
    </div>
  );
}
