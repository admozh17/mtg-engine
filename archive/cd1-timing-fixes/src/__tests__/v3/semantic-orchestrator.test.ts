/**
 * Semantic Orchestrator - End-to-End Tests
 * 
 * Tests the complete v3 semantic routing pipeline
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  SemanticModularOrchestrator,
  createSemanticOrchestrator
} from '../../orchestrator/semantic-orchestrator';
import { createAllHandlers } from '../../handlers/example-handlers';
import { IntentKind } from '../../core/types';

// Mock fetch for semantic classifier
const mockFetch = vi.fn();
global.fetch = mockFetch as any;

describe('SemanticModularOrchestrator E2E', () => {
  let orchestrator: SemanticModularOrchestrator;
  
  beforeEach(() => {
    vi.clearAllMocks();
    orchestrator = createSemanticOrchestrator({
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLLMFallback: false,
      enablePersonalization: true,
      enableLearning: true,
      enableTracing: false,
      logLowConfidence: false
    });
    
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  // Helper to mock semantic response
  const mockSemantic = (intent: IntentKind, confidence: number) => {
    mockFetch.mockResolvedValueOnce({ ok: true }); // isAvailable
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        response: `INTENT: ${intent}\nCONFIDENCE: ${confidence}\nTOPICS: combat, keywords\nREASONING: Test`
      })
    });
  };
  
  // ==========================================================================
  // FULL PIPELINE
  // ==========================================================================
  
  describe('Full Pipeline', () => {
    it('processes combat question through semantic routing', async () => {
      mockSemantic('CombatResolution', 0.85);
      
      const result = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      expect(result.debug?.handlerUsed).toBe('CombatResolution');
    });
    
    it('processes keyword question through semantic routing', async () => {
      mockSemantic('KeywordRules', 0.9);
      
      const result = await orchestrator.processQuestion(
        'How does deathtouch work?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug?.handlerUsed).toBe('KeywordRules');
    });
    
    it('processes card interaction question', async () => {
      mockSemantic('CardInteraction', 0.85);
      
      const result = await orchestrator.processQuestion(
        'How do Blood Moon and Urborg interact?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug?.handlerUsed).toBe('CardInteraction');
    });
    
    it('includes semantic routing info in debug', async () => {
      mockSemantic('CombatResolution', 0.85);
      
      const result = await orchestrator.processQuestion('Combat test');
      
      expect(result.debug?.semanticRouting).toBeDefined();
      expect(result.debug?.semanticRouting?.enabled).toBe(true);
      expect(result.debug?.semanticRouting?.blendStrategy).toBe('semantic-first');
    });
  });
  
  // ==========================================================================
  // FALLBACK TO SCORED
  // ==========================================================================
  
  describe('Fallback to Scored', () => {
    it('uses scored when semantic confidence is low', async () => {
      mockSemantic('GeneralRules', 0.4); // Below threshold
      
      const result = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      // Should fall back to scored (CombatResolution)
      expect(result.success).toBe(true);
    });
    
    it('uses scored when LLM is unavailable', async () => {
      mockFetch.mockRejectedValue(new Error('Connection refused'));
      
      const result = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      // Should still work via scored routing
      expect(result.success).toBe(true);
      expect(result.debug?.handlerUsed).toBe('CombatResolution');
    });
  });
  
  // ==========================================================================
  // PERSONALIZATION
  // ==========================================================================
  
  describe('Personalization', () => {
    it('resolves user aliases', async () => {
      const profileManager = orchestrator.getProfileManager();
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      mockSemantic('CardRules', 0.85);
      
      const result = await orchestrator.processQuestion(
        'How does bob work?',
        'testUser'
      );
      
      expect(result.debug?.analysis?.cardNames).toContain('dark confidant');
    });
    
    it('records successful questions', async () => {
      mockSemantic('CombatResolution', 0.85);
      
      await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3',
        'testUser'
      );
      
      const profile = orchestrator.getProfileManager().getProfile('testUser');
      expect(profile?.recentQuestions.length).toBe(1);
    });
    
    it('indicates profile was applied', async () => {
      mockSemantic('CombatResolution', 0.85);
      
      const result = await orchestrator.processQuestion(
        'Combat test',
        'testUser'
      );
      
      expect(result.debug?.userProfileApplied).toBe(true);
    });
  });
  
  // ==========================================================================
  // FEEDBACK AND LEARNING
  // ==========================================================================
  
  describe('Feedback and Learning', () => {
    it('records feedback for routing corrections', async () => {
      mockSemantic('CombatResolution', 0.85);
      
      // Process a question
      await orchestrator.processQuestion('Test question', 'testUser');
      
      // Record correction
      orchestrator.recordFeedback(
        'testUser',
        'Test question',
        false,
        'CombatResolution',
        'KeywordRules',
        'This was about a keyword'
      );
      
      // Check feedback was recorded
      const profile = orchestrator.getProfileManager().getProfile('testUser');
      expect(profile?.failedIntents.length).toBe(1);
    });
    
    it('learns from feedback for future routing', async () => {
      // Record feedback directly to router
      const router = orchestrator.getRouter();
      router.recordFeedback(
        'What about flying?',
        'GeneralRules',
        'KeywordRules',
        0.5,
        'testUser'
      );
      
      // Now route the same question - should use learned override
      const result = await orchestrator.processQuestion(
        'What about flying?',
        'testUser'
      );
      
      expect(result.debug?.routedIntent?.primary?.kind).toBe('KeywordRules');
    });
  });
  
  // ==========================================================================
  // STATISTICS
  // ==========================================================================
  
  describe('Statistics', () => {
    it('provides comprehensive system stats', async () => {
      mockSemantic('CombatResolution', 0.85);
      await orchestrator.processQuestion('Test');
      
      const stats = orchestrator.getStats();
      
      expect(stats.routing).toBeDefined();
      expect(stats.handlers).toBeDefined();
      expect(stats.system).toBeDefined();
      expect(stats.system.semanticEnabled).toBe(true);
      expect(stats.handlers.count).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // CONFIGURATION
  // ==========================================================================
  
  describe('Configuration', () => {
    it('can update configuration', () => {
      orchestrator.updateConfig({ semanticConfidenceThreshold: 0.9 });
      
      const config = orchestrator.getConfig();
      expect(config.semanticConfidenceThreshold).toBe(0.9);
    });
    
    it('provides access to components', () => {
      expect(orchestrator.getRouter()).toBeDefined();
      expect(orchestrator.getProfileManager()).toBeDefined();
      expect(orchestrator.getOllamaClient()).toBeDefined();
    });
  });
  
  // ==========================================================================
  // BLEND STRATEGIES
  // ==========================================================================
  
  describe('Blend Strategies', () => {
    it('semantic-first strategy uses semantic when confident', async () => {
      mockSemantic('KeywordRules', 0.9);
      
      const result = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3' // Would score high for Combat
      );
      
      // Semantic says KeywordRules with high confidence
      expect(result.debug?.routedIntent?.primary?.kind).toBe('KeywordRules');
    });
    
    it('ensemble strategy blends both signals', async () => {
      const ensembleOrchestrator = createSemanticOrchestrator({
        useSemanticRouter: true,
        blendStrategy: 'ensemble',
        semanticWeight: 0.6,
        enableLLMFallback: false,
        enableTracing: false
      });
      ensembleOrchestrator.registerHandlers(createAllHandlers());
      
      mockSemantic('CombatResolution', 0.8);
      
      const result = await ensembleOrchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      expect(result.debug?.semanticRouting?.blendStrategy).toBe('ensemble');
    });
  });
  
  // ==========================================================================
  // REAL MTG SCENARIOS
  // ==========================================================================
  
  describe('Real MTG Scenarios', () => {
    it('handles indestructible vs deathtouch', async () => {
      mockSemantic('KeywordRules', 0.85);
      
      const result = await orchestrator.processQuestion(
        'Does indestructible beat deathtouch?'
      );
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
    });
    
    it('handles layer interactions', async () => {
      mockSemantic('CardInteraction', 0.85);
      
      const result = await orchestrator.processQuestion(
        'Humility and Opalescence are both on the battlefield'
      );
      
      expect(result.success).toBe(true);
    });
    
    it('handles stack timing questions', async () => {
      mockSemantic('StackTiming', 0.9);
      
      const result = await orchestrator.processQuestion(
        'Can I respond to a split second spell?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug?.handlerUsed).toBe('StackTiming');
    });
    
    it('handles zone replacement questions', async () => {
      mockSemantic('ZoneReplacement', 0.85);
      
      const result = await orchestrator.processQuestion(
        'What happens if I flicker a token?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug?.handlerUsed).toBe('ZoneReplacement');
    });
  });
  
  // ==========================================================================
  // ERROR RECOVERY
  // ==========================================================================
  
  describe('Error Recovery', () => {
    it('handles semantic classifier errors gracefully', async () => {
      mockFetch.mockRejectedValue(new Error('Network error'));
      
      const result = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      // Should still produce a result via scored routing
      expect(result.success).toBe(true);
    });
    
    it('handles handler errors with fallback', async () => {
      // Create orchestrator with no handlers
      const noHandlerOrchestrator = createSemanticOrchestrator({
        useSemanticRouter: false, // Use scored
        enableLLMFallback: false
      });
      
      const result = await noHandlerOrchestrator.processQuestion(
        'Test question'
      );
      
      expect(result.success).toBe(false);
    });
  });
});
