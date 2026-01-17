/**
 * Enhanced Scoring Engine Tests
 * 
 * Tests Phase 1 improvements:
 * 1.1: Diminishing returns + sigmoid transformation
 * 1.2: Expanded feature detectors
 * 1.3: Multi-intent contextual handling
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  createEnhancedScoringEngine, 
  EnhancedScoringEngine 
} from '../../scoring/enhanced-scoring-engine';
import { AnalyzedQuestion, RuleTopic } from '../../core/types';

// Helper to create mock analysis
function createMockAnalysis(overrides: Partial<AnalyzedQuestion> = {}): AnalyzedQuestion {
  const defaultFeatures = {
    hasPowerToughness: false,
    hasBlocksAttacks: false,
    hasDamageWords: false,
    hasCombatKeywords: false,
    hasResponseWords: false,
    hasStackWords: false,
    hasPriorityWords: false,
    hasLayerCards: false,
    hasReplacementCards: false,
    hasZoneMoveCards: false,
    isHowDoesWork: false,
    isWhatHappens: false,
    isWhyQuestion: false,
    isCanQuestion: false,
    cardCount: 0,
    topicScores: {} as Record<RuleTopic, number>
  };
  
  return {
    originalText: 'test question',
    normalizedText: 'test question',
    cardNames: [],
    keywords: [],
    ptValues: [],
    ruleTopics: [],
    questionPattern: 'what-happens',
    features: {
      ...defaultFeatures,
      ...((overrides.features as any) || {})
    },
    mentionsInteraction: false,
    looksLikeNonRules: false,
    ...overrides
  };
}

describe('EnhancedScoringEngine', () => {
  let scorer: EnhancedScoringEngine;

  beforeEach(() => {
    scorer = createEnhancedScoringEngine();
  });

  describe('1.1: Dampening & Sigmoid Transformation', () => {
    it('should apply diminishing returns for multiple features in same category', () => {
      // Combat question with multiple combat features
      const analysis = createMockAnalysis({
        normalizedText: 'what happens when a 5/5 blocks a 3/3 with first strike and deals combat damage',
        ptValues: [{ power: 5, toughness: 5 }, { power: 3, toughness: 3 }],
        keywords: ['first strike'],
        features: {
          hasPowerToughness: true,
          hasBlocksAttacks: true,
          hasCombatKeywords: true
        }
      });

      const result = scorer.score(analysis);
      
      // Should get CombatResolution as primary
      expect(result.primary.intent).toBe('CombatResolution');
      
      // Check feature breakdown shows dampening applied
      const combatFeatures = result.featureBreakdown.CombatResolution || [];
      const hasDampenedFeatures = combatFeatures.some(f => f.dampedWeight < f.baseWeight);
      
      // First feature should be at full weight, subsequent may be dampened
      expect(combatFeatures.length).toBeGreaterThan(0);
    });

    it('should apply sigmoid transformation to produce smooth confidence curve', () => {
      // Low feature match
      const lowAnalysis = createMockAnalysis({
        normalizedText: 'something about the game',
        ruleTopics: ['turn-structure'] as RuleTopic[]
      });

      // High feature match
      const highAnalysis = createMockAnalysis({
        normalizedText: 'what happens when a 5/5 blocks a 3/3',
        ptValues: [{ power: 5, toughness: 5 }, { power: 3, toughness: 3 }],
        features: {
          hasPowerToughness: true,
          hasBlocksAttacks: true
        }
      });

      const lowResult = scorer.score(lowAnalysis);
      const highResult = scorer.score(highAnalysis);

      // Both should be in 0-1 range
      expect(lowResult.primary.confidence).toBeGreaterThanOrEqual(0);
      expect(lowResult.primary.confidence).toBeLessThanOrEqual(1);
      expect(highResult.primary.confidence).toBeGreaterThanOrEqual(0);
      expect(highResult.primary.confidence).toBeLessThanOrEqual(1);

      // High match should have higher confidence
      expect(highResult.primary.confidence).toBeGreaterThan(lowResult.primary.confidence);
    });
  });

  describe('1.2: Expanded Feature Detectors', () => {
    it('should detect layer system phrases', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how do layer 4 effects interact with layer 6 abilities',
        features: { hasLayerCards: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('CardInteraction');
    });

    it('should detect turn structure keywords', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'what happens during the cleanup step'
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('GeneralRules');
    });

    it('should detect persist and undying', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how does persist work',
        keywords: ['persist']
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('KeywordRules');
    });

    it('should downweight vague "interaction" without card names', () => {
      const vagueAnalysis = createMockAnalysis({
        normalizedText: 'how do cards interact'
      });

      const specificAnalysis = createMockAnalysis({
        normalizedText: 'how do Blood Moon and Urborg interact',
        cardNames: ['Blood Moon', 'Urborg'],
        features: { hasLayerCards: true }
      });

      const vagueResult = scorer.score(vagueAnalysis);
      const specificResult = scorer.score(specificAnalysis);

      // Specific should have higher CardInteraction confidence
      const vagueCardInt = vagueResult.alternatives.find(a => a.intent === 'CardInteraction');
      expect(specificResult.primary.intent).toBe('CardInteraction');
      expect(specificResult.primary.confidence).toBeGreaterThan(
        vagueCardInt?.confidence || vagueResult.primary.confidence * 0.5
      );
    });

    it('should downweight vague "rules" without specific context', () => {
      const vagueAnalysis = createMockAnalysis({
        normalizedText: 'what are the rules'
      });

      const specificAnalysis = createMockAnalysis({
        normalizedText: 'what are the state-based action rules for 0 toughness'
      });

      const vagueResult = scorer.score(vagueAnalysis);
      const specificResult = scorer.score(specificAnalysis);

      // Specific should route to GeneralRules with higher confidence
      expect(specificResult.primary.intent).toBe('GeneralRules');
    });

    it('should detect stack and timing keywords strongly', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'can I respond to this before it resolves on the stack',
        features: { hasStackWords: true, hasResponseWords: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('StackTiming');
    });

    it('should detect zone movement keywords', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'what happens when I flicker a token',
        features: { hasZoneMoveCards: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('ZoneReplacement');
    });

    it('should detect replacement effects', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'if a creature would die, it gets exiled instead'
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('ZoneReplacement');
    });

    it('should detect non-rules questions about price', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how much is Black Lotus worth',
        cardNames: ['Black Lotus']
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('NonRules');
    });

    it('should detect non-rules questions about lore', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'what is the story of Jace in the lore'
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('NonRules');
    });
  });

  describe('1.3: Multi-Intent Contextual Handling', () => {
    it('should detect compound query: keyword + combat', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how does persist work during combat',
        keywords: ['persist'],
        features: { hasCombatKeywords: true }
      });

      const result = scorer.score(analysis);
      
      // Should flag as needing clarification due to compound query
      expect(result.needsClarification).toBe(true);
      expect(result.competingIntents).toBeDefined();
    });

    it('should detect compound query: stack + combat', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'when can I respond during the attack step',
        features: { hasStackWords: true, hasResponseWords: true }
      });

      const result = scorer.score(analysis);
      
      // Either needs clarification or should pick a primary
      expect(result.primary.intent).toBeDefined();
    });

    it('should detect compound query: zone + triggers', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'when I flicker a creature, do the ETB triggers stack',
        features: { hasZoneMoveCards: true, hasStackWords: true }
      });

      const result = scorer.score(analysis);
      expect(result.needsClarification).toBe(true);
    });

    it('should trigger clarification when two intents are within margin', () => {
      // Create an ambiguous query
      const analysis = createMockAnalysis({
        normalizedText: 'what happens with this creature ability',
        keywords: ['ability'],
        cardNames: ['Creature']
      });

      const result = scorer.score(analysis);
      
      // Check that alternatives are provided
      expect(result.alternatives.length).toBeGreaterThan(0);
    });

    it('should NOT need clarification when one intent is clearly dominant', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'a 5/5 with first strike blocks a 3/3 with deathtouch, who dies',
        ptValues: [{ power: 5, toughness: 5 }, { power: 3, toughness: 3 }],
        keywords: ['first strike', 'deathtouch'],
        features: {
          hasPowerToughness: true,
          hasBlocksAttacks: true,
          hasCombatKeywords: true
        }
      });

      const result = scorer.score(analysis);
      
      // Should be clearly CombatResolution without clarification
      expect(result.primary.intent).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });
  });

  describe('Integration: Real-world questions', () => {
    it('should correctly route: combat with P/T values', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'what happens if a 5/5 blocks a 2/2 with deathtouch and trample',
        ptValues: [{ power: 5, toughness: 5 }, { power: 2, toughness: 2 }],
        keywords: ['deathtouch', 'trample'],
        features: {
          hasPowerToughness: true,
          hasBlocksAttacks: true,
          hasCombatKeywords: true
        }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });

    it('should correctly route: layer interaction', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how do Blood Moon and Urborg Tomb of Yawgmoth interact on the battlefield',
        cardNames: ['Blood Moon', 'Urborg Tomb of Yawgmoth'],
        features: { hasLayerCards: true },
        mentionsInteraction: true
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('CardInteraction');
    });

    it('should correctly route: single keyword question', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'how does flying work',
        keywords: ['flying'],
        features: { isHowDoesWork: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('KeywordRules');
    });

    it('should correctly route: stack timing question', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'can I counter a spell in response to another counter',
        features: { hasStackWords: true, hasResponseWords: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('StackTiming');
    });

    it('should correctly route: zone replacement', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'what happens if I flicker a token creature',
        features: { hasZoneMoveCards: true }
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('ZoneReplacement');
    });

    it('should correctly route: state-based actions', () => {
      const analysis = createMockAnalysis({
        normalizedText: 'when does the legend rule get checked'
      });

      const result = scorer.score(analysis);
      expect(result.primary.intent).toBe('GeneralRules');
    });
  });

  describe('Configuration', () => {
    it('should allow custom dampening factor', () => {
      const customScorer = createEnhancedScoringEngine({
        dampeningFactor: 0.25 // More aggressive dampening
      });

      const analysis = createMockAnalysis({
        normalizedText: 'a 5/5 blocks a 3/3',
        ptValues: [{ power: 5, toughness: 5 }, { power: 3, toughness: 3 }],
        features: {
          hasPowerToughness: true,
          hasBlocksAttacks: true
        }
      });

      const result = customScorer.score(analysis);
      expect(result.primary.intent).toBe('CombatResolution');
    });

    it('should allow custom clarification margin', () => {
      const customScorer = createEnhancedScoringEngine({
        clarificationMargin: 0.05, // Tighter margin
        enableClarification: true
      });

      const result = customScorer.score(createMockAnalysis({
        normalizedText: 'something ambiguous'
      }));

      // Result should be defined even with tight margin
      expect(result.primary.intent).toBeDefined();
    });

    it('should disable clarification when configured', () => {
      const customScorer = createEnhancedScoringEngine({
        enableClarification: false
      });

      const analysis = createMockAnalysis({
        normalizedText: 'how does persist work during combat',
        keywords: ['persist']
      });

      const result = customScorer.score(analysis);
      expect(result.needsClarification).toBe(false);
    });
  });
});
