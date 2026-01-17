/**
 * Telemetry Collector - Unit Tests
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  TelemetryCollector,
  createTelemetryCollector,
  RequestMetric,
  FeedbackMetric
} from '../../telemetry/telemetry-collector';
import { IntentKind } from '../../core/types';

describe('TelemetryCollector', () => {
  let telemetry: TelemetryCollector;
  
  beforeEach(() => {
    telemetry = createTelemetryCollector({
      enabled: true,
      persistToDisk: false // In-memory for tests
    });
    telemetry.clear();
  });
  
  // ==========================================================================
  // REQUEST METRICS
  // ==========================================================================
  
  describe('Request Metrics', () => {
    it('records request metrics', () => {
      const metric: RequestMetric = {
        timestamp: Date.now(),
        requestId: 'test-1',
        intent: 'CombatResolution',
        confidence: 0.85,
        semanticIntent: 'CombatResolution',
        semanticConfidence: 0.9,
        scoredIntent: 'CombatResolution',
        scoredConfidence: 0.8,
        finalSource: 'semantic',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 150,
        success: true,
        timedOut: false
      };
      
      telemetry.recordRequest(metric);
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.totalRequests).toBe(1);
      expect(snapshot.successfulRequests).toBe(1);
    });
    
    it('tracks failed requests', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-fail',
        intent: 'GeneralRules',
        confidence: 0.3,
        scoredIntent: 'GeneralRules',
        scoredConfidence: 0.3,
        finalSource: 'fallback',
        usedLLMFallback: false,
        llmAvailable: false,
        responseTimeMs: 50,
        success: false,
        error: 'Handler failed',
        timedOut: false
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.failedRequests).toBe(1);
      expect(snapshot.errorCount).toBe(1);
    });
    
    it('tracks LLM fallbacks', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-llm',
        intent: 'CardRules',
        confidence: 0.6,
        scoredIntent: 'CardRules',
        scoredConfidence: 0.6,
        finalSource: 'scored',
        usedLLMFallback: true,
        llmAvailable: true,
        responseTimeMs: 500,
        success: true,
        timedOut: false
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.llmFallbackCount).toBe(1);
    });
    
    it('tracks semantic vs scored disagreements', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-disagree',
        intent: 'CombatResolution',
        confidence: 0.7,
        semanticIntent: 'KeywordRules', // Different from scored
        semanticConfidence: 0.6,
        scoredIntent: 'CombatResolution',
        scoredConfidence: 0.8,
        finalSource: 'scored',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 100,
        success: true,
        timedOut: false
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.semanticVsScoredDisagreements).toBe(1);
    });
  });
  
  // ==========================================================================
  // FEEDBACK METRICS
  // ==========================================================================
  
  describe('Feedback Metrics', () => {
    it('records feedback metrics', () => {
      const metric: FeedbackMetric = {
        timestamp: Date.now(),
        userId: 'test-user',
        routedIntent: 'GeneralRules',
        correctIntent: 'KeywordRules',
        wasCorrect: false
      };
      
      telemetry.recordFeedback(metric);
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.totalFeedback).toBe(1);
      expect(snapshot.correctionsReceived).toBe(1);
    });
    
    it('calculates correction rate', () => {
      // 3 feedback entries, 2 corrections
      telemetry.recordFeedback({
        timestamp: Date.now(),
        routedIntent: 'GeneralRules',
        correctIntent: 'KeywordRules',
        wasCorrect: false
      });
      telemetry.recordFeedback({
        timestamp: Date.now(),
        routedIntent: 'CombatResolution',
        correctIntent: 'CombatResolution',
        wasCorrect: true
      });
      telemetry.recordFeedback({
        timestamp: Date.now(),
        routedIntent: 'CardRules',
        correctIntent: 'CardInteraction',
        wasCorrect: false
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.totalFeedback).toBe(3);
      expect(snapshot.correctionsReceived).toBe(2);
      expect(snapshot.correctionRate).toBeCloseTo(0.67, 1);
    });
  });
  
  // ==========================================================================
  // CONFIDENCE METRICS
  // ==========================================================================
  
  describe('Confidence Metrics', () => {
    it('calculates average confidence', () => {
      // Add 3 requests with confidences 0.6, 0.8, 0.9
      [0.6, 0.8, 0.9].forEach((conf, i) => {
        telemetry.recordRequest({
          timestamp: Date.now(),
          requestId: `test-${i}`,
          intent: 'CombatResolution',
          confidence: conf,
          scoredIntent: 'CombatResolution',
          scoredConfidence: conf,
          finalSource: 'scored',
          usedLLMFallback: false,
          llmAvailable: true,
          responseTimeMs: 100,
          success: true,
          timedOut: false
        });
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.avgConfidence).toBeCloseTo(0.767, 2);
    });
    
    it('tracks low confidence count', () => {
      // Add requests below threshold (0.6 default)
      [0.3, 0.4, 0.5, 0.7, 0.9].forEach((conf, i) => {
        telemetry.recordRequest({
          timestamp: Date.now(),
          requestId: `test-${i}`,
          intent: 'GeneralRules',
          confidence: conf,
          scoredIntent: 'GeneralRules',
          scoredConfidence: conf,
          finalSource: 'scored',
          usedLLMFallback: false,
          llmAvailable: true,
          responseTimeMs: 100,
          success: true,
          timedOut: false
        });
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.lowConfidenceCount).toBe(3); // 0.3, 0.4, 0.5 are below 0.6
    });
    
    it('calculates confidence by intent', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-1',
        intent: 'CombatResolution',
        confidence: 0.9,
        scoredIntent: 'CombatResolution',
        scoredConfidence: 0.9,
        finalSource: 'scored',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 100,
        success: true,
        timedOut: false
      });
      
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-2',
        intent: 'KeywordRules',
        confidence: 0.7,
        scoredIntent: 'KeywordRules',
        scoredConfidence: 0.7,
        finalSource: 'scored',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 100,
        success: true,
        timedOut: false
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.avgConfidenceByIntent['CombatResolution']).toBe(0.9);
      expect(snapshot.avgConfidenceByIntent['KeywordRules']).toBe(0.7);
    });
  });
  
  // ==========================================================================
  // RESPONSE TIME METRICS
  // ==========================================================================
  
  describe('Response Time Metrics', () => {
    it('calculates average response time', () => {
      [100, 200, 300].forEach((time, i) => {
        telemetry.recordRequest({
          timestamp: Date.now(),
          requestId: `test-${i}`,
          intent: 'GeneralRules',
          confidence: 0.8,
          scoredIntent: 'GeneralRules',
          scoredConfidence: 0.8,
          finalSource: 'scored',
          usedLLMFallback: false,
          llmAvailable: true,
          responseTimeMs: time,
          success: true,
          timedOut: false
        });
      });
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.avgResponseTimeMs).toBe(200);
    });
    
    it('calculates percentiles', () => {
      // Add 100 requests with increasing response times
      for (let i = 1; i <= 100; i++) {
        telemetry.recordRequest({
          timestamp: Date.now(),
          requestId: `test-${i}`,
          intent: 'GeneralRules',
          confidence: 0.8,
          scoredIntent: 'GeneralRules',
          scoredConfidence: 0.8,
          finalSource: 'scored',
          usedLLMFallback: false,
          llmAvailable: true,
          responseTimeMs: i * 10,
          success: true,
          timedOut: false
        });
      }
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.p50ResponseTimeMs).toBeGreaterThan(400);
      expect(snapshot.p95ResponseTimeMs).toBeGreaterThan(900);
      expect(snapshot.p99ResponseTimeMs).toBeGreaterThan(980);
    });
  });
  
  // ==========================================================================
  // DASHBOARD
  // ==========================================================================
  
  describe('Dashboard', () => {
    it('provides dashboard summary', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-1',
        intent: 'CombatResolution',
        confidence: 0.85,
        scoredIntent: 'CombatResolution',
        scoredConfidence: 0.85,
        finalSource: 'scored',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 100,
        success: true,
        timedOut: false
      });
      
      const dashboard = telemetry.getDashboardSummary();
      
      expect(dashboard.current).toBeDefined();
      expect(dashboard.trends).toBeDefined();
      expect(dashboard.alerts).toBeDefined();
    });
    
    it('generates alerts for high disagreement rate', () => {
      // Add many disagreement requests
      for (let i = 0; i < 10; i++) {
        telemetry.recordRequest({
          timestamp: Date.now(),
          requestId: `test-${i}`,
          intent: 'CombatResolution',
          confidence: 0.7,
          semanticIntent: 'KeywordRules',
          semanticConfidence: 0.6,
          scoredIntent: 'CombatResolution',
          scoredConfidence: 0.8,
          finalSource: 'scored',
          usedLLMFallback: false,
          llmAvailable: true,
          responseTimeMs: 100,
          success: true,
          timedOut: false
        });
      }
      
      const dashboard = telemetry.getDashboardSummary();
      expect(dashboard.alerts.some(a => a.includes('disagreement'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // CLEAR
  // ==========================================================================
  
  describe('Clear', () => {
    it('clears all metrics', () => {
      telemetry.recordRequest({
        timestamp: Date.now(),
        requestId: 'test-1',
        intent: 'CombatResolution',
        confidence: 0.85,
        scoredIntent: 'CombatResolution',
        scoredConfidence: 0.85,
        finalSource: 'scored',
        usedLLMFallback: false,
        llmAvailable: true,
        responseTimeMs: 100,
        success: true,
        timedOut: false
      });
      
      telemetry.clear();
      
      const snapshot = telemetry.getCurrentSnapshot('minute');
      expect(snapshot.totalRequests).toBe(0);
    });
  });
});
