import type { TopicId } from './types';

export const TOPICS: { id: TopicId; label: string; blurb: string }[] = [
  { id: 'interiors', label: 'Interiors', blurb: 'Rooms, light, materials' },
  { id: 'ceramics', label: 'Ceramics', blurb: 'Clay, glaze, vessels' },
  { id: 'botanicals', label: 'Botanical', blurb: 'Leaves, stems, pots' },
  { id: 'architecture', label: 'Architecture', blurb: 'Facades, geometry, cities' },
  { id: 'fashion', label: 'Style', blurb: 'Silhouette and texture' },
  { id: 'food', label: 'Food & Table', blurb: 'Seasonal, generous, lit well' },
  { id: 'landscapes', label: 'Landscape', blurb: 'Horizon, weather, silence' },
  { id: 'art', label: 'Art & Texture', blurb: 'Colour, gesture, surface' },
  { id: 'ritual', label: 'Ritual', blurb: 'Slow mornings and small pauses' }
];

export const TOPIC_LABEL = Object.fromEntries(
  TOPICS.map((t) => [t.id, t.label])
) as Record<TopicId, string>;

export const TOPIC_IDS = TOPICS.map((t) => t.id);
