/**
 * Adaptive Intent Router - Comprehensive Unit Tests
 * 
 * Tests intent scoring, confidence calculation, and routing decisions:
 * - Feature-based scoring accuracy
 * - Confidence thresholds
 * - Clarification triggers
 * - User profile boosts
 * - Route trace population
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createAdaptiveRouter, AdaptiveIntentRouter } from '../../adaptive/core/adaptive-intent-router.js';
import { UserProfile, IntentKind, RoutedIntent } from '../../adaptive/core/types.js';

describe('AdaptiveIntentRouter', () => {
  let router: AdaptiveIntentRouter;
  
  beforeEach(() => {
    router = createAdaptiveRouter({
      clarificationThreshold: 0.6,
      maxAlternatives: 3
    });
  });
  
  // ==========================================================================
  // COMBAT RESOLUTION ROUTING
  // ==========================================================================
  
  describe('CombatResolution Routing', () => {
    it('routes P/T combat questions correctly', () => {
      const result = router.route('What happens when a 5/5 blocks a 3/3?');
      expect(result.primary.kind).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });
    
    it('scores high for blocks/attacks language', () => {
      const result = router.route('My creature blocks the attacking creature');
      expect(result.primary.kind).toBe('CombatResolution');
      expect(result.primary.contributingFeatures).toContain('hasBlocksAttacks');
    });
    
    it('handles deathtouch + trample combat', () => {
      const result = router.route('A 5/5 with trample attacks and is blocked by a 2/2 with deathtouch');
      expect(result.primary.kind).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.8);
    });
    
    it('routes first strike combat scenarios', () => {
      const result = router.route('A 3/3 with first strike blocks a 4/4');
      expect(result.primary.kind).toBe('CombatResolution');
    });
    
    it('routes double strike damage questions', () => {
      const result = router.route('How much damage does a 4/4 double strike deal?');
      expect(result.primary.kind).toBe('CombatResolution');
    });
    
    it('includes combat topic in ruleTopics', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      expect(result.primary.ruleTopics).toContain('combat');
    });
    
    it('provides scoring reasons', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      expect(result.primary.reasons.length).toBeGreaterThan(0);
      expect(result.primary.reasons.some(r => r.includes('+'))).toBe(true);
    });
    
    it('handles lifelink combat questions', () => {
      const result = router.route('How much life do I gain from a 4/4 lifelink?');
      expect(result.primary.kind).toBe('CombatResolution');
    });
    
    it('handles indestructible in combat', () => {
      const result = router.route('Can my 3/3 kill an indestructible 2/2?');
      expect(result.primary.kind).toBe('CombatResolution');
    });
  });
  
  // ==========================================================================
  // CARD INTERACTION ROUTING
  // ==========================================================================
  
  describe('CardInteraction Routing', () => {
    it('routes layer card questions correctly', () => {
      const result = router.route('How do Blood Moon and Urborg interact?');
      expect(result.primary.kind).toBe('CardInteraction');
    });
    
    it('routes Humility + Opalescence to CardInteraction', () => {
      const result = router.route('What happens with Humility and Opalescence on the battlefield?');
      expect(result.primary.kind).toBe('CardInteraction');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });
    
    it('routes multi-card interactions', () => {
      const result = router.route("Blood Moon, Urborg, and Dryad of Ilysian Grove are all in play");
      expect(result.primary.kind).toBe('CardInteraction');
    });
    
    it('includes layers topic for layer cards', () => {
      const result = router.route('Humility meets Opalescence');
      expect(result.analysis.ruleTopics).toContain('layers');
    });
    
    it('scores hasLayerCards feature', () => {
      const result = router.route('What happens when Blood Moon enters?');
      expect(result.primary.reasons.some(r => r.includes('Layer'))).toBe(true);
    });
    
    it('routes trigger interaction questions', () => {
      const result = router.route('How do Blood Artist and Zulaport Cutthroat triggers order?');
      expect(result.primary.kind).toBe('CardInteraction');
    });
  });
  
  // ==========================================================================
  // KEYWORD RULES ROUTING
  // ==========================================================================
  
  describe('KeywordRules Routing', () => {
    it('routes "how does X work" keyword questions', () => {
      const result = router.route('How does protection work?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('routes keyword explanation questions', () => {
      const result = router.route('What does hexproof do?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('routes keyword definition questions', () => {
      const result = router.route('What is vigilance?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('routes single keyword focus questions', () => {
      const result = router.route('Explain deathtouch to me');
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('includes keywords topic', () => {
      const result = router.route('How does flying work?');
      expect(result.primary.ruleTopics).toContain('keywords');
    });
    
    it('scores isHowDoesWork pattern', () => {
      const result = router.route('How does trample work?');
      expect(result.primary.contributingFeatures).toContain('isHowDoesWork');
    });
  });
  
  // ==========================================================================
  // CARD RULES ROUTING
  // ==========================================================================
  
  describe('CardRules Routing', () => {
    it('routes single card "how does X work" questions', () => {
      const result = router.route('How does Aether Vial work?');
      expect(result.primary.kind).toBe('CardRules');
    });
    
    it('prefers CardRules for single card questions', () => {
      const result = router.route('What does Lightning Bolt do?');
      expect(result.primary.kind).toBe('CardRules');
    });
    
    it('routes card-specific mechanics', () => {
      const result = router.route('How do I activate Birthing Pod?');
      expect(result.primary.kind).toBe('CardRules');
    });
    
    it('scores singleCard feature', () => {
      const result = router.route('Explain Tarmogoyf');
      expect(result.primary.contributingFeatures).toContain('singleCard');
    });
  });
  
  // ==========================================================================
  // STACK TIMING ROUTING
  // ==========================================================================
  
  describe('StackTiming Routing', () => {
    it('routes "in response" questions correctly', () => {
      const result = router.route('Can I cast Lightning Bolt in response to Giant Growth?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes fizzle questions', () => {
      const result = router.route('What happens if the target dies before the spell resolves?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes priority questions', () => {
      const result = router.route('When do I get priority to respond?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes split second questions', () => {
      const result = router.route('Can I respond to a split second spell?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('routes stack resolution order', () => {
      const result = router.route('Which spell resolves first on the stack?');
      expect(result.primary.kind).toBe('StackTiming');
    });
    
    it('includes stack topic', () => {
      const result = router.route('Can I respond to the trigger?');
      expect(result.primary.ruleTopics).toContain('stack');
    });
    
    it('scores hasResponseWords feature', () => {
      const result = router.route('In response, I cast Counterspell');
      expect(result.primary.contributingFeatures).toContain('hasResponseWords');
    });
  });
  
  // ==========================================================================
  // ZONE REPLACEMENT ROUTING
  // ==========================================================================
  
  describe('ZoneReplacement Routing', () => {
    it('routes blink/flicker questions', () => {
      const result = router.route('What happens when I blink a creature?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('routes Rest in Peace + dredge', () => {
      const result = router.route('How does Rest in Peace interact with dredge?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('routes persist/undying questions', () => {
      const result = router.route('How does persist work with +1/+1 counters?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('routes exile replacement questions', () => {
      const result = router.route('Does the creature go to exile or graveyard?');
      expect(result.primary.kind).toBe('ZoneReplacement');
    });
    
    it('includes zone-move topic', () => {
      const result = router.route('What happens when I flicker a token?');
      expect(result.primary.ruleTopics).toContain('zone-move');
    });
    
    it('scores hasZoneMoveCards feature', () => {
      const result = router.route('Flickerwisp exiles my creature');
      expect(result.analysis.features.hasZoneMoveCards).toBe(true);
    });
  });
  
  // ==========================================================================
  // GENERAL RULES ROUTING
  // ==========================================================================
  
  describe('GeneralRules Routing', () => {
    it('routes state-based action questions', () => {
      const result = router.route('When are state-based actions checked?');
      expect(result.primary.kind).toBe('GeneralRules');
    });
    
    it('routes legend rule questions', () => {
      const result = router.route('What happens when I play a second legendary creature?');
      expect(result.primary.kind).toBe('GeneralRules');
    });
    
    it('routes turn structure questions', () => {
      const result = router.route('What are the phases of a turn?');
      expect(result.primary.kind).toBe('GeneralRules');
    });
    
    it('routes layer system questions', () => {
      const result = router.route('How does the layer system work?');
      expect(result.primary.kind).toBe('GeneralRules');
    });
  });
  
  // ==========================================================================
  // NON-RULES ROUTING
  // ==========================================================================
  
  describe('NonRules Routing', () => {
    it('routes meme questions', () => {
      const result = router.route('Is Storm Crow a good card?');
      expect(result.primary.kind).toBe('NonRules');
    });
    
    it('routes lore questions', () => {
      const result = router.route('What is the story of Urza?');
      expect(result.primary.kind).toBe('NonRules');
    });
    
    it('routes strategy questions', () => {
      const result = router.route('What deck should I play in Modern?');
      expect(result.primary.kind).toBe('NonRules');
    });
    
    it('routes price questions', () => {
      const result = router.route('How much does Black Lotus cost?');
      expect(result.primary.kind).toBe('NonRules');
    });
    
    it('scores looksLikeNonRules feature', () => {
      const result = router.route('Tell me the flavor text of Lightning Bolt');
      expect(result.analysis.looksLikeNonRules).toBe(true);
    });
  });
  
  // ==========================================================================
  // CONFIDENCE AND CLARIFICATION
  // ==========================================================================
  
  describe('Confidence and Clarification', () => {
    it('triggers clarification for low confidence', () => {
      const result = router.route('What about that?');
      if (result.primary.confidence < 0.6) {
        expect(result.needsClarification).toBe(true);
      }
    });
    
    it('provides clarification prompt when needed', () => {
      // Very ambiguous question
      const result = router.route('creatures');
      if (result.needsClarification) {
        expect(result.clarificationPrompt).toBeDefined();
        expect(result.clarificationOptions).toBeDefined();
      }
    });
    
    it('provides alternatives when confidence is moderate', () => {
      const result = router.route('flying creature');
      expect(result.alternatives.length).toBeGreaterThan(0);
    });
    
    it('does NOT trigger clarification for clear questions', () => {
      const result = router.route('What happens when a 5/5 with trample blocks a 2/2 with deathtouch?');
      expect(result.needsClarification).toBe(false);
      expect(result.primary.confidence).toBeGreaterThan(0.6);
    });
    
    it('limits alternatives to maxAlternatives', () => {
      const result = router.route('A card does something');
      expect(result.alternatives.length).toBeLessThanOrEqual(3);
    });
    
    it('sorts alternatives by confidence', () => {
      const result = router.route('What happens with combat and layers?');
      for (let i = 0; i < result.alternatives.length - 1; i++) {
        expect(result.alternatives[i].confidence).toBeGreaterThanOrEqual(
          result.alternatives[i + 1].confidence
        );
      }
    });
  });
  
  // ==========================================================================
  // ROUTING TRACE
  // ==========================================================================
  
  describe('Routing Trace', () => {
    it('includes routing trace entries', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      expect(result.routingTrace.length).toBeGreaterThan(0);
    });
    
    it('includes analyze step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const analyzeStep = result.routingTrace.find(t => t.step === 'analyze');
      expect(analyzeStep).toBeDefined();
    });
    
    it('includes score step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const scoreStep = result.routingTrace.find(t => t.step === 'score');
      expect(scoreStep).toBeDefined();
    });
    
    it('includes rank step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const rankStep = result.routingTrace.find(t => t.step === 'rank');
      expect(rankStep).toBeDefined();
    });
    
    it('includes complete step', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const completeStep = result.routingTrace.find(t => t.step === 'complete');
      expect(completeStep).toBeDefined();
    });
    
    it('includes details in trace entries', () => {
      const result = router.route('A 5/5 blocks a 2/2');
      const analyzeStep = result.routingTrace.find(t => t.step === 'analyze' && t.details);
      expect(analyzeStep?.details).toBeDefined();
    });
    
    it('populates routeReasons in trace', () => {
      const result = router.route('How does Blood Moon interact with Urborg?');
      expect(result.primary.reasons.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // USER PROFILE INTEGRATION
  // ==========================================================================
  
  describe('User Profile Integration', () => {
    const createProfile = (overrides: Partial<UserProfile> = {}): UserProfile => ({
      userId: 'test',
      aliases: {},
      preferredIntents: [],
      frequentTopics: [],
      failedIntents: [],
      routingAdjustments: [],
      recentQuestions: [],
      skillLevel: 'intermediate',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...overrides
    });
    
    it('boosts preferred intents', () => {
      const profile = createProfile({
        preferredIntents: ['CombatResolution']
      });
      
      const withProfile = router.route('Something about creatures', profile);
      const withoutProfile = router.route('Something about creatures');
      
      // The profile should boost CombatResolution
      const combatWithProfile = withProfile.primary.kind === 'CombatResolution'
        ? withProfile.primary.confidence
        : withProfile.alternatives.find(a => a.kind === 'CombatResolution')?.confidence || 0;
      
      const combatWithoutProfile = withoutProfile.primary.kind === 'CombatResolution'
        ? withoutProfile.primary.confidence
        : withoutProfile.alternatives.find(a => a.kind === 'CombatResolution')?.confidence || 0;
      
      expect(combatWithProfile).toBeGreaterThanOrEqual(combatWithoutProfile);
    });
    
    it('applies custom routing adjustments', () => {
      const profile = createProfile({
        routingAdjustments: [{
          pattern: 'combat',
          boostIntent: 'GeneralRules',
          boostAmount: 0.3,
          reason: 'test adjustment'
        }]
      });
      
      const result = router.route('Tell me about combat rules', profile);
      
      // Should have boosted GeneralRules
      const generalScore = result.primary.kind === 'GeneralRules'
        ? result.primary.confidence
        : result.alternatives.find(a => a.kind === 'GeneralRules')?.confidence || 0;
      
      expect(generalScore).toBeGreaterThan(0.1);
    });
    
    it('penalizes recently failed intents', () => {
      const profile = createProfile({
        failedIntents: [{
          question: 'combat test',
          routedIntent: 'CombatResolution',
          correctIntent: 'KeywordRules',
          timestamp: Date.now(),
          feedback: 'wrong'
        }]
      });
      
      const result = router.route('combat keyword question', profile);
      
      // CombatResolution should be slightly penalized
      expect(result.primary.reasons.some(r => 
        r.includes('failed') || r.includes('penalty')
      )).toBe(true);
    });
    
    it('resolves user aliases in analysis', () => {
      const profile = createProfile({
        aliases: { 'bob': 'dark confidant' }
      });
      
      const result = router.route('How does bob work?', profile);
      expect(result.analysis.cardNames).toContain('dark confidant');
    });
  });
  
  // ==========================================================================
  // INTENT HINTS
  // ==========================================================================
  
  describe('Intent Hints', () => {
    it('applies keyword hints to scoring', () => {
      const result = router.route('deathtouch creature');
      // deathtouch should hint at CombatResolution and KeywordRules
      expect(result.primary.reasons.some(r => r.includes('Keyword hint'))).toBe(true);
    });
    
    it('boosts intent from keyword database', () => {
      const result = router.route('first strike damage');
      // first strike hints at CombatResolution
      expect(result.analysis.intentHints).toContain('CombatResolution');
    });
  });
  
  // ==========================================================================
  // EDGE CASES
  // ==========================================================================
  
  describe('Edge Cases', () => {
    it('handles empty string', () => {
      const result = router.route('');
      expect(result.primary).toBeDefined();
      expect(result.primary.confidence).toBeLessThan(0.5);
    });
    
    it('handles very long questions', () => {
      const longQuestion = 'What happens when ' + 'a creature '.repeat(100) + 'blocks?';
      const result = router.route(longQuestion);
      expect(result.primary).toBeDefined();
    });
    
    it('handles special characters', () => {
      const result = router.route('What about +1/+1 counters & -1/-1 counters?');
      expect(result.primary).toBeDefined();
    });
    
    it('handles all caps', () => {
      const result = router.route('A 5/5 BLOCKS A 2/2 WITH DEATHTOUCH');
      expect(result.primary.kind).toBe('CombatResolution');
    });
    
    it('handles mixed case', () => {
      const result = router.route('How Does FLYING Work?');
      expect(result.primary.kind).toBe('KeywordRules');
    });
  });
});
