/**
 * MTG Adaptive Router - Modular Engine Types
 * 
 * CD17: Multi-intent routing, module composition, and shared state.
 */

import { IntentKind, RuleTopic, AnalyzedQuestion } from '../core/types';

// ============================================================================
// MULTI-INTENT ROUTING
// ============================================================================

/**
 * A single intent with confidence score
 */
export interface ScoredModuleIntent {
  intent: IntentKind;
  confidence: number;
  reasons: string[];
  priority: number;  // For ordering in composition
}

/**
 * Result of multi-intent routing - can return multiple intents
 */
export interface MultiIntentResult {
  /** All intents above threshold, sorted by priority */
  intents: ScoredModuleIntent[];
  
  /** The primary (highest confidence) intent */
  primary: ScoredModuleIntent;
  
  /** Whether this is a compound query requiring multiple modules */
  isCompound: boolean;
  
  /** Detected compound pattern name, if any */
  compoundPattern?: string;
  
  /** Suggested module execution order */
  executionOrder: IntentKind[];
  
  /** Analysis that led to this result */
  analysis: AnalyzedQuestion;
  
  /** Trace of routing decisions */
  trace: MultiIntentTraceEntry[];
}

export interface MultiIntentTraceEntry {
  step: string;
  result: string;
  details?: Record<string, unknown>;
  timestamp: number;
}

// ============================================================================
// MODULE SYSTEM
// ============================================================================

/**
 * Module identifiers for symbolic reasoning
 */
export type ModuleId =
  | 'ContinuousEffects'   // Layer system, continuous effects
  | 'StateBasedActions'   // SBAs (lethal damage, legend rule, etc.)
  | 'TriggeredAbilities'  // Trigger detection and resolution
  | 'CombatResolution'    // Damage calculation, blocking
  | 'StackTiming'         // Stack mechanics, priority
  | 'ZoneTransitions'     // Zone moves, replacement effects
  | 'KeywordProcessor'    // Keyword ability handling
  | 'ManaSystem';         // Mana production and costs

/**
 * Maps IntentKind to primary ModuleId
 */
export const INTENT_TO_MODULE: Record<IntentKind, ModuleId | null> = {
  'CombatResolution': 'CombatResolution',
  'CardInteraction': 'ContinuousEffects',
  'KeywordRules': 'KeywordProcessor',
  'CardRules': 'ContinuousEffects',
  'StackTiming': 'StackTiming',
  'ZoneReplacement': 'ZoneTransitions',
  'GeneralRules': null,  // No specific module
  'NonRules': null,
  'Clarification': null
};

/**
 * Module dependency graph - modules that must run before this one
 */
export const MODULE_DEPENDENCIES: Record<ModuleId, ModuleId[]> = {
  'ContinuousEffects': [],  // Runs first
  'StateBasedActions': ['ContinuousEffects'],
  'TriggeredAbilities': ['StateBasedActions'],
  'CombatResolution': ['ContinuousEffects', 'StateBasedActions'],
  'StackTiming': ['TriggeredAbilities'],
  'ZoneTransitions': ['ContinuousEffects'],
  'KeywordProcessor': ['ContinuousEffects'],
  'ManaSystem': ['ContinuousEffects']
};

/**
 * Module execution priority (lower = runs first)
 */
export const MODULE_PRIORITY: Record<ModuleId, number> = {
  'ContinuousEffects': 1,
  'StateBasedActions': 2,
  'TriggeredAbilities': 3,
  'ZoneTransitions': 4,
  'KeywordProcessor': 5,
  'CombatResolution': 6,
  'StackTiming': 7,
  'ManaSystem': 8
};

// ============================================================================
// EVALUATED GAME STATE (Shared Between Modules)
// ============================================================================

/**
 * Creature stats after layer application
 */
export interface CreatureStats {
  power: number;
  toughness: number;
  basePower?: number;
  baseToughness?: number;
  modifiers: Array<{
    source: string;
    layer: number;
    powerMod: number;
    toughnessMod: number;
  }>;
}

/**
 * Normalized game state passed between modules
 */
export interface EvaluatedGameState {
  /** Creature power/toughness after continuous effects */
  powerToughness: Record<string, CreatureStats>;
  
  /** Active abilities on each permanent */
  abilities: Record<string, string[]>;
  
  /** Global flags (e.g., "all creatures lose abilities") */
  flags: Set<string>;
  
  /** Active continuous effects */
  continuousEffects: Array<{
    source: string;
    layer: number;
    effect: string;
    appliesTo: string[];
  }>;
  
  /** Pending triggered abilities */
  pendingTriggers: Array<{
    source: string;
    trigger: string;
    targets?: string[];
  }>;
  
  /** Pending state-based actions */
  pendingSBAs: Array<{
    type: string;
    affected: string[];
  }>;
  
  /** Combat state (if in combat) */
  combat?: {
    attackers: Record<string, { controller: string; blocked: boolean }>;
    blockers: Record<string, { blocking: string[] }>;
    damageAssignments: Record<string, number>;
  };
  
  /** Stack state */
  stack: Array<{
    id: string;
    type: 'spell' | 'ability';
    source: string;
    targets?: string[];
  }>;
  
  /** Metadata */
  metadata: {
    turnNumber?: number;
    phase?: string;
    activePlayer?: string;
    priorityPlayer?: string;
  };
}

/**
 * Create an empty evaluated game state
 */
export function createEmptyGameState(): EvaluatedGameState {
  return {
    powerToughness: {},
    abilities: {},
    flags: new Set(),
    continuousEffects: [],
    pendingTriggers: [],
    pendingSBAs: [],
    stack: [],
    metadata: {}
  };
}

// ============================================================================
// MODULE INTERFACE
// ============================================================================

/**
 * Input to a reasoning module
 */
export interface ModuleInput {
  /** The original question */
  question: string;
  
  /** Analyzed question features */
  analysis: AnalyzedQuestion;
  
  /** Current evaluated game state */
  gameState: EvaluatedGameState;
  
  /** Cards mentioned in the question */
  cards: string[];
  
  /** Keywords mentioned */
  keywords: string[];
  
  /** Additional context from previous modules */
  context: Record<string, unknown>;
}

/**
 * Output from a reasoning module
 */
export interface ModuleOutput {
  /** Module that produced this output */
  moduleId: ModuleId;
  
  /** Updated game state */
  gameState: EvaluatedGameState;
  
  /** Rulings produced by this module */
  rulings: ModuleRuling[];
  
  /** Explanation text */
  explanation: string;
  
  /** CR citations */
  citations: string[];
  
  /** Whether this module had relevant work to do */
  wasRelevant: boolean;
  
  /** Execution time in ms */
  executionTimeMs: number;
  
  /** Any errors or warnings */
  warnings: string[];
}

/**
 * A specific ruling from a module
 */
export interface ModuleRuling {
  /** Type of ruling */
  type: 'damage' | 'death' | 'ability' | 'state-change' | 'trigger' | 'prevention' | 'replacement' | 'timing' | 'sba' | 'keyword';
  
  /** What the ruling affects */
  subject: string;
  
  /** The ruling itself */
  ruling: string;
  
  /** CR citation */
  citation?: string;
  
  /** Confidence in this ruling (0-1) */
  confidence: number;
}

/**
 * Interface for a reasoning module
 */
export interface ReasoningModule {
  /** Module identifier */
  id: ModuleId;
  
  /** Human-readable name */
  name: string;
  
  /** Check if this module is relevant to the input */
  isRelevant(input: ModuleInput): boolean;
  
  /** Execute the module's reasoning */
  execute(input: ModuleInput): Promise<ModuleOutput>;
}

// ============================================================================
// COMPOSITION RESULT
// ============================================================================

/**
 * Final result from the composition orchestrator
 */
export interface CompositionResult {
  /** Final answer to the question */
  answer: string;
  
  /** Detailed explanation */
  explanation: string;
  
  /** All rulings from all modules */
  rulings: ModuleRuling[];
  
  /** All CR citations */
  citations: string[];
  
  /** Modules that were executed */
  modulesExecuted: ModuleId[];
  
  /** Final game state */
  finalState: EvaluatedGameState;
  
  /** Confidence in the overall answer */
  confidence: number;
  
  /** Full execution trace */
  trace: CompositionTraceEntry[];
  
  /** Total execution time */
  totalExecutionTimeMs: number;
}

export interface CompositionTraceEntry {
  moduleId: ModuleId;
  phase: 'check' | 'execute' | 'complete';
  message: string;
  gameStateSnapshot?: Partial<EvaluatedGameState>;
  timestamp: number;
}

// ============================================================================
// COMPOUND PATTERNS
// ============================================================================

/**
 * A compound query pattern that spans multiple intents
 */
export interface CompoundPattern {
  /** Pattern identifier */
  id: string;
  
  /** Human-readable description */
  description: string;
  
  /** Detection function */
  detect: (analysis: AnalyzedQuestion) => boolean;
  
  /** Modules required for this pattern */
  requiredModules: ModuleId[];
  
  /** Execution order for this pattern */
  executionOrder: ModuleId[];
  
  /** Example queries matching this pattern */
  examples: string[];
}

/**
 * Built-in compound patterns
 */
export const COMPOUND_PATTERNS: CompoundPattern[] = [
  {
    id: 'combat-with-layers',
    description: 'Combat question with continuous effects (Humility, etc.)',
    detect: (a) => {
      const hasCombat = /\b(block|attack|combat|damage)\b/i.test(a.normalizedText);
      const hasLayers = /\b(humility|opalescence|blood moon|urborg|dress down)\b/i.test(a.normalizedText);
      return hasCombat && hasLayers;
    },
    requiredModules: ['ContinuousEffects', 'StateBasedActions', 'CombatResolution'],
    executionOrder: ['ContinuousEffects', 'StateBasedActions', 'CombatResolution'],
    examples: [
      'What happens when a 5/5 with trample is blocked by a 2/2 with Humility in play?',
      'How does combat work with Dress Down on the battlefield?'
    ]
  },
  {
    id: 'trigger-with-replacement',
    description: 'Triggered ability with replacement effect',
    detect: (a) => {
      const hasTrigger = /\b(when|whenever|trigger|dies|enters)\b/i.test(a.normalizedText);
      const hasReplacement = /\b(rest in peace|leyline|instead|replacement)\b/i.test(a.normalizedText);
      return hasTrigger && hasReplacement;
    },
    requiredModules: ['ZoneTransitions', 'TriggeredAbilities'],
    executionOrder: ['ZoneTransitions', 'TriggeredAbilities'],
    examples: [
      'Does Blood Artist trigger if Rest in Peace is in play?',
      'What happens to death triggers with Leyline of the Void?'
    ]
  },
  {
    id: 'keyword-conflict',
    description: 'Conflicting or interacting keywords',
    detect: (a) => {
      const keywords = a.keywords.map(k => k.toLowerCase());
      // Deathtouch + First Strike
      if (keywords.includes('deathtouch') && keywords.includes('first strike')) return true;
      // Deathtouch + Trample
      if (keywords.includes('deathtouch') && keywords.includes('trample')) return true;
      // Indestructible + Deathtouch
      if (keywords.includes('indestructible') && keywords.includes('deathtouch')) return true;
      // Flying + Reach
      if (keywords.includes('flying') && keywords.includes('reach')) return true;
      return false;
    },
    requiredModules: ['KeywordProcessor', 'CombatResolution'],
    executionOrder: ['KeywordProcessor', 'CombatResolution'],
    examples: [
      'How does deathtouch work with first strike?',
      'What happens when a creature with trample and deathtouch attacks?'
    ]
  },
  {
    id: 'stack-with-triggers',
    description: 'Stack timing with triggered abilities',
    detect: (a) => {
      const hasStack = /\b(stack|respond|in response|priority|resolves?)\b/i.test(a.normalizedText);
      const hasTrigger = /\b(trigger|when|whenever)\b/i.test(a.normalizedText);
      return hasStack && hasTrigger;
    },
    requiredModules: ['TriggeredAbilities', 'StackTiming'],
    executionOrder: ['TriggeredAbilities', 'StackTiming'],
    examples: [
      'Can I respond to a triggered ability?',
      'How do multiple triggers go on the stack?'
    ]
  },
  {
    id: 'etb-with-blink',
    description: 'ETB effects with flickering',
    detect: (a) => {
      const hasETB = /\b(etb|enter|enters|entering)\b/i.test(a.normalizedText);
      const hasBlink = /\b(flicker|blink|exile and return|ephemerate)\b/i.test(a.normalizedText);
      return hasETB && hasBlink;
    },
    requiredModules: ['ZoneTransitions', 'TriggeredAbilities', 'StateBasedActions'],
    executionOrder: ['ZoneTransitions', 'TriggeredAbilities', 'StateBasedActions'],
    examples: [
      'What happens when I blink a creature with an ETB trigger?',
      'Does flickering a creature reset its counters?'
    ]
  },
  {
    id: 'layers-interaction',
    description: 'Multiple layer-affecting cards',
    detect: (a) => {
      const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 
                         'painter\'s servant', 'dress down', 'dryad'];
      const found = layerCards.filter(c => a.normalizedText.includes(c));
      return found.length >= 2;
    },
    requiredModules: ['ContinuousEffects', 'StateBasedActions'],
    executionOrder: ['ContinuousEffects', 'StateBasedActions'],
    examples: [
      'How do Humility and Opalescence interact?',
      'What happens with Blood Moon and Urborg?'
    ]
  }
];

// ============================================================================
// PREPROCESSOR CARDS
// ============================================================================

/**
 * Cards that require specific modules to be activated
 */
export const PREPROCESSOR_CARD_TRIGGERS: Record<string, ModuleId[]> = {
  // Layer system cards
  'humility': ['ContinuousEffects', 'StateBasedActions'],
  'opalescence': ['ContinuousEffects', 'StateBasedActions'],
  'blood moon': ['ContinuousEffects'],
  'urborg': ['ContinuousEffects'],
  'dryad of the ilysian grove': ['ContinuousEffects'],
  'painter\'s servant': ['ContinuousEffects'],
  'dress down': ['ContinuousEffects'],
  'godhead of awe': ['ContinuousEffects'],
  
  // Replacement effect cards
  'rest in peace': ['ZoneTransitions'],
  'leyline of the void': ['ZoneTransitions'],
  'grafdigger\'s cage': ['ZoneTransitions'],
  
  // Zone movement cards
  'ephemerate': ['ZoneTransitions', 'TriggeredAbilities'],
  'flickerwisp': ['ZoneTransitions', 'TriggeredAbilities'],
  'cloudshift': ['ZoneTransitions', 'TriggeredAbilities'],
  'restoration angel': ['ZoneTransitions', 'TriggeredAbilities'],
  
  // Trigger-heavy cards
  'panharmonicon': ['TriggeredAbilities'],
  'yarok': ['TriggeredAbilities'],
  'blood artist': ['TriggeredAbilities'],
  'zulaport cutthroat': ['TriggeredAbilities']
};
