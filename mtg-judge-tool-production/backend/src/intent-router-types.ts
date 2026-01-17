/**
 * Intent Router Types
 * 
 * Comprehensive types for the modular intent routing system.
 * These types flow through: Analyzer → Router → Handler → Response
 */

// ============================================================================
// INTENT KIND TAXONOMY
// ============================================================================

export type IntentKind =
  | 'CombatResolution'   // explicit attackers/blockers with P/T
  | 'KeywordRules'       // flying vs reach, deathtouch vs indestructible
  | 'CardRules'          // how does [Card Name] work?
  | 'CardInteraction'    // [Card A] + [Card B], what happens?
  | 'StackTiming'        // respond / in response / priority / stack
  | 'ZoneReplacement'    // dies vs exile / RIP vs Dredge / replacement effects
  | 'GeneralRules'       // layers, SBAs, priority, phases
  | 'NonRules';          // deckbuilding, strategy, memes

// ============================================================================
// NORMALIZED QUESTION
// ============================================================================

export interface NormalizedQuestion {
  raw: string;           // Original question
  cleaned: string;       // Trimmed, normalized whitespace
  tokens: string[];      // Split by space
  lower: string;         // Lowercase for matching
}

// ============================================================================
// DETECTED KEYWORDS
// ============================================================================

export interface DetectedKeywords {
  keywords: string[];       // ['flying', 'deathtouch', 'lifelink']
  abilities: string[];      // 'triggered ability', 'replacement effect', etc.
  zones: string[];          // ['graveyard', 'battlefield']
  timingWords: string[];    // ['in response', 'stack', 'priority']
  powerToughness: string[]; // ['2/2', '6/6']
  
  // NEW: Structured signals from keyword-hints.ts
  ruleTopics: string[];     // ['replacement', 'SBA', 'trigger', 'combat']
  intentHints: string[];    // ['ZoneReplacement', 'CombatResolution', etc.]
}

// ============================================================================
// CARD MENTION
// ============================================================================

export interface CardMention {
  rawText: string;
  canonicalGuess?: string;
  controllerHint?: 'me' | 'opponent' | 'unspecified';
  zoneHint?: 'battlefield' | 'hand' | 'graveyard' | 'library' | 'exile' | 'unspecified';
}

// ============================================================================
// ANALYZER RESULT
// ============================================================================

export interface AnalyzerResult {
  normalized: NormalizedQuestion;
  detected: DetectedKeywords;
  cardMentions: CardMention[];
  // Embed the old NLIntent for compatibility during migration
  nlIntent?: any;
}

// ============================================================================
// COMBAT HINT
// ============================================================================

export interface CombatHint {
  attackers: Array<{
    power: number;
    toughness: number;
    keywords: string[];
    name?: string;
  }>;
  blockers: Array<{
    attackerIndex: number;
    creatures: Array<{
      power: number;
      toughness: number;
      keywords: string[];
      name?: string;
    }>;
  }>;
}

// ============================================================================
// ROUTED INTENT
// ============================================================================

export interface RoutedIntent {
  kind: IntentKind;
  confidence: number;
  
  // Canonical card list
  cards: CardMention[];
  
  // For CombatResolution
  combatHint?: CombatHint;
  
  // For StackTiming / ZoneReplacement
  timingContext?: string[];
  zoneContext?: string[];
  
  // Raw analyzer result for debugging
  analyzer: AnalyzerResult;
  
  // Why this routing was chosen
  routingReason?: string;
}

// ============================================================================
// HANDLER RESULT
// ============================================================================

export interface HandlerResult {
  success: boolean;
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text?: string; relevance?: string }>;
  trace?: string[];
  data?: any;
}

// ============================================================================
// KEYWORD CONSTANTS
// ============================================================================

export const COMBAT_KEYWORDS = [
  'flying', 'reach', 'deathtouch', 'lifelink', 'first strike', 'double strike',
  'indestructible', 'trample', 'hexproof', 'shroud', 'ward', 'protection',
  'vigilance', 'haste', 'menace', 'defender', 'flash', 'infect', 'wither'
] as const;

// NOTE: FAMOUS_CARDS has been replaced by card-database.ts
// Use detectCardsInText() from card-database.ts instead

// ============================================================================
// TYPE GUARDS
// ============================================================================

export function isValidIntentKind(kind: string): kind is IntentKind {
  return [
    'CombatResolution', 'KeywordRules', 'CardRules', 'CardInteraction',
    'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules'
  ].includes(kind);
}
