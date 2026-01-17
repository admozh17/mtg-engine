/**
 * Enhanced Scoring Engine
 * 
 * Implements Phase 1 improvements:
 * 1.1: Diminishing returns + sigmoid transformation
 * 1.2: Expanded feature detectors with balanced weights
 * 1.3: Multi-intent contextual handling with clarification mode
 */

import { IntentKind, AnalyzedQuestion, RuleTopic } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface ScoringResult {
  /** Primary intent */
  primary: {
    intent: IntentKind;
    confidence: number;
    rawScore: number;
    reasons: string[];
  };
  
  /** Alternative intents */
  alternatives: Array<{
    intent: IntentKind;
    confidence: number;
    rawScore: number;
  }>;
  
  /** Whether clarification is recommended */
  needsClarification: boolean;
  
  /** Clarification reason if needed */
  clarificationReason?: string;
  
  /** Competing intents if close */
  competingIntents?: [IntentKind, IntentKind];
  
  /** Feature breakdown for debugging */
  featureBreakdown: Record<IntentKind, FeatureContribution[]>;
}

export interface FeatureContribution {
  feature: string;
  baseWeight: number;
  dampedWeight: number;
  applied: boolean;
}

export interface ScoringConfig {
  /** Confidence threshold for primary intent */
  confidenceThreshold: number;
  
  /** Margin for clarification (if two intents within this, clarify) */
  clarificationMargin: number;
  
  /** Dampening factor for repeated features (e.g., 0.5 = 50% of previous) */
  dampeningFactor: number;
  
  /** Sigmoid steepness (higher = sharper curve) */
  sigmoidSteepness: number;
  
  /** Sigmoid midpoint (score where confidence = 0.5) */
  sigmoidMidpoint: number;
  
  /** Enable multi-intent detection */
  enableMultiIntent: boolean;
  
  /** Enable clarification mode */
  enableClarification: boolean;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  confidenceThreshold: 0.65,
  clarificationMargin: 0.1,
  dampeningFactor: 0.5,
  sigmoidSteepness: 14,      // Steeper curve = more separation
  sigmoidMidpoint: 0.4,      // Lower = higher confidence for same score
  enableMultiIntent: true,
  enableClarification: true
};

// ============================================================================
// FEATURE DEFINITIONS (Phase 1.2: Expanded & Balanced)
// ============================================================================

interface FeatureDefinition {
  /** Feature name */
  name: string;
  
  /** Base weight (before dampening) */
  weight: number;
  
  /** Intent this feature supports */
  intent: IntentKind;
  
  /** Detection function */
  detect: (analysis: AnalyzedQuestion) => boolean;
  
  /** Category for dampening (features in same category get dampened together) */
  category: string;
  
  /** Priority for dampening (higher = applied first at full weight) */
  priority: number;
}

const FEATURE_DEFINITIONS: FeatureDefinition[] = [
  // ========== COMBAT RESOLUTION ==========
  {
    name: 'hasPowerToughness',
    weight: 0.35,
    intent: 'CombatResolution',
    detect: (a) => a.ptValues.length >= 2,
    category: 'combat-core',
    priority: 10
  },
  {
    name: 'hasBlocksAttacks',
    weight: 0.4,
    intent: 'CombatResolution',
    detect: (a) => /\b(blocks?|blocking|attacks?|attacking|attackers?|blockers?)\b/i.test(a.normalizedText),
    category: 'combat-core',
    priority: 9
  },
  {
    name: 'hasCombatDamage',
    weight: 0.3,
    intent: 'CombatResolution',
    detect: (a) => /\b(combat damage|damage step|assign damage|lethal damage)\b/i.test(a.normalizedText),
    category: 'combat-damage',
    priority: 8
  },
  {
    name: 'hasCombatKeywords',
    weight: 0.25,
    intent: 'CombatResolution',
    detect: (a) => a.keywords.some(k => 
      ['first strike', 'double strike', 'trample', 'deathtouch', 'lifelink', 'menace', 'vigilance'].includes(k.toLowerCase())
    ),
    category: 'combat-keywords',
    priority: 7
  },
  {
    name: 'hasCombatPhase',
    weight: 0.2,
    intent: 'CombatResolution',
    detect: (a) => /\b(declare attackers?|declare blockers?|combat phase|beginning of combat|end of combat)\b/i.test(a.normalizedText),
    category: 'combat-timing',
    priority: 6
  },
  
  // ========== CARD INTERACTION (Layer System) ==========
  {
    name: 'hasLayerCards',
    weight: 0.45,
    intent: 'CardInteraction',
    detect: (a) => a.features.hasLayerCards || false,
    category: 'layer-core',
    priority: 10
  },
  {
    name: 'hasLayerPhrases',
    weight: 0.4,
    intent: 'CardInteraction',
    detect: (a) => /\b(layer [1-7]|layers?|dependency|timestamp|continuous effect)\b/i.test(a.normalizedText),
    category: 'layer-explicit',
    priority: 9
  },
  {
    name: 'hasMultipleCards',
    weight: 0.3,
    intent: 'CardInteraction',
    detect: (a) => a.cardNames.length >= 2,
    category: 'interaction-cards',
    priority: 8
  },
  {
    name: 'hasInteractionPattern',
    weight: 0.2,
    intent: 'CardInteraction',
    detect: (a) => /\b(interact|together|both|combine|affect each other|with .+ on the battlefield)\b/i.test(a.normalizedText),
    category: 'interaction-pattern',
    priority: 5
  },
  // DOWNWEIGHTED: "work" and "interaction" alone are too broad
  {
    name: 'hasVagueInteraction',
    weight: 0.05, // Very low weight - only helps if other features present
    intent: 'CardInteraction',
    detect: (a) => /\b(work together|interaction)\b/i.test(a.normalizedText) && a.cardNames.length < 2,
    category: 'interaction-vague',
    priority: 1
  },
  
  // ========== KEYWORD RULES ==========
  {
    name: 'hasKeywordQuestion',
    weight: 0.45,
    intent: 'KeywordRules',
    detect: (a) => /\b(how does .+ work|what does .+ do|explain .+ ability)\b/i.test(a.normalizedText) && a.keywords.length > 0,
    category: 'keyword-question',
    priority: 10
  },
  {
    name: 'hasSingleKeywordFocus',
    weight: 0.4,
    intent: 'KeywordRules',
    detect: (a) => a.keywords.length === 1 && a.cardNames.length === 0,
    category: 'keyword-focus',
    priority: 9
  },
  {
    name: 'hasKeywordMechanics',
    weight: 0.3,
    intent: 'KeywordRules',
    detect: (a) => a.keywords.length > 0 && /\b(trigger|activate|static|ability)\b/i.test(a.normalizedText),
    category: 'keyword-mechanics',
    priority: 7
  },
  {
    name: 'hasPersistUndying',
    weight: 0.35,
    intent: 'KeywordRules',
    detect: (a) => /\b(persist|undying)\b/i.test(a.normalizedText),
    category: 'keyword-specific',
    priority: 8
  },
  
  // ========== CARD RULES (Single Card) ==========
  {
    name: 'hasSingleCardFocus',
    weight: 0.4,
    intent: 'CardRules',
    detect: (a) => a.cardNames.length === 1 && /\b(how does|what does|explain|ruling)\b/i.test(a.normalizedText),
    category: 'card-single',
    priority: 10
  },
  {
    name: 'hasCardRulingRequest',
    weight: 0.35,
    intent: 'CardRules',
    detect: (a) => /\b(ruling|oracle text|errata|how .+ works)\b/i.test(a.normalizedText) && a.cardNames.length === 1,
    category: 'card-ruling',
    priority: 9
  },
  
  // ========== STACK TIMING ==========
  {
    name: 'hasStackKeywords',
    weight: 0.45,
    intent: 'StackTiming',
    detect: (a) => /\b(stack|respond|response|priority|resolve|counter|fizzle)\b/i.test(a.normalizedText),
    category: 'stack-core',
    priority: 10
  },
  {
    name: 'hasTimingQuestion',
    weight: 0.4,
    intent: 'StackTiming',
    detect: (a) => /\b(when can i|can i respond|in response|before .+ resolves|timing)\b/i.test(a.normalizedText),
    category: 'stack-timing',
    priority: 9
  },
  {
    name: 'hasPriorityQuestion',
    weight: 0.35,
    intent: 'StackTiming',
    detect: (a) => /\b(priority|pass priority|hold priority|who gets priority)\b/i.test(a.normalizedText),
    category: 'stack-priority',
    priority: 8
  },
  {
    name: 'hasInstantSpeed',
    weight: 0.25,
    intent: 'StackTiming',
    detect: (a) => /\b(instant speed|flash|at instant speed)\b/i.test(a.normalizedText),
    category: 'stack-speed',
    priority: 6
  },
  
  // ========== ZONE REPLACEMENT ==========
  {
    name: 'hasZoneMoveKeywords',
    weight: 0.45,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(exile|flicker|blink|bounce|return to hand|enters the battlefield|leaves the battlefield|dies|graveyard)\b/i.test(a.normalizedText),
    category: 'zone-move',
    priority: 10
  },
  {
    name: 'hasReplacementEffect',
    weight: 0.4,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(replacement effect|instead|if .+ would|enters with|as .+ enters)\b/i.test(a.normalizedText),
    category: 'zone-replacement',
    priority: 9
  },
  // NEW: Rest in Peace and variations (Step 1.A.1)
  {
    name: 'hasRestInPeace',
    weight: 0.5,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(rest in peace|rip|leyline of the void|cards?\s+can'?t\s+go\s+to\s+(the\s+)?graveyard|graveyard\s+exiled?)\b/i.test(a.normalizedText),
    category: 'zone-rip',
    priority: 10
  },
  // NEW: Dredge mechanic (Step 1.A.2)
  {
    name: 'hasDredge',
    weight: 0.5,
    intent: 'ZoneReplacement',
    detect: (a) => a.features.hasDredge || /\b(dredge\s*\d*|golgari\s+grave.?troll|stinkweed\s+imp|life\s+from\s+the\s+loam|replace.*(draw|library))\b/i.test(a.normalizedText),
    category: 'zone-dredge',
    priority: 9
  },
  // NEW: Dredge + Exile combo (Step 2.2)
  {
    name: 'hasDredgeExileCombo',
    weight: 0.45,
    intent: 'ZoneReplacement',
    detect: (a) => {
      const hasDredge = a.features.hasDredge || /\b(dredge)\b/i.test(a.normalizedText);
      const hasExile = a.features.hasExile || /\b(exile|rest in peace|rip|leyline)\b/i.test(a.normalizedText);
      return hasDredge && hasExile;
    },
    category: 'zone-combo',
    priority: 11
  },
  {
    name: 'hasTokenZone',
    weight: 0.35,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(token.*(exile|flicker|blink|return|leave)|exile.*token)\b/i.test(a.normalizedText),
    category: 'zone-token',
    priority: 8
  },
  {
    name: 'hasETBTrigger',
    weight: 0.3,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(etb|enter the battlefield|when .+ enters|enters tapped)\b/i.test(a.normalizedText),
    category: 'zone-etb',
    priority: 7
  },
  
  // ========== GENERAL RULES ==========
  {
    name: 'hasTurnStructure',
    weight: 0.45,
    intent: 'GeneralRules',
    detect: (a) => a.features.hasTurnStructure || /\b(upkeep|draw step|main phase|end step|cleanup step|untap step|beginning of .+ phase|phases?\s+of\s+(a|the)\s+turn|turn\s+structure|describe\s+(the\s+)?turn)\b/i.test(a.normalizedText),
    category: 'general-turn',
    priority: 10
  },
  {
    name: 'hasSBAQuestion',
    weight: 0.5,
    intent: 'GeneralRules',
    detect: (a) => a.features.hasSBAQuestion || /\b(state.based|sba|legend rule|704|0 toughness|lethal damage check|when\s+does\s+.+\s+die|check\s+(for\s+)?death)\b/i.test(a.normalizedText),
    category: 'general-sba',
    priority: 9
  },
  // NEW: Layer system for GeneralRules (Step 1.A.4 + Step 2.1)
  {
    name: 'hasLayerSystemQuestion',
    weight: 0.45,
    intent: 'GeneralRules',
    detect: (a) => {
      const hasLayerPhrases = a.features.hasLayerPhrases || /\b(layer\s*[1-7]|layer system|how\s+do\s+layers?\s+work|timestamp\s+order|dependency\s+rule)\b/i.test(a.normalizedText);
      const hasNoCards = a.cardNames.length === 0;
      return hasLayerPhrases && hasNoCards;
    },
    category: 'general-layers',
    priority: 8
  },
  {
    name: 'hasGameMechanics',
    weight: 0.35,
    intent: 'GeneralRules',
    detect: (a) => /\b(mulligan|starting hand|life total|winning|losing|draw the game)\b/i.test(a.normalizedText),
    category: 'general-mechanics',
    priority: 7
  },
  // DOWNWEIGHTED: "rules" alone is too vague
  {
    name: 'hasVagueRules',
    weight: 0.05,
    intent: 'GeneralRules',
    detect: (a) => /\b(rules?|rule book|comprehensive rules)\b/i.test(a.normalizedText) && 
      !a.keywords.length && !a.cardNames.length,
    category: 'general-vague',
    priority: 1
  },
  
  // ========== NON-RULES ==========
  {
    name: 'hasLoreQuestion',
    weight: 0.5,
    intent: 'NonRules',
    detect: (a) => /\b(lore|story|flavor|planeswalker.*(story|lore)|who is .+ in the story)\b/i.test(a.normalizedText),
    category: 'nonrules-lore',
    priority: 10
  },
  {
    name: 'hasPriceQuestion',
    weight: 0.5,
    intent: 'NonRules',
    detect: (a) => /\b(price|cost|worth|value|buy|sell|expensive|cheap)\b/i.test(a.normalizedText),
    category: 'nonrules-price',
    priority: 10
  },
  {
    name: 'hasStrategyQuestion',
    weight: 0.4,
    intent: 'NonRules',
    detect: (a) => /\b(strategy|best deck|meta|competitive|tier|should i play)\b/i.test(a.normalizedText),
    category: 'nonrules-strategy',
    priority: 9
  },
  {
    name: 'hasCollectionQuestion',
    weight: 0.4,
    intent: 'NonRules',
    detect: (a) => /\b(collection|trade|trading|rare|mythic|foil|collector)\b/i.test(a.normalizedText),
    category: 'nonrules-collection',
    priority: 8
  }
];

// ============================================================================
// COMPOUND QUERY PATTERNS (Phase 1.3)
// ============================================================================

interface CompoundPattern {
  pattern: RegExp;
  primaryIntent: IntentKind;
  secondaryIntent: IntentKind;
  description: string;
}

const COMPOUND_PATTERNS: CompoundPattern[] = [
  {
    pattern: /\b(persist|undying).*(combat|block|attack|damage)/i,
    primaryIntent: 'KeywordRules',
    secondaryIntent: 'CombatResolution',
    description: 'Keyword in combat context'
  },
  {
    pattern: /\b(combat|block|attack).*(persist|undying)/i,
    primaryIntent: 'CombatResolution',
    secondaryIntent: 'KeywordRules',
    description: 'Combat with keyword mechanics'
  },
  {
    pattern: /\b(stack|respond|priority).*(combat|attack|block)/i,
    primaryIntent: 'StackTiming',
    secondaryIntent: 'CombatResolution',
    description: 'Timing during combat'
  },
  {
    pattern: /\b(flicker|exile|blink).*(trigger|etb|enters)/i,
    primaryIntent: 'ZoneReplacement',
    secondaryIntent: 'StackTiming',
    description: 'Zone change with triggers'
  },
  {
    pattern: /\b(layer|continuous).*(combat|power|toughness)/i,
    primaryIntent: 'CardInteraction',
    secondaryIntent: 'CombatResolution',
    description: 'Layer effects affecting combat'
  },
  {
    pattern: /\b(replacement|instead).*(die|graveyard|exile)/i,
    primaryIntent: 'ZoneReplacement',
    secondaryIntent: 'GeneralRules',
    description: 'Replacement effects for zone changes'
  }
];

// ============================================================================
// ENHANCED SCORING ENGINE
// ============================================================================

export class EnhancedScoringEngine {
  private config: ScoringConfig;
  
  constructor(config: Partial<ScoringConfig> = {}) {
    this.config = { ...DEFAULT_SCORING_CONFIG, ...config };
  }
  
  /**
   * Score a question and return detailed results
   */
  score(analysis: AnalyzedQuestion): ScoringResult {
    // Step 1: Collect all matching features per intent
    const intentFeatures = this.collectFeatures(analysis);
    
    // Step 2: Apply dampening within categories
    const dampenedScores = this.applyDampening(intentFeatures);
    
    // Step 3: Calculate raw scores
    const rawScores = this.calculateRawScores(dampenedScores);
    
    // Step 3.5: Apply penalties for misleading signals
    const penalizedScores = this.applyPenalties(rawScores, analysis);
    
    // Step 4: Apply sigmoid transformation
    const confidences = this.applyTransformation(penalizedScores);
    
    // Step 5: Check for compound queries
    const compoundMatch = this.detectCompoundQuery(analysis);
    
    // Step 6: Determine primary and alternatives
    const sorted = Object.entries(confidences)
      .map(([intent, conf]) => ({
        intent: intent as IntentKind,
        confidence: conf,
        rawScore: rawScores[intent as IntentKind] || 0
      }))
      .sort((a, b) => b.confidence - a.confidence);
    
    const primary = sorted[0];
    const alternatives = sorted.slice(1, 4);
    
    // Step 7: Check if clarification needed
    const { needsClarification, clarificationReason, competingIntents } = 
      this.checkClarification(sorted, compoundMatch);
    
    // Build reasons
    const reasons = this.buildReasons(intentFeatures[primary.intent] || [], primary.intent);
    
    return {
      primary: {
        ...primary,
        reasons
      },
      alternatives,
      needsClarification,
      clarificationReason,
      competingIntents,
      featureBreakdown: dampenedScores
    };
  }
  
  /**
   * Step 1: Collect all matching features per intent
   */
  private collectFeatures(analysis: AnalyzedQuestion): Record<IntentKind, FeatureDefinition[]> {
    const result: Record<string, FeatureDefinition[]> = {};
    
    for (const feature of FEATURE_DEFINITIONS) {
      if (feature.detect(analysis)) {
        if (!result[feature.intent]) {
          result[feature.intent] = [];
        }
        result[feature.intent].push(feature);
      }
    }
    
    return result as Record<IntentKind, FeatureDefinition[]>;
  }
  
  /**
   * Step 2: Apply dampening within categories
   * Features in the same category get diminishing returns
   */
  private applyDampening(
    intentFeatures: Record<IntentKind, FeatureDefinition[]>
  ): Record<IntentKind, FeatureContribution[]> {
    const result: Record<string, FeatureContribution[]> = {};
    
    for (const [intent, features] of Object.entries(intentFeatures)) {
      // Group by category
      const byCategory: Record<string, FeatureDefinition[]> = {};
      for (const f of features) {
        if (!byCategory[f.category]) {
          byCategory[f.category] = [];
        }
        byCategory[f.category].push(f);
      }
      
      // Apply dampening within each category
      const contributions: FeatureContribution[] = [];
      
      for (const [category, catFeatures] of Object.entries(byCategory)) {
        // Sort by priority (highest first gets full weight)
        const sorted = catFeatures.sort((a, b) => b.priority - a.priority);
        
        for (let i = 0; i < sorted.length; i++) {
          const f = sorted[i];
          // Each subsequent feature in same category gets dampened
          const dampeningMultiplier = Math.pow(this.config.dampeningFactor, i);
          
          contributions.push({
            feature: f.name,
            baseWeight: f.weight,
            dampedWeight: f.weight * dampeningMultiplier,
            applied: true
          });
        }
      }
      
      result[intent] = contributions;
    }
    
    return result as Record<IntentKind, FeatureContribution[]>;
  }
  
  /**
   * Step 3: Calculate raw scores from dampened weights
   */
  private calculateRawScores(
    dampenedScores: Record<IntentKind, FeatureContribution[]>
  ): Record<IntentKind, number> {
    const result: Record<string, number> = {};
    
    const intents: IntentKind[] = [
      'CombatResolution', 'CardInteraction', 'KeywordRules', 'CardRules',
      'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules'
    ];
    
    for (const intent of intents) {
      const contributions = dampenedScores[intent] || [];
      const sum = contributions.reduce((acc, c) => acc + c.dampedWeight, 0);
      result[intent] = sum;
    }
    
    return result as Record<IntentKind, number>;
  }
  
  /**
   * Step 3.5: Apply penalties for misleading signals
   * 
   * Reduces scores for intents that have conflicting indicators.
   * CD16 improvements: Stronger penalties for layer/zone/interaction ambiguity
   */
  private applyPenalties(
    rawScores: Record<IntentKind, number>,
    analysis: AnalyzedQuestion
  ): Record<IntentKind, number> {
    const result = { ...rawScores };
    const text = analysis.normalizedText;
    const f = analysis.features;
    
    // ========== LAYER SYSTEM FIXES (Step 2.1) ==========
    
    // Penalty: Layer phrases without card names → GeneralRules, not CardInteraction
    const hasLayerPhrases = f.hasLayerPhrases || /\b(layer\s*[1-7]|layer system|layers|timestamp|dependency|continuous effect)\b/i.test(text);
    if (hasLayerPhrases && analysis.cardNames.length === 0) {
      // Strong penalty to CardInteraction: -0.6
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.6);
      // Boost GeneralRules: +0.3
      result.GeneralRules = (result.GeneralRules || 0) + 0.3;
    }
    
    // Penalty: Layer phrases with only 1 card → likely CardRules, not CardInteraction
    if (hasLayerPhrases && analysis.cardNames.length === 1) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);
    }
    
    // ========== ZONE REPLACEMENT FIXES (Step 2.2) ==========
    
    // Boost: Dredge + Exile combo → strong ZoneReplacement signal
    const hasDredge = f.hasDredge || /\b(dredge)\b/i.test(text);
    const hasExile = f.hasExile || /\b(exile|rest in peace|rip|leyline|graveyard.*exiled?)\b/i.test(text);
    if (hasDredge && hasExile) {
      result.ZoneReplacement = (result.ZoneReplacement || 0) + 0.3;
    }
    
    // Boost: Rest in Peace patterns → strong ZoneReplacement
    if (/\b(rest in peace|rip|cards?\s+can'?t\s+go\s+to\s+graveyard)\b/i.test(text)) {
      result.ZoneReplacement = (result.ZoneReplacement || 0) + 0.2;
    }
    
    // ========== INTERACTION AMBIGUITY FIXES (Step 2.3) ==========
    
    // Penalty: Only keyword rules + vague "interaction" → not CardInteraction
    const hasOnlyKeywords = analysis.keywords.length > 0 && analysis.cardNames.length === 0;
    const hasInteractionWord = /\b(interact|interaction|work together)\b/i.test(text);
    if (hasOnlyKeywords && hasInteractionWord) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.4);
      result.KeywordRules = (result.KeywordRules || 0) + 0.15;
    }
    
    // Penalty: Generic "rules" shouldn't inflate GeneralRules if specific topic
    if (/\b(rules?)\b/i.test(text) && !/\b(comprehensive|state.based|legend)\b/i.test(text)) {
      if (analysis.keywords.length > 0 || analysis.cardNames.length > 0) {
        result.GeneralRules = Math.max(0, (result.GeneralRules || 0) - 0.2);
      }
    }
    
    // Penalty: "work" and "interaction" without 2+ cards
    if (/\b(work|interaction)\b/i.test(text) && analysis.cardNames.length < 2) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.15);
    }
    
    // ========== COMBAT/STACK DISAMBIGUATION ==========
    
    // Penalty: Stack words during combat discussion
    if (/\b(stack|respond)\b/i.test(text) && /\b(combat|block|attack|damage)\b/i.test(text)) {
      if (/\b(during|in|at)\s+(combat|the attack|the block)\b/i.test(text)) {
        // Timing within combat, StackTiming should win - no penalty
      } else if (/\b(blocks?|attacks?|damage)\b/i.test(text)) {
        // Primary topic is combat, stack is just context
        result.StackTiming = Math.max(0, (result.StackTiming || 0) - 0.1);
      }
    }
    
    // ========== NON-RULES PENALTIES ==========
    
    // Penalty: Price/value questions should not route to CardRules
    if (/\b(price|worth|value|cost|expensive|buy|sell)\b/i.test(text)) {
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.3);
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);
    }
    
    // Penalty: "story" or "lore" → heavily penalize all rules intents
    if (/\b(story|lore|flavor|history|who is .+ in the)\b/i.test(text)) {
      for (const intent of ['CardRules', 'CardInteraction', 'KeywordRules', 'CombatResolution', 'GeneralRules'] as IntentKind[]) {
        result[intent] = Math.max(0, (result[intent] || 0) - 0.4);
      }
    }
    
    // ========== POSITIVE BOOSTS ==========
    
    // Boost: Clear layer questions with 2+ cards → CardInteraction
    if (analysis.cardNames.length >= 2 && /\b(layer|interact|together|both|affect)\b/i.test(text)) {
      result.CardInteraction = (result.CardInteraction || 0) + 0.2;
    }
    
    // Boost: Turn structure questions → GeneralRules
    if (f.hasTurnStructure || /\b(phases?\s+of\s+(a|the)\s+turn|turn\s+structure)\b/i.test(text)) {
      result.GeneralRules = (result.GeneralRules || 0) + 0.15;
    }
    
    return result;
  }
  
  /**
   * Step 4: Apply sigmoid transformation
   * Maps raw scores to 0-1 confidence using logistic function
   * 
   * With midpoint=0.4 and steepness=14:
   * - Raw 0.2 → ~25% confidence
   * - Raw 0.4 → ~50% confidence  
   * - Raw 0.6 → ~75% confidence
   * - Raw 0.8 → ~90% confidence
   */
  private applyTransformation(rawScores: Record<IntentKind, number>): Record<IntentKind, number> {
    const result: Record<string, number> = {};
    
    // Find max score for normalization
    const maxScore = Math.max(...Object.values(rawScores), 0.01);
    
    // Calculate total score for relative weighting
    const totalScore = Object.values(rawScores).reduce((a, b) => a + b, 0);
    
    for (const [intent, score] of Object.entries(rawScores)) {
      // Normalize score relative to max (so top intent approaches 1.0)
      const normalized = score / maxScore;
      
      // Apply sigmoid: 1 / (1 + e^(-k*(x - midpoint)))
      // CD16 Step 3: Try midpoint = 0.45 for more sensitive boost
      const k = this.config.sigmoidSteepness;
      const m = this.config.sigmoidMidpoint;
      const sigmoid = 1 / (1 + Math.exp(-k * (normalized - m)));
      
      // Scale to usable range (0.15 to 0.95)
      // Higher floor prevents "zero confidence" for alternatives
      let confidence = 0.15 + sigmoid * 0.80;
      
      // Apply slight boost for dominant intent (when clearly winning)
      const dominanceRatio = totalScore > 0 ? score / totalScore : 0;
      const dominanceBoost = dominanceRatio > 0.5 ? (dominanceRatio - 0.5) * 0.15 : 0;
      confidence += dominanceBoost;
      
      // CD16 Step 3: Apply floor clamp for primary intent
      // If this is the top scorer, ensure minimum confidence of 0.55
      if (score === maxScore && score > 0.3) {
        confidence = Math.max(0.55, confidence);
      }
      
      result[intent] = Math.min(0.98, confidence);
    }
    
    return result as Record<IntentKind, number>;
  }
  
  /**
   * Step 5: Detect compound queries that span multiple intents
   */
  private detectCompoundQuery(analysis: AnalyzedQuestion): CompoundPattern | null {
    if (!this.config.enableMultiIntent) return null;
    
    for (const pattern of COMPOUND_PATTERNS) {
      if (pattern.pattern.test(analysis.normalizedText)) {
        return pattern;
      }
    }
    
    return null;
  }
  
  /**
   * Step 6: Check if clarification is needed
   */
  private checkClarification(
    sorted: Array<{ intent: IntentKind; confidence: number; rawScore: number }>,
    compoundMatch: CompoundPattern | null
  ): {
    needsClarification: boolean;
    clarificationReason?: string;
    competingIntents?: [IntentKind, IntentKind];
  } {
    if (!this.config.enableClarification) {
      return { needsClarification: false };
    }
    
    // Check if compound query detected
    if (compoundMatch) {
      return {
        needsClarification: true,
        clarificationReason: compoundMatch.description,
        competingIntents: [compoundMatch.primaryIntent, compoundMatch.secondaryIntent]
      };
    }
    
    // Check if top two intents are within margin
    if (sorted.length >= 2) {
      const top = sorted[0];
      const second = sorted[1];
      const margin = top.confidence - second.confidence;
      
      if (margin < this.config.clarificationMargin && top.confidence < 0.85) {
        return {
          needsClarification: true,
          clarificationReason: `Close between ${top.intent} and ${second.intent}`,
          competingIntents: [top.intent, second.intent]
        };
      }
    }
    
    // Check if confidence is below threshold
    if (sorted.length > 0 && sorted[0].confidence < this.config.confidenceThreshold) {
      return {
        needsClarification: true,
        clarificationReason: 'Low confidence in intent detection'
      };
    }
    
    return { needsClarification: false };
  }
  
  /**
   * Build human-readable reasons
   */
  private buildReasons(features: FeatureDefinition[], intent: IntentKind): string[] {
    if (features.length === 0) {
      return [`Default routing to ${intent}`];
    }
    
    return features
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 3)
      .map(f => {
        switch (f.name) {
          case 'hasPowerToughness': return 'Contains power/toughness values';
          case 'hasBlocksAttacks': return 'Mentions blocking or attacking';
          case 'hasCombatDamage': return 'References combat damage';
          case 'hasCombatKeywords': return 'Contains combat-relevant keywords';
          case 'hasLayerCards': return 'References layer-relevant cards';
          case 'hasLayerPhrases': return 'Explicitly mentions layers';
          case 'hasMultipleCards': return 'Multiple cards involved';
          case 'hasKeywordQuestion': return 'Question about keyword ability';
          case 'hasSingleKeywordFocus': return 'Focused on single keyword';
          case 'hasStackKeywords': return 'References stack/timing';
          case 'hasZoneMoveKeywords': return 'Zone change mechanics';
          case 'hasReplacementEffect': return 'Replacement effect pattern';
          case 'hasTurnStructure': return 'Turn/phase question';
          case 'hasSBAQuestion': return 'State-based action question';
          default: return `Matched: ${f.name}`;
        }
      });
  }
  
  /**
   * Get current config
   */
  getConfig(): ScoringConfig {
    return { ...this.config };
  }
  
  /**
   * Update config
   */
  updateConfig(updates: Partial<ScoringConfig>): void {
    this.config = { ...this.config, ...updates };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createEnhancedScoringEngine(
  config?: Partial<ScoringConfig>
): EnhancedScoringEngine {
  return new EnhancedScoringEngine(config);
}
