/**
 * Hybrid Adaptive Intent Router (v3)
 * 
 * Combines:
 * - Semantic LLM-based classification (primary)
 * - Feature-based scoring (fallback)
 * - User profile overrides
 * - Learned corrections from feedback
 * - Full trace logging
 * 
 * This replaces brittle heuristics with genuine language understanding
 * while maintaining the option for deterministic scoring.
 */

import { 
  IntentKind, 
  RuleTopic, 
  AnalyzedQuestion, 
  ScoredIntent,
  RoutedIntent,
  UserProfile,
  RouterConfig,
  DEFAULT_ROUTER_CONFIG,
  RoutingTraceEntry
} from '../core/types';
import { QuestionAnalyzer, createQuestionAnalyzer } from '../core/question-analyzer';
import { 
  SemanticIntentClassifier, 
  SemanticClassification,
  createSemanticClassifier 
} from '../semantic/semantic-intent-classifier';
import { FeedbackCollector, createFeedbackCollector } from '../feedback/feedback-collector';
import { 
  RoutingTraceLogger, 
  TraceBuilder,
  createRoutingTraceLogger 
} from '../logging/routing-trace-logger';
import {
  EnhancedScoringEngine,
  ScoringResult,
  createEnhancedScoringEngine
} from '../scoring/enhanced-scoring-engine';

// ============================================================================
// TYPES
// ============================================================================

export interface HybridRouterConfig extends RouterConfig {
  /** Use semantic (LLM) routing as primary */
  useSemanticRouter: boolean;
  
  /** Minimum LLM confidence to trust without fallback */
  semanticConfidenceThreshold: number;
  
  /** Blend strategy: 'semantic-first' | 'scored-first' | 'ensemble' */
  blendStrategy: 'semantic-first' | 'scored-first' | 'ensemble';
  
  /** Weight for semantic score in ensemble mode */
  semanticWeight: number;
  
  /** Enable feedback-based learning */
  enableLearning: boolean;
  
  /** Enable trace logging */
  enableTracing: boolean;
  
  /** Log low-confidence decisions to console */
  logLowConfidence: boolean;
  
  /** Threshold for low-confidence logging */
  lowConfidenceThreshold: number;
}

const DEFAULT_HYBRID_CONFIG: HybridRouterConfig = {
  ...DEFAULT_ROUTER_CONFIG,
  useSemanticRouter: true,
  semanticConfidenceThreshold: 0.7,
  blendStrategy: 'semantic-first',
  semanticWeight: 0.6,
  enableLearning: true,
  enableTracing: true,
  logLowConfidence: true,
  lowConfidenceThreshold: 0.5
};

// ============================================================================
// FEATURE-BASED SCORER (simplified, without brittle heuristics)
// ============================================================================

interface IntentFeatures {
  /** Features that positively indicate this intent */
  positiveFeatures: Record<string, number>;
  /** Topics that boost this intent */
  topicBoosts: Partial<Record<RuleTopic, number>>;
  /** Base score */
  baseScore: number;
}

const INTENT_FEATURE_WEIGHTS: Record<IntentKind, IntentFeatures> = {
  CombatResolution: {
    positiveFeatures: {
      hasPowerToughness: 0.3,
      hasBlocksAttacks: 0.35,
      hasDamageWords: 0.15,
      hasCombatKeywords: 0.25
    },
    topicBoosts: { combat: 0.3, keywords: 0.1 },
    baseScore: 0.1
  },
  CardInteraction: {
    positiveFeatures: {
      hasLayerCards: 0.35,
      multipleCards: 0.25,
      mentionsInteraction: 0.2
    },
    topicBoosts: { layers: 0.2, continuous: 0.25, triggers: 0.15 }, // Reduced layers boost from 0.3 to 0.2
    baseScore: 0.05
  },
  KeywordRules: {
    positiveFeatures: {
      hasCombatKeywords: 0.2,
      isHowDoesWork: 0.25,
      singleKeywordFocus: 0.3
    },
    topicBoosts: { keywords: 0.35, combat: 0.1 },
    baseScore: 0.05
  },
  CardRules: {
    positiveFeatures: {
      isHowDoesWork: 0.3,
      singleCard: 0.35
    },
    topicBoosts: { keywords: 0.1 },
    baseScore: 0.05
  },
  StackTiming: {
    positiveFeatures: {
      hasResponseWords: 0.35,
      hasStackWords: 0.3,
      hasPriorityWords: 0.2
    },
    topicBoosts: { stack: 0.35, timing: 0.3 },
    baseScore: 0.05
  },
  ZoneReplacement: {
    positiveFeatures: {
      hasZoneMoveCards: 0.35,
      hasReplacementCards: 0.3
    },
    topicBoosts: { 'zone-move': 0.35, replacement: 0.3 },
    baseScore: 0.05
  },
  GeneralRules: {
    positiveFeatures: {
      isWhyQuestion: 0.15,
      isHowDoesWork: 0.1
    },
    topicBoosts: { 'state-based': 0.25, 'turn-structure': 0.3, 'layers': 0.3 }, // Added layers boost
    baseScore: 0.1  // Increased from 0.05
  },
  NonRules: {
    positiveFeatures: {
      looksLikeNonRules: 0.6
    },
    topicBoosts: {},
    baseScore: 0.02
  },
  Clarification: {
    positiveFeatures: {},
    topicBoosts: {},
    baseScore: 0
  }
};

// ============================================================================
// HYBRID ADAPTIVE ROUTER CLASS
// ============================================================================

export class HybridAdaptiveRouter {
  private config: HybridRouterConfig;
  private analyzer: QuestionAnalyzer;
  private semanticClassifier: SemanticIntentClassifier;
  private feedbackCollector: FeedbackCollector;
  private traceLogger: RoutingTraceLogger;
  private enhancedScorer: EnhancedScoringEngine;
  
  constructor(config: Partial<HybridRouterConfig> = {}) {
    this.config = { ...DEFAULT_HYBRID_CONFIG, ...config };
    
    this.analyzer = createQuestionAnalyzer();
    this.semanticClassifier = createSemanticClassifier({
      baseUrl: this.config.ollama?.baseUrl || 'http://localhost:11434',
      model: this.config.ollama?.model || 'llama3.2'
    });
    this.feedbackCollector = createFeedbackCollector({
      persistToDisk: this.config.enableLearning
    });
    this.traceLogger = createRoutingTraceLogger({
      enableFileLogging: this.config.enableTracing,
      enableConsoleLogging: this.config.debugMode
    });
    
    // Initialize enhanced scoring engine (Phase 1 improvements + CD17 fixes)
    this.enhancedScorer = createEnhancedScoringEngine({
      confidenceThreshold: 0.65,
      clarificationMargin: 0.1,
      dampeningFactor: 0.5,
      sigmoidSteepness: 14,      // CD17: Steeper curve for better separation
      sigmoidMidpoint: 0.4,       // CD17: Lower = higher confidence for same score
      enableMultiIntent: true,
      enableClarification: true
    });
  }
  
  // --------------------------------------------------------------------------
  // MAIN ROUTING METHOD
  // --------------------------------------------------------------------------
  
  /**
   * Route a question using hybrid semantic + scoring approach
   */
  async route(
    questionText: string,
    userProfile?: UserProfile
  ): Promise<RoutedIntent> {
    const traceBuilder = this.traceLogger.startTrace(questionText, userProfile?.userId);
    const trace: RoutingTraceEntry[] = [];
    
    try {
      // Step 1: Analyze the question
      trace.push({ step: 'analyze', result: 'Starting question analysis' });
      const analysis = this.analyzer.analyze(questionText, userProfile);
      traceBuilder.setAnalysis(analysis);
      trace.push({
        step: 'analyze',
        result: `Found ${analysis.cardNames.length} cards, ${analysis.keywords.length} keywords`,
        details: { cards: analysis.cardNames, keywords: analysis.keywords }
      });
      
      // Step 2: Check for learned override from feedback
      const learnedOverride = this.feedbackCollector.getLearnedOverride(questionText);
      if (learnedOverride) {
        trace.push({
          step: 'learned-override',
          result: `Learned override: ${learnedOverride}`,
          details: { source: 'feedback' }
        });
        traceBuilder.setFeedbackOverride(learnedOverride, 0.95, 'learned');
        
        const routedIntent = this.buildRoutedIntent(
          learnedOverride, 0.95, 'override',
          ['Previously corrected by user feedback'],
          analysis, trace
        );
        
        traceBuilder.setFinalDecision(learnedOverride, 0.95, 'override', ['Learned from feedback']);
        traceBuilder.complete();
        
        return routedIntent;
      }
      
      // Step 3: Check for user profile override
      if (userProfile) {
        const userOverride = this.checkUserProfileOverride(analysis, userProfile);
        if (userOverride) {
          trace.push({
            step: 'user-override',
            result: `User override: ${userOverride.intent}`,
            details: { source: userOverride.source }
          });
          traceBuilder.setUserOverride(userOverride.intent, userOverride.source, userOverride.reason);
          
          const routedIntent = this.buildRoutedIntent(
            userOverride.intent, 0.9, 'override',
            [userOverride.reason],
            analysis, trace
          );
          
          traceBuilder.setFinalDecision(userOverride.intent, 0.9, 'override', [userOverride.reason]);
          traceBuilder.complete();
          
          return routedIntent;
        }
      }
      
      // Step 4: Get semantic classification (if enabled)
      let semanticResult: SemanticClassification | undefined;
      if (this.config.useSemanticRouter) {
        trace.push({ step: 'semantic', result: 'Running semantic classification' });
        
        const isAvailable = await this.semanticClassifier.isAvailable();
        if (isAvailable) {
          semanticResult = await this.semanticClassifier.classify(questionText, analysis);
          traceBuilder.setSemanticClassification(semanticResult);
          trace.push({
            step: 'semantic',
            result: `Semantic: ${semanticResult.intent} (${(semanticResult.confidence * 100).toFixed(1)}%)`,
            details: {
              confidence: semanticResult.confidence,
              reasons: semanticResult.reasons,
              timeMs: semanticResult.processingTimeMs
            }
          });
        } else {
          trace.push({ step: 'semantic', result: 'LLM unavailable, skipping semantic routing' });
          traceBuilder.addError('Semantic classifier unavailable');
        }
      }
      
      // Step 5: Get feature-based scoring
      trace.push({ step: 'scoring', result: 'Running feature-based scoring' });
      
      // Log compound features for debugging (CD17 holistic fixes)
      if (analysis.features.hasCombatOverlap) {
        trace.push({ step: 'compound-feature', result: 'Detected: combat-overlap (multiple combat keywords)' });
      }
      if (analysis.features.hasEffectPlusStack) {
        trace.push({ step: 'compound-feature', result: 'Detected: effect+stack (ETB/zone move + stack timing)' });
      }
      if (analysis.features.hasFizzle && analysis.features.hasETB) {
        trace.push({ step: 'compound-feature', result: 'Detected: fizzle+etb (fizzle + ETB keywords)' });
      }
      if (analysis.features.hasCardEffectStackInteraction) {
        trace.push({ step: 'compound-feature', result: 'Detected: card-effect+stack (trigger interaction)' });
      }
      if (analysis.features.hasTriggeredAbilityResponse) {
        trace.push({ step: 'compound-feature', result: 'Detected: triggered-ability-response (respond to trigger/ability)' });
      }
      if (analysis.features.hasStaticEffectWithTiming) {
        trace.push({ step: 'compound-feature', result: 'Detected: static-effect+timing (e.g., Leyline + flash)' });
      }
      if (analysis.features.hasKeywordInteractionConflict) {
        trace.push({ step: 'compound-feature', result: 'Detected: keyword-interaction-conflict (e.g., Hexproof + Protection)' });
      }
      if (analysis.features.hasRuleConflict) {
        trace.push({ step: 'compound-feature', result: 'Detected: rule-conflict (e.g., Blood Moon + Urborg)' });
      }
      if (analysis.features.hasSimultaneousTriggerResolution) {
        trace.push({ step: 'compound-feature', result: 'Detected: simultaneous-trigger-resolution (two abilities resolve at same time)' });
      }
      
      const scoredIntents = this.scoreAllIntents(analysis, userProfile);
      traceBuilder.setFeatureScoring(scoredIntents);
      const topScored = scoredIntents[0];
      trace.push({
        step: 'scoring',
        result: `Scored: ${topScored.kind} (${(topScored.confidence * 100).toFixed(1)}%)`,
        details: {
          topScores: scoredIntents.slice(0, 3).map(s => `${s.kind}:${s.confidence.toFixed(2)}`),
          compoundFeatures: {
            hasCombatOverlap: analysis.features.hasCombatOverlap,
            hasEffectPlusStack: analysis.features.hasEffectPlusStack,
            hasFizzle: analysis.features.hasFizzle,
            hasETB: analysis.features.hasETB,
            hasCardEffectStackInteraction: analysis.features.hasCardEffectStackInteraction,
            hasTriggeredAbilityResponse: analysis.features.hasTriggeredAbilityResponse,
            hasStaticEffectWithTiming: analysis.features.hasStaticEffectWithTiming,
            hasKeywordInteractionConflict: analysis.features.hasKeywordInteractionConflict,
            hasRuleConflict: analysis.features.hasRuleConflict,
            hasSimultaneousTriggerResolution: analysis.features.hasSimultaneousTriggerResolution
          }
        }
      });
      
      // Step 6: Blend/select final intent
      const finalDecision = this.selectFinalIntent(
        semanticResult,
        scoredIntents,
        analysis,
        userProfile,
        trace
      );
      
      traceBuilder.setFinalDecision(
        finalDecision.intent,
        finalDecision.confidence,
        finalDecision.source as any,
        finalDecision.reasons
      );
      
      // Step 7: Build routed intent
      const routedIntent = this.buildRoutedIntent(
        finalDecision.intent,
        finalDecision.confidence,
        finalDecision.source,
        finalDecision.reasons,
        analysis,
        trace,
        scoredIntents
      );
      
      // Log low confidence
      if (this.config.logLowConfidence && finalDecision.confidence < this.config.lowConfidenceThreshold) {
        console.log(`⚠️ Low confidence routing: "${questionText.substring(0, 50)}..." → ${finalDecision.intent} (${(finalDecision.confidence * 100).toFixed(1)}%)`);
      }
      
      traceBuilder.complete();
      
      return routedIntent;
      
    } catch (error) {
      traceBuilder.addError(error instanceof Error ? error.message : 'Unknown error');
      traceBuilder.setFinalDecision('GeneralRules', 0.3, 'fallback', ['Error during routing']);
      traceBuilder.complete();
      
      // Return fallback
      return this.buildRoutedIntent(
        'GeneralRules',
        0.3,
        'fallback',
        ['Error during routing, using fallback'],
        this.analyzer.analyze(questionText),
        trace
      );
    }
  }
  
  // --------------------------------------------------------------------------
  // INTENT SELECTION
  // --------------------------------------------------------------------------
  
  private selectFinalIntent(
    semanticResult: SemanticClassification | undefined,
    scoredIntents: ScoredIntent[],
    analysis: AnalyzedQuestion,
    userProfile: UserProfile | undefined,
    trace: RoutingTraceEntry[]
  ): { intent: IntentKind; confidence: number; source: string; reasons: string[] } {
    const topScored = scoredIntents[0];
    
    // If no semantic result, use scored
    if (!semanticResult) {
      trace.push({
        step: 'select',
        result: 'Using scored (no semantic)',
        details: { reason: 'Semantic unavailable' }
      });
      return {
        intent: topScored.kind,
        confidence: topScored.confidence,
        source: 'scored',
        reasons: topScored.reasons
      };
    }
    
    // Blend based on strategy
    switch (this.config.blendStrategy) {
      case 'semantic-first':
        return this.semanticFirstBlend(semanticResult, topScored, trace);
        
      case 'scored-first':
        return this.scoredFirstBlend(semanticResult, topScored, trace);
        
      case 'ensemble':
        return this.ensembleBlend(semanticResult, scoredIntents, trace);
        
      default:
        return this.semanticFirstBlend(semanticResult, topScored, trace);
    }
  }
  
  private semanticFirstBlend(
    semantic: SemanticClassification,
    scored: ScoredIntent,
    trace: RoutingTraceEntry[]
  ): { intent: IntentKind; confidence: number; source: string; reasons: string[] } {
    // Trust semantic if confidence is high enough
    if (semantic.confidence >= this.config.semanticConfidenceThreshold) {
      trace.push({
        step: 'blend',
        result: `Using semantic (confidence ${(semantic.confidence * 100).toFixed(1)}% >= threshold)`,
        details: { strategy: 'semantic-first' }
      });
      return {
        intent: semantic.intent,
        confidence: semantic.confidence,
        source: 'semantic',
        reasons: semantic.reasons
      };
    }
    
    // Otherwise fall back to scored
    trace.push({
      step: 'blend',
      result: `Falling back to scored (semantic confidence ${(semantic.confidence * 100).toFixed(1)}% < threshold)`,
      details: { strategy: 'semantic-first', threshold: this.config.semanticConfidenceThreshold }
    });
    return {
      intent: scored.kind,
      confidence: scored.confidence,
      source: 'scored',
      reasons: scored.reasons
    };
  }
  
  private scoredFirstBlend(
    semantic: SemanticClassification,
    scored: ScoredIntent,
    trace: RoutingTraceEntry[]
  ): { intent: IntentKind; confidence: number; source: string; reasons: string[] } {
    // Trust scored if confidence is high enough
    if (scored.confidence >= 0.7) {
      trace.push({
        step: 'blend',
        result: `Using scored (confidence ${(scored.confidence * 100).toFixed(1)}% >= 70%)`,
        details: { strategy: 'scored-first' }
      });
      return {
        intent: scored.kind,
        confidence: scored.confidence,
        source: 'scored',
        reasons: scored.reasons
      };
    }
    
    // Otherwise use semantic
    trace.push({
      step: 'blend',
      result: `Using semantic (scored confidence ${(scored.confidence * 100).toFixed(1)}% < 70%)`,
      details: { strategy: 'scored-first' }
    });
    return {
      intent: semantic.intent,
      confidence: semantic.confidence,
      source: 'semantic',
      reasons: semantic.reasons
    };
  }
  
  private ensembleBlend(
    semantic: SemanticClassification,
    scoredIntents: ScoredIntent[],
    trace: RoutingTraceEntry[]
  ): { intent: IntentKind; confidence: number; source: string; reasons: string[] } {
    // Combine scores with weighting
    const w = this.config.semanticWeight;
    const ensembleScores: Map<IntentKind, number> = new Map();
    
    // Add semantic score
    ensembleScores.set(semantic.intent, (semantic.confidence * w));
    for (const alt of semantic.alternatives) {
      const current = ensembleScores.get(alt.intent) || 0;
      ensembleScores.set(alt.intent, current + (alt.confidence * w));
    }
    
    // Add scored scores
    for (const scored of scoredIntents) {
      const current = ensembleScores.get(scored.kind) || 0;
      ensembleScores.set(scored.kind, current + (scored.confidence * (1 - w)));
    }
    
    // Find best
    let bestIntent: IntentKind = 'GeneralRules';
    let bestScore = 0;
    for (const [intent, score] of ensembleScores) {
      if (score > bestScore) {
        bestScore = score;
        bestIntent = intent;
      }
    }
    
    trace.push({
      step: 'blend',
      result: `Ensemble: ${bestIntent} (${(bestScore * 100).toFixed(1)}%)`,
      details: { 
        strategy: 'ensemble',
        semanticWeight: w,
        ensembleScores: Object.fromEntries(ensembleScores)
      }
    });
    
    // Get reasons from the source that contributed most
    const semanticContributed = bestIntent === semantic.intent;
    const scoredMatch = scoredIntents.find(s => s.kind === bestIntent);
    
    return {
      intent: bestIntent,
      confidence: Math.min(1, bestScore),
      source: 'ensemble',
      reasons: semanticContributed ? semantic.reasons : (scoredMatch?.reasons || [])
    };
  }
  
  // --------------------------------------------------------------------------
  // FEATURE-BASED SCORING
  // --------------------------------------------------------------------------
  
  private scoreAllIntents(
    analysis: AnalyzedQuestion,
    userProfile?: UserProfile
  ): ScoredIntent[] {
    // Use enhanced scoring engine with Phase 1 improvements:
    // - Diminishing returns for repeated features
    // - Sigmoid transformation for confidence
    // - Multi-intent detection
    // - Balanced feature weights
    
    const scoringResult = this.enhancedScorer.score(analysis);
    
    // Convert to ScoredIntent format
    const primary: ScoredIntent = {
      kind: scoringResult.primary.intent,
      confidence: scoringResult.primary.confidence,
      reasons: scoringResult.primary.reasons,
      contributingFeatures: Object.keys(scoringResult.featureBreakdown[scoringResult.primary.intent] || {}),
      ruleTopics: analysis.ruleTopics
    };
    
    const alternatives: ScoredIntent[] = scoringResult.alternatives.map(alt => ({
      kind: alt.intent,
      confidence: alt.confidence,
      reasons: [],
      contributingFeatures: [],
      ruleTopics: []
    }));
    
    // Apply user profile boost
    const allIntents = [primary, ...alternatives];
    if (userProfile) {
      for (const intent of allIntents) {
        if (userProfile.preferredIntents.includes(intent.kind)) {
          intent.confidence = Math.min(1, intent.confidence + 0.05);
          intent.reasons.push('User preference boost: +0.05');
        }
      }
    }
    
    // Sort by confidence
    allIntents.sort((a, b) => b.confidence - a.confidence);
    
    return allIntents;
  }
  
  private scoreIntent(
    kind: IntentKind,
    analysis: AnalyzedQuestion,
    userProfile?: UserProfile
  ): ScoredIntent {
    const weights = INTENT_FEATURE_WEIGHTS[kind];
    if (!weights) {
      return { kind, confidence: 0, reasons: [], contributingFeatures: [], ruleTopics: [] };
    }
    
    let score = weights.baseScore;
    const reasons: string[] = [];
    const contributingFeatures: string[] = [];
    
    // Apply positive feature weights
    for (const [feature, weight] of Object.entries(weights.positiveFeatures)) {
      const value = this.getFeatureValue(feature, analysis);
      if (value > 0) {
        score += value * weight;
        contributingFeatures.push(feature);
        reasons.push(`${feature}: +${(value * weight).toFixed(2)}`);
      }
    }
    
    // Apply topic boosts
    for (const topic of analysis.ruleTopics) {
      const boost = weights.topicBoosts[topic];
      if (boost) {
        score += boost;
        reasons.push(`Topic '${topic}': +${boost.toFixed(2)}`);
      }
    }
    
    // Apply user profile boost
    if (userProfile && userProfile.preferredIntents.includes(kind)) {
      score += 0.05;
      reasons.push('User preference: +0.05');
    }
    
    // Add topical boosts for specific keywords/phrases
    const questionLower = analysis.text.toLowerCase();
    
    // Boost GeneralRules for layer system questions
    if (kind === 'GeneralRules') {
      const isLayerSystemQuestion = questionLower.includes('layer system') || 
                                    questionLower.includes('how do layers work') ||
                                    questionLower.includes('how does the layer system') ||
                                    questionLower.includes('how does the layer') ||
                                    (questionLower.includes('layer') && questionLower.includes('work'));
      if (isLayerSystemQuestion && analysis.cardNames.length === 0) {
        score += 0.35;
        reasons.push('Layer system phrase boost: +0.35');
      }
      if (analysis.ruleTopics.includes('layers') && analysis.cardNames.length === 0 && 
          (questionLower.includes('how') || questionLower.includes('what'))) {
        score += 0.20;
        reasons.push('Layers topic without cards boost: +0.20');
      }
    }
    
    // Strong penalty for CardInteraction when it's a general layer system question
    if (kind === 'CardInteraction') {
      const isLayerSystemQuestion = questionLower.includes('layer system') || 
                                    questionLower.includes('how do layers work') ||
                                    questionLower.includes('how does the layer system') ||
                                    questionLower.includes('how does the layer') ||
                                    (questionLower.includes('layer') && questionLower.includes('work'));
      if (isLayerSystemQuestion && analysis.cardNames.length === 0) {
        score -= 1.0;  // Very strong penalty
        reasons.push('General layer system question penalty: -1.00');
      }
      if (analysis.ruleTopics.includes('layers') && analysis.cardNames.length === 0 && 
          (questionLower.includes('how') || questionLower.includes('what'))) {
        score -= 0.60;
        reasons.push('General layers question without cards penalty: -0.60');
      }
    }
    
    // Clamp to 0-1
    const confidence = Math.max(0, Math.min(1, score));
    
    return {
      kind,
      confidence,
      reasons,
      contributingFeatures,
      ruleTopics: analysis.ruleTopics.filter(t => weights.topicBoosts[t])
    };
  }
  
  private getFeatureValue(feature: string, analysis: AnalyzedQuestion): number {
    const f = analysis.features;
    
    switch (feature) {
      case 'hasPowerToughness': return f.hasPowerToughness ? 1 : 0;
      case 'hasBlocksAttacks': return f.hasBlocksAttacks ? 1 : 0;
      case 'hasDamageWords': return f.hasDamageWords ? 1 : 0;
      case 'hasCombatKeywords': return f.hasCombatKeywords ? 1 : 0;
      case 'hasResponseWords': return f.hasResponseWords ? 1 : 0;
      case 'hasStackWords': return f.hasStackWords ? 1 : 0;
      case 'hasPriorityWords': return f.hasPriorityWords ? 1 : 0;
      case 'hasLayerCards': return f.hasLayerCards ? 1 : 0;
      case 'hasReplacementCards': return f.hasReplacementCards ? 1 : 0;
      case 'hasZoneMoveCards': return f.hasZoneMoveCards ? 1 : 0;
      case 'isHowDoesWork': return f.isHowDoesWork ? 1 : 0;
      case 'isWhatHappens': return f.isWhatHappens ? 1 : 0;
      case 'isWhyQuestion': return f.isWhyQuestion ? 1 : 0;
      case 'isCanQuestion': return f.isCanQuestion ? 1 : 0;
      case 'singleCard': return analysis.cardNames.length === 1 ? 1 : 0;
      case 'multipleCards': return analysis.cardNames.length >= 2 ? 1 : 0;
      case 'mentionsInteraction': return analysis.mentionsInteraction ? 1 : 0;
      case 'singleKeywordFocus': 
        return analysis.keywords.length === 1 && analysis.cardNames.length === 0 ? 1 : 0;
      case 'looksLikeNonRules': return analysis.looksLikeNonRules ? 1 : 0;
      default: return 0;
    }
  }
  
  // --------------------------------------------------------------------------
  // OVERRIDES
  // --------------------------------------------------------------------------
  
  private checkUserProfileOverride(
    analysis: AnalyzedQuestion,
    profile: UserProfile
  ): { intent: IntentKind; source: 'alias' | 'preference' | 'learned' | 'manual'; reason: string } | undefined {
    // Check for strong routing adjustments
    for (const adj of profile.routingAdjustments) {
      if (analysis.normalizedText.includes(adj.pattern.toLowerCase()) && adj.boostAmount >= 0.4) {
        return {
          intent: adj.boostIntent,
          source: 'learned',
          reason: adj.reason
        };
      }
    }
    
    return undefined;
  }
  
  // --------------------------------------------------------------------------
  // BUILD ROUTED INTENT
  // --------------------------------------------------------------------------
  
  private buildRoutedIntent(
    intent: IntentKind,
    confidence: number,
    source: string,
    reasons: string[],
    analysis: AnalyzedQuestion,
    trace: RoutingTraceEntry[],
    allScored?: ScoredIntent[]
  ): RoutedIntent {
    const alternatives = allScored 
      ? allScored.filter(s => s.kind !== intent).slice(0, this.config.maxAlternatives)
      : [];
    
    const needsClarification = confidence < this.config.clarificationThreshold;
    
    return {
      primary: {
        kind: intent,
        confidence,
        reasons,
        contributingFeatures: [],
        ruleTopics: analysis.ruleTopics
      },
      alternatives,
      needsClarification,
      clarificationPrompt: needsClarification 
        ? this.buildClarificationPrompt(intent, alternatives)
        : undefined,
      clarificationOptions: needsClarification 
        ? [intent, ...alternatives.map(a => a.kind)]
        : undefined,
      analysis,
      routingTrace: trace,
      timestamp: Date.now()
    };
  }
  
  private buildClarificationPrompt(intent: IntentKind, alternatives: ScoredIntent[]): string {
    const altList = alternatives.slice(0, 2).map(a => a.kind).join(', ');
    return `I'm not entirely sure what you're asking about. Did you mean to ask about ${intent}${altList ? `, or perhaps ${altList}` : ''}?`;
  }
  
  // --------------------------------------------------------------------------
  // FEEDBACK
  // --------------------------------------------------------------------------
  
  /**
   * Record feedback for learning
   */
  recordFeedback(
    question: string,
    routedIntent: IntentKind,
    correctIntent: IntentKind,
    confidence: number,
    userId?: string
  ): void {
    if (!this.config.enableLearning) return;
    
    this.feedbackCollector.recordCorrection(
      question,
      routedIntent,
      correctIntent,
      confidence,
      userId
    );
    
    // Link to trace if found
    const trace = this.traceLogger.findTraceForQuestion(question);
    if (trace) {
      this.traceLogger.linkFeedback(trace.id, correctIntent);
    }
  }
  
  // --------------------------------------------------------------------------
  // ACCESSORS
  // --------------------------------------------------------------------------
  
  getSemanticClassifier(): SemanticIntentClassifier {
    return this.semanticClassifier;
  }
  
  getFeedbackCollector(): FeedbackCollector {
    return this.feedbackCollector;
  }
  
  getTraceLogger(): RoutingTraceLogger {
    return this.traceLogger;
  }
  
  getConfig(): HybridRouterConfig {
    return { ...this.config };
  }
  
  updateConfig(config: Partial<HybridRouterConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Check if semantic routing is available
   */
  async isSemanticAvailable(): Promise<boolean> {
    return this.semanticClassifier.isAvailable();
  }
  
  /**
   * Get routing statistics
   */
  getStats(): {
    traces: ReturnType<RoutingTraceLogger['getStats']>;
    feedback: ReturnType<FeedbackCollector['getStats']>;
  } {
    return {
      traces: this.traceLogger.getStats(),
      feedback: this.feedbackCollector.getStats()
    };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createHybridRouter(
  config?: Partial<HybridRouterConfig>
): HybridAdaptiveRouter {
  return new HybridAdaptiveRouter(config);
}
