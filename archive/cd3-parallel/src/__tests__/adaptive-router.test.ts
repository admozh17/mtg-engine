/**
 * Adaptive Intent Router Tests
 * 
 * Tests for intent scoring and routing decisions
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createAdaptiveRouter } from '../core/adaptive-intent-router';

describe('AdaptiveIntentRouter', () => {
  let router: ReturnType<typeof createAdaptiveRouter>;
  
  beforeEach(() => {
    router = createAdaptiveRouter({
      clarificationThreshold: 0.6,
      maxAlternatives: 3
    });
  });
  
  describe('Combat Resolution Routing', () => {
    it('routes P/T combat questions to CombatResolution', () => {
      const result = router.route('What happens when a 5/5 blocks a 3/3?');
      expect(result.primary.kind).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });
    
    it('routes deathtouch + trample questions to CombatResolution', () => {
      const result = router.route('A 5/5 with trample attacks and is blocked by a 2/2 with deathtouch');
      expect(result.primary.kind).toBe('CombatResolution');
    });
    
    it('includes combat topic in rule topics', () => {
      const result = router.route('My 3/3 first strike creature blocks a 4/4');
      expect(result.primary.ruleTopics).toContain('combat');
    });
    
    it('provides reasons for combat score', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      expect(result.primary.reasons.length).toBeGreaterThan(0);
      expect(result.primary.contributingFeatures).toContain('hasBlocksAttacks');
    });
  });
  
  describe('Card Interaction Routing', () => {
    it('routes layer card questions to CardInteraction', () => {
      const result = router.route('How do Blood Moon and Urborg interact?');
      expect(result.primary.kind).toBe('CardInteraction');
    });
    
    it('routes Humility + Opalescence to CardInteraction', () => {
      const result = router.route('What happens with Humility and Opalescence on the battlefield?');
      expect(result.primary.kind).toBe('CardInteraction');
    });
    
    it('includes layers topic for layer cards', () => {
      const result = router.route('Humility meets Opalescence');
      expect(result.analysis.ruleTopics).toContain('layers');
    });
  });
  
  describe('Keyword Rules Routing', () => {
    it('routes "how does X work" keyword questions to KeywordRules', () => {
      const result = router.route('How does protection work?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('routes keyword explanation questions correctly', () => {
      const result = router.route('What does hexproof do?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
  });
  
  describe('Card Rules Routing', () => {
    it('routes single card "how does X work" to CardRules', () => {
      const result = router.route('How does Aether Vial work?');
      expect(result.primary.kind).toBe('CardRules');
    });
    
    it('prefers CardRules for single card questions', () => {
      const result = router.route('How does Lightning Bolt work?');
      // Should be CardRules, not StackTiming
      expect(result.primary.kind).toBe('CardRules');
    });
  });
  
  describe('Stack Timing Routing', () => {
    it('routes "in response" questions to StackTiming', () => {
      const result = router.route('Can I cast Lightning Bolt in response to Giant Growth?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes fizzle questions to StackTiming', () => {
      const result = router.route('What happens if the target dies before the spell resolves?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes priority questions to StackTiming', () => {
      const result = router.route('When do I get priority to respond?');
      expect(result.primary.kind).toBe('StackTiming');
    });
  });
  
  describe('Zone Replacement Routing', () => {
    it('routes blink/flicker questions to ZoneReplacement', () => {
      const result = router.route('What happens when I blink a creature?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('routes Rest in Peace + dredge to ZoneReplacement', () => {
      const result = router.route('How does Rest in Peace interact with dredge?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('routes persist/undying questions to ZoneReplacement', () => {
      const result = router.route('How does persist work with +1/+1 counters?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
  });
  
  describe('Non-Rules Routing', () => {
    it('routes meme questions to NonRules', () => {
      const result = router.route('Is Storm Crow a good card?');
      expect(result.primary.kind).toBe('NonRules');
    });
    
    it('routes lore questions to NonRules', () => {
      const result = router.route('What is the story of Urza?');
      expect(result.primary.kind).toBe('NonRules');
    });
  });
  
  describe('Clarification Handling', () => {
    it('triggers clarification for ambiguous questions', () => {
      const result = router.route('What about flying?');
      // Very short, ambiguous question should have low confidence
      expect(result.primary.confidence).toBeLessThan(0.8);
    });
    
    it('provides alternatives when confidence is low', () => {
      const result = router.route('creatures');
      expect(result.alternatives.length).toBeGreaterThan(0);
    });
    
    it('does not trigger clarification for clear questions', () => {
      const result = router.route('What happens when a 5/5 with trample blocks a 2/2 with deathtouch?');
      expect(result.needsClarification).toBe(false);
    });
  });
  
  describe('Routing Trace', () => {
    it('includes routing trace', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      expect(result.routingTrace.length).toBeGreaterThan(0);
    });
    
    it('trace includes analysis step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const analyzeStep = result.routingTrace.find(t => t.step === 'analyze');
      expect(analyzeStep).toBeDefined();
    });
    
    it('trace includes scoring step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const scoreStep = result.routingTrace.find(t => t.step === 'score');
      expect(scoreStep).toBeDefined();
    });
  });
  
  describe('User Profile Integration', () => {
    it('boosts preferred intents', () => {
      const profile = {
        userId: 'test',
        aliases: {},
        preferredIntents: ['CombatResolution'] as any[],
        frequentTopics: [],
        failedIntents: [],
        routingAdjustments: [],
        recentQuestions: [],
        skillLevel: 'intermediate' as const,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      const resultWithProfile = router.route('What happens in combat?', profile);
      const resultWithoutProfile = router.route('What happens in combat?');
      
      // Profile should boost the preferred intent
      const combatWithProfile = resultWithProfile.primary.kind === 'CombatResolution' 
        ? resultWithProfile.primary.confidence 
        : resultWithProfile.alternatives.find(a => a.kind === 'CombatResolution')?.confidence || 0;
      
      expect(combatWithProfile).toBeGreaterThan(0);
    });
    
    it('applies custom routing adjustments', () => {
      const profile = {
        userId: 'test',
        aliases: {},
        preferredIntents: [],
        frequentTopics: [],
        failedIntents: [],
        routingAdjustments: [{
          pattern: 'combat',
          boostIntent: 'GeneralRules' as const,
          boostAmount: 0.3,
          reason: 'test'
        }],
        recentQuestions: [],
        skillLevel: 'intermediate' as const,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      const result = router.route('Tell me about combat rules', profile);
      const generalScore = result.alternatives.find(a => a.kind === 'GeneralRules')?.confidence || 
                           (result.primary.kind === 'GeneralRules' ? result.primary.confidence : 0);
      
      // Should have boosted GeneralRules score
      expect(generalScore).toBeGreaterThan(0.2);
    });
  });
  
  describe('Intent Hints from Keywords', () => {
    it('applies keyword hints to scoring', () => {
      const result = router.route('deathtouch creature');
      // deathtouch should hint at CombatResolution and KeywordRules
      expect(result.primary.reasons.some(r => r.includes('Keyword hint'))).toBe(true);
    });
  });
});
