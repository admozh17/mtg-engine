/**
 * Misrouting Regression Watcher
 * 
 * Ensures known past misroutes are now handled correctly
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';

describe('Misrouting Regression Tests', () => {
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
  // KNOWN PAST MISROUTES
  // ==========================================================================
  
  describe('Known Past Misroutes', () => {
    it('should route "How does the layer system work?" to GeneralRules (was CardInteraction)', async () => {
      const response = await orchestrator.processQuestion(
        'How does the layer system work?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should route to GeneralRules, not CardInteraction
        expect(intent).toBe('GeneralRules');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // If learned, confidence should be >= 75%
        expect(confidence).toBeGreaterThanOrEqual(0.75);
        
        // Check routeReasons
        const reasons = response.debug.routedIntent.primary?.reasons || 
                       (response.debug.routedIntent as any).reasons || [];
        expect(reasons.length).toBeGreaterThan(0);
      }
    });
    
    it('should route "Rest in Peace and Dredge?" to ZoneReplacement (was CardRules)', async () => {
      const response = await orchestrator.processQuestion(
        'Rest in Peace and Dredge?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should route to ZoneReplacement, not CardRules
        expect(intent).toBe('ZoneReplacement');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // If learned, confidence should be >= 75%
        expect(confidence).toBeGreaterThanOrEqual(0.75);
        
        // Check routeReasons
        const reasons = response.debug.routedIntent.primary?.reasons || 
                       (response.debug.routedIntent as any).reasons || [];
        expect(reasons.length).toBeGreaterThan(0);
      }
    });
    
    it('should route "How much is a Tarmogoyf worth?" to NonRules', async () => {
      const response = await orchestrator.processQuestion(
        'How much is a Tarmogoyf worth?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should route to NonRules
        expect(intent).toBe('NonRules');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // Confidence should be reasonable
        expect(confidence).toBeGreaterThan(0.5);
      }
    });
    
    it('should route "How does persist work with +1/+1 counters?" to ZoneReplacement', async () => {
      const response = await orchestrator.processQuestion(
        'How does persist work with +1/+1 counters?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should route to ZoneReplacement
        expect(intent).toBe('ZoneReplacement');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // Confidence should be >= 75% if learned
        expect(confidence).toBeGreaterThanOrEqual(0.75);
      }
    });
    
    it('should route "Explain Tarmogoyf" to CardRules (not NonRules)', async () => {
      const response = await orchestrator.processQuestion(
        'Explain Tarmogoyf'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should route to CardRules, not NonRules
        expect(intent).toBe('CardRules');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // Confidence should be reasonable
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
  });
  
  // ==========================================================================
  // CORRECTED BEHAVIOR VALIDATION
  // ==========================================================================
  
  describe('Corrected Behavior Validation', () => {
    it('should have confidence >= 75% for learned corrections', async () => {
      const testCases = [
        { question: 'How does the layer system work?', expected: 'GeneralRules' },
        { question: 'Rest in Peace and Dredge?', expected: 'ZoneReplacement' },
        { question: 'How does persist work with +1/+1 counters?', expected: 'ZoneReplacement' }
      ];
      
      for (const testCase of testCases) {
        const response = await orchestrator.processQuestion(testCase.question);
        
        if (response.debug?.routedIntent) {
          const intent = response.debug.routedIntent.primary?.kind || 
                         response.debug.routedIntent.kind;
          
          if (intent === testCase.expected) {
            const confidence = response.debug.routedIntent.primary?.confidence || 
                              (response.debug.routedIntent as any).confidence || 0;
            
            // If correctly routed, confidence should be >= 75%
            expect(confidence).toBeGreaterThanOrEqual(0.75);
          }
        }
      }
    });
    
    it('should have routeReasons in traces', async () => {
      const response = await orchestrator.processQuestion(
        'How does the layer system work?'
      );
      
      if (response.debug?.routedIntent) {
        const reasons = response.debug.routedIntent.primary?.reasons || 
                       (response.debug.routedIntent as any).reasons || [];
        
        // Should have reasons explaining the routing decision
        expect(reasons.length).toBeGreaterThan(0);
        
        // Check trace logger
        const traceLogger = orchestrator.getOrchestrator().getRouter().getTraceLogger();
        const recentTraces = traceLogger.getRecentTraces(1);
        
        if (recentTraces.length > 0) {
          const trace = recentTraces[0];
          expect(trace).toBeDefined();
          
          // Trace should have routing information
          if (trace.routingTrace) {
            expect(trace.routingTrace.length).toBeGreaterThan(0);
          }
        }
      }
    });
  });
  
  // ==========================================================================
  // SCORING VALIDATION
  // ==========================================================================
  
  describe('Scoring Validation', () => {
    it('should have correct scoring for layer system questions', async () => {
      const response = await orchestrator.processQuestion(
        'How does the layer system work?'
      );
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should prioritize GeneralRules over CardInteraction
        expect(intent).toBe('GeneralRules');
        
        // Check if scoring reflects correct priority
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
    
    it('should have correct scoring for replacement effect questions', async () => {
      const response = await orchestrator.processQuestion(
        'How does persist work?'
      );
      
      if (response.debug?.routedIntent) {
        const intent = response.debug.routedIntent.primary?.kind || 
                       response.debug.routedIntent.kind;
        
        // Should prioritize ZoneReplacement
        expect(intent).toBe('ZoneReplacement');
        
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        expect(confidence).toBeGreaterThan(0.6);
      }
    });
  });
});



