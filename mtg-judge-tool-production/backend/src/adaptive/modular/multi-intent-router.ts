/**
 * MTG Adaptive Router - Multi-Intent Router
 * 
 * CD17: Extended router that returns multiple intents for compound queries.
 * Integrates with the Intent Composition Orchestrator.
 */

import {
  MultiIntentResult,
  ScoredModuleIntent,
  MultiIntentTraceEntry,
  COMPOUND_PATTERNS,
  MODULE_PRIORITY,
  INTENT_TO_MODULE,
  CompoundPattern
} from './types';
import { 
  IntentKind, 
  AnalyzedQuestion, 
  ScoredIntent 
} from '../core/types.js';
import { createQuestionAnalyzer } from '../core/question-analyzer.js';
import { createEnhancedScoringEngine } from '../scoring/enhanced-scoring-engine.js';

// ============================================================================
// CONFIGURATION
// ============================================================================

export interface MultiIntentRouterConfig {
  /** Minimum confidence for an intent to be included */
  intentThreshold: number;
  
  /** Maximum number of intents to return */
  maxIntents: number;
  
  /** Minimum confidence gap between primary and secondary */
  confidenceGapForSingle: number;
  
  /** Enable compound pattern detection */
  enableCompoundDetection: boolean;
  
  /** Boost for intents matching compound patterns */
  compoundPatternBoost: number;
}

const DEFAULT_CONFIG: MultiIntentRouterConfig = {
  intentThreshold: 0.35,
  maxIntents: 4,
  confidenceGapForSingle: 0.25,
  enableCompoundDetection: true,
  compoundPatternBoost: 0.15
};

// ============================================================================
// INTENT PRIORITY MAPPING
// ============================================================================

const INTENT_PRIORITY: Record<IntentKind, number> = {
  'CombatResolution': 60,
  'CardInteraction': 10,    // Low priority - runs early (layers)
  'KeywordRules': 50,
  'CardRules': 20,
  'StackTiming': 70,
  'ZoneReplacement': 40,
  'GeneralRules': 80,
  'NonRules': 90,
  'Clarification': 99
};

// ============================================================================
// MULTI-INTENT ROUTER
// ============================================================================

export class MultiIntentRouter {
  private config: MultiIntentRouterConfig;
  private analyzer = createQuestionAnalyzer();
  private scorer = createEnhancedScoringEngine();
  private trace: MultiIntentTraceEntry[] = [];
  
  constructor(config: Partial<MultiIntentRouterConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  // --------------------------------------------------------------------------
  // MAIN ROUTING
  // --------------------------------------------------------------------------
  
  /**
   * Route a question, potentially returning multiple intents
   */
  route(question: string): MultiIntentResult {
    this.trace = [];
    const startTime = Date.now();
    
    // Step 1: Analyze the question
    const analysis = this.analyzer.analyze(question);
    this.addTrace('analyze', `Analyzed question: ${analysis.cardNames.length} cards, ${analysis.keywords.length} keywords`);
    
    // Step 2: Score all intents
    const scoringResult = this.scorer.score(analysis);
    const allScores = scoringResult.allScores || {};
    this.addTrace('score', `Scored ${Object.keys(allScores).length} intents`);
    
    // Step 3: Detect compound patterns
    let compoundPattern: CompoundPattern | null = null;
    if (this.config.enableCompoundDetection) {
      compoundPattern = this.detectCompoundPattern(analysis);
      if (compoundPattern) {
        this.addTrace('compound', `Detected compound pattern: ${compoundPattern.id}`);
      }
    }
    
    // Step 4: Build scored intents with priority
    const scoredIntents = this.buildScoredIntents(allScores, compoundPattern);
    
    // Step 5: Filter by threshold
    const filteredIntents = scoredIntents.filter(
      i => i.confidence >= this.config.intentThreshold
    );
    this.addTrace('filter', `${filteredIntents.length} intents above threshold`);
    
    // Step 6: Determine if this is a compound query
    const isCompound = this.isCompoundQuery(filteredIntents, compoundPattern);
    
    // Step 7: Get final intent list (limited by maxIntents)
    const finalIntents = isCompound
      ? filteredIntents.slice(0, this.config.maxIntents)
      : filteredIntents.length > 0 ? [filteredIntents[0]] : [];
    
    // Step 8: Determine execution order
    const executionOrder = this.determineExecutionOrder(finalIntents);
    
    this.addTrace('complete', 
      `Routing complete: ${finalIntents.length} intent(s), compound=${isCompound}`,
      { executionOrder }
    );
    
    return {
      intents: finalIntents,
      primary: finalIntents[0],
      isCompound,
      compoundPattern: compoundPattern?.id,
      executionOrder,
      analysis,
      trace: this.trace
    };
  }
  
  // --------------------------------------------------------------------------
  // COMPOUND PATTERN DETECTION
  // --------------------------------------------------------------------------
  
  /**
   * Detect if the question matches a compound pattern
   */
  private detectCompoundPattern(analysis: AnalyzedQuestion): CompoundPattern | null {
    for (const pattern of COMPOUND_PATTERNS) {
      if (pattern.detect(analysis)) {
        return pattern;
      }
    }
    return null;
  }
  
  /**
   * Determine if this is a compound query requiring multiple modules
   */
  private isCompoundQuery(
    intents: ScoredModuleIntent[],
    compoundPattern: CompoundPattern | null
  ): boolean {
    // Explicitly compound if pattern matched
    if (compoundPattern) return true;
    
    // Check if top intents are close in confidence
    if (intents.length >= 2) {
      const gap = intents[0].confidence - intents[1].confidence;
      if (gap < this.config.confidenceGapForSingle) {
        return true;
      }
    }
    
    return false;
  }
  
  // --------------------------------------------------------------------------
  // INTENT BUILDING
  // --------------------------------------------------------------------------
  
  /**
   * Build scored intents with priority information
   */
  private buildScoredIntents(
    allScores: Record<IntentKind, number>,
    compoundPattern: CompoundPattern | null
  ): ScoredModuleIntent[] {
    const intents: ScoredModuleIntent[] = [];
    
    for (const [intentStr, rawConfidence] of Object.entries(allScores)) {
      const intent = intentStr as IntentKind;
      let confidence = rawConfidence;
      const reasons: string[] = [];
      
      // Apply compound pattern boost if applicable
      if (compoundPattern && this.intentMatchesPattern(intent, compoundPattern)) {
        confidence = Math.min(0.98, confidence + this.config.compoundPatternBoost);
        reasons.push(`Matches compound pattern: ${compoundPattern.id}`);
      }
      
      // Get priority for execution ordering
      const priority = INTENT_PRIORITY[intent] || 50;
      
      intents.push({
        intent,
        confidence,
        reasons,
        priority
      });
    }
    
    // Sort by confidence (descending)
    intents.sort((a, b) => b.confidence - a.confidence);
    
    return intents;
  }
  
  /**
   * Check if an intent is related to a compound pattern
   */
  private intentMatchesPattern(intent: IntentKind, pattern: CompoundPattern): boolean {
    // Map pattern modules to intents
    const moduleIntentMap: Record<string, IntentKind[]> = {
      'ContinuousEffects': ['CardInteraction', 'CardRules'],
      'StateBasedActions': ['CardInteraction', 'GeneralRules'],
      'CombatResolution': ['CombatResolution'],
      'TriggeredAbilities': ['StackTiming', 'CardRules'],
      'StackTiming': ['StackTiming'],
      'ZoneTransitions': ['ZoneReplacement'],
      'KeywordProcessor': ['KeywordRules', 'CombatResolution']
    };
    
    for (const moduleId of pattern.requiredModules) {
      const relatedIntents = moduleIntentMap[moduleId] || [];
      if (relatedIntents.includes(intent)) {
        return true;
      }
    }
    
    return false;
  }
  
  // --------------------------------------------------------------------------
  // EXECUTION ORDER
  // --------------------------------------------------------------------------
  
  /**
   * Determine the execution order for intents
   */
  private determineExecutionOrder(intents: ScoredModuleIntent[]): IntentKind[] {
    // Filter out any undefined/null intents and sort by priority (lower = earlier)
    return [...intents]
      .filter((i): i is ScoredModuleIntent => i != null && i.intent != null)
      .sort((a, b) => a.priority - b.priority)
      .map(i => i.intent);
  }
  
  // --------------------------------------------------------------------------
  // ENHANCED COMPOUND FEATURES
  // --------------------------------------------------------------------------
  
  /**
   * Detect additional compound features in analysis
   */
  detectCompoundFeatures(analysis: AnalyzedQuestion): Record<string, boolean> {
    const text = analysis.normalizedText;
    const keywords = analysis.keywords.map(k => k.toLowerCase());
    
    return {
      // Combat + Layers
      hasGlobalModifierAndCombat: 
        /\b(humility|dress down|blood moon)\b/i.test(text) &&
        /\b(block|attack|combat|damage)\b/i.test(text),
      
      // Trigger + Replacement
      hasTriggeredAbilityAndReplacement:
        /\b(when|whenever|trigger|dies|enters)\b/i.test(text) &&
        /\b(rest in peace|instead|replacement|leyline)\b/i.test(text),
      
      // Keyword interaction
      hasKeywordInteractionConflict:
        (keywords.includes('deathtouch') && keywords.includes('first strike')) ||
        (keywords.includes('deathtouch') && keywords.includes('trample')) ||
        (keywords.includes('indestructible') && keywords.includes('deathtouch')) ||
        (keywords.includes('hexproof') && keywords.includes('protection')),
      
      // Stack + Triggers
      hasStackWithTriggers:
        /\b(stack|respond|priority)\b/i.test(text) &&
        /\b(trigger|when|whenever)\b/i.test(text),
      
      // ETB + Blink
      hasETBWithBlink:
        /\b(etb|enter|enters)\b/i.test(text) &&
        /\b(flicker|blink|exile.*return)\b/i.test(text),
      
      // Multiple layer cards
      hasMultipleLayerCards:
        ['humility', 'opalescence', 'blood moon', 'urborg', 'dress down']
          .filter(c => text.includes(c)).length >= 2,
      
      // Death + Replacement
      hasDeathWithReplacement:
        /\b(dies?|death|destroy)\b/i.test(text) &&
        /\b(rest in peace|leyline|exile.*instead)\b/i.test(text),
      
      // Combat + Keywords (multiple)
      hasCombatWithMultipleKeywords:
        /\b(block|attack|combat)\b/i.test(text) &&
        keywords.length >= 2
    };
  }
  
  // --------------------------------------------------------------------------
  // TRACING
  // --------------------------------------------------------------------------
  
  private addTrace(
    step: string,
    result: string,
    details?: Record<string, unknown>
  ): void {
    this.trace.push({
      step,
      result,
      details,
      timestamp: Date.now()
    });
  }
  
  getTrace(): MultiIntentTraceEntry[] {
    return [...this.trace];
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createMultiIntentRouter(
  config?: Partial<MultiIntentRouterConfig>
): MultiIntentRouter {
  return new MultiIntentRouter(config);
}
