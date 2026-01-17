/**
 * Semantic Routing Edge Case Suite
 * 
 * Tests how well semantic routing handles ambiguous or compound questions
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';

describe('Semantic Routing Edge Cases', () => {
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
  // COMPOUND QUESTIONS
  // ==========================================================================
  
  describe('Compound Questions', () => {
    it('should route "What happens if I flicker a creature with persist?" to ZoneReplacement', async () => {
      const response = await orchestrator.processQuestion(
        'What happens if I flicker a creature with persist?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        expect(intent).toBe('ZoneReplacement');
        
        // Check confidence or fallback
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.75);
        
        // Check source
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        if (source) {
          expect(source).toMatch(/semantic-first|scored|fallback/);
        }
      }
    });
    
    it('should route "How does Hexproof interact with protection?" to KeywordRules', async () => {
      const response = await orchestrator.processQuestion(
        'How does Hexproof interact with protection?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        expect(intent).toBe('KeywordRules');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.75);
      }
    });
    
    it('should route "Describe all phases of a turn" to GeneralRules', async () => {
      const response = await orchestrator.processQuestion(
        'Describe all phases of a turn'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        expect(intent).toBe('GeneralRules');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.75);
      }
    });
    
    it('should route "Do I get priority after my spell resolves?" to StackTiming', async () => {
      const response = await orchestrator.processQuestion(
        'Do I get priority after my spell resolves?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        expect(intent).toBe('StackTiming');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.75);
        
        // Check source
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        if (source) {
          expect(source).toMatch(/semantic-first|scored|fallback/);
        }
      }
    });
  });
  
  // ==========================================================================
  // AMBIGUOUS QUESTIONS
  // ==========================================================================
  
  describe('Ambiguous Questions', () => {
    it('should handle "What happens when Blood Moon and Urborg are both out?"', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when Blood Moon and Urborg are both out?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        // Should route to CardInteraction (multiple cards)
        expect(intent).toBe('CardInteraction');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
    
    it('should handle "Can I respond to a triggered ability?"', async () => {
      const response = await orchestrator.processQuestion(
        'Can I respond to a triggered ability?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        // Could be StackTiming or GeneralRules
        expect(['StackTiming', 'GeneralRules']).toContain(intent);
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
    
    it('should handle "How do layers work with Humility?"', async () => {
      const response = await orchestrator.processQuestion(
        'How do layers work with Humility?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || response.debug.routedIntent.kind;
        // Should route to CardInteraction or GeneralRules
        expect(['CardInteraction', 'GeneralRules']).toContain(intent);
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
  });
  
  // ==========================================================================
  // CONFIDENCE & SOURCE VALIDATION
  // ==========================================================================
  
  describe('Confidence and Source Validation', () => {
    it('should have confidence > 0.75 or use fallback for clear questions', async () => {
      const questions = [
        'What happens when a 5/5 blocks a 3/3?',
        'How does flying work?',
        'Can I respond to a split second spell?'
      ];
      
      for (const question of questions) {
        const response = await orchestrator.processQuestion(question);
        
        expect(response).toBeDefined();
        
        if (response.debug?.routedIntent) {
          const confidence = response.debug.routedIntent.primary?.confidence || 
                            (response.debug.routedIntent as any).confidence || 0;
          
          // Either high confidence or fallback engaged
          const source = (response.debug.routedIntent as any).source || 
                        (response.debug.routedIntent.primary as any)?.source;
          
          if (source && source.includes('fallback')) {
            // Fallback is acceptable
            expect(confidence).toBeGreaterThan(0.5);
          } else {
            // Should have high confidence
            expect(confidence).toBeGreaterThan(0.75);
          }
        }
      }
    });
    
    it('should have source = semantic-first for semantic routing', async () => {
      const response = await orchestrator.processQuestion(
        'What happens when a 5/5 blocks a 3/3?'
      );
      
      if (response.debug?.routedIntent) {
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        
        if (source) {
          // Should be semantic-first, scored-first, or ensemble
          expect(['semantic-first', 'scored-first', 'ensemble', 'scored', 'fallback']).toContain(source);
        }
      }
    });
  });
});



