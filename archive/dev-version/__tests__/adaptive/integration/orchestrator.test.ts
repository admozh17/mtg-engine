/**
 * Modular Orchestrator - Integration Tests
 * 
 * Tests the full pipeline: routing → handler → response
 * with proper integration between all components.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  createModularOrchestrator,
  ModularOrchestrator
} from '../../../adaptive/core/modular-orchestrator.js';
import { createAllHandlers } from '../../../adaptive/handlers/example-handlers.js';
import { IntentKind, EngineResponse } from '../../../adaptive/core/types.js';

describe('ModularOrchestrator Integration', () => {
  let orchestrator: ModularOrchestrator;
  
  beforeEach(() => {
    orchestrator = createModularOrchestrator({
      clarificationThreshold: 0.6,
      enableLLMFallback: false, // Disable for deterministic tests
      enablePersonalization: true,
      debugMode: false
    });
    
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  // ==========================================================================
  // FULL PIPELINE TESTS
  // ==========================================================================
  
  describe('Full Pipeline', () => {
    it('processes combat question through full pipeline', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(response.success).toBe(true);
      expect(response.answer).toBeTruthy();
      expect(response.debug?.handlerUsed).toBe('CombatResolution');
      expect(response.debug?.routedIntent?.primary?.kind).toBe('CombatResolution');
    });
    
    it('processes card interaction question', async () => {
      const response = await orchestrator.processQuestion(
        'How do Blood Moon and Urborg interact?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('CardInteraction');
    });
    
    it('processes keyword question', async () => {
      const response = await orchestrator.processQuestion(
        'How does deathtouch work?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('KeywordRules');
    });
    
    it('processes stack timing question', async () => {
      const response = await orchestrator.processQuestion(
        'Can I respond to the spell on the stack?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('StackTiming');
    });
    
    it('processes zone replacement question', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when I blink a creature?'
      );
      
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('ZoneReplacement');
    });
  });
  
  // ==========================================================================
  // ANALYZER → ROUTER → HANDLER FLOW
  // ==========================================================================
  
  describe('Analyzer → Router → Handler Flow', () => {
    it('extracts features and routes correctly', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 with trample blocks a 2/2 with deathtouch'
      );
      
      // Check analysis was performed
      expect(response.debug?.analysis).toBeDefined();
      expect(response.debug?.analysis?.ptValues?.length).toBe(2);
      expect(response.debug?.analysis?.keywords).toContain('trample');
      expect(response.debug?.analysis?.keywords).toContain('deathtouch');
      
      // Check routing
      expect(response.debug?.routedIntent?.primary?.kind).toBe('CombatResolution');
      
      // Check handler response
      expect(response.success).toBe(true);
    });
    
    it('includes routing trace in debug', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when a 3/3 blocks a 3/3?'
      );
      
      expect(response.debug?.routedIntent?.routingTrace).toBeDefined();
      expect(response.debug?.routedIntent?.routingTrace?.length).toBeGreaterThan(0);
    });
    
    it('includes confidence score', async () => {
      const response = await orchestrator.processQuestion(
        'A 4/4 first strike attacks'
      );
      
      expect(response.debug?.routedIntent?.primary?.confidence).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // RESPONSE STRUCTURE
  // ==========================================================================
  
  describe('Response Structure', () => {
    it('includes all required fields', async () => {
      const response = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(response).toHaveProperty('success');
      expect(response).toHaveProperty('answer');
      expect(response).toHaveProperty('explanation');
      expect(response).toHaveProperty('citations');
      expect(response).toHaveProperty('debug');
    });
    
    it('includes request ID in debug', async () => {
      const response = await orchestrator.processQuestion('Combat test');
      
      expect(response.debug?.requestId).toBeDefined();
      expect(response.debug?.requestId).toMatch(/^req_/);
    });
    
    it('includes processing time', async () => {
      const response = await orchestrator.processQuestion('Combat test');
      
      expect(response.debug?.totalTimeMs).toBeDefined();
      expect(response.debug?.totalTimeMs).toBeGreaterThanOrEqual(0);
    });
    
    it('includes handler debug info', async () => {
      const response = await orchestrator.processQuestion('A 5/5 blocks a 3/3');
      
      expect(response.debug?.handlerDebug).toBeDefined();
      expect(response.debug?.handlerDebug?.handlerName).toBeTruthy();
      expect(response.debug?.handlerDebug?.processingTimeMs).toBeGreaterThanOrEqual(0);
    });
  });
  
  // ==========================================================================
  // CITATIONS
  // ==========================================================================
  
  describe('Citations', () => {
    it('includes CR citations for combat', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 first strike blocks a 4/4'
      );
      
      expect(response.citations.length).toBeGreaterThan(0);
      expect(response.citations.some(c => c.includes('CR'))).toBe(true);
    });
    
    it('includes layer citations for interactions', async () => {
      const response = await orchestrator.processQuestion(
        'Humility and Opalescence'
      );
      
      expect(response.citations.some(c => c.includes('613'))).toBe(true);
    });
    
    it('includes keyword citations', async () => {
      const response = await orchestrator.processQuestion(
        'How does deathtouch work?'
      );
      
      expect(response.citations.some(c => c.includes('702'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // EXPLANATIONS
  // ==========================================================================
  
  describe('Explanations', () => {
    it('provides step-by-step explanation for combat', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 with trample is blocked by a 2/2'
      );
      
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('provides explanation for card interactions', async () => {
      const response = await orchestrator.processQuestion(
        'Blood Moon and Urborg interact'
      );
      
      expect(response.explanation.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // HANDLER DISPATCH
  // ==========================================================================
  
  describe('Handler Dispatch', () => {
    it('dispatches to correct handler based on intent', async () => {
      const combatResponse = await orchestrator.processQuestion('5/5 blocks 3/3');
      expect(combatResponse.debug?.handlerUsed).toBe('CombatResolution');
      
      const interactionResponse = await orchestrator.processQuestion('Blood Moon + Urborg');
      expect(interactionResponse.debug?.handlerUsed).toBe('CardInteraction');
      
      const keywordResponse = await orchestrator.processQuestion('How does flying work?');
      expect(keywordResponse.debug?.handlerUsed).toBe('KeywordRules');
    });
    
    it('handler records processing steps', async () => {
      const response = await orchestrator.processQuestion('A 4/4 blocks a 2/2');
      
      expect(response.debug?.handlerDebug?.stepsExecuted).toBeDefined();
      expect(response.debug?.handlerDebug?.stepsExecuted?.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // NO HANDLER / FALLBACK
  // ==========================================================================
  
  describe('No Handler Fallback', () => {
    it('returns failure when no handler and no LLM fallback', async () => {
      const emptyOrchestrator = createModularOrchestrator({
        enableLLMFallback: false
      });
      // Don't register handlers
      
      const response = await emptyOrchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(response.success).toBe(false);
    });
    
    it('indicates LLM fallback not used when disabled', async () => {
      const response = await orchestrator.processQuestion('A 3/3 blocks a 2/2');
      
      expect(response.debug?.llmFallbackUsed).toBe(false);
    });
  });
  
  // ==========================================================================
  // PERSONALIZATION INTEGRATION
  // ==========================================================================
  
  describe('Personalization Integration', () => {
    it('creates user profile for new user', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'newUser');
      
      const profileManager = orchestrator.getProfileManager();
      const profile = profileManager.getProfile('newUser');
      
      expect(profile).toBeDefined();
    });
    
    it('records successful questions', async () => {
      await orchestrator.processQuestion('A 3/3 blocks a 2/2', 'testUser');
      
      const profileManager = orchestrator.getProfileManager();
      const profile = profileManager.getProfile('testUser');
      
      expect(profile?.recentQuestions.length).toBeGreaterThan(0);
    });
    
    it('resolves user aliases', async () => {
      const profileManager = orchestrator.getProfileManager();
      profileManager.addAlias('aliasUser', 'bob', 'dark confidant');
      
      const response = await orchestrator.processQuestion(
        'How does bob work?',
        'aliasUser'
      );
      
      expect(response.debug?.analysis?.cardNames).toContain('dark confidant');
    });
    
    it('indicates profile was applied', async () => {
      const response = await orchestrator.processQuestion(
        'Combat question',
        'testUser'
      );
      
      expect(response.debug?.userProfileApplied).toBe(true);
    });
    
    it('does not indicate profile when no userId', async () => {
      const response = await orchestrator.processQuestion('Combat question');
      
      expect(response.debug?.userProfileApplied).toBe(false);
    });
  });
  
  // ==========================================================================
  // CONFIGURATION
  // ==========================================================================
  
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
    
    it('provides access to profile manager', () => {
      const profileManager = orchestrator.getProfileManager();
      
      expect(profileManager).toBeDefined();
      expect(typeof profileManager.getProfile).toBe('function');
    });
  });
  
  // ==========================================================================
  // CLARIFICATION
  // ==========================================================================
  
  describe('Clarification Handling', () => {
    it('provides clarification response for ambiguous questions', async () => {
      const lowConfidenceOrchestrator = createModularOrchestrator({
        clarificationThreshold: 0.95, // Very high threshold
        enableLLMFallback: false,
        enablePersonalization: false
      });
      lowConfidenceOrchestrator.registerHandlers(createAllHandlers());
      
      const response = await lowConfidenceOrchestrator.processQuestion('stuff');
      
      // Should still return something
      expect(response.success).toBe(true);
    });
  });
});
