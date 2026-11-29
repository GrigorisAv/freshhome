/**
 * Deterministic keyword categorizer for shopping-list and inventory items.
 * Works on Greek (with or without accents) and English names. Household
 * catalog entries override this once a user confirms a category.
 */
import type { ProductCategory } from './domain.js';
import { normalizeText } from './text.js';

const KEYWORDS: Array<[ProductCategory, string[]]> = [
  [
    'FROZEN',
    ['ΚΑΤΕΨΥΓΜΕΝ', 'ΠΑΓΩΤΟ', 'FROZEN', 'ICE CREAM', 'ΜΠΙΖΕΛΙΑ ΚΑΤΕΨ', 'ΠΙΤΣΑ ΚΑΤΕΨ'],
  ],
  [
    'DAIRY',
    ['ΓΑΛΑ', 'ΓΙΑΟΥΡΤ', 'ΤΥΡΙ', 'ΦΕΤΑ', 'ΚΑΣΕΡΙ', 'ΓΡΑΒΙΕΡΑ', 'ΒΟΥΤΥΡΟ', 'ΚΡΕΜΑ ΓΑΛΑΚΤΟΣ', 'ΑΥΓ', 'ΜΥΖΗΘΡΑ', 'ΑΝΘΟΤΥΡΟ',
      'MILK', 'YOGURT', 'YOGHURT', 'CHEESE', 'BUTTER', 'CREAM', 'EGG', 'FETA', 'KEFIR', 'ΚΕΦΙΡ'],
  ],
  [
    'MEAT_FISH',
    ['ΚΡΕΑΣ', 'ΚΟΤΟΠΟΥΛ', 'ΜΟΣΧΑΡ', 'ΧΟΙΡΙΝ', 'ΑΡΝΙ', 'ΚΙΜΑ', 'ΛΟΥΚΑΝΙΚ', 'ΜΠΙΦΤΕΚ', 'ΨΑΡ', 'ΣΟΛΟΜ', 'ΤΟΝΟ', 'ΓΑΡΙΔ',
      'ΚΑΛΑΜΑΡ', 'ΧΤΑΠΟΔ', 'ΜΠΕΙΚΟΝ', 'ΖΑΜΠΟΝ', 'ΓΑΛΟΠΟΥΛ',
      'MEAT', 'CHICKEN', 'BEEF', 'PORK', 'LAMB', 'MINCE', 'SAUSAGE', 'FISH', 'SALMON', 'TUNA', 'SHRIMP', 'BACON', 'HAM', 'TURKEY'],
  ],
  [
    'BAKERY',
    ['ΨΩΜ', 'ΦΡΥΓΑΝΙ', 'ΚΟΥΛΟΥΡ', 'ΠΙΤΑ', 'ΚΡΟΥΑΣΑΝ', 'ΤΟΣΤ', 'ΑΡΤΟΣ', 'ΤΣΟΥΡΕΚ', 'ΚΕΙΚ',
      'BREAD', 'TOAST', 'BAGUETTE', 'CROISSANT', 'BUN', 'ROLLS', 'CAKE'],
  ],
  [
    'BEVERAGES',
    ['ΧΥΜΟ', 'ΝΕΡΟ', 'ΑΝΑΨΥΚΤ', 'ΚΡΑΣΙ', 'ΜΠΥΡΑ', 'ΚΑΦΕ', 'ΤΣΑΙ', 'ΣΟΔΑ', 'ΠΟΡΤΟΚΑΛΑΔΑ', 'ΛΕΜΟΝΑΔΑ',
      'JUICE', 'WATER', 'SODA', 'COLA', 'WINE', 'BEER', 'COFFEE', 'TEA'],
  ],
  [
    'PRODUCE',
    ['ΦΡΟΥΤ', 'ΛΑΧΑΝΙΚ', 'ΜΗΛ', 'ΜΠΑΝΑΝ', 'ΠΟΡΤΟΚΑΛ', 'ΛΕΜΟΝ', 'ΝΤΟΜΑΤ', 'ΑΓΓΟΥΡ', 'ΠΑΤΑΤ', 'ΚΡΕΜΜΥΔ', 'ΣΚΟΡΔ', 'ΜΑΡΟΥΛ',
      'ΚΑΡΟΤ', 'ΠΙΠΕΡΙ', 'ΚΟΛΟΚΥΘ', 'ΜΕΛΙΤΖΑΝ', 'ΣΤΑΦΥΛ', 'ΦΡΑΟΥΛ', 'ΑΧΛΑΔ', 'ΡΟΔΑΚΙΝ', 'ΚΑΡΠΟΥΖ', 'ΠΕΠΟΝ', 'ΣΠΑΝΑΚ',
      'ΜΑΪΝΤΑΝ', 'ΜΑΙΝΤΑΝ', 'ΑΝΗΘ', 'ΑΒΟΚΑΝΤ', 'ΜΑΝΙΤΑΡ', 'ΜΠΡΟΚΟΛ', 'ΛΑΧΑΝΟ',
      'FRUIT', 'VEGETABLE', 'APPLE', 'BANANA', 'ORANGE', 'LEMON', 'TOMATO', 'CUCUMBER', 'POTATO', 'ONION', 'GARLIC',
      'LETTUCE', 'CARROT', 'PEPPER', 'ZUCCHINI', 'GRAPE', 'STRAWBERR', 'PEAR', 'SPINACH', 'AVOCADO', 'MUSHROOM', 'BROCCOLI'],
  ],
  [
    'CLEANING',
    ['ΑΠΟΡΡΥΠΑΝΤ', 'ΚΑΘΑΡΙΣΤ', 'ΧΛΩΡΙΝ', 'ΜΑΛΑΚΤΙΚ', 'ΣΦΟΥΓΓΑΡ', 'ΣΑΚΟΥΛΕΣ ΑΠΟΡΡ', 'ΧΑΡΤΙ ΚΟΥΖΙΝΑΣ', 'ΥΓΡΟ ΠΙΑΤΩΝ', 'ΤΑΜΠΛΕΤΕΣ',
      'DETERGENT', 'BLEACH', 'CLEANER', 'SOFTENER', 'SPONGE', 'DISH SOAP', 'BIN BAGS', 'PAPER TOWEL'],
  ],
  [
    'PERSONAL_CARE',
    ['ΣΑΜΠΟΥΑΝ', 'ΣΑΠΟΥΝ', 'ΟΔΟΝΤΟΚΡΕΜ', 'ΟΔΟΝΤΟΒΟΥΡΤΣ', 'ΑΠΟΣΜΗΤΙΚ', 'ΧΑΡΤΙ ΥΓΕΙΑΣ', 'ΞΥΡΑΦ', 'ΑΦΡΟΛΟΥΤΡ', 'ΚΡΕΜΑ ΧΕΡΙΩΝ',
      'ΜΑΝΤΗΛΑΚ', 'ΠΑΝΕΣ', 'SHAMPOO', 'SOAP', 'TOOTHPASTE', 'TOOTHBRUSH', 'DEODORANT', 'TOILET PAPER', 'RAZOR', 'SHOWER GEL',
      'TISSUES', 'DIAPERS', 'CONDITIONER'],
  ],
  [
    'PANTRY',
    ['ΖΥΜΑΡΙΚ', 'ΜΑΚΑΡΟΝ', 'ΣΠΑΓΓΕΤ', 'ΡΥΖΙ', 'ΑΛΕΥΡ', 'ΖΑΧΑΡ', 'ΑΛΑΤΙ', 'ΛΑΔΙ', 'ΕΛΑΙΟΛΑΔ', 'ΞΥΔΙ', 'ΔΗΜΗΤΡΙΑΚ', 'ΦΑΚΕΣ',
      'ΦΑΣΟΛ', 'ΡΕΒΥΘ', 'ΚΟΝΣΕΡΒ', 'ΣΑΛΤΣΑ', 'ΜΕΛΙ', 'ΜΑΡΜΕΛΑΔ', 'ΣΟΚΟΛΑΤ', 'ΜΠΙΣΚΟΤ', 'ΠΑΤΑΤΑΚ', 'ΚΡΑΚΕΡ', 'ΒΡΩΜΗ', 'ΜΠΑΧΑΡ',
      'PASTA', 'SPAGHETTI', 'RICE', 'FLOUR', 'SUGAR', 'SALT', 'OIL', 'VINEGAR', 'CEREAL', 'LENTIL', 'BEANS', 'CHICKPEA',
      'CANNED', 'SAUCE', 'HONEY', 'JAM', 'CHOCOLATE', 'BISCUIT', 'COOKIE', 'CHIPS', 'CRACKER', 'OATS', 'SPICE'],
  ],
];

const NORMALIZED: Array<[ProductCategory, string[]]> = KEYWORDS.map(([c, words]) => [c, words.map(normalizeText)]);

export function categorizeProductName(name: string): ProductCategory {
  const n = normalizeText(name);
  if (!n) return 'OTHER';
  // Prefer the earliest, longest keyword hit so «παγωτό γάλακτος» → FROZEN and «χυμός πορτοκάλι» → BEVERAGES.
  let best: { category: ProductCategory; index: number; length: number } | null = null;
  for (const [category, words] of NORMALIZED) {
    for (const w of words) {
      const index = n.indexOf(w);
      if (index === -1) continue;
      // Keyword must start at a word boundary.
      if (index > 0 && /[A-ZΑ-Ω0-9]/.test(n[index - 1]!)) continue;
      if (!best || index < best.index || (index === best.index && w.length > best.length)) {
        best = { category, index, length: w.length };
      }
    }
  }
  return best?.category ?? 'OTHER';
}
