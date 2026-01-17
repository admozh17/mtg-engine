/**
 * Smart Card Detector
 * 
 * CD20: Intelligent card name detection using multiple sources:
 * 1. User aliases (highest priority)
 * 2. KNOWN_CARD_NAMES (fast path for ~60 common cards)
 * 3. COMMON_ALIASES (shorthand mappings)
 * 4. EXPANDED_CARD_DICTIONARY (comprehensive 30k+ card lookup)
 * 5. Fuzzy matching (optional, final fallback)
 * 
 * Key Design:
 * - Fast path for common cards (O(1) Set lookup)
 * - Comprehensive fallback (O(n) but with early exit)
 * - Case-insensitive matching
 * - Word boundary aware (avoids partial matches)
 */

import { IntentKind } from '../core/types';
import { CARD_DOMAIN_DICTIONARY } from './verb-based-detector';

// ============================================================================
// TYPES
// ============================================================================

export interface DetectedCard {
  /** Normalized card name */
  name: string;
  
  /** Original text that matched */
  matchedText: string;
  
  /** How the card was detected */
  source: 'user-alias' | 'known-cards' | 'common-alias' | 'dictionary' | 'fuzzy';
  
  /** Confidence in the match (1.0 for exact, lower for fuzzy) */
  confidence: number;
  
  /** Associated intent domains (if known) */
  domains?: IntentKind[];
}

export interface CardDetectionResult {
  /** All detected cards */
  cards: DetectedCard[];
  
  /** Just the card names (for backward compatibility) */
  cardNames: string[];
  
  /** Cards that have associated domains */
  cardsWithDomains: Map<string, IntentKind[]>;
  
  /** Detection statistics */
  stats: {
    fromUserAlias: number;
    fromKnownCards: number;
    fromCommonAlias: number;
    fromDictionary: number;
    fromFuzzy: number;
    totalDetected: number;
  };
}

export interface SmartCardDetectorConfig {
  /** Enable fuzzy matching as final fallback */
  enableFuzzyMatching: boolean;
  
  /** Maximum Levenshtein distance for single-word cards */
  fuzzyThresholdSingleWord: number;
  
  /** Maximum Levenshtein distance for multi-word cards */
  fuzzyThresholdMultiWord: number;
  
  /** Minimum confidence for fuzzy matches */
  fuzzyMinConfidence: number;
  
  /** Maximum cards to detect (performance limit) */
  maxCardsToDetect: number;
  
  /** Enable debug logging */
  debug: boolean;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: SmartCardDetectorConfig = {
  enableFuzzyMatching: false, // Off by default for performance
  fuzzyThresholdSingleWord: 1,
  fuzzyThresholdMultiWord: 2,
  fuzzyMinConfidence: 0.7,
  maxCardsToDetect: 20,
  debug: false
};

// ============================================================================
// KNOWN CARD NAMES (Fast Path - ~60 Common Cards)
// ============================================================================

export const KNOWN_CARD_NAMES = new Set([
  // Common spells
  'lightning bolt', 'giant growth', 'shock', 'counterspell',
  'wrath of god', 'path to exile', 'swords to plowshares',
  
  // Layer cards (high priority for rules questions)
  'blood moon', 'humility', 'opalescence', 'urborg',
  'urborg, tomb of yawgmoth', 'dryad of the ilysian grove',
  "painter's servant", 'dress down', 'godhead of awe',
  'yixlid jailer', 'enchanted evening', 'mycosynth lattice',
  'overwhelming splendor', 'living plane', 'kormus bell',
  'life and limb',
  
  // Replacement effect cards
  'rest in peace', 'leyline of the void', "grafdigger's cage",
  "yawgmoth's will", 'underworld breach', 'anafenza',
  'anafenza, the foremost', 'dauthi voidwalker', 'planar void',
  'samurai of the pale curtain', 'wheel of sun and moon',
  
  // Trigger cards
  'blood artist', 'zulaport cutthroat', 'cruel celebrant',
  'panharmonicon', 'yarok', 'yarok, the desecrated', 'teysa karlov',
  
  // Blink/Flicker cards
  'flickerwisp', 'ephemerate', 'cloudshift', 'restoration angel',
  'thassa, deep-dwelling', "conjurer's closet", 'ghostly flicker',
  'yorion', 'yorion, sky nomad',
  
  // Stack/Timing cards
  'aether vial', 'teferi, mage of zhalfir', 'teferi, time raveler',
  'grand abolisher', 'city of solitude', 'drannith magistrate',
  'void mirror', 'counterbalance', 'isochron scepter',
  
  // Popular cards
  'collected company', 'chord of calling', 'birthing pod',
  'thoughtseize', 'inquisition of kozilek', 'duress',
  'tarmogoyf', 'snapcaster mage', 'dark confidant',
  'jace, the mind sculptor', 'liliana of the veil',
  "uro, titan of nature's wrath", 'oko, thief of crowns',
  'mulldrifter', 'thragtusk', 'siege rhino',
  'force of will', 'force of negation', 'pact of negation',
  'chalice of the void', 'trinisphere', 'ensnaring bridge',
  'solitude', 'fury', 'grief', 'endurance', 'subtlety',
  "death's shadow", 'scourge of the skyclaves', 'murktide regent',
  
  // Meme/common reference cards
  'storm crow', 'colossal dreadmaw', 'grizzly bears',
  'serra angel', 'shivan dragon', 'dark ritual',
  'llanowar elves', 'birds of paradise', 'noble hierarch'
]);

// ============================================================================
// COMMON ALIASES (Shorthand → Full Name)
// ============================================================================

export const COMMON_ALIASES: Record<string, string> = {
  // Graveyard hate
  'rip': 'rest in peace',
  'leyline': 'leyline of the void',
  'cage': "grafdigger's cage",
  
  // Layer cards
  'moon': 'blood moon',
  'dryad': 'dryad of the ilysian grove',
  'painter': "painter's servant",
  
  // Pod combo
  'pod': 'birthing pod',
  'finks': 'kitchen finks',
  'redcap': 'murderous redcap',
  
  // Common shorthand
  'bolt': 'lightning bolt',
  'path': 'path to exile',
  'push': 'fatal push',
  'swords': 'swords to plowshares',
  'wrath': 'wrath of god',
  'damnation': 'damnation',
  'goyf': 'tarmogoyf',
  'snap': 'snapcaster mage',
  'bob': 'dark confidant',
  'jace': 'jace, the mind sculptor',
  'lili': 'liliana of the veil',
  'uro': "uro, titan of nature's wrath",
  'oko': 'oko, thief of crowns',
  'fow': 'force of will',
  'fon': 'force of negation',
  'chalice': 'chalice of the void',
  'bridge': 'ensnaring bridge',
  'vial': 'aether vial',
  'coco': 'collected company',
  'chord': 'chord of calling',
  
  // Pitch elementals
  'solitude': 'solitude',
  'fury': 'fury',
  'grief': 'grief',
  'endurance': 'endurance',
  'subtlety': 'subtlety',
  
  // Blink
  'flicker': 'flickerwisp',
  'ephemerate': 'ephemerate',
  'resto': 'restoration angel',
  
  // Triggers
  'artist': 'blood artist',
  'zulaport': 'zulaport cutthroat',
  'pan': 'panharmonicon',
  'yarok': 'yarok, the desecrated',
  
  // Common abbreviations
  'cmc': 'mana value',
  'etb': 'enters the battlefield',
  'ltb': 'leaves the battlefield',
  't3feri': 'teferi, time raveler',
  '3feri': 'teferi, time raveler'
};

// ============================================================================
// EXPANDED CARD DICTIONARY
// Re-export from verb-based-detector for centralized access
// This is the 30k+ card dictionary
// ============================================================================

export const EXPANDED_CARD_DICTIONARY = CARD_DOMAIN_DICTIONARY;

// ============================================================================
// SMART CARD DETECTOR CLASS
// ============================================================================

export class SmartCardDetector {
  private config: SmartCardDetectorConfig;
  private normalizedDictionary: Map<string, string> = new Map();
  private dictionaryBuilt = false;
  
  constructor(config: Partial<SmartCardDetectorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  // --------------------------------------------------------------------------
  // MAIN DETECTION
  // --------------------------------------------------------------------------
  
  /**
   * Detect card names in text using all available sources
   */
  detect(
    text: string,
    userAliases?: Record<string, string>
  ): CardDetectionResult {
    const cards: DetectedCard[] = [];
    const seen = new Set<string>();
    const normalizedText = this.normalizeText(text);
    
    const stats = {
      fromUserAlias: 0,
      fromKnownCards: 0,
      fromCommonAlias: 0,
      fromDictionary: 0,
      fromFuzzy: 0,
      totalDetected: 0
    };
    
    // Build dictionary index if needed
    if (!this.dictionaryBuilt) {
      this.buildNormalizedDictionary();
    }
    
    // 1. Check user aliases (highest priority)
    if (userAliases) {
      for (const [alias, cardName] of Object.entries(userAliases)) {
        const normalizedAlias = this.normalizeText(alias);
        if (normalizedText.includes(normalizedAlias) && !seen.has(cardName)) {
          cards.push({
            name: cardName,
            matchedText: alias,
            source: 'user-alias',
            confidence: 1.0,
            domains: EXPANDED_CARD_DICTIONARY[cardName.toLowerCase()]
          });
          seen.add(cardName);
          stats.fromUserAlias++;
        }
      }
    }
    
    // 2. Check KNOWN_CARD_NAMES (fast path)
    for (const cardName of KNOWN_CARD_NAMES) {
      if (seen.has(cardName)) continue;
      if (this.matchesWordBoundary(normalizedText, cardName)) {
        cards.push({
          name: cardName,
          matchedText: cardName,
          source: 'known-cards',
          confidence: 1.0,
          domains: EXPANDED_CARD_DICTIONARY[cardName]
        });
        seen.add(cardName);
        stats.fromKnownCards++;
      }
      
      // Check max cards limit
      if (cards.length >= this.config.maxCardsToDetect) break;
    }
    
    // 3. Check COMMON_ALIASES
    for (const [alias, cardName] of Object.entries(COMMON_ALIASES)) {
      if (seen.has(cardName)) continue;
      if (this.matchesWordBoundary(normalizedText, alias)) {
        cards.push({
          name: cardName,
          matchedText: alias,
          source: 'common-alias',
          confidence: 1.0,
          domains: EXPANDED_CARD_DICTIONARY[cardName]
        });
        seen.add(cardName);
        stats.fromCommonAlias++;
      }
      
      if (cards.length >= this.config.maxCardsToDetect) break;
    }
    
    // 4. Check EXPANDED_CARD_DICTIONARY (comprehensive search)
    // Only if we haven't found enough cards yet
    if (cards.length < 5) {
      for (const [normalizedCard, originalCard] of this.normalizedDictionary) {
        if (seen.has(originalCard)) continue;
        if (this.matchesWordBoundary(normalizedText, normalizedCard)) {
          cards.push({
            name: originalCard,
            matchedText: normalizedCard,
            source: 'dictionary',
            confidence: 1.0,
            domains: EXPANDED_CARD_DICTIONARY[originalCard]
          });
          seen.add(originalCard);
          stats.fromDictionary++;
        }
        
        if (cards.length >= this.config.maxCardsToDetect) break;
      }
    }
    
    // 5. Fuzzy matching (optional, final fallback)
    if (this.config.enableFuzzyMatching && cards.length === 0) {
      const fuzzyMatches = this.fuzzyMatch(normalizedText, seen);
      for (const match of fuzzyMatches) {
        cards.push(match);
        stats.fromFuzzy++;
        
        if (cards.length >= this.config.maxCardsToDetect) break;
      }
    }
    
    stats.totalDetected = cards.length;
    
    // Debug logging
    if (this.config.debug && cards.length > 0) {
      console.log(`[SmartCardDetector] Found ${cards.length} cards:`, 
        cards.map(c => `${c.name} (${c.source})`));
    }
    
    // Build cardsWithDomains map
    const cardsWithDomains = new Map<string, IntentKind[]>();
    for (const card of cards) {
      if (card.domains && card.domains.length > 0) {
        cardsWithDomains.set(card.name, card.domains);
      }
    }
    
    return {
      cards,
      cardNames: cards.map(c => c.name),
      cardsWithDomains,
      stats
    };
  }
  
  /**
   * Simple card name extraction (backward compatible)
   */
  extractCardNames(
    text: string,
    userAliases?: Record<string, string>
  ): string[] {
    return this.detect(text, userAliases).cardNames;
  }
  
  // --------------------------------------------------------------------------
  // NORMALIZATION
  // --------------------------------------------------------------------------
  
  private normalizeText(text: string): string {
    return text
      .toLowerCase()
      .replace(/['']/g, "'")
      .replace(/[""]/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  private buildNormalizedDictionary(): void {
    for (const cardName of Object.keys(EXPANDED_CARD_DICTIONARY)) {
      const normalized = this.normalizeText(cardName);
      this.normalizedDictionary.set(normalized, cardName);
    }
    this.dictionaryBuilt = true;
  }
  
  // --------------------------------------------------------------------------
  // MATCHING
  // --------------------------------------------------------------------------
  
  /**
   * Check if card name matches with word boundaries
   * Avoids partial matches like "art" matching "blood artist"
   */
  private matchesWordBoundary(text: string, cardName: string): boolean {
    // Escape special regex characters in card name
    const escaped = cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`\\b${escaped}\\b`, 'i');
    return pattern.test(text);
  }
  
  // --------------------------------------------------------------------------
  // FUZZY MATCHING
  // --------------------------------------------------------------------------
  
  /**
   * Fuzzy match against dictionary using Levenshtein distance
   */
  private fuzzyMatch(
    text: string,
    seen: Set<string>
  ): DetectedCard[] {
    const matches: DetectedCard[] = [];
    const words = text.split(/\s+/);
    
    // Try matching word sequences
    for (let i = 0; i < words.length; i++) {
      // Single word
      const singleWord = words[i];
      if (singleWord.length >= 3) {
        const match = this.findFuzzyMatch(singleWord, 1, seen);
        if (match) matches.push(match);
      }
      
      // Two-word combinations
      if (i < words.length - 1) {
        const twoWords = `${words[i]} ${words[i + 1]}`;
        const match = this.findFuzzyMatch(twoWords, 2, seen);
        if (match) matches.push(match);
      }
      
      // Three-word combinations
      if (i < words.length - 2) {
        const threeWords = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
        const match = this.findFuzzyMatch(threeWords, 3, seen);
        if (match) matches.push(match);
      }
    }
    
    return matches;
  }
  
  private findFuzzyMatch(
    text: string,
    wordCount: number,
    seen: Set<string>
  ): DetectedCard | null {
    const threshold = wordCount === 1 
      ? this.config.fuzzyThresholdSingleWord 
      : this.config.fuzzyThresholdMultiWord;
    
    let bestMatch: { card: string; distance: number } | null = null;
    
    for (const [normalized, original] of this.normalizedDictionary) {
      if (seen.has(original)) continue;
      
      // Only compare similar length strings
      if (Math.abs(normalized.length - text.length) > threshold * 2) continue;
      
      const distance = this.levenshteinDistance(text, normalized);
      if (distance <= threshold) {
        if (!bestMatch || distance < bestMatch.distance) {
          bestMatch = { card: original, distance };
        }
      }
    }
    
    if (bestMatch) {
      const confidence = 1 - (bestMatch.distance / Math.max(text.length, 1));
      if (confidence >= this.config.fuzzyMinConfidence) {
        return {
          name: bestMatch.card,
          matchedText: text,
          source: 'fuzzy',
          confidence,
          domains: EXPANDED_CARD_DICTIONARY[bestMatch.card]
        };
      }
    }
    
    return null;
  }
  
  /**
   * Calculate Levenshtein distance between two strings
   */
  private levenshteinDistance(a: string, b: string): number {
    const matrix: number[][] = [];
    
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1, // substitution
            matrix[i][j - 1] + 1,     // insertion
            matrix[i - 1][j] + 1      // deletion
          );
        }
      }
    }
    
    return matrix[b.length][a.length];
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  updateConfig(config: Partial<SmartCardDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  getConfig(): SmartCardDetectorConfig {
    return { ...this.config };
  }
  
  /**
   * Add a card to the known cards set
   */
  addKnownCard(cardName: string): void {
    KNOWN_CARD_NAMES.add(cardName.toLowerCase());
  }
  
  /**
   * Add an alias
   */
  addAlias(alias: string, cardName: string): void {
    COMMON_ALIASES[alias.toLowerCase()] = cardName.toLowerCase();
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createSmartCardDetector(
  config?: Partial<SmartCardDetectorConfig>
): SmartCardDetector {
  return new SmartCardDetector(config);
}

// ============================================================================
// SINGLETON INSTANCE (for easy import)
// ============================================================================

let defaultDetector: SmartCardDetector | null = null;

export function getSmartCardDetector(): SmartCardDetector {
  if (!defaultDetector) {
    defaultDetector = new SmartCardDetector();
  }
  return defaultDetector;
}

/**
 * Quick card detection (uses default detector)
 */
export function detectCards(
  text: string,
  userAliases?: Record<string, string>
): CardDetectionResult {
  return getSmartCardDetector().detect(text, userAliases);
}

/**
 * Quick card name extraction (backward compatible)
 */
export function extractCardNames(
  text: string,
  userAliases?: Record<string, string>
): string[] {
  return getSmartCardDetector().extractCardNames(text, userAliases);
}
