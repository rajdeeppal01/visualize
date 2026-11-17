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

export const TOPIC_ALIASES: Record<TopicId, string[]> = {
  interiors: ['interior', 'interiors', 'room', 'rooms', 'home', 'homes', 'decor', 'furniture', 'living room', 'kitchen', 'bedroom'],
  ceramics: ['ceramic', 'ceramics', 'clay', 'pottery', 'vessel', 'vessels', 'glaze', 'vase', 'vases', 'stoneware', 'tableware'],
  botanicals: ['botanical', 'botanicals', 'plant', 'plants', 'flower', 'flowers', 'leaf', 'leaves', 'stem', 'stems', 'greenery', 'garden'],
  architecture: ['architecture', 'architectural', 'building', 'buildings', 'facade', 'facades', 'city', 'cities', 'urban', 'brutalist', 'concrete'],
  fashion: ['fashion', 'style', 'clothes', 'clothing', 'apparel', 'outfit', 'outfits', 'wardrobe', 'wear', 'garment', 'garments', 'dress', 'dresses', 'shirt', 'jacket', 'denim'],
  food: ['food', 'table', 'dining', 'meal', 'meals', 'cooking', 'recipe', 'produce', 'harvest', 'seasonal', 'bread', 'coffee'],
  landscapes: ['landscape', 'landscapes', 'nature', 'horizon', 'weather', 'sky', 'mountain', 'mountains', 'field', 'fields', 'sea', 'coast', 'forest'],
  art: ['art', 'texture', 'color', 'colour', 'painting', 'paint', 'gesture', 'surface', 'abstract', 'canvas', 'sculpture'],
  ritual: ['ritual', 'morning', 'mornings', 'pause', 'slow', 'tea', 'reading', 'quiet', 'calm', 'bath']
};

export const TOPIC_IDS = TOPICS.map((t) => t.id);
