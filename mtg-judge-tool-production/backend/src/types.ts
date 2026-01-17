/**
 * MTG Rules Judge Backend Types
 * 
 * This file contains all type definitions for the backend.
 * The EngineResponse type is the contract with the frontend - DO NOT CHANGE IT.
 */

// ============================================================================
// FRONTEND CONTRACT - EngineResponse (DO NOT MODIFY)
// ============================================================================

export interface RuleCitation {
  rule: string;                // e.g., "CR 702.2"
  text: string;                // Rule explanation text
  relevance?: 'primary' | 'supporting' | 'related';
}

export interface EngineResponse {
  success?: boolean;
  answer: string;
  explanation: string[];
  citations: RuleCitation[];
  boardStateAfter?: any;
  suggestions?: string[];
  trace?: string[];
  debug?: {
    ollamaRawResponse?: string;
    ollamaParsedJSON?: any;
    semanticParseResult?: any;
    validationResult?: any;
    combatScenario?: any;
    nlIntent?: any;
    engineRequest?: any;
    lifeChanges?: {
      activePlayer: number;
      defendingPlayer: number;
    };
    directParse?: boolean;
    method?: string;
    rawQuestion?: string;
    buildWarnings?: string[];
  };
}

// ============================================================================
// NL INTENT - What Ollama outputs (semantic, flexible)
// ============================================================================

export type NLIntentKind =
  | 'combat'
  | 'keyword'
  | 'targeting'
  | 'rules'
  | 'layers'
  | 'interaction'
  | 'unknown';

export interface NLCardMention {
  rawText: string;                 // e.g., "2/2 creature", "humility"
  canonicalGuess?: string;         // e.g., "Humility" (LLM's best guess)
  controllerHint?: 'me' | 'opponent' | 'unspecified';
  zoneHint?: 'battlefield' | 'hand' | 'graveyard' | 'stack' | 'library' | 'unspecified';
}

export interface NLCombatHint {
  attackers?: number[];            // indices into cardMentions
  blockers?: Record<number, number[]>; // attackerIndex -> [blockerIndex...]
}

export interface NLIntent {
  kind: NLIntentKind;
  cardMentions: NLCardMention[];
  focus?: 'what_happens' | 'who_dies' | 'damage_result' | 'is_legal' | 'how_works' | 'interaction';
  combatHint?: NLCombatHint;
  textHints?: {
    powerToughness?: string[];     // ["2/2", "3/3"]
    keywords?: string[];           // ["deathtouch", "flying"]
    ruleRefs?: string[];           // ["702.2", "510.1"]
  };
  questionText?: string;
  confidence?: number;             // 0-1
}

// ============================================================================
// ENGINE REQUEST - What the deterministic kernel sees
// ============================================================================

export interface PlayerDefinition {
  id: string;
  life?: number;
  isActive?: boolean;
}

export interface PermanentDefinition {
  id: string;
  cardId?: string;           // normalized card ID (if known)
  name: string;              // display name
  controllerId: string;
  zone: 'battlefield' | 'graveyard' | 'hand' | 'stack' | 'exile';
  power?: number;
  toughness?: number;
  counters?: Record<string, number>;
  keywords?: string[];
  damage?: number;
  tapped?: boolean;
}

export interface ScenarioDefinition {
  players: PlayerDefinition[];
  battlefield: PermanentDefinition[];
  graveyard?: PermanentDefinition[];
  hand?: PermanentDefinition[];
  stack?: any[];
}

// Simulation question types
export type SimulationQuestionType =
  | { type: 'finalCharacteristics'; objectId: string }
  | { type: 'whatDiesAfterSBAs' }
  | { type: 'explainCombatOutcome'; attackers: string[]; blockers: Record<string, string[]> }
  | { type: 'explainLayers'; objectId: string }
  | { type: 'explainInteraction'; focusObjects: string[] }
  | { type: 'legalActionsForPlayer'; playerId: string };

// Static question types
export type StaticQuestionType =
  | { type: 'cardRules'; cardIds: string[] }
  | { type: 'keywordRules'; keywords: string[] }
  | { type: 'rulesSection'; crRefs: string[] };

export interface SimulationEngineRequest {
  kind: 'Simulation';
  scenario: ScenarioDefinition;
  question: SimulationQuestionType;
}

export interface StaticEngineRequest {
  kind: 'Static';
  question: StaticQuestionType;
}

export type EngineRequest = SimulationEngineRequest | StaticEngineRequest;

// ============================================================================
// KERNEL RESULT - What the rules engine returns
// ============================================================================

export interface RuleCitationLite {
  rule: string;           // e.g., "CR 613.1f"
  note?: string;
}

export interface QAResult {
  success: boolean;
  answer: string;
  details: string[];
  citations: RuleCitationLite[];
  trace?: string[];
  data?: any;
}

// ============================================================================
// COMBAT TYPES (for fast path regex parsing)
// ============================================================================

export interface CreatureInfo {
  name?: string;
  power: number;
  toughness: number;
  keywords: string[];
  controller: 'active' | 'opponent';
  damage: number;
  tapped: boolean;
}

export interface BlockerAssignment {
  attackerIndex: number;
  blockedBy: CreatureInfo[];
}

export interface CombatScenario {
  attackers: CreatureInfo[];
  blockers: BlockerAssignment[];
  question: 'what_happens' | 'who_dies' | 'damage_result';
  phase: 'declare_attackers' | 'declare_blockers' | 'damage';
}

// ============================================================================
// VALIDATION TYPES
// ============================================================================

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  processedIntent?: ProcessedIntent;
}

export interface ProcessedIntent {
  type: 'combat' | 'keyword' | 'rules' | 'layers' | 'targeting' | 'unknown';
  data: any;
  confidence: number;
}

// ============================================================================
// SEMANTIC PARSE RESULT
// ============================================================================

export interface SemanticParseResult {
  success: boolean;
  nlIntent?: NLIntent;
  rawResponse?: string;
  error?: string;
  parseTime?: number;
}

// ============================================================================
// KEYWORD DEFINITIONS
// ============================================================================

export const COMBAT_KEYWORDS = [
  'deathtouch',
  'double strike',
  'first strike',
  'flying',
  'haste',
  'hexproof',
  'indestructible',
  'lifelink',
  'menace',
  'reach',
  'trample',
  'vigilance',
  'defender',
  'flash',
  'protection',
  'shroud',
  'wither',
  'infect'
] as const;

export type CombatKeyword = typeof COMBAT_KEYWORDS[number];

// ============================================================================
// RULES DATABASE TYPES
// ============================================================================

export interface ComprehensiveRule {
  number: string;           // "702.2a"
  text: string;            // Full rule text
  category: string;        // "Keyword Abilities"
  subcategory?: string;    // "Deathtouch"
}

// ============================================================================
// CARD DATA TYPES
// ============================================================================

export interface CardRecord {
  id: string;
  name: string;
  normalizedName: string;
  manaCost?: string;
  types: string[];
  subtypes?: string[];
  supertypes?: string[];
  power?: string;
  toughness?: string;
  oracleText?: string;
  keywords?: string[];
}
