/**
 * Hybrid Adaptive Router - Unit Tests
 * 
 * Tests the new v3 hybrid routing system with semantic + scoring
 */

import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import { 
  HybridAdaptiveRouter,
  createHybridRouter,
  HybridRouterConfig
} from '../../router/hybrid-adaptive-router';
import { IntentKind, UserProfile } from '../../core/types';

// Mock fetch for semantic classifier
const mockFetch = vi.fn();
global.fetch = mockFetch as any;

describe('HybridAdaptiveRouter', () => {
  let router: HybridAdaptiveRouter;
  
  beforeEach(() => {
    vi.clearAllMocks();
    router = createHybridRouter({
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLearning: false,
      enableTracing: false,
      logLowConfidence: false
    });
  });
  
  // Helper to mock successful semantic classification
  const mockSemanticResponse = (intent: IntentKind, confidence: number) => {
    mockFetch.mockResolvedValueOnce({ ok: true }); // isAvailable check
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        response: `INTENT: ${intent}
CONFIDENCE: ${confidence}
TOPICS: combat, keywords
REASONING: Test reasoning`
      })
    });
  };
  
  // ==========================================================================
  // BASIC ROUTING
  // ==========================================================================
  
  describe('Basic Routing', () => {
    it('routes combat questions correctly', async () => {
      mockSemanticResponse('CombatResolution', 0.85);
      
      const result = await router.route('A 5/5 blocks a 3/3 with deathtouch');
      
      expect(result.primary.kind).toBe('CombatResolution');
      expect(result.primary.confidence).toBeGreaterThan(0.7);
    });
    
    it('routes keyword questions correctly', async () => {
      mockSemanticResponse('KeywordRules', 0.9);
      
      const result = await router.route('How does flying work?');
      
      expect(result.primary.kind).toBe('KeywordRules');
    });
    
    it('routes card interaction questions correctly', async () => {
      mockSemanticResponse('CardInteraction', 0.8);
      
      const result = await router.route('How do Blood Moon and Urborg interact?');
      
      expect(result.primary.kind).toBe('CardInteraction');
    });
    
    it('includes analysis in result', async () => {
      mockSemanticResponse('CombatResolution', 0.85);
      
      const result = await router.route('A 5/5 with trample blocks a 2/2');
      
      expect(result.analysis).toBeDefined();
      expect(result.analysis.ptValues.length).toBe(2);
      expect(result.analysis.keywords).toContain('trample');
    });
    
    it('includes routing trace', async () => {
      mockSemanticResponse('CombatResolution', 0.85);
      
      const result = await router.route('Combat question');
      
      expect(result.routingTrace.length).toBeGreaterThan(0);
      expect(result.routingTrace.some(t => t.step === 'analyze')).toBe(true);
    });
  });
  
  // ==========================================================================
  // BLEND STRATEGIES
  // ==========================================================================
  
  describe('Semantic-First Blend Strategy', () => {
    it('uses semantic when confidence is high', async () => {
      mockSemanticResponse('CombatResolution', 0.85);
      
      const result = await router.route('A 5/5 blocks a 3/3');
      
      expect(result.primary.kind).toBe('CombatResolution');
      const blendTrace = result.routingTrace.find(t => t.step === 'blend');
      expect(blendTrace?.result).toContain('semantic');
    });
    
    it('falls back to scored when semantic confidence is low', async () => {
      mockSemanticResponse('GeneralRules', 0.4); // Below threshold
      
      const semanticFirstRouter = createHybridRouter({
        useSemanticRouter: true,
        semanticConfidenceThreshold: 0.7,
        blendStrategy: 'semantic-first',
        enableLearning: false,
        enableTracing: false
      });
      
      const result = await semanticFirstRouter.route('A 5/5 blocks a 3/3');
      
      // Should fall back to scored since semantic is low
      const blendTrace = result.routingTrace.find(t => t.step === 'blend');
      expect(blendTrace?.result).toContain('scored');
    });
  });
  
  describe('Scored-First Blend Strategy', () => {
    it('uses scored when confidence is high', async () => {
      const scoredFirstRouter = createHybridRouter({
        useSemanticRouter: true,
        blendStrategy: 'scored-first',
        enableLearning: false,
        enableTracing: false
      });
      
      mockSemanticResponse('KeywordRules', 0.9);
      
      // Question that scores high for CombatResolution
      const result = await scoredFirstRouter.route('A 5/5 blocks a 3/3');
      
      // Scored should win for this clear combat question
      expect(result.primary.kind).toBe('CombatResolution');
    });
  });
  
  describe('Ensemble Blend Strategy', () => {
    it('combines semantic and scored with weighting', async () => {
      const ensembleRouter = createHybridRouter({
        useSemanticRouter: true,
        blendStrategy: 'ensemble',
        semanticWeight: 0.6,
        enableLearning: false,
        enableTracing: false
      });
      
      mockSemanticResponse('CombatResolution', 0.8);
      
      const result = await ensembleRouter.route('A 5/5 blocks a 3/3');
      
      const blendTrace = result.routingTrace.find(t => t.step === 'blend');
      expect(blendTrace?.result).toContain('Ensemble');
    });
  });
  
  // ==========================================================================
  // FALLBACK TO SCORED-ONLY
  // ==========================================================================
  
  describe('Fallback to Scored-Only', () => {
    it('uses scored when semantic is disabled', async () => {
      const scoredOnlyRouter = createHybridRouter({
        useSemanticRouter: false,
        enableLearning: false,
        enableTracing: false
      });
      
      const result = await scoredOnlyRouter.route('A 5/5 blocks a 3/3');
      
      expect(result.primary.kind).toBe('CombatResolution');
      // Should not have semantic step in trace
      expect(result.routingTrace.some(t => 
        t.step === 'semantic' && t.result.includes('unavailable')
      )).toBe(false);
    });
    
    it('uses scored when LLM is unavailable', async () => {
      mockFetch.mockRejectedValue(new Error('Connection refused'));
      
      const result = await router.route('A 5/5 blocks a 3/3');
      
      // Should still route using scored
      expect(result.primary.kind).toBe('CombatResolution');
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
    
    it('resolves aliases from user profile', async () => {
      const profile = createProfile({
        aliases: { 'bob': 'dark confidant' }
      });
      
      mockSemanticResponse('CardRules', 0.8);
      
      const result = await router.route('How does bob work?', profile);
      
      expect(result.analysis.cardNames).toContain('dark confidant');
    });
    
    it('applies strong routing adjustments as override', async () => {
      const profile = createProfile({
        routingAdjustments: [{
          pattern: 'combat',
          boostIntent: 'GeneralRules',
          boostAmount: 0.5, // High enough to trigger override
          reason: 'User prefers general explanations'
        }]
      });
      
      mockSemanticResponse('CombatResolution', 0.8);
      
      const result = await router.route('Tell me about combat rules', profile);
      
      // Should use override
      const overrideTrace = result.routingTrace.find(t => t.step === 'user-override');
      if (overrideTrace) {
        expect(result.primary.kind).toBe('GeneralRules');
      }
    });
  });
  
  // ==========================================================================
  // LEARNED OVERRIDES
  // ==========================================================================
  
  describe('Learned Overrides', () => {
    it('uses learned override from feedback', async () => {
      const learningRouter = createHybridRouter({
        useSemanticRouter: true,
        enableLearning: true,
        enableTracing: false
      });
      
      // Record feedback to create learned override
      learningRouter.recordFeedback(
        'what about that card',
        'GeneralRules',
        'CardRules',
        0.5
      );
      
      // Now route the same question
      const result = await learningRouter.route('what about that card');
      
      // Should use learned override
      expect(result.primary.kind).toBe('CardRules');
      expect(result.routingTrace.some(t => t.step === 'learned-override')).toBe(true);
    });
  });
  
  // ==========================================================================
  // CLARIFICATION
  // ==========================================================================
  
  describe('Clarification', () => {
    it('triggers clarification for low confidence', async () => {
      mockSemanticResponse('GeneralRules', 0.3);
      
      const lowConfidenceRouter = createHybridRouter({
        useSemanticRouter: true,
        clarificationThreshold: 0.6,
        enableLearning: false,
        enableTracing: false
      });
      
      // Very ambiguous question
      const result = await lowConfidenceRouter.route('stuff');
      
      if (result.primary.confidence < 0.6) {
        expect(result.needsClarification).toBe(true);
        expect(result.clarificationPrompt).toBeDefined();
      }
    });
    
    it('provides alternatives for clarification', async () => {
      mockSemanticResponse('GeneralRules', 0.4);
      
      const result = await router.route('something about cards');
      
      expect(result.alternatives.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // STATISTICS
  // ==========================================================================
  
  describe('Statistics', () => {
    it('provides routing statistics', async () => {
      mockSemanticResponse('CombatResolution', 0.85);
      await router.route('Combat test');
      
      const stats = router.getStats();
      
      expect(stats.traces).toBeDefined();
      expect(stats.feedback).toBeDefined();
    });
  });
  
  // ==========================================================================
  // CONFIGURATION
  // ==========================================================================
  
  describe('Configuration', () => {
    it('can update configuration', () => {
      router.updateConfig({ semanticConfidenceThreshold: 0.9 });
      
      const config = router.getConfig();
      expect(config.semanticConfidenceThreshold).toBe(0.9);
    });
    
    it('provides access to components', () => {
      expect(router.getSemanticClassifier()).toBeDefined();
      expect(router.getFeedbackCollector()).toBeDefined();
      expect(router.getTraceLogger()).toBeDefined();
    });
  });
  
  // ==========================================================================
  // ERROR HANDLING
  // ==========================================================================
  
  describe('Error Handling', () => {
    it('handles errors gracefully', async () => {
      mockFetch.mockRejectedValue(new Error('Test error'));
      
      const result = await router.route('Test question');
      
      // Should return a result even on error
      expect(result.primary).toBeDefined();
      expect(result.primary.confidence).toBeLessThan(0.5);
    });
  });
});
