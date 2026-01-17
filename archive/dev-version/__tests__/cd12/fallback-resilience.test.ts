/**
 * Fallback Resilience & LLM Interaction Test
 * 
 * Deliberately simulates LLM outage to test fallback mechanism
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';

describe('Fallback Resilience & LLM Interaction', () => {
  let orchestrator: CD12Orchestrator;
  let kernel: RulesKernel;
  let originalFetch: typeof fetch;
  
  beforeEach(() => {
    kernel = new RulesKernel();
    originalFetch = global.fetch;
    
    orchestrator = createCD12Orchestrator({
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLLMFallback: true,
      enablePersonalization: true,
      enableLearning: true,
      enableTracing: true,
      ollama: {
        baseUrl: 'http://localhost:11434',
        model: 'nonexistent-model', // Deliberately break model
        timeout: 1000,
        temperature: 0.3,
        maxTokens: 1000
      }
    }, kernel);
  });
  
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });
  
  // ==========================================================================
  // LLM OUTAGE SIMULATION
  // ==========================================================================
  
  describe('LLM Outage Simulation', () => {
    it('should use fallback when Ollama endpoint is broken', async () => {
      // Mock fetch to return 404 (simulating broken endpoint)
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found'
      }) as any;
      
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      // Should not crash
      expect(() => JSON.stringify(response)).not.toThrow();
      
      if (response.debug?.routedIntent) {
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        
        // Should use fallback
        expect(source).toMatch(/scored|fallback|feature/);
      }
    });
    
    it('should not crash when LLM is unavailable', async () => {
      // Mock fetch to throw error
      global.fetch = vi.fn().mockRejectedValue(new Error('Connection refused')) as any;
      
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle timeout gracefully', async () => {
      // Mock fetch to timeout
      global.fetch = vi.fn().mockImplementation(() => 
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Timeout')), 100)
        )
      ) as any;
      
      const response = await orchestrator.processQuestion(
        'How does flying work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // FALLBACK VALIDATION
  // ==========================================================================
  
  describe('Fallback Validation', () => {
    it('should have source = feature-fallback when LLM fails', async () => {
      // Mock fetch to fail
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      }) as any;
      
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      if (response.debug?.routedIntent) {
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        
        // Should indicate fallback was used
        expect(source).toMatch(/scored|fallback|feature/);
      }
    });
    
    it('should still route correctly with fallback', async () => {
      // Mock fetch to fail
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      }) as any;
      
      const testCases = [
        { question: 'What happens when a 5/5 blocks a 3/3?', expected: 'CombatResolution' },
        { question: 'How does flying work?', expected: 'KeywordRules' },
        { question: 'Can I respond to a spell?', expected: 'StackTiming' }
      ];
      
      for (const testCase of testCases) {
        const response = await orchestrator.processQuestion(testCase.question);
        
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        
        if (response.debug?.routedIntent) {
          const intent = response.debug.routedIntent.primary?.kind || 
                         response.debug.routedIntent.kind;
          
          // Should still route correctly
          expect(intent).toBe(testCase.expected);
        }
      }
    });
    
    it('should have confidence degrade gracefully with fallback', async () => {
      // Mock fetch to fail
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      }) as any;
      
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      if (response.debug?.routedIntent) {
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // Confidence should still be reasonable (not zero)
        expect(confidence).toBeGreaterThan(0.5);
      }
    });
  });
  
  // ==========================================================================
  // BATCH TEST WITH FALLBACK
  // ==========================================================================
  
  describe('Batch Test with Fallback', () => {
    it('should handle batch questions with LLM outage', async () => {
      // Mock fetch to fail
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      }) as any;
      
      const questions = [
        'What happens when a 5/5 blocks a 3/3?',
        'How does flying work?',
        'Blood Moon and Urborg are both on the battlefield',
        'Can I respond to a split second spell?',
        'What happens if I flicker a token?'
      ];
      
      for (const question of questions) {
        const response = await orchestrator.processQuestion(question);
        
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        expect(() => JSON.stringify(response)).not.toThrow();
        
        // Should have routing decision
        if (response.debug?.routedIntent) {
          const intent = response.debug.routedIntent.primary?.kind || 
                         response.debug.routedIntent.kind;
          expect(intent).toBeDefined();
        }
      }
    });
    
    it('should not have severe latency spikes with fallback', async () => {
      // Mock fetch to timeout quickly
      global.fetch = vi.fn().mockImplementation(() => 
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Timeout')), 50)
        )
      ) as any;
      
      const startTime = Date.now();
      
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      const endTime = Date.now();
      const duration = endTime - startTime;
      
      expect(response).toBeDefined();
      // Should complete reasonably quickly (< 5 seconds)
      expect(duration).toBeLessThan(5000);
    });
  });
  
  // ==========================================================================
  // ERROR HANDLING
  // ==========================================================================
  
  describe('Error Handling', () => {
    it('should handle malformed LLM responses gracefully', async () => {
      // Mock fetch to return malformed response
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ invalid: 'response' })
      }) as any;
      
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle network errors gracefully', async () => {
      // Mock fetch to throw network error
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error')) as any;
      
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
});

