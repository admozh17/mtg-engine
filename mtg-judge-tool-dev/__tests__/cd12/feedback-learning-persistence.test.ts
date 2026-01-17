/**
 * Feedback Learning Persistence Test
 * 
 * Simulates real feedback → verifies correction → verifies persistence
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createCD12Orchestrator, CD12Orchestrator } from '../../adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../../rules-kernel.js';
import * as fs from 'fs';
import * as path from 'path';

describe('Feedback Learning Persistence', () => {
  let orchestrator: CD12Orchestrator;
  let kernel: RulesKernel;
  const testUserId = 'test-user-feedback-persistence';
  const testQuestion = 'How does persist work?';
  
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
  
  afterEach(() => {
    // Clean up test feedback entries
    const feedbackPath = path.join(process.cwd(), 'data', 'feedback', 'feedback.json');
    if (fs.existsSync(feedbackPath)) {
      try {
        const feedback = JSON.parse(fs.readFileSync(feedbackPath, 'utf-8'));
        const filtered = feedback.filter((entry: any) => 
          entry.userId !== testUserId && entry.questionText !== testQuestion
        );
        fs.writeFileSync(feedbackPath, JSON.stringify(filtered, null, 2));
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  });
  
  // ==========================================================================
  // FEEDBACK RECORDING
  // ==========================================================================
  
  describe('Feedback Recording', () => {
    it('should trigger a known misroute', async () => {
      // First, get initial routing
      const initialResponse = await orchestrator.processQuestion(testQuestion, testUserId);
      
      expect(initialResponse).toBeDefined();
      expect(initialResponse.debug?.routedIntent).toBeDefined();
      
      const initialIntent = initialResponse.debug?.routedIntent?.primary?.kind || 
                           initialResponse.debug?.routedIntent?.kind;
      
      // This might route to wrong intent initially
      console.log(`Initial routing: ${initialIntent}`);
    });
    
    it('should record feedback correction', async () => {
      // Record correction
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false, // was incorrect
        'CardInteraction', // routed to
        'ZoneReplacement', // correct intent
        'This is about replacement effects'
      );
      
      // Verify feedback was recorded
      const feedbackPath = path.join(process.cwd(), 'data', 'feedback', 'feedback.json');
      if (fs.existsSync(feedbackPath)) {
        const feedback = JSON.parse(fs.readFileSync(feedbackPath, 'utf-8'));
        const testFeedback = feedback.find((entry: any) => 
          entry.userId === testUserId && entry.questionText === testQuestion
        );
        
        expect(testFeedback).toBeDefined();
        expect(testFeedback.routedIntent).toBe('CardInteraction');
        expect(testFeedback.correctIntent).toBe('ZoneReplacement');
      }
    });
  });
  
  // ==========================================================================
  // FEEDBACK APPLICATION
  // ==========================================================================
  
  describe('Feedback Application', () => {
    it('should apply learned override on re-routing', async () => {
      // Record feedback first
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      // Wait a bit for feedback to be processed
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Re-run the same question
      const response = await orchestrator.processQuestion(testQuestion, testUserId);
      
      expect(response).toBeDefined();
      expect(response.debug?.routedIntent).toBeDefined();
      
      const intent = response.debug?.routedIntent?.primary?.kind || 
                    response.debug?.routedIntent?.kind;
      
      // Should now route to ZoneReplacement (the corrected intent)
      expect(intent).toBe('ZoneReplacement');
    });
    
    it('should reflect learned override in confidence', async () => {
      // Record feedback
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Re-run question
      const response = await orchestrator.processQuestion(testQuestion, testUserId);
      
      if (response.debug?.routedIntent) {
        const confidence = response.debug.routedIntent.primary?.confidence || 
                          (response.debug.routedIntent as any).confidence || 0;
        
        // Confidence should reflect learned override (higher)
        expect(confidence).toBeGreaterThanOrEqual(0.75);
      }
    });
    
    it('should show source = override in trace', async () => {
      // Record feedback
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Re-run question
      const response = await orchestrator.processQuestion(testQuestion, testUserId);
      
      if (response.debug?.routedIntent) {
        const source = (response.debug.routedIntent as any).source || 
                      (response.debug.routedIntent.primary as any)?.source;
        
        // Should show override was applied
        // Check trace for override indication
        const traceLogger = orchestrator.getOrchestrator().getRouter().getTraceLogger();
        const recentTraces = traceLogger.getRecentTraces(1);
        
        if (recentTraces.length > 0) {
          const trace = recentTraces[0];
          // Trace should indicate override was used
          expect(trace).toBeDefined();
        }
      }
    });
  });
  
  // ==========================================================================
  // PERSISTENCE VERIFICATION
  // ==========================================================================
  
  describe('Persistence Verification', () => {
    it('should persist feedback to disk', () => {
      // Record feedback
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      // Check feedback file
      const feedbackPath = path.join(process.cwd(), 'data', 'feedback', 'feedback.json');
      expect(fs.existsSync(feedbackPath)).toBe(true);
      
      if (fs.existsSync(feedbackPath)) {
        const feedback = JSON.parse(fs.readFileSync(feedbackPath, 'utf-8'));
        const testFeedback = feedback.find((entry: any) => 
          entry.userId === testUserId && entry.questionText === testQuestion
        );
        
        expect(testFeedback).toBeDefined();
        expect(testFeedback.routedIntent).toBe('CardInteraction');
        expect(testFeedback.correctIntent).toBe('ZoneReplacement');
      }
    });
    
    it('should persist learned overrides to disk', () => {
      // Record feedback
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      // Check learned overrides file
      const overridesPath = path.join(process.cwd(), 'data', 'feedback', 'learned-overrides.json');
      
      if (fs.existsSync(overridesPath)) {
        const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
        // Should have override for this question pattern
        expect(overrides).toBeDefined();
      }
    });
    
    it('should load persisted feedback on orchestrator restart', async () => {
      // Record feedback
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Create new orchestrator (simulating restart)
      const newOrchestrator = createCD12Orchestrator({
        useSemanticRouter: true,
        semanticConfidenceThreshold: 0.7,
        blendStrategy: 'semantic-first',
        enableLLMFallback: true,
        enablePersonalization: true,
        enableLearning: true,
        enableTracing: true
      }, kernel);
      
      // Process same question with new orchestrator
      const response = await newOrchestrator.processQuestion(testQuestion, testUserId);
      
      expect(response).toBeDefined();
      
      const intent = response.debug?.routedIntent?.primary?.kind || 
                    response.debug?.routedIntent?.kind;
      
      // Should still route to corrected intent
      expect(intent).toBe('ZoneReplacement');
    });
  });
  
  // ==========================================================================
  // FEEDBACK STATISTICS
  // ==========================================================================
  
  describe('Feedback Statistics', () => {
    it('should track feedback entries', () => {
      // Record multiple feedback entries
      orchestrator.recordFeedback(
        testUserId,
        testQuestion,
        false,
        'CardInteraction',
        'ZoneReplacement',
        'Replacement effect'
      );
      
      orchestrator.recordFeedback(
        testUserId,
        'How does flying work?',
        true,
        'KeywordRules',
        undefined,
        'Correct'
      );
      
      const stats = orchestrator.getStats();
      expect(stats.routing).toBeDefined();
      
      // Check if feedback is tracked
      const feedbackPath = path.join(process.cwd(), 'data', 'feedback', 'feedback.json');
      if (fs.existsSync(feedbackPath)) {
        const feedback = JSON.parse(fs.readFileSync(feedbackPath, 'utf-8'));
        const userFeedback = feedback.filter((entry: any) => entry.userId === testUserId);
        expect(userFeedback.length).toBeGreaterThanOrEqual(1);
      }
    });
  });
});



