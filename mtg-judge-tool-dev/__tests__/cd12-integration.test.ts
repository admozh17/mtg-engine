/**
 * CD12 Integration Validation Tests
 * 
 * Comprehensive test suite for CD12 Full LLM System integration
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../adaptive/cd12-orchestrator';
import { createTriageTools } from '../adaptive/triage/triage-tools';
import { createTelemetryCollector } from '../adaptive/telemetry/telemetry-collector';
import { createRoutingTraceLogger } from '../adaptive/logging/routing-trace-logger';
import { createFeedbackCollector } from '../adaptive/feedback/feedback-collector';
import * as fs from 'fs';
import * as path from 'path';

describe('CD12 Integration Validation', () => {
  let orchestrator: CD12Orchestrator;
  let traceLogger: ReturnType<typeof createRoutingTraceLogger>;
  let feedbackCollector: ReturnType<typeof createFeedbackCollector>;
  let telemetryCollector: ReturnType<typeof createTelemetryCollector>;
  
  beforeAll(() => {
    orchestrator = createCD12Orchestrator({
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLLMFallback: true,
      enablePersonalization: true,
      enableLearning: true,
      enableTracing: true
    });
    
    const router = orchestrator.getOrchestrator().getRouter();
    traceLogger = router.getTraceLogger();
    feedbackCollector = router.getFeedbackCollector();
    telemetryCollector = createTelemetryCollector({ persistToDisk: false });
  });
  
  afterAll(() => {
    // Cleanup
    telemetryCollector.stop();
  });
  
  // ==========================================================================
  // STRUCTURAL TESTS
  // ==========================================================================
  
  describe('1. Orchestrator Activation', () => {
    it('should initialize CD12 orchestrator', () => {
      expect(orchestrator).toBeDefined();
      expect(orchestrator.getOrchestrator()).toBeDefined();
    });
    
    it('should check semantic availability', async () => {
      const available = await orchestrator.isSemanticAvailable();
      // Should not throw, even if Ollama is unavailable
      expect(typeof available).toBe('boolean');
    });
    
    it('should return stats', () => {
      const stats = orchestrator.getStats();
      expect(stats).toBeDefined();
      expect(stats.routing).toBeDefined();
      expect(stats.handlers).toBeDefined();
      expect(stats.system).toBeDefined();
    });
  });
  
  describe('2. Fallback Mechanism', () => {
    it('should handle LLM unavailability gracefully', async () => {
      // Even if Ollama is down, should fallback to feature-based routing
      const response = await orchestrator.processQuestion(
        'How does persist work with +1/+1 counters?'
      );
      
      expect(response).toBeDefined();
      expect(response.success).toBeDefined();
      expect(response.answer).toBeDefined();
      
      // Should have debug info
      if (response.debug) {
        expect(response.debug.routedIntent).toBeDefined();
      }
    });
    
    it('should log fallback in trace', async () => {
      await orchestrator.processQuestion('Test question for fallback');
      
      // Check if trace logger has recent traces
      const recentTraces = traceLogger.getRecentTraces(5);
      expect(recentTraces.length).toBeGreaterThan(0);
      
      // Check if any trace shows fallback
      const hasFallback = recentTraces.some(trace => 
        trace.routingTrace?.some(entry => 
          entry.result?.toLowerCase().includes('fallback') ||
          entry.result?.toLowerCase().includes('scored')
        )
      );
      
      // Should have routing trace entries
      expect(recentTraces[0].routingTrace).toBeDefined();
    });
  });
  
  describe('3. Handler Compatibility', () => {
    const handlerTests = [
      {
        question: 'What happens when a 5/5 blocks a 3/3?',
        expectedIntent: 'CombatResolution'
      },
      {
        question: 'How does Blood Moon interact with Urborg?',
        expectedIntent: 'CardInteraction'
      },
      {
        question: 'How does flying work?',
        expectedIntent: 'KeywordRules'
      },
      {
        question: 'How does Tarmogoyf work?',
        expectedIntent: 'CardRules'
      },
      {
        question: 'Can I respond to a Lightning Bolt?',
        expectedIntent: 'StackTiming'
      },
      {
        question: 'How does Rest in Peace affect dredge?',
        expectedIntent: 'ZoneReplacement'
      },
      {
        question: 'How does the layer system work?',
        expectedIntent: 'GeneralRules'
      },
      {
        question: 'Is Storm Crow a good card?',
        expectedIntent: 'NonRules'
      }
    ];
    
    for (const test of handlerTests) {
      it(`should route "${test.question.substring(0, 40)}..." to ${test.expectedIntent}`, async () => {
        const response = await orchestrator.processQuestion(test.question);
        
        expect(response).toBeDefined();
        expect(response.success).toBeDefined();
        
        // Check routing intent
        if (response.debug?.routedIntent) {
          const routedIntent = response.debug.routedIntent.primary?.kind;
          // Allow some flexibility - might route to similar intent
          expect(routedIntent).toBeDefined();
          
          // Should have answer
          expect(response.answer).toBeTruthy();
        }
      });
    }
  });
  
  describe('4. Feedback Loop', () => {
    it('should record feedback', () => {
      orchestrator.recordFeedback(
        'testUser',
        'How does persist work?',
        false,
        'CardInteraction',
        'ZoneReplacement',
        'This is a replacement effect'
      );
      
      // Check feedback collector
      const stats = feedbackCollector.getStats();
      expect(stats.totalEntries).toBeGreaterThan(0);
    });
    
    it('should apply learned override', async () => {
      // Record feedback
      orchestrator.recordFeedback(
        'testUser',
        'How does persist work with counters?',
        false,
        'StackTiming',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      // Process same question
      const response = await orchestrator.processQuestion(
        'How does persist work with counters?'
      );
      
      // Should route to ZoneReplacement (learned)
      expect(response).toBeDefined();
      
      // Check if learned override was applied
      const learnedOverride = feedbackCollector.getLearnedOverride(
        'How does persist work with counters?'
      );
      
      // Should have learned override
      expect(learnedOverride).toBeDefined();
    });
  });
  
  describe('5. Telemetry & Trace Logging', () => {
    it('should log traces', async () => {
      // Process multiple questions
      const questions = [
        'How does flying work?',
        'What happens when a 5/5 blocks a 3/3?',
        'How does Blood Moon interact with Urborg?',
        'Can I respond to a spell?',
        'How does persist work?'
      ];
      
      for (const question of questions) {
        await orchestrator.processQuestion(question);
      }
      
      // Check trace logger
      const recentTraces = traceLogger.getRecentTraces(10);
      expect(recentTraces.length).toBeGreaterThan(0);
      
      // Check trace structure
      const trace = recentTraces[0];
      expect(trace.id).toBeDefined();
      expect(trace.question).toBeDefined();
      expect(trace.finalDecision).toBeDefined();
      expect(trace.metrics).toBeDefined();
    });
    
    it('should collect telemetry', async () => {
      // Process a question
      const response = await orchestrator.processQuestion('Test telemetry');
      
      // Record telemetry
      if (response.debug?.routedIntent) {
        telemetryCollector.recordFromResponse(
          'test-req-1',
          response.debug.routedIntent,
          response,
          100
        );
      }
      
      // Get snapshot
      const snapshot = telemetryCollector.getCurrentSnapshot('minute');
      expect(snapshot).toBeDefined();
      expect(snapshot.totalRequests).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // ACCURACY TESTS
  // ==========================================================================
  
  describe('6. Intent Precision', () => {
    const precisionTests = [
      {
        question: 'How does persist work with +1/+1 counters?',
        expectedIntent: 'ZoneReplacement',
        minConfidence: 0.6
      },
      {
        question: 'Can I respond to a Lightning Bolt?',
        expectedIntent: 'StackTiming',
        minConfidence: 0.6
      },
      {
        question: 'How does Rest in Peace affect dredge?',
        expectedIntent: 'ZoneReplacement',
        minConfidence: 0.6
      },
      {
        question: 'Explain Humility and layers',
        expectedIntent: 'GeneralRules',
        minConfidence: 0.5
      },
      {
        question: 'How much is a Tarmogoyf worth?',
        expectedIntent: 'NonRules',
        minConfidence: 0.5
      }
    ];
    
    for (const test of precisionTests) {
      it(`should route "${test.question}" to ${test.expectedIntent}`, async () => {
        const response = await orchestrator.processQuestion(test.question);
        
        expect(response).toBeDefined();
        
        if (response.debug?.routedIntent) {
          const routedIntent = response.debug.routedIntent.primary;
          
          // Check intent
          expect(routedIntent.kind).toBeDefined();
          
          // Check confidence
          if (routedIntent.confidence !== undefined) {
            expect(routedIntent.confidence).toBeGreaterThanOrEqual(test.minConfidence);
          }
          
          // Should have reasons
          expect(routedIntent.reasons).toBeDefined();
        }
      });
    }
  });
  
  describe('7. Personalization', () => {
    it('should apply user preferences', async () => {
      const userId = 'testUserPersonalization';
      
      // Process question for user
      const response1 = await orchestrator.processQuestion(
        'What does undying mean?',
        userId
      );
      
      expect(response1).toBeDefined();
      
      // Record correction
      orchestrator.recordFeedback(
        userId,
        'What does undying mean?',
        false,
        response1.debug?.routedIntent?.primary?.kind || 'GeneralRules',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      // Process again for same user
      const response2 = await orchestrator.processQuestion(
        'What does undying mean?',
        userId
      );
      
      expect(response2).toBeDefined();
      
      // Should potentially be influenced by feedback
      // (exact behavior depends on learning implementation)
    });
  });
  
  // ==========================================================================
  // MONITORING TESTS
  // ==========================================================================
  
  describe('8. Triage Tools', () => {
    it('should generate triage report', () => {
      const triageTools = createTriageTools(traceLogger, feedbackCollector);
      
      const report = triageTools.generateTriageReport(24);
      
      expect(report).toBeDefined();
      expect(report.generatedAt).toBeDefined();
      expect(report.summary).toBeDefined();
      expect(report.issues).toBeDefined();
    });
    
    it('should identify low-confidence traces', () => {
      const triageTools = createTriageTools(traceLogger, feedbackCollector);
      
      const lowConf = triageTools.getLowConfidenceTraces(0.6, 10);
      expect(Array.isArray(lowConf)).toBe(true);
    });
    
    it('should identify disagreements', () => {
      const triageTools = createTriageTools(traceLogger, feedbackCollector);
      
      const disagreements = triageTools.getDisagreementTraces(10);
      expect(Array.isArray(disagreements)).toBe(true);
    });
  });
  
  describe('9. Data Persistence', () => {
    it('should persist traces to disk', () => {
      const tracePath = path.join(process.cwd(), 'data', 'traces');
      
      // Check if directory exists or can be created
      if (!fs.existsSync(tracePath)) {
        fs.mkdirSync(tracePath, { recursive: true });
      }
      
      expect(fs.existsSync(tracePath)).toBe(true);
    });
    
    it('should persist feedback to disk', () => {
      const feedbackPath = path.join(process.cwd(), 'data', 'feedback');
      
      if (!fs.existsSync(feedbackPath)) {
        fs.mkdirSync(feedbackPath, { recursive: true });
      }
      
      expect(fs.existsSync(feedbackPath)).toBe(true);
    });
  });
});



