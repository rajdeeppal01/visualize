import type { TopicId } from './types';

export const TOPICS: { id: TopicId; label: string; blurb: string }[] = [
  { id: 'interiors', label: 'Interiors', blurb: 'Rooms, light, materials' },
  { id: 'architecture', label: 'Architecture', blurb: 'Facades, geometry, cities' },
  { id: 'ceramics', label: 'Ceramics', blurb: 'Clay, glaze, vessels' },
  { id: 'objects', label: 'Objects', blurb: 'Still life and small design' },
  { id: 'botanicals', label: 'Botanical', blurb: 'Leaves, stems, pots' },
  { id: 'art', label: 'Art & Texture', blurb: 'Colour, gesture, surface' },
  { id: 'fashion', label: 'Style', blurb: 'Silhouette and texture' },
  { id: 'portraits', label: 'Portraits', blurb: 'Faces, light, presence' },
  { id: 'food', label: 'Food & Table', blurb: 'Seasonal, generous, lit well' },
  { id: 'ritual', label: 'Ritual', blurb: 'Slow mornings and small pauses' },
  { id: 'travel', label: 'Travel', blurb: 'Roads, arrivals, elsewhere' },
  { id: 'landscapes', label: 'Landscape', blurb: 'Horizon, weather, silence' },
  { id: 'water', label: 'Water', blurb: 'Coast, tide, open sea' },
  { id: 'desert', label: 'Desert', blurb: 'Sand, stone, heat' },
  { id: 'night', label: 'Night', blurb: 'After dark, electric and still' },
  { id: 'street', label: 'Street', blurb: 'City life at eye level' },
  { id: 'wildlife', label: 'Wildlife', blurb: 'Animals in their own frame' },
  { id: 'workspace', label: 'Workspace', blurb: 'Desks, studios, making' },
  { id: 'autos', label: 'Autos', blurb: 'Machines, chrome, motion' },
  { id: 'music', label: 'Music', blurb: 'Vinyl, stages, sound' },
  { id: 'sports', label: 'Sports', blurb: 'Movement, courts, grit' },
  { id: 'makeup', label: 'Makeup', blurb: 'Colour, skin, detail' },
  { id: 'pets', label: 'Pets', blurb: 'Cats, dogs, companions' },
  { id: 'gardens', label: 'Gardens', blurb: 'Beds, paths, green rooms' },
  { id: 'books', label: 'Books', blurb: 'Stacks, libraries, reading' },
  { id: 'winter', label: 'Winter', blurb: 'Snow, frost, quiet cold' },
  { id: 'drinks', label: 'Drinks', blurb: 'Poured, steeped, garnished' },
  { id: 'jewelry', label: 'Jewelry', blurb: 'Metal, stone, worn detail' },
  { id: 'wallpapers', label: 'Wallpapers', blurb: 'Minimal skies, gradients, quiet screens' },
  { id: 'tattoos', label: 'Tattoos', blurb: 'Fine line, ink, botanical studies' },
  { id: 'weddings', label: 'Weddings', blurb: 'Bridal, florals, ceremony light' },
  { id: 'crafts', label: 'DIY & Crafts', blurb: 'Handmade textiles, paper, studio work' }
];

export const TOPIC_LABEL = Object.fromEntries(
  TOPICS.map((t) => [t.id, t.label])
) as Record<TopicId, string>;

export const TOPIC_ALIASES: Record<TopicId, string[]> = {
  interiors: ['interior', 'interiors', 'room', 'rooms', 'home', 'homes', 'decor', 'home decor', 'room aesthetic', 'furniture', 'living room', 'kitchen', 'bedroom', 'bedroom ideas', 'cozy room'],
  architecture: ['architecture', 'architectural', 'building', 'buildings', 'facade', 'facades', 'city', 'cities', 'urban', 'brutalist', 'concrete'],
  ceramics: ['ceramic', 'ceramics', 'clay', 'pottery', 'vessel', 'vessels', 'glaze', 'vase', 'vases', 'stoneware', 'tableware'],
  objects: ['object', 'objects', 'still life', 'product', 'still-life', 'design object', 'everyday objects', 'minimal object'],
  botanicals: ['botanical', 'botanicals', 'plant', 'plants', 'flower', 'flowers', 'leaf', 'leaves', 'stem', 'stems', 'greenery', 'garden'],
  art: ['art', 'texture', 'color', 'colour', 'painting', 'paint', 'drawing', 'drawings', 'sketch', 'sketchbook', 'watercolor', 'gesture', 'surface', 'abstract', 'canvas', 'sculpture', 'sculptural'],
  fashion: ['fashion', 'style', 'clothes', 'clothing', 'apparel', 'outfit', 'outfits', 'outfit ideas', 'streetwear', 'aesthetic', 'wardrobe', 'wear', 'garment', 'garments', 'dress', 'dresses', 'shirt', 'jacket', 'denim'],
  portraits: ['portrait', 'portraits', 'face', 'faces', 'people', 'person', 'model', 'studio portrait', 'headshot'],
  food: ['food', 'table', 'dining', 'meal', 'meals', 'cooking', 'recipe', 'recipes', 'baking', 'dessert', 'desserts', 'cake', 'pastry', 'produce', 'harvest', 'seasonal', 'bread', 'breakfast', 'dinner'],
  ritual: ['ritual', 'morning', 'mornings', 'pause', 'slow', 'tea', 'reading', 'quiet', 'calm', 'bath', 'meditation', 'yoga', 'journal'],
  travel: ['travel', 'journey', 'trip', 'wander', 'abroad', 'road trip', 'adventure', 'destination', 'passport', 'backpack'],
  landscapes: ['landscape', 'landscapes', 'nature', 'horizon', 'weather', 'sky', 'mountain', 'mountains', 'field', 'fields', 'forest', 'valley'],
  water: ['water', 'ocean', 'sea', 'coast', 'coastline', 'beach', 'waves', 'wave', 'surf', 'tide', 'shoreline', 'lake'],
  desert: ['desert', 'deserts', 'sand', 'dune', 'dunes', 'canyon', 'arid', 'sahara', 'badlands'],
  night: ['night', 'nights', 'dark', 'after dark', 'neon', 'midnight', 'stars', 'starry', 'city lights', 'nocturnal', 'moonlight'],
  street: ['street', 'streets', 'street photography', 'alley', 'crosswalk', 'subway', 'sidewalk', 'downtown', 'city life'],
  wildlife: ['wildlife', 'animal', 'animals', 'bird', 'birds', 'fox', 'deer', 'bear', 'elephant', 'wild'],
  workspace: ['workspace', 'desk', 'office', 'studio', 'work', 'workstation', 'home office', 'atelier', 'laptop', 'notebook'],
  autos: ['auto', 'autos', 'car', 'cars', 'automobile', 'automotive', 'classic car', 'motor', 'roadster', 'dashboard'],
  music: ['music', 'concert', 'vinyl', 'record', 'records', 'guitar', 'stage', 'dj', 'sound', 'instrument', 'piano'],
  sports: ['sport', 'sports', 'athletics', 'athlete', 'game', 'match', 'basketball', 'football', 'soccer', 'tennis', 'running', 'runner', 'jogging', 'gym', 'fitness', 'workout', 'training', 'cycling', 'skateboard', 'surfing', 'climbing', 'swimming', 'yoga', 'court', 'field', 'track'],
  makeup: ['makeup', 'make-up', 'cosmetic', 'cosmetics', 'beauty', 'lipstick', 'mascara', 'eyeshadow', 'eyeliner', 'foundation', 'concealer', 'blush', 'lip gloss', 'palettes', 'brushes', 'brush', 'nail', 'nails', 'nail art', 'manicure', 'pedicure', 'hair', 'hairstyle', 'hairstyles', 'braids', 'skincare', 'perfume', 'fragrance', 'salon', 'glam'],
  pets: ['pet', 'pets', 'cat', 'cats', 'kitten', 'dog', 'dogs', 'puppy', 'puppies', 'doggo', 'feline', 'feline friend', 'canine', 'companion animal', 'house pet', 'pets portrait'],
  gardens: ['garden', 'gardens', 'gardening', 'flower bed', 'greenhouse', 'backyard', 'hedge', 'path', 'topiary', 'rose garden', 'garden gate', 'patio garden', 'terraced garden', 'courtyard garden'],
  books: ['book', 'books', 'reading', 'library', 'bookshelf', 'book stack', 'pages', 'novel', 'book cover', 'paperback', 'hardcover', 'antiquarian', 'old books', 'study desk'],
  winter: ['winter', 'snow', 'snowy', 'snowflakes', 'frost', 'icicle', 'ice', 'glacier', 'blizzard', 'cold', 'frozen', 'winter light', 'snowfall', 'snow landscape'],
  drinks: ['drink', 'drinks', 'cocktail', 'cocktails', 'bartender', 'espresso', 'latte', 'coffee cup', 'tea', 'tea set', 'matcha', 'lemonade', 'smoothie', 'juice', 'wine glass', 'bar', 'pour', 'iced drink', 'soda'],
  jewelry: ['jewelry', 'jewellery', 'necklace', 'necklaces', 'ring', 'rings', 'earring', 'earrings', 'bracelet', 'bangle', 'gemstone', 'jewel', 'pendant', 'gold jewelry', 'silver ring', 'pearls', 'watch', 'wristwatch', 'brooch'],
  wallpapers: ['wallpaper', 'wallpapers', 'background', 'backgrounds', 'lockscreen', 'homescreen', 'aesthetic wallpaper', 'minimal wallpaper', 'gradient', 'sky', 'clouds', 'pastel', 'dark aesthetic'],
  tattoos: ['tattoo', 'tattoos', 'tattoo ideas', 'ink', 'fine line', 'minimal tattoo', 'floral tattoo', 'sleeve', 'blackwork', 'flash'],
  weddings: ['wedding', 'weddings', 'wedding ideas', 'bride', 'bridal', 'wedding dress', 'gown', 'bouquet', 'ceremony', 'veil', 'reception', 'tablescape', 'floral arch'],
  crafts: ['diy', 'craft', 'crafts', 'handmade', 'knitting', 'crochet', 'embroidery', 'sewing', 'macrame', 'weaving', 'woodworking', 'origami', 'paper craft', 'scrapbook', 'quilting']
};

export const TOPIC_IDS = TOPICS.map((t) => t.id);
