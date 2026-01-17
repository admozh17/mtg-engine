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
      'layers': 0.20,  // Reduced from 0.30 to prevent hijacking general layer questions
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
      isHowDoesWork: 0.05, // Actually a boost for single card
      // Strong penalty for general layer system questions without cards
      generalLayerQuestion: -0.50  // Applied conditionally in scoring logic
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
      singleCard: 0.50,  // Increased from 0.25
      cardCount: 0.20     // Increased from implicit 0.1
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
      cardCount: -0.05,  // Reduced from -0.10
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
      hasZoneMoveCards: 0.40,  // Increased from 0.30
      hasReplacementCards: 0.25,
      hasReplacementKeywords: 0.30  // New feature for persist/undying
    },
    topicBoosts: {
      'zone-move': 0.40,  // Increased from 0.35
      'replacement': 0.35,  // Increased from 0.30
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
      isWhyQuestion: 0.15,
      hasGeneralRulePhrases: 0.30  // New feature for "phases", "turn structure", "layers"
    },
    topicBoosts: {
      'state-based': 0.25,
      'turn-structure': 0.30,  // Increased from 0.20
      'mana': 0.15,
      'costs': 0.10,
      'combat': 0.05,
      'keywords': 0.05,
      'continuous': 0.05,
      'layers': 0.30,  // Increased from 0.10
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
      looksLikeNonRules: 0.30  // Reduced from 0.50 to avoid false positives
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
    penalties: {
      hasCardNames: -0.40  // Strong penalty if card name detected
    },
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
    
    // Step 3.5: Apply tie-breaker logic (Step 5: Add Tie-Breaker Logic)
    const primary = scoredIntents[0];
    const second = scoredIntents[1];
    
    if (second && (primary.confidence - second.confidence) < 0.1) {
      // Close scores - use keyword hints as tie-breaker
      const primaryHasHint = analysis.intentHints.includes(primary.kind);
      const secondHasHint = analysis.intentHints.includes(second.kind);
      
      if (secondHasHint && !primaryHasHint) {
        // Second intent has keyword hint, swap them
        scoredIntents[0] = second;
        scoredIntents[1] = primary;
        trace.push({
          step: 'tie-break',
          result: `Tie-breaker: ${second.kind} has keyword hint, swapped with ${primary.kind}`,
          details: {
            originalPrimary: primary.kind,
            newPrimary: second.kind,
            scoreDiff: (primary.confidence - second.confidence).toFixed(3)
          }
        });
      } else {
        trace.push({
          step: 'tie-break',
          result: `Tie-breaker: ${primary.kind} wins (has hint: ${primaryHasHint}, score diff: ${(primary.confidence - second.confidence).toFixed(3)})`,
          details: {
            primary: primary.kind,
            second: second.kind
          }
        });
      }
    }
    
    // Additional tie-breaker: if ZoneReplacement and StackTiming are close, prefer ZoneReplacement for replacement keywords
    const finalPrimary = scoredIntents[0];
    if (finalPrimary.kind === 'StackTiming' && scoredIntents.length > 1) {
      const zoneReplacementAlt = scoredIntents.find(a => a.kind === 'ZoneReplacement');
      if (zoneReplacementAlt && (finalPrimary.confidence - zoneReplacementAlt.confidence) < 0.1) {
        const hasReplacementKeywords = this.getFeatureValue('hasReplacementKeywords', analysis) > 0;
        if (hasReplacementKeywords || analysis.keywords.includes('persist') || analysis.keywords.includes('undying')) {
          // Swap ZoneReplacement to primary
          const stackIndex = scoredIntents.findIndex(s => s.kind === 'StackTiming');
          const zoneIndex = scoredIntents.findIndex(s => s.kind === 'ZoneReplacement');
          if (stackIndex >= 0 && zoneIndex >= 0) {
            [scoredIntents[stackIndex], scoredIntents[zoneIndex]] = [scoredIntents[zoneIndex], scoredIntents[stackIndex]];
            trace.push({
              step: 'tie-break',
              result: 'Tie-breaker: ZoneReplacement preferred over StackTiming for replacement keywords',
              details: { hasReplacementKeywords, keywords: analysis.keywords }
            });
          }
        }
      }
    }
    
    // Step 4: Check for clarification need
    const finalPrimaryAfterTieBreak = scoredIntents[0];
    const alternatives = scoredIntents.slice(1, this.config.maxAlternatives + 1);
    
    let needsClarification = false;
    let clarificationPrompt: string | undefined;
    let clarificationOptions: string[] | undefined;
    
    if (finalPrimaryAfterTieBreak.confidence < this.config.clarificationThreshold) {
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
    
    // Add topical boosts for specific keywords/phrases
    const questionLower = analysis.text.toLowerCase();
    
    // Boost ZoneReplacement for persist/undying keywords (Step 3: Improve ZoneReplacement Boosting)
    if (kind === 'ZoneReplacement') {
      const hasReplacementKeywords = this.getFeatureValue('hasReplacementKeywords', analysis) > 0;
      if (hasReplacementKeywords) {
        score += 0.30;  // Stronger boost
        reasons.push('Replacement keywords boost: +0.300');
      }
      if (analysis.keywords.includes('persist') || analysis.keywords.includes('undying')) {
        score += 0.20;
        reasons.push('Persist/undying keyword boost: +0.200');
      }
      if (questionLower.includes('persist') || questionLower.includes('undying')) {
        score += 0.15;
        reasons.push('Persist/undying phrase boost: +0.150');
      }
      
      // Check for known persist cards (Step 3)
      const persistCards = ['kitchen finks', 'finks', 'murderous redcap', 'redcap'];
      const hasPersistCard = analysis.cardNames.some(card => 
        persistCards.some(pc => card.includes(pc) || pc.includes(card))
      );
      if (hasPersistCard) {
        score += 0.20;
        reasons.push('Known persist card boost: +0.200');
      }
    }
    
    // Boost GeneralRules for turn structure phrases (Step 4: Add Turn Structure & Layer Topic Detection)
    if (kind === 'GeneralRules') {
      const hasGeneralRulePhrases = this.getFeatureValue('hasGeneralRulePhrases', analysis) > 0;
      if (hasGeneralRulePhrases) {
        score += 0.30;
        reasons.push('General rule phrases boost: +0.300');
      }
      if (questionLower.includes('phases') || questionLower.includes('turn structure') || 
          questionLower.includes('phases of a turn')) {
        score += 0.20;
        reasons.push('Turn structure phrase boost: +0.200');
      }
      if (questionLower.includes('layers') && !questionLower.includes('card')) {
        score += 0.15;
        reasons.push('Layers system phrase boost: +0.150');
      }
      // Strong boost for layer system questions (especially without specific cards)
      const isLayerSystemQuestion = questionLower.includes('layer system') || 
                                    questionLower.includes('how do layers work') || 
                                    questionLower.includes('how layers work') ||
                                    questionLower.includes('how does the layer system') ||
                                    questionLower.includes('how does the layer') ||
                                    (questionLower.includes('layer') && questionLower.includes('work') && analysis.cardNames.length === 0);
      if (isLayerSystemQuestion) {
        score += 0.35;  // Stronger boost
        reasons.push('Layer system phrase boost: +0.350');
      }
      // Additional boost if layers topic without cards
      if (analysis.ruleTopics.includes('layers') && analysis.cardNames.length === 0 && 
          (questionLower.includes('how') || questionLower.includes('what'))) {
        score += 0.20;
        reasons.push('Layers topic without cards boost: +0.200');
      }
    }
    
    // Boost CardRules for "how does" + card name
    if (kind === 'CardRules') {
      if (questionLower.includes('how does') && analysis.cardNames.length > 0) {
        score += 0.20;
        reasons.push('"How does" + card name boost: +0.200');
      }
      if (questionLower.includes('how do i activate') || questionLower.includes('how do i use')) {
        score += 0.25;
        reasons.push('Activation question boost: +0.250');
      }
    }
    
    // Reduce NonRules if card names detected (Step 2: Refine NonRules Pattern Matching)
    if (kind === 'NonRules') {
      // Check for strong non-rules keywords that override card name penalty
      const strongNonRulesKeywords = /\b(price|cost|worth|how much|buy|sell|trade|value|meme|joke|good card|best card|worst card|storm crow)\b/i;
      const hasStrongNonRulesKeyword = strongNonRulesKeywords.test(questionLower);
      
      if (!hasStrongNonRulesKeyword) {
        // Only apply penalties if no strong non-rules keywords
        if (analysis.features.singleCard) {
          score -= 0.50;  // Strong penalty if single card detected
          reasons.push('Single card detected penalty: -0.500');
        }
        if (analysis.cardNames.length > 0) {
          score -= 0.40;
          reasons.push('Card name detected penalty: -0.400');
        }
      } else {
        // Boost NonRules for strong keywords
        score += 0.20;
        reasons.push('Strong non-rules keyword boost: +0.200');
      }
      
      if (analysis.intentHints.length > 0 && score < 0.5) {
        score -= 0.10;
        reasons.push('Intent hints suggest rules question: -0.100');
      }
    }
    
    // Boost CardRules for explanation verbs + card name (Step 2)
    if (kind === 'CardRules') {
      const hasExplanationVerb = questionLower.match(/\b(explain|describe|how does|how do|what does|what do)\b/);
      if (hasExplanationVerb && analysis.cardNames.length > 0) {
        score += 0.30;
        reasons.push('Explanation verb + card name boost: +0.300');
      }
    }
    
      // Very strong penalty for CardInteraction when it's a general layer system question (not about specific cards)
    if (kind === 'CardInteraction') {
      const isLayerSystemQuestion = questionLower.includes('layer system') || 
                                    questionLower.includes('how do layers work') ||
                                    questionLower.includes('how does the layer system') ||
                                    questionLower.includes('how does the layer') ||
                                    (questionLower.includes('layer') && questionLower.includes('work'));
      
      // If it's a general layer system question without cards, heavily penalize CardInteraction
      if (isLayerSystemQuestion && analysis.cardNames.length === 0) {
        score -= 0.80;  // Very strong penalty - should push it below GeneralRules
        reasons.push('General layer system question penalty: -0.800');
      }
      
      // Also penalize if layers topic but no specific cards mentioned
      if (analysis.ruleTopics.includes('layers') && analysis.cardNames.length === 0 && 
          (questionLower.includes('how') || questionLower.includes('what'))) {
        score -= 0.50;  // Strong penalty
        reasons.push('General layers question without cards penalty: -0.500');
      }
      
      // Penalize if hasLayerCards feature but no actual cards detected (false positive)
      if (analysis.features.hasLayerCards && analysis.cardNames.length === 0 && 
          questionLower.includes('layer')) {
        score -= 0.40;
        reasons.push('Layer cards feature without actual cards penalty: -0.400');
      }
      
      // Additional check: if question is about "the layer system" or "how layers work" (general), penalize heavily
      if ((questionLower.includes('the layer system') || questionLower.includes('layers work')) && 
          analysis.cardNames.length === 0) {
        score -= 0.70;
        reasons.push('General layer system explanation question penalty: -0.700');
      }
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
      case 'hasCardNames': return analysis.cardNames.length > 0 ? 1 : 0;
      case 'hasReplacementKeywords': {
        const q = analysis.text.toLowerCase();
        return (q.includes('persist') || q.includes('undying') || 
                analysis.keywords.includes('persist') || analysis.keywords.includes('undying')) ? 1 : 0;
      }
      case 'hasGeneralRulePhrases': {
        const q = analysis.text.toLowerCase();
        return (q.includes('phases') || q.includes('turn structure') || 
                q.includes('layers') || q.includes('state-based')) ? 1 : 0;
      }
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
      if (adjustment.boostIntent === kind) {
        const pattern = (adjustment.pattern || '').toLowerCase();
        const questionText = analysis.normalizedText.toLowerCase();
        
        // Add pattern filter to prevent over-triggering
        if (pattern.length >= 3 && questionText.split(' ').length >= 3) {
          if (questionText.includes(pattern)) {
            adjustedScore += adjustment.boostAmount;
            reasons.push(`Custom adjustment (${adjustment.reason}): +${adjustment.boostAmount}`);
          }
        }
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
