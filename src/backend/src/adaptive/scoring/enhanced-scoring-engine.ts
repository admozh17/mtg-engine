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
  
  /** All intent scores (for multi-intent routing) */
  allScores: Record<IntentKind, number>;
  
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
    detect: (a) => {
      const text = (a.normalizedText || a.text || "") || a.text || '';
      return /\b(blocks?|blocking|attacks?|attacking|attackers?|blockers?)\b/i.test(text);
    },
    category: 'combat-core',
    priority: 9
  },
  {
    name: 'hasCombatDamage',
    weight: 0.3,
    intent: 'CombatResolution',
    detect: (a) => /\b(combat damage|damage step|assign damage|lethal damage)\b/i.test((a.normalizedText || a.text || "")),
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
  // NEW: Multiple combat keywords compound detector (CD17 Fix)
  {
    name: 'hasMultipleCombatKeywords',
    weight: 0.5,
    intent: 'CombatResolution',
    detect: (a) => {
      const combatKeywords = ['first strike', 'double strike', 'trample', 'deathtouch', 'lifelink', 'menace', 'vigilance'];
      const found = combatKeywords.filter(k => a.keywords.some(ak => ak.toLowerCase() === k));
      return found.length >= 2;
    },
    category: 'combat-compound',
    priority: 12  // Higher priority than individual keywords
  },
  {
    name: 'hasCombatPhase',
    weight: 0.2,
    intent: 'CombatResolution',
    detect: (a) => /\b(declare attackers?|declare blockers?|combat phase|beginning of combat|end of combat)\b/i.test((a.normalizedText || a.text || "")),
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
    detect: (a) => /\b(layer [1-7]|layers?|dependency|timestamp|continuous effect)\b/i.test((a.normalizedText || a.text || "")),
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
    detect: (a) => /\b(interact|together|both|combine|affect each other|with .+ on the battlefield)\b/i.test((a.normalizedText || a.text || "")),
    category: 'interaction-pattern',
    priority: 5
  },
  // DOWNWEIGHTED: "work" and "interaction" alone are too broad
  {
    name: 'hasVagueInteraction',
    weight: 0.05, // Very low weight - only helps if other features present
    intent: 'CardInteraction',
    detect: (a) => /\b(work together|interaction)\b/i.test((a.normalizedText || a.text || "")) && a.cardNames.length < 2,
    category: 'interaction-vague',
    priority: 1
  },
  
  // ========== KEYWORD RULES ==========
  {
    name: 'hasKeywordQuestion',
    weight: 0.45,
    intent: 'KeywordRules',
    detect: (a) => /\b(how does .+ work|what does .+ do|explain .+ ability)\b/i.test((a.normalizedText || a.text || "")) && a.keywords.length > 0,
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
    detect: (a) => a.keywords.length > 0 && /\b(trigger|activate|static|ability)\b/i.test((a.normalizedText || a.text || "")),
    category: 'keyword-mechanics',
    priority: 7
  },
  {
    name: 'hasPersistUndying',
    weight: 0.35,
    intent: 'KeywordRules',
    detect: (a) => /\b(persist|undying)\b/i.test((a.normalizedText || a.text || "")),
    category: 'keyword-specific',
    priority: 8
  },
  
  // ========== CARD RULES (Single Card) ==========
  {
    name: 'hasSingleCardFocus',
    weight: 0.4,
    intent: 'CardRules',
    detect: (a) => a.cardNames.length === 1 && /\b(how does|what does|explain|ruling)\b/i.test((a.normalizedText || a.text || "")),
    category: 'card-single',
    priority: 10
  },
  {
    name: 'hasCardRulingRequest',
    weight: 0.35,
    intent: 'CardRules',
    detect: (a) => /\b(ruling|oracle text|errata|how .+ works)\b/i.test((a.normalizedText || a.text || "")) && a.cardNames.length === 1,
    category: 'card-ruling',
    priority: 9
  },
  
  // ========== STACK TIMING ==========
  {
    name: 'hasStackKeywords',
    weight: 0.45,
    intent: 'StackTiming',
    detect: (a) => /\b(stack|respond|response|priority|resolve|counter|fizzle)\b/i.test((a.normalizedText || a.text || "")),
    category: 'stack-core',
    priority: 10
  },
  {
    name: 'hasTimingQuestion',
    weight: 0.4,
    intent: 'StackTiming',
    detect: (a) => /\b(when can i|can i respond|in response|before .+ resolves|timing)\b/i.test((a.normalizedText || a.text || "")),
    category: 'stack-timing',
    priority: 9
  },
  {
    name: 'hasPriorityQuestion',
    weight: 0.35,
    intent: 'StackTiming',
    detect: (a) => /\b(priority|pass priority|hold priority|who gets priority)\b/i.test((a.normalizedText || a.text || "")),
    category: 'stack-priority',
    priority: 8
  },
  {
    name: 'hasInstantSpeed',
    weight: 0.25,
    intent: 'StackTiming',
    detect: (a) => /\b(instant speed|flash|at instant speed)\b/i.test((a.normalizedText || a.text || "")),
    category: 'stack-speed',
    priority: 6
  },
  
  // ========== ZONE REPLACEMENT ==========
  {
    name: 'hasZoneMoveKeywords',
    weight: 0.45,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(exile|flicker|blink|bounce|return to hand|enters the battlefield|leaves the battlefield|dies|graveyard)\b/i.test((a.normalizedText || a.text || "")),
    category: 'zone-move',
    priority: 10
  },
  {
    name: 'hasReplacementEffect',
    weight: 0.4,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(replacement effect|instead|if .+ would|enters with|as .+ enters)\b/i.test((a.normalizedText || a.text || "")),
    category: 'zone-replacement',
    priority: 9
  },
  {
    name: 'hasTokenZone',
    weight: 0.35,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(token.*(exile|flicker|blink|return|leave)|exile.*token)\b/i.test((a.normalizedText || a.text || "")),
    category: 'zone-token',
    priority: 8
  },
  {
    name: 'hasETBTrigger',
    weight: 0.3,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(etb|enter the battlefield|when .+ enters|enters tapped)\b/i.test((a.normalizedText || a.text || "")),
    category: 'zone-etb',
    priority: 7
  },
  // NEW: Triggered ability detector (CD17 Final Fix - Optional Enhancement)
  {
    name: 'hasTriggeredAbility',
    weight: 0.3,  // CD17: Moderate weight for triggered abilities
    intent: 'StackTiming',
    detect: (a) => /\b(trigger|triggers|triggered ability|respond to .+ trigger|respond to .+ ability)\b/i.test((a.normalizedText || a.text || "")),
    category: 'stack-trigger',
    priority: 9
  },
  // NEW: Rest in Peace and variations (CD17)
  {
    name: 'hasRestInPeace',
    weight: 0.5,
    intent: 'ZoneReplacement',
    detect: (a) => /\b(rest in peace|rip|leyline of the void|cards?\s+can'?t\s+go\s+to\s+(the\s+)?graveyard|graveyard\s+exiled?)\b/i.test(a.normalizedText || a.text || ""),
    category: 'zone-rip',
    priority: 10
  },
  // NEW: Dredge mechanic (CD17)
  {
    name: 'hasDredge',
    weight: 0.5,
    intent: 'ZoneReplacement',
    detect: (a) => a.features?.hasDredge || /\b(dredge\s*\d*|golgari\s+grave.?troll|stinkweed\s+imp|life\s+from\s+the\s+loam|replace.*(draw|library))\b/i.test(a.normalizedText || a.text || ""),
    category: 'zone-dredge',
    priority: 9
  },
  // NEW: Dredge + Exile combo (CD17)
  {
    name: 'hasDredgeExileCombo',
    weight: 0.45,
    intent: 'ZoneReplacement',
    detect: (a) => {
      const hasDredge = a.features?.hasDredge || /\b(dredge)\b/i.test(a.normalizedText || a.text || "");
      const hasExile = a.features?.hasExile || /\b(exile|rest in peace|rip|leyline)\b/i.test(a.normalizedText || a.text || "");
      return hasDredge && hasExile;
    },
    category: 'zone-combo',
    priority: 11
  },
  
  // ========== GENERAL RULES ==========
  {
    name: 'hasTurnStructure',
    weight: 0.45,
    intent: 'GeneralRules',
    detect: (a) => a.features?.hasTurnStructure || /\b(upkeep|draw step|main phase|end step|cleanup step|untap step|beginning of .+ phase|phases?\s+of\s+(a|the)\s+turn|turn\s+structure|describe\s+(the\s+)?turn)\b/i.test(a.normalizedText || a.text || ""),
    category: 'general-turn',
    priority: 10
  },
  {
    name: 'hasSBAQuestion',
    weight: 0.5,
    intent: 'GeneralRules',
    detect: (a) => a.features?.hasSBAQuestion || /\b(state.based|sba|legend rule|704|0 toughness|lethal damage check|when\s+does\s+.+\s+die|check\s+(for\s+)?death)\b/i.test(a.normalizedText || a.text || ""),
    category: 'general-sba',
    priority: 9
  },
  // NEW: Layer system for GeneralRules (CD17)
  {
    name: 'hasLayerSystemQuestion',
    weight: 0.45,
    intent: 'GeneralRules',
    detect: (a) => {
      const hasLayerPhrases = a.features?.hasLayerPhrases || /\b(layer\s*[1-7]|layer system|how\s+do\s+layers?\s+work|timestamp\s+order|dependency\s+rule)\b/i.test(a.normalizedText || a.text || "");
      const hasNoCards = a.cardNames.length === 0;
      return hasLayerPhrases && hasNoCards;
    },
    category: 'general-layers',
    priority: 10
  },
  {
    name: 'hasGameMechanics',
    weight: 0.35,
    intent: 'GeneralRules',
    detect: (a) => /\b(mulligan|starting hand|life total|winning|losing|draw the game)\b/i.test((a.normalizedText || a.text || "")),
    category: 'general-mechanics',
    priority: 8
  },
  // DOWNWEIGHTED: "rules" alone is too vague
  {
    name: 'hasVagueRules',
    weight: 0.05,
    intent: 'GeneralRules',
    detect: (a) => /\b(rules?|rule book|comprehensive rules)\b/i.test((a.normalizedText || a.text || "")) && 
      !a.keywords.length && !a.cardNames.length,
    category: 'general-vague',
    priority: 1
  },
  
  // ========== NON-RULES ==========
  {
    name: 'hasLoreQuestion',
    weight: 0.5,
    intent: 'NonRules',
    detect: (a) => /\b(lore|story|flavor|planeswalker.*(story|lore)|who is .+ in the story)\b/i.test((a.normalizedText || a.text || "")),
    category: 'nonrules-lore',
    priority: 10
  },
  {
    name: 'hasPriceQuestion',
    weight: 0.5,
    intent: 'NonRules',
    detect: (a) => /\b(price|cost|worth|value|buy|sell|expensive|cheap)\b/i.test((a.normalizedText || a.text || "")),
    category: 'nonrules-price',
    priority: 10
  },
  {
    name: 'hasStrategyQuestion',
    weight: 0.4,
    intent: 'NonRules',
    detect: (a) => /\b(strategy|best deck|meta|competitive|tier|should i play)\b/i.test((a.normalizedText || a.text || "")),
    category: 'nonrules-strategy',
    priority: 9
  },
  {
    name: 'hasCollectionQuestion',
    weight: 0.4,
    intent: 'NonRules',
    detect: (a) => /\b(collection|trade|trading|rare|mythic|foil|collector)\b/i.test((a.normalizedText || a.text || "")),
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
        rawScore: penalizedScores[intent as IntentKind] || 0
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
      allScores: confidences, // Add all scores for multi-intent routing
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
   */
  private applyPenalties(
    rawScores: Record<IntentKind, number>,
    analysis: AnalyzedQuestion
  ): Record<IntentKind, number> {
    const result = { ...rawScores };
    const text = analysis.normalizedText || analysis.text || "";
    const f = analysis.features || {};
    
    // ========== LAYER SYSTEM FIXES (CD17) ==========
    
    // Penalty: Layer phrases without card names → GeneralRules, not CardInteraction
    const hasLayerPhrases = f.hasLayerPhrases || /\b(layer\s*[1-7]|layer system|layers|timestamp|dependency|continuous effect)\b/i.test(text);
    if (hasLayerPhrases && analysis.cardNames.length === 0) {
      // Strong penalty to CardInteraction: -0.6 (CD17: increased from -0.3)
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.6);
      // Boost GeneralRules: +0.3 (CD17: new boost)
      result.GeneralRules = (result.GeneralRules || 0) + 0.3;
    }
    
    // Penalty: Layer phrases with only 1 card → likely CardRules, not CardInteraction (CD17)
    if (hasLayerPhrases && analysis.cardNames.length === 1) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);
    }
    
    // Penalty: Generic "rules" shouldn't inflate GeneralRules if 
    // there are specific topic indicators
    if (/\b(rules?)\b/i.test(text) && !/\b(comprehensive|state.based|legend)\b/i.test(text)) {
      if (analysis.keywords.length > 0 || analysis.cardNames.length > 0) {
        result.GeneralRules = Math.max(0, (result.GeneralRules || 0) - 0.2);
      }
    }
    
    // ========== ZONE REPLACEMENT FIXES (CD17) ==========
    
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
    
    // ========== INTERACTION AMBIGUITY FIXES (CD17) ==========
    
    // Penalty: Only keyword rules + vague "interaction" → not CardInteraction
    const hasOnlyKeywords = analysis.keywords.length > 0 && analysis.cardNames.length === 0;
    const hasInteractionWord = /\b(interact|interaction|work together)\b/i.test(text);
    if (hasOnlyKeywords && hasInteractionWord) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.4);
      result.KeywordRules = (result.KeywordRules || 0) + 0.15;
    }
    
    // Penalty: "work" and "interaction" without cards shouldn't boost CardInteraction
    if (/\b(work|interaction)\b/i.test(text) && analysis.cardNames.length < 2) {
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.15);
    }
    
    // ========== COMPOUND PATTERN FIXES (CD17 Holistic Fixes) ==========
    
    // Get compound features from analysis
    const hasCombatOverlap = analysis.features.hasCombatOverlap || false;
    const hasEffectPlusStack = analysis.features.hasEffectPlusStack || false;
    const hasFizzle = analysis.features.hasFizzle || false;
    const hasETB = analysis.features.hasETB || false;
    const hasCardEffectStackInteraction = analysis.features.hasCardEffectStackInteraction || false;
    const hasTriggeredAbilityResponse = analysis.features.hasTriggeredAbilityResponse || false;
    // Future-proof compound features (CD17+)
    const hasStaticEffectWithTiming = analysis.features.hasStaticEffectWithTiming || false;
    const hasKeywordInteractionConflict = analysis.features.hasKeywordInteractionConflict || false;
    const hasRuleConflict = analysis.features.hasRuleConflict || false;
    const hasSimultaneousTriggerResolution = analysis.features.hasSimultaneousTriggerResolution || false;
    const hasCombatWithLayerModifier = analysis.features.hasCombatWithLayerModifier || false;
    
    // 0. Combat + Layer Modifier: Combat with layer effect cards → prioritize CardInteraction
    if (hasCombatWithLayerModifier) {
      result.CardInteraction = (result.CardInteraction || 0) + 0.5;  // Strong boost
      result.GeneralRules = (result.GeneralRules || 0) + 0.3;  // Also boost GeneralRules
      result.CombatResolution = Math.max(0, (result.CombatResolution || 0) - 0.4);  // Penalty - layer effects override combat
    }
    
    // 1. Combat Overlap: Multiple combat keywords → prioritize CombatResolution
    if (hasCombatOverlap) {
      result.CombatResolution = (result.CombatResolution || 0) + 0.5;  // Strong boost
      result.KeywordRules = Math.max(0, (result.KeywordRules || 0) - 0.3);  // Strong penalty
    }
    
    // 2. Effect + Stack: ETB/zone move + stack timing → prioritize StackTiming
    if (hasEffectPlusStack) {
      result.StackTiming = (result.StackTiming || 0) + 0.4;  // Strong boost
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.2);
      result.ZoneReplacement = Math.max(0, (result.ZoneReplacement || 0) - 0.2);
    }
    
    // 3. Fizzle + ETB: Explicit fizzle + ETB → prioritize StackTiming
    if (hasFizzle && hasETB) {
      result.StackTiming = (result.StackTiming || 0) + 0.4;  // Strong boost
      result.ZoneReplacement = Math.max(0, (result.ZoneReplacement || 0) - 0.3);  // Strong penalty
    }
    
    // 4. Card Effect + Stack Interaction: "respond to [card]'s trigger" → prioritize StackTiming (CD17 Final Fix)
    if (hasCardEffectStackInteraction) {
      result.StackTiming = (result.StackTiming || 0) + 0.45;  // Very strong boost
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);  // Strong penalty
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.3);  // Strong penalty
    }
    
    // 4b. Triggered Ability Response: "respond to triggered ability" → prioritize StackTiming (CD17 Final Fix)
    if (hasTriggeredAbilityResponse) {
      result.StackTiming = (result.StackTiming || 0) + 0.35;  // Strong boost
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.15);  // Moderate penalty
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.15);  // Moderate penalty
    }
    
    // 5. Card Effect + Stack Timing: Card question + stack keywords → prioritize StackTiming (fallback)
    const hasCardEffect = analysis.cardNames.length > 0 && /\b(how does|what does|explain|respond|responds)\b/i.test(text);
    const hasStackKeywords = /\b(stack|respond|resolve|fizzle|priority|resolves?|what resolves?)\b/i.test(text);
    const hasTriggerQuestion = /\b(trigger|triggers|respond to)\b/i.test(text);
    if ((hasCardEffect && hasStackKeywords) || (hasCardEffect && hasTriggerQuestion)) {
      result.StackTiming = (result.StackTiming || 0) + 0.4;  // Strong boost
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.3);  // Stronger penalty
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);  // Stronger penalty
    }
    
    // 5. Combat keywords + combat context → prioritize CombatResolution (CRITICAL FIX)
    const combatKeywords = ['first strike', 'double strike', 'trample', 'deathtouch', 'lifelink', 'menace', 'vigilance', 'flying', 'reach'];
    const foundCombatKeywords = combatKeywords.filter(k => 
      analysis.keywords.some(ak => ak.toLowerCase() === k)
    );
    const hasCombatContext = /\b(fight|fights|combat|block|blocked|blocking|attack|attacks?|attacking|damage|assign|assigned|damage step)\b/i.test(text);
    const hasPTValues = analysis.ptValues.length >= 1;
    
    // Strong boost for combat questions with keywords + context
    if (foundCombatKeywords.length >= 1 && hasCombatContext) {
      result.CombatResolution = (result.CombatResolution || 0) + 0.4;  // Strong boost (increased from 0.15)
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);  // Strong penalty
      result.KeywordRules = Math.max(0, (result.KeywordRules || 0) - 0.2);
    }
    
    // Extra boost for combat + P/T values (clear combat damage assignment question)
    if (hasPTValues && hasCombatContext && foundCombatKeywords.length >= 1) {
      result.CombatResolution = (result.CombatResolution || 0) + 0.3;  // Additional strong boost
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.4);  // Very strong penalty
    }
    
    // ========== FUTURE-PROOF COMPOUND PATTERNS (CD17+) ==========
    
    // Static Effect + Timing: Leyline + flash → StackTiming
    if (hasStaticEffectWithTiming) {
      result.StackTiming = (result.StackTiming || 0) + 0.3;
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.2);
    }
    
    // Keyword Interaction Conflict: Hexproof + Protection → KeywordRules
    if (hasKeywordInteractionConflict) {
      result.KeywordRules = (result.KeywordRules || 0) + 0.3;
      result.CombatResolution = Math.max(0, (result.CombatResolution || 0) - 0.15);
    }
    
    // Rule Conflict: Blood Moon + Urborg → CardInteraction
    if (hasRuleConflict) {
      result.CardInteraction = (result.CardInteraction || 0) + 0.3;
      result.GeneralRules = Math.max(0, (result.GeneralRules || 0) - 0.15);
    }
    
    // Simultaneous Trigger Resolution: Two abilities resolve at the same time → StackTiming (Future-proof)
    if (hasSimultaneousTriggerResolution) {
      result.StackTiming = (result.StackTiming || 0) + 0.3;
      result.GeneralRules = Math.max(0, (result.GeneralRules || 0) - 0.15);
    }
    
    // Penalty: Stack words during combat discussion should not 
    // override CombatResolution for basic combat questions
    if (/\b(stack|respond)\b/i.test(text) && /\b(combat|block|attack|damage)\b/i.test(text)) {
      if (/\b(during|in|at)\s+(combat|the attack|the block)\b/i.test(text)) {
        // This is timing within combat, StackTiming should win
        // No penalty needed
      } else if (/\b(blocks?|attacks?|damage)\b/i.test(text)) {
        // Primary topic is combat, stack is just context
        result.StackTiming = Math.max(0, (result.StackTiming || 0) - 0.1);
      }
    }
    
    // Penalty: Price/value questions should not route to CardRules
    if (/\b(price|worth|value|cost|expensive|buy|sell)\b/i.test(text)) {
      result.CardRules = Math.max(0, (result.CardRules || 0) - 0.3);
      result.CardInteraction = Math.max(0, (result.CardInteraction || 0) - 0.3);
    }
    
    // Penalty: "story" or "lore" should heavily penalize rules intents
    if (/\b(story|lore|flavor|history|who is .+ in the)\b/i.test(text)) {
      for (const intent of ['CardRules', 'CardInteraction', 'KeywordRules', 'CombatResolution', 'GeneralRules'] as IntentKind[]) {
        result[intent] = Math.max(0, (result[intent] || 0) - 0.4);
      }
    }
    
    // Boost: Clear layer questions with cards should favor CardInteraction
    if (analysis.cardNames.length >= 2 && /\b(layer|interact|together|both|affect)\b/i.test(text)) {
      result.CardInteraction = (result.CardInteraction || 0) + 0.15;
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
    
    for (const [intent, score] of Object.entries(rawScores)) {
      // Normalize score relative to max (so top intent approaches 1.0)
      const normalized = score / maxScore;
      
      // Apply sigmoid: 1 / (1 + e^(-k*(x - midpoint)))
      const k = this.config.sigmoidSteepness;
      const m = this.config.sigmoidMidpoint;
      const sigmoid = 1 / (1 + Math.exp(-k * (normalized - m)));
      
      // Scale to usable range (0.1 to 0.95)
      result[intent] = 0.1 + sigmoid * 0.85;
    }
    
    return result as Record<IntentKind, number>;
  }
  
  /**
   * Step 5: Detect compound queries that span multiple intents
   */
  private detectCompoundQuery(analysis: AnalyzedQuestion): CompoundPattern | null {
    if (!this.config.enableMultiIntent) return null;
    
    const text = analysis.normalizedText || analysis.text || '';
    
    for (const pattern of COMPOUND_PATTERNS) {
      if (pattern.pattern.test(text)) {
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
