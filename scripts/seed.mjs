// Generates the Visualize prototype dataset: derivative images, visual embeddings,
// perceptual hashes, LQIPs, creators, and a visually diverse calibration set.
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'public', 'pins', 'raw');
const OUT = path.join(ROOT, 'public', 'pins');
const DATA = path.join(ROOT, 'data');

let report = null;
try {
  report = JSON.parse(await readFile(path.join(ROOT, 'scripts', '.tmp', 'download-report.json'), 'utf8'));
} catch {
  report = null;
}

async function fileExists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

const TITLES = {
  1: 'City Lights, Long Exposure', 2: 'Canopy Geometry', 3: 'Sixth Avenue, 8am', 4: 'Balcony Rhythm',
  5: 'Freeway at Dusk', 6: 'White Grid, Blue Sky', 7: 'Golden Hour Downtown', 8: 'Concrete and Sky',
  9: 'Glass Canyon', 10: 'The Sharp Corner', 11: 'Diagonal Study', 12: 'Tower, Looking Up',
  13: 'Evening Facade', 14: 'Stacked Volumes', 15: 'Poolside Pavilion', 16: 'Dining, Double Height',
  17: 'Wave Building', 18: 'Rain on Fifth', 19: 'White Room, One Chair', 20: 'Seeds, Dark Soil',
  21: 'Succulent Map', 22: 'Tulips on Oak', 23: 'Print Rack', 24: 'Eucalyptus, Loose Stem',
  25: 'Mint Pot, Morning', 26: 'Rubber Plant, Studio Light', 27: 'Fern Floor', 28: 'Single Stem, White Wall',
  29: 'Aloe, White Pot', 30: 'Bonsai Study', 31: 'Topiary, Deep Green', 32: 'Barre Class',
  33: 'Hands, Wet Clay', 34: 'Three Vases, Grey', 35: 'Still Life in Charcoal', 36: 'Plaster Chair',
  37: 'Pampas and Leather', 38: 'Stacked Plates, Oak', 39: 'Vase and Leaf', 40: 'Carrara Bath',
  41: 'Cream Vessels', 42: 'Atelier Rail, Navy', 43: 'Rail on the Street', 44: 'Shopping, Late Afternoon',
  45: 'Coat Season', 46: 'Camel Coat, Sunglasses', 47: 'Linen Rail', 48: 'Floral, Sea Air',
  49: 'Violet Portrait', 50: 'Teal Editorial', 51: 'Yellow Suit, Blue Sky', 52: 'Denim and Blue',
  53: 'Hangers in Sage', 54: 'Studio Portrait, 85mm', 55: 'Red Sweatshirt, Blue Wall', 56: 'Milan in Blue',
  57: 'Table for One, Evening', 58: 'Broth and Bread', 59: 'Market Salad, White Plate', 60: 'Breakfast, Overhead',
  61: 'Soft Eggs, Dark Plate', 62: 'Pancakes, Blueberries', 63: 'Garden Plate', 64: 'Breakfast Spread',
  65: 'Market Bowls', 66: 'Lamb and Herbs', 67: 'Crudité, Big Bowl', 68: 'Dining Room, Warm',
  69: 'Noodles, Overhead', 70: 'Grain Bowl', 71: 'Pizza, Wood Board', 72: 'Pancake Stack, Syrup',
  73: 'Reading Nook, Blue Chair', 74: 'Gallery Corridor', 75: 'The Long Table', 76: 'Red Chair, White Walls',
  77: 'Lamp Study, Teal', 78: 'Oak and Charcoal', 79: 'Green Velvet', 80: 'Persimmon Sofa',
  81: 'Rattan and Linen', 82: 'Sofa, Soft Grey', 83: 'Yellow Chair, Gallery Wall', 84: 'Shelf Life, Warm Wood',
  85: 'Marble and Glass', 86: 'Gallery Living', 87: 'Pale Living Room', 88: 'Glass House at Dusk',
  89: 'Dark Timber, Warm Glow', 90: 'Round Mirror, Grey Sofa', 91: 'Bedroom, Deep Green', 92: 'Amber Light, Lounge',
  93: 'Green Wall, Tan Sofa', 94: 'Soft Bedroom, Morning', 95: 'White Salon', 96: 'Bedroom in White',
  97: 'Clock and Cream', 98: 'Striped Rug, Grey Bed', 99: 'Earth Tones, Modern', 100: 'Valley, Morning',
  101: 'Redwood Path', 102: 'Bridge into Green', 103: 'Alpine Silence', 104: 'Poppies, Unmown',
  105: 'Highland Ridge', 106: 'Lake Cabin', 107: 'Fairy Ring', 108: 'Sunset, Long Shore',
  109: 'Yellow Blooms, Close', 110: 'Layered Hills', 111: 'Boat on Turquoise', 112: 'Glacier Light',
  113: 'Salt and Sun', 114: 'Open Water', 115: 'Night Sky, Matterhorn', 116: 'Pink Current',
  117: 'Paint Study, Red', 118: 'Faces, Acrylic', 119: 'Violet Fold', 120: 'Oil on Water',
  121: 'Dusk Spectrum', 122: 'Marble Dye', 123: 'Red Field', 124: 'Violet Field',
  125: 'Orange Field', 126: 'Blue Field', 127: 'Paper, Folded Light', 128: 'Old Masters, Detail',
  129: 'Flowers, Dutch School', 130: 'Roasted Beans, Close', 131: 'Two Cups', 132: 'Sunset Practice',
  133: 'First Coffee', 134: 'Kettle and Cups', 135: 'Grind, Slow', 136: 'Morning Mat',
  137: 'Hands, Massage', 138: 'Black Coffee', 139: 'Soap and Tulips', 140: 'Stretch, Golden Hour',
  141: 'Candle, Evening'
};

const TOPIC_RANGES = {
  architecture: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18],
  interiors: [16, 19, 36, 37, 40, ...[73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99]],
  botanicals: [20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31],
  ceramics: [33, 34, 35, 38, 39, 41],
  fashion: [42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56],
  food: [57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 130],
  landscapes: [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115],
  art: [23, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129],
  ritual: [32, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141]
};

const topicByIndex = {};
for (const [topic, indices] of Object.entries(TOPIC_RANGES)) {
  for (const i of indices) topicByIndex[i] = topic;
}

const DESCRIPTIONS = {
  interiors: [
    'Oak, linen and a single quiet chair. A study in restraint for the living room.',
    'Warm neutrals, soft daylight, and nothing that does not need to be there.',
    'A calm interior reference: texture over ornament, light over colour.',
    'Saved for the slow-living board — honest materials and generous negative space.'
  ],
  architecture: [
    'Hard geometry softened by weather and light.',
    'A facade study in rhythm, repetition and shadow.',
    'Concrete, glass and sky — an elevation worth keeping.',
    'Urban scale, quiet detail.'
  ],
  botanicals: [
    'A single stem against white: the simplest kind of still life.',
    'Green as structure, not decoration.',
    'Leaf, pot and daylight — a botanical study.',
    'Saved for the conservatory board: shape first, colour second.'
  ],
  ceramics: [
    'Hand-thrown forms, matte glaze, honest edges.',
    'Clay and fire, reduced to silhouette.',
    'A vessel study in proportion and tone.',
    'Saved for the studio board: wabi-sabi without the cliché.'
  ],
  fashion: [
    'Texture, silhouette and a single confident colour.',
    'Editorial styling with restraint — the outfit does the talking.',
    'A wardrobe reference: layering, proportion, quiet detail.',
    'Saved for the style board: wearable, not costume.'
  ],
  food: [
    'Seasonal, generous, shot in natural light.',
    'A table worth lingering at.',
    'Rustic plating with an editorial eye.',
    'Saved for the weeknight board: simple food, well lit.'
  ],
  landscapes: [
    'Scale and stillness, far from the feed.',
    'A landscape that asks you to slow down.',
    'Natural light doing all the work.',
    'Saved for the escape board: horizon, weather, silence.'
  ],
  art: [
    'Colour as the subject — a study in saturation and mood.',
    'Abstract fields and gestural marks.',
    'A palette reference as much as a picture.',
    'Saved for the colour board: pigment, texture, accident.'
  ],
  ritual: [
    'A small ritual, made deliberate.',
    'Warm light, an everyday object, a pause.',
    'The aesthetics of slowing down.',
    'Saved for the Sunday board: coffee, stretch, candlelight.'
  ],
  objects: [
    'A useful thing, kept because it is well made.',
    'Still life with honest materials and one clean shadow.',
    'A small object study: proportion, weight, surface.',
    'Saved for the design board: everyday things, looked at closely.'
  ],
  portraits: [
    'A face in natural light, no performance.',
    'Portrait study: presence before pose.',
    'Warm skin tones, quiet background, direct gaze.',
    'Saved for the portrait board: people, honestly framed.'
  ],
  travel: [
    'A road that goes somewhere you have not been.',
    'Arrival light, unfamiliar streets.',
    'A travel reference: distance, weather, and a bag by the door.',
    'Saved for the elsewhere board: horizons and departures.'
  ],
  water: [
    'Salt air, moving water, no horizon line.',
    'A coast study in foam and light.',
    'Open water and the sound of it.',
    'Saved for the blue board: tide, surf, and long shallows.'
  ],
  desert: [
    'Heat held in stone long after the sun drops.',
    'Dunes drawn by wind, not by hand.',
    'A desert study in scale and silence.',
    'Saved for the dry board: sand, strata, and shadow.'
  ],
  night: [
    'The city after midnight, still awake.',
    'Neon, wet asphalt, and moving light.',
    'A night study: what the dark keeps.',
    'Saved for the late board: streets and skies after dark.'
  ],
  street: [
    'City life at eye level, unposed.',
    'A corner, a crossing, a moment that lasted a second.',
    'Street study: light and strangers.',
    'Saved for the downtown board: real streets, real weather.'
  ],
  wildlife: [
    'An animal in its own frame, undisturbed.',
    'Wildlife study: patience and distance.',
    'Feather, fur, and the light that found them.',
    'Saved for the field board: creatures, closely watched.'
  ],
  workspace: [
    'A desk that shows its work.',
    'Tools arranged by use, not by colour.',
    'A making space, mid-project.',
    'Saved for the studio board: surfaces and instruments.'
  ],
  autos: [
    'Chrome, paint, and a little motion blur.',
    'A machine worth looking at closely.',
    'Auto study: line, detail, stance.',
    'Saved for the garage board: cars and the road.'
  ],
  music: [
    'Sound made visible for one frame.',
    'Vinyl, worn sleeves, and low light.',
    'A stage before the room fills up.',
    'Saved for the listening board: instruments and volume.'
  ],
  sports: [
    'Motion held for one frame — effort, grain, and light.',
    'A study in athleticism: line, muscle, and momentum.',
    'Court, track, or field — the game between the plays.',
    'Saved for the sideline board: grit, colour, and movement.'
  ],
  makeup: [
    'Pigment, skin, and the detail of a close frame.',
    'A beauty study in colour and light.',
    'Brushes, gloss, and product reduced to palette.',
    'Saved for the vanity board: cosmetics, honestly lit.'
  ],
  pets: [
    'A familiar face, looked at slowly.',
    'Companion study: fur, patience, and a warm room.',
    'The quiet gravity of a house pet.',
    'Saved for the pets board: cats, dogs, and the way they hold a room.'
  ],
  gardens: [
    'Green rooms with a path through them.',
    'A garden study in beds, borders, and light.',
    'Cultivated nature, kept on purpose.',
    'Saved for the garden board: hedges, roses, and slow afternoons.'
  ],
  books: [
    'Stacked spines and the promise of an afternoon.',
    'A reading study: paper, ink, and a worn cover.',
    'Shelves that show how they were used.',
    'Saved for the shelf board: books, libraries, and quiet desks.'
  ],
  winter: [
    'Cold light, and everything slowed down.',
    'A winter study in frost and long shadow.',
    'Snow doing the editing.',
    'Saved for the cold board: snow, ice, and the still after.'
  ],
  drinks: [
    'Poured, steeped, and garnished with intent.',
    'A drink study in glass, light, and condensation.',
    'The small ceremony of making one.',
    'Saved for the bar board: coffee, cocktails, and slow pours.'
  ],
  jewelry: [
    'Metal and stone, worn close to the skin.',
    'A jewelry study in weight and reflection.',
    'Small, precious, made to be kept.',
    'Saved for the vault board: rings, pearls, and heirloom detail.'
  ],
  wallpapers: [
    'Quiet colour and breathing room for a lockscreen.',
    'A wallpaper study in gradient, sky, and calm.',
    'Made to sit behind icons without shouting.',
    'Saved for the screens board: minimal light, horizon, and tone.'
  ],
  tattoos: [
    'Fine line, ink, and skin as a quiet canvas.',
    'A tattoo study in placement and restraint.',
    'Small botanical and geometric marks made to age well.',
    'Saved for the ink board: line work, shadow, and detail.'
  ],
  weddings: [
    'Linen, florals, and daylight on a long table.',
    'A ceremony study in veil, bouquet, and soft light.',
    'Quiet wedding detail, unhurried.',
    'Saved for the wedding board: bridal texture, stems, and celebration.'
  ],
  crafts: [
    'Thread, paper, wood, and patient hands.',
    'A handmade study in stitch, grain, and craft.',
    'Made slowly on a studio table.',
    'Saved for the DIY board: crochet, embroidery, and tactile craft.'
  ]
};

const TOPIC_TAGS = {
  interiors: ['quiet', 'considered', 'lived-in'],
  architecture: ['geometric', 'monumental', 'urban'],
  botanicals: ['organic', 'green', 'minimal'],
  ceramics: ['handmade', 'matte', 'sculptural'],
  fashion: ['editorial', 'tailored', 'textural'],
  food: ['seasonal', 'rustic', 'natural-light'],
  landscapes: ['vast', 'cinematic', 'calm'],
  art: ['abstract', 'chromatic', 'gestural'],
  ritual: ['slow', 'warm', 'domestic'],
  objects: ['considered', 'tactile', 'minimal'],
  portraits: ['human', 'natural-light', 'editorial'],
  travel: ['distant', 'wandering', 'cinematic'],
  water: ['coastal', 'fluid', 'cool'],
  desert: ['arid', 'warm', 'vast'],
  night: ['low-light', 'electric', 'moody'],
  street: ['candid', 'urban', 'gritty'],
  wildlife: ['wild', 'patient', 'natural'],
  workspace: ['functional', 'tactile', 'lived-in'],
  autos: ['mechanical', 'chrome', 'motion'],
  music: ['sonic', 'low-light', 'expressive'],
  sports: ['kinetic', 'gritty', 'athletic'],
  makeup: ['glossy', 'chromatic', 'beauty'],
  pets: ['tender', 'domestic', 'close-cropped'],
  gardens: ['green', 'seasonal', 'structured'],
  books: ['quiet', 'paper', 'lived-in'],
  winter: ['cool', 'still', 'minimal'],
  drinks: ['poured', 'garnished', 'reflective'],
  jewelry: ['precious', 'metal', 'detail'],
  wallpapers: ['minimal', 'atmospheric', 'calm'],
  tattoos: ['fine-line', 'ink', 'monochrome'],
  weddings: ['romantic', 'floral', 'soft-light'],
  crafts: ['handmade', 'tactile', 'woven']
};

const CREATORS = [
  { id: 'c1', name: 'Elin Marlow', handle: 'elinmarlow', hue: 26, bio: 'Interiors, slow living, northern light.' },
  { id: 'c2', name: 'Studio Kiva', handle: 'studiokiva', hue: 18, bio: 'Small-batch ceramics and vessel studies.' },
  { id: 'c3', name: 'Noor Haddad', handle: 'noorhaddad', hue: 34, bio: 'Spatial designer. Rooms that breathe.' },
  { id: 'c4', name: 'Field Notes', handle: 'fieldnotes', hue: 96, bio: 'Botanical studies, one stem at a time.' },
  { id: 'c5', name: 'Atlas & Oak', handle: 'atlasandoak', hue: 210, bio: 'An architecture journal in pictures.' },
  { id: 'c6', name: 'Mira Sol', handle: 'mirasol', hue: 330, bio: 'Stylist and editor. Colour, cut, confidence.' },
  { id: 'c7', name: 'The Table', handle: 'thetable', hue: 12, bio: 'Food, gathering, and good light.' },
  { id: 'c8', name: 'Roam Journal', handle: 'roamjournal', hue: 200, bio: 'Landscape photography for slow travel.' },
  { id: 'c9', name: 'Colour Index', handle: 'colourindex', hue: 280, bio: 'Colour studies and abstraction.' },
  { id: 'c10', name: 'Sana Rui', handle: 'sanarui', hue: 40, bio: 'Notes on slow rituals and everyday objects.' },
  { id: 'c11', name: 'Bergström & Co', handle: 'bergstromco', hue: 30, bio: 'Interiors from Stockholm. Pale, warm, precise.' },
  { id: 'c12', name: 'Clay Season', handle: 'clayseason', hue: 22, bio: 'Hand-built ceramics, glazed in earth tones.' },
  { id: 'c13', name: 'Found Form', handle: 'foundform', hue: 190, bio: 'Architecture, objects, and the space between.' },
  { id: 'c14', name: 'Édition Basse', handle: 'editionbasse', hue: 300, bio: 'Art books, prints, and painted surfaces.' },
  { id: 'c15', name: 'Amara Fields', handle: 'amarafields', hue: 340, bio: 'Wardrobe editorials and street casting.' },
  { id: 'c16', name: 'Sunday Studio', handle: 'sundaystudio', hue: 46, bio: 'Coffee, plants, and light through the window.' },
  { id: 'c17', name: 'Form & Function', handle: 'formandfunction', hue: 52, bio: 'Useful things, photographed slowly.' },
  { id: 'c18', name: 'Quiet Inventory', handle: 'quietinventory', hue: 44, bio: 'Still life, small objects, pale surfaces.' },
  { id: 'c19', name: 'Aperture Room', handle: 'apertureroom', hue: 12, bio: 'Faces in natural light. No studio tricks.' },
  { id: 'c20', name: 'Nadia Voss', handle: 'nadiavoss', hue: 356, bio: 'Portraits, presence, honest colour.' },
  { id: 'c21', name: 'Elsewhere Journal', handle: 'elsewherejournal', hue: 198, bio: 'Roads, arrivals, and the light in between.' },
  { id: 'c22', name: 'Northbound', handle: 'northbound', hue: 208, bio: 'Cold-weather travel and quiet places.' },
  { id: 'c23', name: 'Tidal', handle: 'tidal', hue: 192, bio: 'Coastlines and open water.' },
  { id: 'c24', name: 'Salt & Stone', handle: 'saltandstone', hue: 186, bio: 'Beaches, cliffs, tide lines.' },
  { id: 'c25', name: 'Dust & Dune', handle: 'dustanddune', hue: 30, bio: 'Arid landscapes, warm silence.' },
  { id: 'c26', name: 'Canyon Lines', handle: 'canyonlines', hue: 24, bio: 'Stone, strata, and long shadows.' },
  { id: 'c27', name: 'After Hours', handle: 'afterhours', hue: 250, bio: 'Neon, rain, and the city at 2am.' },
  { id: 'c28', name: 'Nocturne', handle: 'nocturne', hue: 262, bio: 'Night skies and low light.' },
  { id: 'c29', name: 'Sidewalk Study', handle: 'sidewalkstudy', hue: 210, bio: 'Street photography, unposed.' },
  { id: 'c30', name: 'Downtown Frames', handle: 'downtownframes', hue: 220, bio: 'City corners and passing light.' },
  { id: 'c31', name: 'Field Guide', handle: 'fieldguide', hue: 100, bio: 'Animals, patience, long lenses.' },
  { id: 'c32', name: 'Wild Frame', handle: 'wildframe', hue: 84, bio: 'Birds, beasts, and open country.' },
  { id: 'c33', name: 'Desk Notes', handle: 'desknotes', hue: 36, bio: 'Work surfaces and the tools on them.' },
  { id: 'c34', name: 'Studio Bench', handle: 'studiobench', hue: 28, bio: 'Makers at work.' },
  { id: 'c35', name: 'Chrome & Asphalt', handle: 'chromeandasphalt', hue: 0, bio: 'Cars, detail, motion.' },
  { id: 'c36', name: 'Night Drive', handle: 'nightdrive', hue: 240, bio: 'Machines after dark.' },
  { id: 'c37', name: 'Pressed Vinyl', handle: 'pressedvinyl', hue: 300, bio: 'Records, sleeves, and sound.' },
  { id: 'c38', name: 'Stage Light', handle: 'stagelight', hue: 276, bio: 'Concerts and instruments.' },
  { id: 'c39', name: 'High Country', handle: 'highcountry', hue: 160, bio: 'Ridgelines and weather.' },
  { id: 'c40', name: 'Halftime', handle: 'halftime', hue: 128, bio: 'Sport, motion, and the grit between plays.' },
  { id: 'c41', name: 'Overtime', handle: 'overtimeco', hue: 168, bio: 'Courts, tracks, and athletes in frame.' },
  { id: 'c42', name: 'Powder Room', handle: 'powderroom', hue: 344, bio: 'Colour, skin, and cosmetic detail.' },
  { id: 'c43', name: 'Glow Index', handle: 'glowindex', hue: 320, bio: 'Makeup as a palette study.' },
  { id: 'c44', name: 'Companion', handle: 'companion', hue: 32, bio: 'House pets, looked at slowly.' },
  { id: 'c45', name: 'Whisker & Paw', handle: 'whiskerandpaw', hue: 44, bio: 'Cat and dog portraits from sunny floors.' },
  { id: 'c46', name: 'The Kitchen Garden', handle: 'kitchengarden', hue: 96, bio: 'Beds, borders, and edible green.' },
  { id: 'c47', name: 'Glasshouse', handle: 'glasshouse', hue: 124, bio: 'Gardens under and around glass.' },
  { id: 'c48', name: 'Marginalia', handle: 'marginalia', hue: 40, bio: 'Books, shelves, and well-read spines.' },
  { id: 'c49', name: 'Chapter & Verse', handle: 'chapterandverse', hue: 30, bio: 'A quiet library, photographed slowly.' },
  { id: 'c50', name: 'Frost Field', handle: 'frostfield', hue: 196, bio: 'Cold light, snow, and open quiet.' },
  { id: 'c51', name: 'Snowline', handle: 'snowline', hue: 210, bio: 'Winter landscapes and the still after.' },
  { id: 'c52', name: 'Last Round', handle: 'lastround', hue: 18, bio: 'Cocktails, glass, and low bar light.' },
  { id: 'c53', name: 'Steep & Stir', handle: 'steepandstir', hue: 150, bio: 'Coffee, tea, and the small pour.' },
  { id: 'c54', name: 'Carat', handle: 'caratstudio', hue: 48, bio: 'Jewelry and metal, close-lit.' },
  { id: 'c55', name: 'Heirloom', handle: 'heirloomco', hue: 336, bio: 'Stones, pearls, and kept detail.' },
  { id: 'c56', name: 'Quiet Screen', handle: 'quietscreen', hue: 218, bio: 'Minimal skies, gradients, and calm backdrops.' },
  { id: 'c57', name: 'Tone Field', handle: 'tonefield', hue: 266, bio: 'Colour washes and atmospheric wallpapers.' },
  { id: 'c58', name: 'Fine Needle', handle: 'fineneedle', hue: 14, bio: 'Fine-line ink, botanicals, and blackwork.' },
  { id: 'c59', name: 'Ink Archive', handle: 'inkarchive', hue: 200, bio: 'Tattoo studies in placement and restraint.' },
  { id: 'c60', name: 'Aisle & Linen', handle: 'aisleandlinen', hue: 34, bio: 'Bridal light, florals, and quiet ceremonies.' },
  { id: 'c61', name: 'White Stem', handle: 'whitestem', hue: 350, bio: 'Bouquets, veils, and long dinner tables.' },
  { id: 'c62', name: 'Hand & Loom', handle: 'handandloom', hue: 26, bio: 'Embroidery, knit, paper, and handmade craft.' },
  { id: 'c63', name: 'Make Table', handle: 'maketable', hue: 112, bio: 'DIY textures, wood, and slow making.' }
];

const CREATOR_BY_TOPIC = {
  interiors: ['c1', 'c3', 'c11'],
  ceramics: ['c2', 'c12'],
  botanicals: ['c4', 'c16'],
  architecture: ['c5', 'c13'],
  fashion: ['c6', 'c15'],
  food: ['c7', 'c16'],
  landscapes: ['c8', 'c39'],
  art: ['c9', 'c14'],
  ritual: ['c10', 'c16'],
  objects: ['c17', 'c18'],
  portraits: ['c19', 'c20'],
  travel: ['c21', 'c22'],
  water: ['c23', 'c24'],
  desert: ['c25', 'c26'],
  night: ['c27', 'c28'],
  street: ['c29', 'c30'],
  wildlife: ['c31', 'c32'],
  workspace: ['c33', 'c34'],
  autos: ['c35', 'c36'],
  music: ['c37', 'c38'],
  sports: ['c40', 'c41'],
  makeup: ['c42', 'c43'],
  pets: ['c44', 'c45'],
  gardens: ['c46', 'c47'],
  books: ['c48', 'c49'],
  winter: ['c50', 'c51'],
  drinks: ['c52', 'c53'],
  jewelry: ['c54', 'c55'],
  wallpapers: ['c56', 'c57'],
  tattoos: ['c58', 'c59'],
  weddings: ['c60', 'c61'],
  crafts: ['c62', 'c63']
};

const EDITORIAL = new Set([10, 15, 29, 48, 63, 83, 88, 95, 104, 111, 116, 127, 141]);

// Duplicate families deliberately included so the visibility invariant has
// something real to act on.
const DUPLICATES = [
  { baseIdx: 88, id: 'p-088b', title: 'Glass House, Second Glance', creatorId: 'c13' },
  { baseIdx: 34, id: 'p-034b', title: 'Vessels, Grey Study', creatorId: 'c12' },
  { baseIdx: 50, id: 'p-050b', title: 'Teal, Alternate Frame', creatorId: 'c15' },
  { baseIdx: 106, id: 'p-106b', title: 'Cabin on the Lake', creatorId: 'c8' },
  { baseIdx: 129, id: 'p-129b', title: 'Floral Still Life, Detail', creatorId: 'c14' }
];

const CALIBRATION_INDICES = [88, 34, 24, 116, 50, 62, 106, 92, 129, 141, 110, 84];

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function l2normalize(arr) {
  const norm = Math.sqrt(arr.reduce((sum, v) => sum + v * v, 0)) || 1;
  return arr.map((v) => v / norm);
}

function rgbToLab(r, g, b) {
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  let x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  let y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  let z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

async function computeVisual(file) {
  const base = sharp(file).removeAlpha();
  const meta = await base.metadata();
  const { data, info } = await base.clone().resize(48, 48, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;

  const labCells = Array.from({ length: 16 }, () => [0, 0, 0]);
  const edgeCells = Array.from({ length: 16 }, () => 0);
  const hueHist = Array.from({ length: 16 }, () => 0);
  const lumHist = Array.from({ length: 16 }, () => 0);
  const gray = new Float64Array(48 * 48);
  let pixels = 0;

  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const o = (y * 48 + x) * channels;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const lab = rgbToLab(r, g, b);
      const cell = Math.min(3, Math.floor(y / 12)) * 4 + Math.min(3, Math.floor(x / 12));
      labCells[cell][0] += lab[0]; labCells[cell][1] += lab[1]; labCells[cell][2] += lab[2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const v = mx / 255;
      const s = mx === 0 ? 0 : (mx - mn) / mx;
      if (mx !== mn) {
        let h;
        if (mx === r) h = ((g - b) / (mx - mn)) % 6;
        else if (mx === g) h = (b - r) / (mx - mn) + 2;
        else h = (r - g) / (mx - mn) + 4;
        h = (h * 60 + 360) % 360;
        hueHist[Math.min(15, Math.floor((h / 360) * 16))] += s * v;
      }
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      lumHist[Math.min(15, Math.floor(lum * 16))] += 1;
      gray[y * 48 + x] = lum;
      pixels++;
    }
  }

  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const gx = x < 47 ? Math.abs(gray[y * 48 + x + 1] - gray[y * 48 + x]) : 0;
      const gy = y < 47 ? Math.abs(gray[(y + 1) * 48 + x] - gray[y * 48 + x]) : 0;
      const cell = Math.min(3, Math.floor(y / 12)) * 4 + Math.min(3, Math.floor(x / 12));
      edgeCells[cell] += gx + gy;
    }
  }

  const labBlock = [];
  for (const [L, A, B] of labCells) {
    labBlock.push(L / 144 / pixels, (A + 128) / 255 / pixels, (B + 128) / 255 / pixels);
  }
  const hueBlock = hueHist.map((v) => v / pixels);
  const lumBlock = lumHist.map((v) => v / pixels);
  const edgeMax = Math.max(...edgeCells, 1e-6);
  const edgeBlock = edgeCells.map((v) => v / edgeMax);

  let embedding = [
    ...l2normalize(labBlock),
    ...l2normalize(hueBlock),
    ...l2normalize(lumBlock),
    ...l2normalize(edgeBlock)
  ];
  embedding = l2normalize(embedding).map((v) => Math.round(v * 1e5) / 1e5);

  const hashBuffer = await base.clone().resize(9, 8, { fit: 'fill' }).grayscale().raw().toBuffer();
  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits += hashBuffer[y * 9 + x] > hashBuffer[y * 9 + x + 1] ? '1' : '0';
    }
  }
  const dhash = BigInt('0b' + bits).toString(16).padStart(16, '0');

  const { data: avg } = await base.clone().resize(1, 1, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const dominant = '#' + [avg[0], avg[1], avg[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  const lqipBuffer = await base.clone().resize(24).webp({ quality: 32 }).toBuffer();
  const lqip = 'data:image/webp;base64,' + lqipBuffer.toString('base64');

  return { meta, embedding, dhash, dominant, lqip, avg: [avg[0], avg[1], avg[2]] };
}

function paletteTags([r, g, b]) {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const light = lum < 0.2 ? 'low-light' : lum < 0.42 ? 'muted' : lum < 0.68 ? 'natural-light' : 'high-key';
  const temp = r - b > 20 ? 'warm tones' : r - b < -18 ? 'cool tones' : 'neutral tones';
  return [light, temp];
}

await mkdir(OUT, { recursive: true });
await mkdir(DATA, { recursive: true });

const pinsByIdx = {};
const pins = [];
const perTopicCount = {};
let processed = 0;

for (const idx of Object.keys(TITLES).map(Number).sort((a, b) => a - b)) {
  const id = 'p-' + String(idx).padStart(3, '0');
  const entry = report?.[idx - 1];
  const rawFile = entry ? path.join(RAW, `${entry.id}.jpg`) : null;
  const hasRaw = rawFile ? await fileExists(rawFile) : false;
  const fallbackWebp = path.join(OUT, `${id}-960.webp`);
  const sourceFile = hasRaw ? rawFile : fallbackWebp;
  if (!hasRaw && !(await fileExists(fallbackWebp))) {
    throw new Error(`missing corpus entry #${idx} (neither raw nor ${fallbackWebp} exists)`);
  }
  const visual = await computeVisual(sourceFile);
  const topic = topicByIndex[idx];
  const rng = mulberry32(hashSeed('pin' + idx));
  const creatorPool = CREATOR_BY_TOPIC[topic];
  const topicCount = perTopicCount[topic] ?? 0;
  perTopicCount[topic] = topicCount + 1;
  const creatorId = creatorPool[topicCount % creatorPool.length];
  const creator = CREATORS.find((c) => c.id === creatorId);
  const width = 960;
  const height = Math.round((visual.meta.height / visual.meta.width) * width);

  if (hasRaw) {
    await sharp(rawFile).resize({ width: 480 }).webp({ quality: 76 }).toFile(path.join(OUT, `${id}-480.webp`));
    await sharp(rawFile).resize({ width: 960 }).webp({ quality: 82 }).toFile(path.join(OUT, `${id}-960.webp`));
  }

  const views = Math.round(700 + rng() * 22000);
  const saves = Math.round(views * (0.015 + rng() * 0.06));
  const likes = Math.round(saves * (1.4 + rng() * 1.8));
  const freshBias = idx % 6 === 0;
  const daysAgo = freshBias ? rng() * 2.6 : 3.2 + rng() * 18;
  const description = DESCRIPTIONS[topic][idx % DESCRIPTIONS[topic].length];
  const tags = [...paletteTags(visual.avg), ...TOPIC_TAGS[topic]].slice(0, 4);

  const pin = {
    id,
    title: TITLES[idx],
    description,
    topic,
    styleTags: tags,
    creatorId,
    creatorName: creator.name,
    creatorHandle: creator.handle,
    image: {
      base: `/pins/${id}-`,
      widths: [480, 960],
      width,
      height,
      aspect: width / height,
      dominant: visual.dominant,
      lqip: visual.lqip,
      dhash: visual.dhash,
      embedding: visual.embedding,
      family: null
    },
    createdAt: Date.now() - Math.round(daysAgo * 86400000),
    editorial: EDITORIAL.has(idx),
    stats: { views, saves, likes }
  };
  pins.push(pin);
  pinsByIdx[idx] = pin;
  processed++;
  if (processed % 20 === 0) process.stdout.write('.');
}

for (const dup of DUPLICATES) {
  const basePin = pinsByIdx[dup.baseIdx];
  if (!basePin) continue;
  basePin.image.family = `fam-${basePin.id}`;
  const rng = mulberry32(hashSeed(dup.id));
  const pin = {
    ...basePin,
    id: dup.id,
    title: dup.title,
    creatorId: dup.creatorId,
    creatorName: CREATORS.find((c) => c.id === dup.creatorId).name,
    creatorHandle: CREATORS.find((c) => c.id === dup.creatorId).handle,
    image: { ...basePin.image, family: `fam-${basePin.id}` },
    createdAt: Date.now() - Math.round(rng() * 2.5 * 86400000),
    editorial: false,
    stats: {
      views: Math.round(basePin.stats.views * 0.3),
      saves: Math.round(basePin.stats.saves * 0.25),
      likes: Math.round(basePin.stats.likes * 0.25)
    }
  };
  pins.push(pin);
}

const moreReport = JSON.parse(await readFile(path.join(ROOT, 'scripts', 'corpus', 'more.json'), 'utf8'));
const extraPins = [];
const extraTopicCount = {};
let extraIdx = 142;
for (const entry of moreReport) {
  const id = 'p-' + String(extraIdx++).padStart(3, '0');
  const rawFile = path.join(RAW, 'more', entry.file);
  const hasRaw = await fileExists(rawFile);
  const fallbackWebp = path.join(OUT, `${id}-960.webp`);
  const sourceFile = hasRaw ? rawFile : fallbackWebp;
  if (!hasRaw && !(await fileExists(fallbackWebp))) {
    throw new Error(`missing more entry ${entry.file} (neither raw nor ${fallbackWebp} exists)`);
  }
  const visual = await computeVisual(sourceFile);
  const topic = entry.topic;
  const topicCount = perTopicCount[topic] ?? 0;
  perTopicCount[topic] = topicCount + 1;
  const pool = CREATOR_BY_TOPIC[topic];
  if (!pool) throw new Error(`no creators for topic ${topic}`);
  const creatorId = pool[topicCount % pool.length];
  const creator = CREATORS.find((c) => c.id === creatorId);

  const rng = mulberry32(hashSeed('more' + entry.file));
  const width = 960;
  const height = Math.round((visual.meta.height / visual.meta.width) * width);

  if (hasRaw) {
    await sharp(rawFile).resize({ width: 480 }).webp({ quality: 74 }).toFile(path.join(OUT, `${id}-480.webp`));
    await sharp(rawFile).resize({ width: 960 }).webp({ quality: 78 }).toFile(path.join(OUT, `${id}-960.webp`));
  }

  const views = Math.round(700 + rng() * 22000);
  const saves = Math.round(views * (0.015 + rng() * 0.06));
  const likes = Math.round(saves * (1.4 + rng() * 1.8));
  const daysAgo = rng() < 0.2 ? rng() * 2.6 : 3.2 + rng() * 18;
  const topicOrdinal = extraTopicCount[topic] ?? 0;
  extraTopicCount[topic] = topicOrdinal + 1;
  const description = DESCRIPTIONS[topic][topicOrdinal % DESCRIPTIONS[topic].length];
  const rawTitle = (entry.title ?? '')
    .replace(/\s*\((?:\d{4}[^)]*|[^)]*\bcropped\b[^)]*|[^)]*\bphoto\b[^)]*)\)/gi, '')
    .replace(/\bunsplash\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const title = rawTitle || `${topic.charAt(0).toUpperCase() + topic.slice(1)} Study`;
  const tags = [...paletteTags(visual.avg), ...TOPIC_TAGS[topic]].slice(0, 4);

  const pin = {
    id,
    title,
    description,
    topic,
    styleTags: tags,
    creatorId,
    creatorName: creator.name,
    creatorHandle: creator.handle,
    image: {
      base: `/pins/${id}-`,
      widths: [480, 960],
      width,
      height,
      aspect: width / height,
      dominant: visual.dominant,
      lqip: visual.lqip,
      dhash: visual.dhash,
      embedding: visual.embedding,
      family: null
    },
    createdAt: Date.now() - Math.round(daysAgo * 86400000),
    editorial: hashSeed(entry.file) % 13 === 0,
    stats: { views, saves, likes }
  };
  pins.push(pin);
  extraPins.push(pin);
  if (extraPins.length % 60 === 0) process.stdout.write('.');
}

pins.sort((a, b) => b.createdAt - a.createdAt);

const EXTRA_CALIBRATION_TOPICS = ['portraits', 'travel', 'wildlife', 'night', 'desert', 'water'];
const calibration = [
  ...CALIBRATION_INDICES.map((idx) => pinsByIdx[idx].id),
  ...EXTRA_CALIBRATION_TOPICS.map((topic) => extraPins.find((pin) => pin.topic === topic)?.id).filter(Boolean)
];
const creators = CREATORS.map((c) => ({
  ...c,
  followers: 1200 + (hashSeed(c.id) % 48000)
}));

await writeFile(path.join(DATA, 'pins.json'), JSON.stringify({ generatedAt: Date.now(), pins }, null, 0));
await writeFile(path.join(DATA, 'creators.json'), JSON.stringify({ creators }, null, 2));
await writeFile(path.join(DATA, 'calibration.json'), JSON.stringify({ pinIds: calibration }, null, 2));

const topicCounts = pins.reduce((acc, p) => ({ ...acc, [p.topic]: (acc[p.topic] ?? 0) + 1 }), {});
console.log(`\n${pins.length} pins (${DUPLICATES.length} duplicates), ${creators.length} creators`);
console.log(topicCounts);
console.log(`${pins.filter((p) => Date.now() - p.createdAt < 72 * 3600 * 1000).length} fresh pins`);
