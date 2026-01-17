/**
 * Triage Tools - Unit Tests
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  TriageTools,
  createTriageTools
} from '../../triage/triage-tools';
import { 
  RoutingTraceLogger,
  createRoutingTraceLogger
} from '../../logging/routing-trace-logger';
import { 
  FeedbackCollector,
  createInMemoryFeedbackCollector
} from '../../feedback/feedback-collector';
import { IntentKind } from '../../core/types';

describe('TriageTools', () => {
  let traceLogger: RoutingTraceLogger;
  let feedbackCollector: FeedbackCollector;
  let triageTools: TriageTools;
  
  beforeEach(() => {
    traceLogger = createRoutingTraceLogger({
      enableFileLogging: false,
      enableConsoleLogging: false
    });
    feedbackCollector = createInMemoryFeedbackCollector();
    triageTools = createTriageTools(traceLogger, feedbackCollector);
    
    traceLogger.clear();
    feedbackCollector.clear();
  });
  
  // Helper to create a mock trace
  const createTrace = (overrides: Partial<any> = {}) => {
    const builder = traceLogger.startTrace('Test question');
    builder.setAnalysis({
      cardNames: [],
      keywords: [],
      ptValues: [],
      ruleTopics: [],
      normalizedText: 'test question',
      questionPattern: 'how-does-work',
      mentionsInteraction: false,
      looksLikeNonRules: false,
      features: {} as any
    });
    builder.setFinalDecision(
      overrides.intent || 'GeneralRules',
      overrides.confidence || 0.8,
      overrides.source || 'scored',
      ['Test reason']
    );
    return builder.complete();
  };
  
  // ==========================================================================
  // LOW CONFIDENCE DETECTION
  // ==========================================================================
  
  describe('Low Confidence Detection', () => {
    it('identifies low confidence traces', () => {
      // Create low confidence trace
      const builder = traceLogger.startTrace('Ambiguous question');
      builder.setFinalDecision('GeneralRules', 0.4, 'fallback', ['Low confidence']);
      builder.complete();
      
      const lowConf = triageTools.getLowConfidenceTraces(0.5);
      
      expect(lowConf.length).toBe(1);
      expect(lowConf[0].finalDecision.confidence).toBe(0.4);
    });
    
    it('filters by threshold', () => {
      // Create traces with different confidences
      [0.3, 0.5, 0.7, 0.9].forEach(conf => {
        const builder = traceLogger.startTrace(`Question ${conf}`);
        builder.setFinalDecision('GeneralRules', conf, 'scored', []);
        builder.complete();
      });
      
      const below60 = triageTools.getLowConfidenceTraces(0.6);
      const below40 = triageTools.getLowConfidenceTraces(0.4);
      
      expect(below60.length).toBe(2); // 0.3 and 0.5
      expect(below40.length).toBe(1); // Only 0.3
    });
    
    it('respects limit', () => {
      // Create many low confidence traces
      for (let i = 0; i < 100; i++) {
        const builder = traceLogger.startTrace(`Question ${i}`);
        builder.setFinalDecision('GeneralRules', 0.3, 'fallback', []);
        builder.complete();
      }
      
      const limited = triageTools.getLowConfidenceTraces(0.5, 10);
      
      expect(limited.length).toBe(10);
    });
  });
  
  // ==========================================================================
  // DISAGREEMENT DETECTION
  // ==========================================================================
  
  describe('Disagreement Detection', () => {
    it('identifies semantic vs scored disagreements', () => {
      const builder = traceLogger.startTrace('Disagreement question');
      builder.setSemanticClassification({
        intent: 'KeywordRules',
        confidence: 0.8,
        reasons: ['Semantic reason'],
        alternatives: [],
        topics: [],
        processingTimeMs: 100
      });
      builder.setFeatureScoring([{
        kind: 'CombatResolution',
        confidence: 0.9,
        reasons: ['Scored reason'],
        contributingFeatures: [],
        ruleTopics: []
      }]);
      builder.setFinalDecision('CombatResolution', 0.9, 'scored', []);
      builder.complete();
      
      const disagreements = triageTools.getDisagreementTraces();
      
      expect(disagreements.length).toBe(1);
    });
    
    it('does not flag agreements', () => {
      const builder = traceLogger.startTrace('Agreement question');
      builder.setSemanticClassification({
        intent: 'CombatResolution',
        confidence: 0.8,
        reasons: [],
        alternatives: [],
        topics: [],
        processingTimeMs: 100
      });
      builder.setFeatureScoring([{
        kind: 'CombatResolution',
        confidence: 0.9,
        reasons: [],
        contributingFeatures: [],
        ruleTopics: []
      }]);
      builder.setFinalDecision('CombatResolution', 0.9, 'scored', []);
      builder.complete();
      
      const disagreements = triageTools.getDisagreementTraces();
      
      expect(disagreements.length).toBe(0);
    });
  });
  
  // ==========================================================================
  // ERROR DETECTION
  // ==========================================================================
  
  describe('Error Detection', () => {
    it('identifies traces with errors', () => {
      const builder = traceLogger.startTrace('Error question');
      builder.addError('LLM timeout');
      builder.addError('Handler failed');
      builder.setFinalDecision('GeneralRules', 0.3, 'fallback', []);
      builder.complete();
      
      const errors = triageTools.getErrorTraces();
      
      expect(errors.length).toBe(1);
      expect(errors[0].errors).toContain('LLM timeout');
    });
  });
  
  // ==========================================================================
  // CORRECTED TRACES
  // ==========================================================================
  
  describe('Corrected Traces', () => {
    it('identifies traces with feedback corrections', () => {
      const trace = createTrace({ intent: 'GeneralRules', confidence: 0.7 });
      
      // Link feedback
      traceLogger.linkFeedback(trace.id, 'KeywordRules');
      
      const corrected = triageTools.getCorrectedTraces();
      
      expect(corrected.length).toBe(1);
      expect(corrected[0].feedbackCorrection).toBe('KeywordRules');
    });
  });
  
  // ==========================================================================
  // TRIAGE REPORT
  // ==========================================================================
  
  describe('Triage Report', () => {
    it('generates comprehensive report', () => {
      // Add various traces
      const lowConf = traceLogger.startTrace('Low conf');
      lowConf.setFinalDecision('GeneralRules', 0.3, 'fallback', []);
      lowConf.complete();
      
      const errorTrace = traceLogger.startTrace('Error');
      errorTrace.addError('Test error');
      errorTrace.setFinalDecision('GeneralRules', 0.5, 'fallback', []);
      errorTrace.complete();
      
      // Add feedback
      feedbackCollector.recordCorrection(
        'Test question',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      const report = triageTools.generateTriageReport(24);
      
      expect(report.summary.totalIssues).toBeGreaterThan(0);
      expect(report.issues.length).toBeGreaterThan(0);
      expect(report.recommendations.length).toBeGreaterThan(0);
    });
    
    it('sorts issues by severity', () => {
      // Create issues of different severities
      const errorTrace = traceLogger.startTrace('Error question');
      errorTrace.addError('Critical error');
      errorTrace.setFinalDecision('GeneralRules', 0.2, 'fallback', []);
      errorTrace.complete();
      
      const lowConf = traceLogger.startTrace('Low conf question');
      lowConf.setFinalDecision('GeneralRules', 0.4, 'fallback', []);
      lowConf.complete();
      
      const report = triageTools.generateTriageReport(24);
      
      // Higher severity should come first
      expect(report.issues[0].severity).toBe('high');
    });
    
    it('generates recommendations based on issues', () => {
      // Create many low confidence traces
      for (let i = 0; i < 15; i++) {
        const builder = traceLogger.startTrace(`Low ${i}`);
        builder.setFinalDecision('GeneralRules', 0.3, 'fallback', []);
        builder.complete();
      }
      
      const report = triageTools.generateTriageReport(24);
      
      expect(report.recommendations.some(r => r.includes('low-confidence'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // PATTERN ANALYSIS
  // ==========================================================================
  
  describe('Pattern Analysis', () => {
    it('analyzes misrouted patterns', () => {
      // Add similar corrections
      feedbackCollector.recordCorrection(
        'How does flying work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      feedbackCollector.recordCorrection(
        'How does trample work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      feedbackCollector.recordCorrection(
        'How does deathtouch work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      const patterns = triageTools.analyzeMisroutedPatterns();
      
      expect(patterns.length).toBeGreaterThan(0);
      expect(patterns[0].fromIntent).toBe('GeneralRules');
      expect(patterns[0].toIntent).toBe('KeywordRules');
    });
  });
  
  // ==========================================================================
  // ROUTING TESTS
  // ==========================================================================
  
  describe('Routing Tests', () => {
    it('tests routing for a question', async () => {
      // Create a mock router
      const mockRouter = {
        route: vi.fn().mockResolvedValue({
          primary: {
            kind: 'CombatResolution',
            confidence: 0.85,
            reasons: ['Has P/T values']
          },
          alternatives: [
            { kind: 'KeywordRules', confidence: 0.6, reasons: [] }
          ],
          analysis: {
            cardNames: [],
            keywords: ['deathtouch'],
            ptValues: [{ power: 5, toughness: 5 }],
            features: { hasPowerToughness: true }
          },
          routingTrace: [
            { step: 'analyze', result: 'Analyzed' },
            { step: 'scoring', result: 'Scored' },
            { step: 'blend', result: 'Selected', details: { strategy: 'scored' } }
          ]
        })
      };
      
      const result = await triageTools.testRouting(
        'A 5/5 blocks a 3/3',
        mockRouter
      );
      
      expect(result.question).toBe('A 5/5 blocks a 3/3');
      expect(result.finalDecision.intent).toBe('CombatResolution');
      expect(result.finalDecision.confidence).toBe(0.85);
      expect(result.analysis.keywords).toContain('deathtouch');
    });
    
    it('batch tests multiple questions', async () => {
      const mockRouter = {
        route: vi.fn().mockResolvedValue({
          primary: { kind: 'GeneralRules', confidence: 0.7, reasons: [] },
          alternatives: [],
          analysis: { cardNames: [], keywords: [], ptValues: [], features: {} },
          routingTrace: []
        })
      };
      
      const results = await triageTools.batchTestRouting(
        ['Q1', 'Q2', 'Q3'],
        mockRouter
      );
      
      expect(results.length).toBe(3);
      expect(mockRouter.route).toHaveBeenCalledTimes(3);
    });
  });
  
  // ==========================================================================
  // FORMATTING
  // ==========================================================================
  
  describe('Formatting', () => {
    it('formats report for console', () => {
      const report = triageTools.generateTriageReport(24);
      const formatted = triageTools.formatReportForConsole(report);
      
      expect(formatted).toContain('ROUTING TRIAGE REPORT');
      expect(formatted).toContain('SUMMARY');
      expect(formatted).toContain('RECOMMENDATIONS');
    });
    
    it('formats test result for console', async () => {
      const mockRouter = {
        route: vi.fn().mockResolvedValue({
          primary: { kind: 'CombatResolution', confidence: 0.85, reasons: [] },
          alternatives: [],
          analysis: { cardNames: [], keywords: [], ptValues: [], features: {} },
          routingTrace: []
        })
      };
      
      const result = await triageTools.testRouting('Test', mockRouter);
      const formatted = triageTools.formatTestResultForConsole(result);
      
      expect(formatted).toContain('Question:');
      expect(formatted).toContain('FINAL DECISION:');
      expect(formatted).toContain('CombatResolution');
    });
  });
});
