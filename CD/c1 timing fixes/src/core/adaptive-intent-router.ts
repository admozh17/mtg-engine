/**
 * MTG Adaptive Router - Intent Router
 * 
 * Feature-based scoring system for intent routing with confidence scores,
 * clarification support, and full traceability.
 */

import {
  IntentKind,
  RuleTopic,
  ScoredIntent,
  RoutedIntent,
  AnalyzedQuestion,
  RoutingTraceEntry,
  UserProfile,
  RouterConfig,
  DEFAULT_ROUTER_CONFIG
} from './types';
import { QuestionAnalyzer, createQuestionAnalyzer } from './question-analyzer';

// ============================================================================
// INTENT SCORING WEIGHTS
// ============================================================================

interface IntentWeights {
  features: Record<string, number>;
  topicBoosts: Record<RuleTopic, number>;
  penalties: Record<string, number>;
  baseScore: number;
}

const INTENT_WEIGHTS: Record<IntentKind, IntentWeights> = {
  CombatResolution: {
    features: {
      hasPowerToughness: 0.25,
      hasBlocksAttacks: 0.35,
      hasDamageWords: 0.15,
      hasCombatKeywords: 0.20,
      isWhatHappens: 0.10
    },
    topicBoosts: {
      'combat': 0.30,
      'keywords': 0.10,
      'state-based': 0.05,
      'continuous': 0.05,
      'layers': 0.05,
      'stack': -0.10,
      'timing': -0.05,
      'triggers': 0,
      'replacement': 0,
      'zone-move': -0.10,
      'targeting': 0,
      'costs': -0.05,
      'mana': -0.10,
      'turn-structure': 0
    },
    penalties: {
      hasLayerCards: 0.05, // Small penalty, might be CardInteraction
      hasZoneMoveCards: -0.15,
      isHowDoesWork: -0.10
    },
    baseScore: 0.10
  },
  
  CardInteraction: {
    features: {
      hasLayerCards: 0.30,
      cardCount: 0.10, // per card
      isWhatHappens: 0.15,
      mentionsInteraction: 0.20
    },
    topicBoosts: {
      'layers': 0.30,
      'continuous': 0.25,
      'triggers': 0.15,
      'combat': 0.05,
      'keywords': 0,
      'state-based': 0.05,
      'stack': 0.05,
      'timing': 0.05,
      'replacement': 0.10,
      'zone-move': 0.05,
      'targeting': 0,
      'costs': 0,
      'mana': 0,
      'turn-structure': 0
    },
    penalties: {
      hasBlocksAttacks: -0.10,
      isHowDoesWork: 0.05 // Actually a boost for single card
    },
    baseScore: 0.05
  },
  
  KeywordRules: {
    features: {
      hasCombatKeywords: 0.25,
      isHowDoesWork: 0.15,
      isCanQuestion: 0.10
    },
    topicBoosts: {
      'keywords': 0.35,
      'combat': 0.10,
      'targeting': 0.10,
      'continuous': 0.05,
      'layers': 0,
      'state-based': 0.05,
      'stack': 0,
      'timing': 0,
      'triggers': 0,
      'replacement': 0.05,
      'zone-move': 0.05,
      'costs': 0.05,
      'mana': 0,
      'turn-structure': 0
    },
    penalties: {
      hasBlocksAttacks: -0.10,
      cardCount: -0.05 // per card
    },
    baseScore: 0.05
  },
  
  CardRules: {
    features: {
      isHowDoesWork: 0.30,
      singleCard: 0.25
    },
    topicBoosts: {
      'keywords': 0.10,
      'timing': 0.10,
      'stack': 0.05,
      'combat': 0,
      'continuous': 0.05,
      'layers': 0.05,
      'state-based': 0,
      'triggers': 0.05,
      'replacement': 0.05,
      'zone-move': 0.05,
      'targeting': 0.05,
      'costs': 0.10,
      'mana': 0.10,
      'turn-structure': 0.05
    },
    penalties: {
      cardCount: -0.10, // penalty for multiple cards
      hasBlocksAttacks: -0.15
    },
    baseScore: 0.05
  },
  
  StackTiming: {
    features: {
      hasResponseWords: 0.30,
      hasStackWords: 0.25,
      hasPriorityWords: 0.15
    },
    topicBoosts: {
      'stack': 0.35,
      'timing': 0.30,
      'triggers': 0.10,
      'combat': 0,
      'keywords': 0,
      'continuous': 0,
      'layers': 0,
      'state-based': 0,
      'replacement': 0.05,
      'zone-move': 0.05,
      'targeting': 0.05,
      'costs': 0.05,
      'mana': 0.05,
      'turn-structure': 0.10
    },
    penalties: {
      hasBlocksAttacks: -0.10,
      hasPowerToughness: -0.10
    },
    baseScore: 0.05
  },
  
  ZoneReplacement: {
    features: {
      hasZoneMoveCards: 0.30,
      hasReplacementCards: 0.25
    },
    topicBoosts: {
      'zone-move': 0.35,
      'replacement': 0.30,
      'triggers': 0.15,
      'combat': 0,
      'keywords': 0.05,
      'continuous': 0.05,
      'layers': 0,
      'state-based': 0.05,
      'stack': 0.05,
      'timing': 0.05,
      'targeting': 0,
      'costs': 0,
      'mana': 0,
      'turn-structure': 0
    },
    penalties: {
      hasBlocksAttacks: -0.15,
      hasPowerToughness: -0.10
    },
    baseScore: 0.05
  },
  
  GeneralRules: {
    features: {
      isHowDoesWork: 0.15,
      isWhyQuestion: 0.15
    },
    topicBoosts: {
      'state-based': 0.25,
      'turn-structure': 0.20,
      'mana': 0.15,
      'costs': 0.10,
      'combat': 0.05,
      'keywords': 0.05,
      'continuous': 0.05,
      'layers': 0.10,
      'stack': 0.10,
      'timing': 0.10,
      'triggers': 0.10,
      'replacement': 0.05,
      'zone-move': 0.05,
      'targeting': 0.05
    },
    penalties: {
      cardCount: -0.05
    },
    baseScore: 0.10
  },
  
  NonRules: {
    features: {
      looksLikeNonRules: 0.50
    },
    topicBoosts: {
      'combat': -0.20,
      'keywords': -0.20,
      'continuous': -0.20,
      'layers': -0.20,
      'state-based': -0.20,
      'stack': -0.20,
      'timing': -0.20,
      'triggers': -0.20,
      'replacement': -0.20,
      'zone-move': -0.20,
      'targeting': -0.20,
      'costs': -0.20,
      'mana': -0.20,
      'turn-structure': -0.20
    },
    penalties: {},
    baseScore: 0.05
  },
  
  Clarification: {
    features: {},
    topicBoosts: {
      'combat': 0,
      'keywords': 0,
      'continuous': 0,
      'layers': 0,
      'state-based': 0,
      'stack': 0,
      'timing': 0,
      'triggers': 0,
      'replacement': 0,
      'zone-move': 0,
      'targeting': 0,
      'costs': 0,
      'mana': 0,
      'turn-structure': 0
    },
    penalties: {},
    baseScore: 0
  }
};

// ============================================================================
// ADAPTIVE INTENT ROUTER CLASS
// ============================================================================

export class AdaptiveIntentRouter {
  private analyzer: QuestionAnalyzer;
  private config: RouterConfig;
  
  constructor(config: Partial<RouterConfig> = {}) {
    this.analyzer = createQuestionAnalyzer();
    this.config = { ...DEFAULT_ROUTER_CONFIG, ...config };
  }
  
  /**
   * Route a question to the best intent with full scoring
   */
  public route(
    questionText: string,
    userProfile?: UserProfile
  ): RoutedIntent {
    const trace: RoutingTraceEntry[] = [];
    const startTime = Date.now();
    
    // Step 1: Analyze the question
    trace.push({ step: 'analyze', result: 'Starting question analysis' });
    const analysis = this.analyzer.analyze(questionText, userProfile);
    trace.push({
      step: 'analyze',
      result: `Found ${analysis.cardNames.length} cards, ${analysis.keywords.length} keywords, ${analysis.ruleTopics.length} topics`,
      details: {
        cards: analysis.cardNames,
        keywords: analysis.keywords,
        topics: analysis.ruleTopics
      }
    });
    
    // Step 2: Score all intents
    trace.push({ step: 'score', result: 'Scoring all intents' });
    const scoredIntents = this.scoreAllIntents(analysis, userProfile, trace);
    
    // Step 3: Sort by confidence
    scoredIntents.sort((a, b) => b.confidence - a.confidence);
    trace.push({
      step: 'rank',
      result: `Ranked ${scoredIntents.length} intents`,
      details: { rankings: scoredIntents.map(s => `${s.kind}: ${s.confidence.toFixed(3)}`) }
    });
    
    // Step 4: Check for clarification need
    const primary = scoredIntents[0];
    const alternatives = scoredIntents.slice(1, this.config.maxAlternatives + 1);
    
    let needsClarification = false;
    let clarificationPrompt: string | undefined;
    let clarificationOptions: string[] | undefined;
    
    if (primary.confidence < this.config.clarificationThreshold) {
      needsClarification = true;
      clarificationPrompt = this.buildClarificationPrompt(primary, alternatives, analysis);
      clarificationOptions = [primary.kind, ...alternatives.map(a => a.kind)];
      trace.push({
        step: 'clarification',
        result: `Low confidence (${primary.confidence.toFixed(3)}), clarification needed`,
        details: { threshold: this.config.clarificationThreshold }
      });
    }
    
    // Step 5: Check for close alternatives (disambiguation)
    const closeAlternative = alternatives.find(
      a => Math.abs(a.confidence - primary.confidence) < 0.1
    );
    if (closeAlternative && !needsClarification) {
      trace.push({
        step: 'disambiguation',
        result: `Close alternative detected: ${closeAlternative.kind} (${closeAlternative.confidence.toFixed(3)})`,
        details: { gap: Math.abs(closeAlternative.confidence - primary.confidence) }
      });
    }
    
    const processingTime = Date.now() - startTime;
    trace.push({
      step: 'complete',
      result: `Routing complete in ${processingTime}ms`,
      details: { selectedIntent: primary.kind }
    });
    
    return {
      primary,
      alternatives,
      needsClarification,
      clarificationPrompt,
      clarificationOptions,
      analysis,
      routingTrace: trace,
      timestamp: Date.now()
    };
  }
  
  // --------------------------------------------------------------------------
  // SCORING LOGIC
  // --------------------------------------------------------------------------
  
  private scoreAllIntents(
    analysis: AnalyzedQuestion,
    userProfile: UserProfile | undefined,
    trace: RoutingTraceEntry[]
  ): ScoredIntent[] {
    const intents: IntentKind[] = [
      'CombatResolution',
      'CardInteraction',
      'KeywordRules',
      'CardRules',
      'StackTiming',
      'ZoneReplacement',
      'GeneralRules',
      'NonRules'
    ];
    
    return intents.map(kind => this.scoreIntent(kind, analysis, userProfile, trace));
  }
  
  private scoreIntent(
    kind: IntentKind,
    analysis: AnalyzedQuestion,
    userProfile: UserProfile | undefined,
    trace: RoutingTraceEntry[]
  ): ScoredIntent {
    const weights = INTENT_WEIGHTS[kind];
    if (!weights) {
      return {
        kind,
        confidence: 0,
        reasons: ['No weights defined'],
        contributingFeatures: [],
        ruleTopics: []
      };
    }
    
    let score = weights.baseScore;
    const reasons: string[] = [];
    const contributingFeatures: string[] = [];
    
    // Apply feature weights
    for (const [feature, weight] of Object.entries(weights.features)) {
      const featureValue = this.getFeatureValue(feature, analysis);
      if (featureValue > 0) {
        const contribution = featureValue * weight;
        score += contribution;
        contributingFeatures.push(feature);
        reasons.push(`${feature}: +${contribution.toFixed(3)}`);
      }
    }
    
    // Apply topic boosts
    for (const topic of analysis.ruleTopics) {
      const boost = weights.topicBoosts[topic];
      if (boost && boost !== 0) {
        score += boost;
        if (boost > 0) {
          reasons.push(`Topic '${topic}': +${boost.toFixed(3)}`);
        }
      }
    }
    
    // Apply penalties
    for (const [feature, penalty] of Object.entries(weights.penalties)) {
      const featureValue = this.getFeatureValue(feature, analysis);
      if (featureValue > 0) {
        score += penalty * featureValue;
        if (penalty < 0) {
          reasons.push(`${feature} penalty: ${(penalty * featureValue).toFixed(3)}`);
        }
      }
    }
    
    // Apply user profile adjustments
    if (userProfile) {
      score = this.applyUserProfileBoosts(kind, score, analysis, userProfile, reasons);
    }
    
    // Apply intent hints from keyword database
    if (analysis.intentHints.includes(kind)) {
      const hintBoost = 0.15;
      score += hintBoost;
      reasons.push(`Keyword hint match: +${hintBoost}`);
    }
    
    // Clamp to 0-1 range
    const confidence = Math.max(0, Math.min(1, score));
    
    return {
      kind,
      confidence,
      reasons,
      contributingFeatures,
      ruleTopics: analysis.ruleTopics.filter(t => 
        (weights.topicBoosts[t] || 0) > 0
      )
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
      case 'cardCount': return f.cardCount;
      case 'singleCard': return f.cardCount === 1 ? 1 : 0;
      case 'hasLayerCards': return f.hasLayerCards ? 1 : 0;
      case 'hasReplacementCards': return f.hasReplacementCards ? 1 : 0;
      case 'hasZoneMoveCards': return f.hasZoneMoveCards ? 1 : 0;
      case 'isHowDoesWork': return f.isHowDoesWork ? 1 : 0;
      case 'isWhatHappens': return f.isWhatHappens ? 1 : 0;
      case 'isWhyQuestion': return f.isWhyQuestion ? 1 : 0;
      case 'isCanQuestion': return f.isCanQuestion ? 1 : 0;
      case 'looksLikeNonRules': return analysis.looksLikeNonRules ? 1 : 0;
      case 'mentionsInteraction': return analysis.mentionsInteraction ? 1 : 0;
      default: return 0;
    }
  }
  
  private applyUserProfileBoosts(
    kind: IntentKind,
    score: number,
    analysis: AnalyzedQuestion,
    userProfile: UserProfile,
    reasons: string[]
  ): number {
    let adjustedScore = score;
    
    // Boost preferred intents
    if (userProfile.preferredIntents.includes(kind)) {
      const boost = 0.05;
      adjustedScore += boost;
      reasons.push(`User preferred intent: +${boost}`);
    }
    
    // Apply custom routing adjustments
    for (const adjustment of userProfile.routingAdjustments) {
      if (
        adjustment.boostIntent === kind &&
        analysis.normalizedText.includes(adjustment.pattern.toLowerCase())
      ) {
        adjustedScore += adjustment.boostAmount;
        reasons.push(`Custom adjustment (${adjustment.reason}): +${adjustment.boostAmount}`);
      }
    }
    
    // Penalize previously failed intents
    const recentFailure = userProfile.failedIntents.find(
      f => f.routedIntent === kind &&
           f.timestamp > Date.now() - 7 * 24 * 60 * 60 * 1000 // Last 7 days
    );
    if (recentFailure) {
      const penalty = -0.05;
      adjustedScore += penalty;
      reasons.push(`Recent failure penalty: ${penalty}`);
    }
    
    return adjustedScore;
  }
  
  // --------------------------------------------------------------------------
  // CLARIFICATION LOGIC
  // --------------------------------------------------------------------------
  
  private buildClarificationPrompt(
    primary: ScoredIntent,
    alternatives: ScoredIntent[],
    analysis: AnalyzedQuestion
  ): string {
    const topOptions = [primary, ...alternatives.slice(0, 2)];
    
    const intentDescriptions: Record<IntentKind, string> = {
      CombatResolution: 'combat damage and blocking',
      CardInteraction: 'how multiple cards interact',
      KeywordRules: 'what a keyword ability does',
      CardRules: 'how a specific card works',
      StackTiming: 'timing and responses on the stack',
      ZoneReplacement: 'zone changes and replacement effects',
      GeneralRules: 'general game rules',
      NonRules: 'non-rules question',
      Clarification: 'need more info'
    };
    
    const options = topOptions
      .map(opt => `• ${intentDescriptions[opt.kind]}`)
      .join('\n');
    
    return `I'm not quite sure what you're asking about. Are you asking about:\n${options}\n\nCould you clarify?`;
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  public updateConfig(config: Partial<RouterConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  public getConfig(): RouterConfig {
    return { ...this.config };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createAdaptiveRouter(
  config?: Partial<RouterConfig>
): AdaptiveIntentRouter {
  return new AdaptiveIntentRouter(config);
}
