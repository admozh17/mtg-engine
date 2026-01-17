/**
 * Modular Orchestrator Integration Tests
 * 
 * Tests for full pipeline: routing → handler → response
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  createModularOrchestrator, 
  createAllHandlers 
} from '../index';

describe('ModularOrchestrator', () => {
  let orchestrator: ReturnType<typeof createModularOrchestrator>;
  
  beforeEach(() => {
    orchestrator = createModularOrchestrator({
      clarificationThreshold: 0.6,
      enableLLMFallback: false, // Disable for tests
      enablePersonalization: true,
      debugMode: false
    });
    
    // Register all example handlers
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  describe('Combat Resolution Handler', () => {
    it('processes P/T combat questions', async () => {
      const result = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      expect(result.debug.handlerUsed).toBe('CombatResolution');
    });
    
    it('includes explanations for combat', async () => {
      const result = await orchestrator.processQuestion(
        'A 5/5 with trample blocks a 2/2 with deathtouch'
      );
      
      expect(result.explanation.length).toBeGreaterThan(0);
    });
    
    it('includes citations for combat', async () => {
      const result = await orchestrator.processQuestion(
        'A 3/3 first strike blocks a 4/4'
      );
      
      expect(result.citations.length).toBeGreaterThan(0);
      expect(result.citations.some(c => c.includes('CR'))).toBe(true);
    });
  });
  
  describe('Card Interaction Handler', () => {
    it('processes layer card interactions', async () => {
      const result = await orchestrator.processQuestion(
        'How do Blood Moon and Urborg interact?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug.handlerUsed).toBe('CardInteraction');
    });
    
    it('handles Humility + Opalescence', async () => {
      const result = await orchestrator.processQuestion(
        'What happens with Humility and Opalescence?'
      );
      
      expect(result.success).toBe(true);
      expect(result.answer.toLowerCase()).toContain('1/1');
    });
  });
  
  describe('Keyword Rules Handler', () => {
    it('explains keyword abilities', async () => {
      const result = await orchestrator.processQuestion(
        'How does deathtouch work?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug.handlerUsed).toBe('KeywordRules');
    });
    
    it('includes CR citations for keywords', async () => {
      const result = await orchestrator.processQuestion(
        'What does trample do?'
      );
      
      expect(result.citations.some(c => c.includes('702'))).toBe(true);
    });
  });
  
  describe('Zone Replacement Handler', () => {
    it('explains blink mechanics', async () => {
      const result = await orchestrator.processQuestion(
        'What happens when I blink a creature?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug.handlerUsed).toBe('ZoneReplacement');
    });
    
    it('explains persist/undying', async () => {
      const result = await orchestrator.processQuestion(
        'How does persist work with +1/+1 counters?'
      );
      
      expect(result.success).toBe(true);
      expect(result.answer.toLowerCase()).toContain('counter');
    });
  });
  
  describe('Stack Timing Handler', () => {
    it('explains fizzle', async () => {
      const result = await orchestrator.processQuestion(
        'What happens if the target is illegal when my spell resolves?'
      );
      
      expect(result.success).toBe(true);
      expect(result.debug.handlerUsed).toBe('StackTiming');
    });
    
    it('explains split second', async () => {
      const result = await orchestrator.processQuestion(
        'How does split second work?'
      );
      
      expect(result.success).toBe(true);
    });
  });
  
  describe('Debug Information', () => {
    it('includes request ID', async () => {
      const result = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(result.debug.requestId).toBeTruthy();
      expect(result.debug.requestId).toMatch(/^req_/);
    });
    
    it('includes processing time', async () => {
      const result = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(result.debug.totalTimeMs).toBeGreaterThan(0);
    });
    
    it('includes routed intent', async () => {
      const result = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(result.debug.routedIntent).toBeDefined();
      expect(result.debug.routedIntent.primary).toBeDefined();
      expect(result.debug.routedIntent.primary.kind).toBeTruthy();
    });
    
    it('includes analysis', async () => {
      const result = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(result.debug.analysis).toBeDefined();
      expect(result.debug.analysis.ptValues.length).toBe(2);
    });
  });
  
  describe('Personalization', () => {
    it('records successful questions', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'testUser');
      
      const profileManager = orchestrator.getProfileManager();
      const profile = profileManager.getProfile('testUser');
      
      expect(profile).toBeDefined();
      expect(profile?.recentQuestions.length).toBeGreaterThan(0);
    });
    
    it('applies user profile to routing', async () => {
      const profileManager = orchestrator.getProfileManager();
      profileManager.addAlias('testUser', 'bob', 'dark confidant');
      
      const result = await orchestrator.processQuestion(
        'How does bob work?',
        'testUser'
      );
      
      // Should have resolved the alias
      expect(result.debug.analysis.cardNames).toContain('dark confidant');
    });
  });
  
  describe('Handler Fallback', () => {
    it('returns failure when handler cannot process', async () => {
      // Remove all handlers
      const emptyOrchestrator = createModularOrchestrator({
        enableLLMFallback: false
      });
      
      const result = await emptyOrchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(result.success).toBe(false);
    });
  });
  
  describe('Configuration', () => {
    it('can update configuration', () => {
      orchestrator.updateConfig({
        clarificationThreshold: 0.8
      });
      
      const config = orchestrator.getConfig();
      expect(config.clarificationThreshold).toBe(0.8);
    });
    
    it('provides access to router', () => {
      const router = orchestrator.getRouter();
      expect(router).toBeDefined();
      expect(typeof router.route).toBe('function');
    });
  });
});

describe('Feedback Recording', () => {
  let orchestrator: ReturnType<typeof createModularOrchestrator>;
  
  beforeEach(() => {
    orchestrator = createModularOrchestrator({
      enableLLMFallback: false,
      enablePersonalization: true
    });
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  it('records positive feedback', () => {
    orchestrator.recordFeedback(
      'testUser',
      'A 3/3 blocks a 2/2',
      true,
      'CombatResolution'
    );
    
    const profileManager = orchestrator.getProfileManager();
    const profile = profileManager.getProfile('testUser');
    
    expect(profile?.recentQuestions.length).toBeGreaterThan(0);
    expect(profile?.recentQuestions[0].success).toBe(true);
  });
  
  it('records negative feedback with correction', () => {
    orchestrator.recordFeedback(
      'testUser',
      'How does this work?',
      false,
      'GeneralRules',
      'CardRules',
      'This was about a specific card'
    );
    
    const profileManager = orchestrator.getProfileManager();
    const profile = profileManager.getProfile('testUser');
    
    expect(profile?.failedIntents.length).toBeGreaterThan(0);
    expect(profile?.failedIntents[0].correctIntent).toBe('CardRules');
  });
  
  it('creates routing adjustment from correction', () => {
    orchestrator.recordFeedback(
      'testUser',
      'How does Aether Vial activate?',
      false,
      'GeneralRules',
      'CardRules'
    );
    
    const profileManager = orchestrator.getProfileManager();
    const profile = profileManager.getProfile('testUser');
    
    // Should have created a routing adjustment
    expect(profile?.routingAdjustments.length).toBeGreaterThan(0);
    expect(profile?.routingAdjustments[0].boostIntent).toBe('CardRules');
  });
});
