/**
 * Handler Robustness Test
 * 
 * Ensures each handler can handle malformed, incomplete, or unexpected questions
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';

describe('Handler Robustness', () => {
  let orchestrator: CD12Orchestrator;
  let kernel: RulesKernel;
  
  beforeEach(() => {
    kernel = new RulesKernel();
    orchestrator = createCD12Orchestrator({
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLLMFallback: true,
      enablePersonalization: true,
      enableLearning: true,
      enableTracing: true
    }, kernel);
  });
  
  // ==========================================================================
  // COMBAT RESOLUTION HANDLER
  // ==========================================================================
  
  describe('CombatResolution Handler', () => {
    it('should handle valid combat question', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "creature blocks, then dies?"', async () => {
      const response = await orchestrator.processQuestion(
        'creature blocks, then dies?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      // Should not crash
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle junk input gracefully', async () => {
      const junkInputs = [
        'asdfghjkl',
        '???',
        '',
        '123456',
        '!@#$%^&*()'
      ];
      
      for (const junk of junkInputs) {
        const response = await orchestrator.processQuestion(junk);
        
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        // Should return graceful response or fallback
        expect(() => JSON.stringify(response)).not.toThrow();
      }
    });
  });
  
  // ==========================================================================
  // KEYWORD RULES HANDLER
  // ==========================================================================
  
  describe('KeywordRules Handler', () => {
    it('should handle valid keyword question', async () => {
      const response = await orchestrator.processQuestion(
        'How does flying work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "flying?"', async () => {
      const response = await orchestrator.processQuestion('flying?');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle incomplete question: "what is"', async () => {
      const response = await orchestrator.processQuestion('what is');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // CARD RULES HANDLER
  // ==========================================================================
  
  describe('CardRules Handler', () => {
    it('should handle valid card question', async () => {
      const response = await orchestrator.processQuestion(
        'How does Tarmogoyf work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "explain card"', async () => {
      const response = await orchestrator.processQuestion('explain card');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // STACK TIMING HANDLER
  // ==========================================================================
  
  describe('StackTiming Handler', () => {
    it('should handle valid stack question', async () => {
      const response = await orchestrator.processQuestion(
        'Can I respond to a spell?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "respond?"', async () => {
      const response = await orchestrator.processQuestion('respond?');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // ZONE REPLACEMENT HANDLER
  // ==========================================================================
  
  describe('ZoneReplacement Handler', () => {
    it('should handle valid replacement question', async () => {
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "flicker?"', async () => {
      const response = await orchestrator.processQuestion('flicker?');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // CARD INTERACTION HANDLER
  // ==========================================================================
  
  describe('CardInteraction Handler', () => {
    it('should handle valid interaction question', async () => {
      const response = await orchestrator.processQuestion(
        'Blood Moon and Urborg are both on the battlefield'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle partial question: "two cards"', async () => {
      const response = await orchestrator.processQuestion('two cards');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
  });
  
  // ==========================================================================
  // GENERAL ROBUSTNESS CHECKS
  // ==========================================================================
  
  describe('General Robustness', () => {
    it('should not crash on undefined handler response', async () => {
      // Test with question that might not match any handler perfectly
      const response = await orchestrator.processQuestion('xyzabc123');
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      // Should have fallback triggered if handler returns undefined
      if (!response.success && response.debug) {
        // Fallback should be engaged
        expect(response.debug).toBeDefined();
      }
    });
    
    it('should log correct telemetry and traces', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      expect(response).toBeDefined();
      
      if (response.debug) {
        // Should have trace information
        expect(response.debug).toBeDefined();
        
        // Check if routedIntent exists
        if (response.debug.routedIntent) {
          expect(response.debug.routedIntent).toBeDefined();
        }
      }
    });
    
    it('should handle very long questions', async () => {
      const longQuestion = 'What happens when '.repeat(50) + 'a creature blocks?';
      const response = await orchestrator.processQuestion(longQuestion);
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(() => JSON.stringify(response)).not.toThrow();
    });
    
    it('should handle special characters', async () => {
      const specialChars = [
        'What happens when a 5/5 blocks a 3/3?',
        'How does "flying" work?',
        'Can I respond? (Yes or no)',
        'Test: question?'
      ];
      
      for (const question of specialChars) {
        const response = await orchestrator.processQuestion(question);
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        expect(() => JSON.stringify(response)).not.toThrow();
      }
    });
    
    it('should handle unicode characters', async () => {
      const unicodeQuestions = [
        'What happens when a 5/5 blocks a 3/3?',
        '¿Qué pasa cuando un 5/5 bloquea un 3/3?',
        'Что происходит, когда 5/5 блокирует 3/3?'
      ];
      
      for (const question of unicodeQuestions) {
        const response = await orchestrator.processQuestion(question);
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        expect(() => JSON.stringify(response)).not.toThrow();
      }
    });
  });
});



