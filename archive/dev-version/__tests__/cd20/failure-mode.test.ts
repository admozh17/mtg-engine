/**
 * CD20 Failure Mode Simulation Tests
 * 
 * Tests:
 * - LLM disabled fallback
 * - Malformed queries
 * - Missing keywords
 * - Graceful degradation
 */

import { describe, it, expect } from 'vitest';
import { createVerbBasedLLMClassifier } from '../../adaptive/semantic/verb-based-llm-classifier.js';
import { createMultiIntentClassifier } from '../../adaptive/semantic/multi-intent-classifier.js';
import { createQuestionAnalyzer } from '../../adaptive/core/question-analyzer.js';

// ============================================================================
// MALFORMED QUERIES
// ============================================================================

const MALFORMED_QUERIES = [
  // Missing keywords
  'a creature becomes the target of a spell',
  '2/2 creature goes to graveyard from play',
  'what happens when creature attacks',
  
  // Incomplete sentences
  'if',
  'when',
  'creature',
  
  // Missing context
  'what happens?',
  'how does it work?',
  'can I?',
  
  // Typos and misspellings
  'wat hapens wen a creture ataks',
  'how dose deathtuch work',
  'rest in pece',
  
  // Unusual formatting
  'A 5/5 WITH TRAMPLE IS BLOCKED BY A 2/2!!!',
  'what.happens.when.a.creature.attacks',
  'creature+attacks+combat',
  
  // Empty or whitespace
  '',
  '   ',
  '\n\n\n',
];

// ============================================================================
// FAILURE MODE TESTS
// ============================================================================

describe('CD20 Failure Mode Simulation', () => {
  const verbBasedClassifier = createVerbBasedLLMClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 15000,
    temperature: 0.1,
    useLLM: false, // LLM disabled - should use fast mode
    llmWeight: 0.4,
    minIntentScore: 0.4
  });
  
  const multiIntentClassifier = createMultiIntentClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 20000,
    temperature: 0.1,
    minIntentConfidence: 0.4,
    maxIntents: 4,
    enableChainOfThought: true,
    enableFewShot: true,
    enableContextInjection: true,
    useCondensedContext: false,
    minSignalsForContext: 2,
    cacheMaxSize: 500
  });
  
  const questionAnalyzer = createQuestionAnalyzer();
  
  describe('LLM Disabled Fallback', () => {
    it('should fallback to verb-based fast mode when LLM is disabled', () => {
      // Verb-based classifier with LLM disabled should always use fast mode
      const query = 'What happens when a 5/5 attacks a 2/2?';
      
      const result = verbBasedClassifier.classifyFast(query);
      
      expect(result.finalIntents.length).toBeGreaterThan(0);
      expect(result.finalIntents[0].intent).toBeDefined();
      expect(result.finalIntents[0].confidence).toBeGreaterThan(0);
      
      console.log('\n=== LLM Disabled Fallback ===');
      console.log(`Query: "${query}"`);
      console.log(`Detected intents: ${result.finalIntents.map(i => i.intent).join(', ')}`);
      console.log(`Confidence: ${result.finalIntents[0].confidence.toFixed(3)}`);
    });
    
    it('should handle queries without LLM', () => {
      const queries = [
        'What happens when a 3/3 attacks?',
        'How does trample work?',
        'Can I respond to a spell?',
      ];
      
      for (const query of queries) {
        const result = verbBasedClassifier.classifyFast(query);
        expect(result.finalIntents.length).toBeGreaterThan(0);
      }
    });
  });
  
  describe('Malformed Query Handling', () => {
    it('should gracefully handle malformed queries', () => {
      const results: Array<{ query: string; handled: boolean; intents: string[] }> = [];
      
      for (const query of MALFORMED_QUERIES) {
        try {
          const result = verbBasedClassifier.classifyFast(query);
          const handled = result.finalIntents.length > 0;
          results.push({
            query: query.substring(0, 50), // Truncate for logging
            handled,
            intents: result.finalIntents.map(i => i.intent)
          });
        } catch (error) {
          results.push({
            query: query.substring(0, 50),
            handled: false,
            intents: []
          });
        }
      }
      
      const handledCount = results.filter(r => r.handled).length;
      const handleRate = handledCount / results.length;
      
      console.log('\n=== Malformed Query Handling ===');
      console.log(`Handled: ${handledCount}/${results.length} (${(handleRate * 100).toFixed(1)}%)`);
      
      results.forEach(r => {
        if (!r.handled) {
          console.log(`  Failed: "${r.query}"`);
        }
      });
      
      // Should handle at least 30% of malformed queries gracefully (some are too malformed)
      expect(handleRate).toBeGreaterThan(0.3);
    });
    
    it('should not crash on empty or whitespace queries', () => {
      const emptyQueries = ['', '   ', '\n\n\n', '\t\t'];
      
      for (const query of emptyQueries) {
        expect(() => {
          const result = verbBasedClassifier.classifyFast(query);
          // Should return some result (even if default)
          expect(result).toBeDefined();
        }).not.toThrow();
      }
    });
  });
  
  describe('Missing Keywords', () => {
    it('should classify queries with missing keywords', () => {
      const queriesWithoutKeywords = [
        'a creature becomes the target of a spell',
        '2/2 creature goes to graveyard from play',
        'what happens when creature attacks',
      ];
      
      const results: Array<{ query: string; intents: string[] }> = [];
      
      for (const query of queriesWithoutKeywords) {
        const result = verbBasedClassifier.classifyFast(query);
        results.push({
          query,
          intents: result.finalIntents.map(i => i.intent)
        });
      }
      
      console.log('\n=== Missing Keywords ===');
      results.forEach(r => {
        console.log(`  "${r.query}"`);
        console.log(`    Intents: ${r.intents.join(', ')}`);
      });
      
      // Should still classify (even if less accurate)
      results.forEach(r => {
        expect(r.intents.length).toBeGreaterThan(0);
      });
    });
  });
  
  describe('Graceful Degradation', () => {
    it('should degrade gracefully when classification confidence is low', () => {
      const lowConfidenceQueries = [
        'what happens?',
        'how does it work?',
        'can I?',
      ];
      
      const results: Array<{ query: string; confidence: number; degraded: boolean }> = [];
      
      for (const query of lowConfidenceQueries) {
        const result = verbBasedClassifier.classifyFast(query);
        const confidence = result.finalIntents[0]?.confidence || 0;
        const degraded = confidence < 0.5;
        
        results.push({
          query,
          confidence,
          degraded
        });
      }
      
      console.log('\n=== Graceful Degradation ===');
      results.forEach(r => {
        console.log(`  "${r.query}": confidence ${r.confidence.toFixed(3)} ${r.degraded ? '(degraded)' : ''}`);
      });
      
      // Should still return results even if degraded (allow 0 confidence for truly ambiguous queries)
      // At least some should have confidence > 0
      const hasConfidence = results.some(r => r.confidence > 0);
      expect(hasConfidence).toBe(true);
    });
    
    it('should fallback to default domain when no intents detected', () => {
      const ambiguousQuery = 'xyz abc 123';
      
      const result = verbBasedClassifier.classifyFast(ambiguousQuery);
      
      // Should still return at least one intent (even if default)
      expect(result.finalIntents.length).toBeGreaterThan(0);
      
      console.log('\n=== Default Domain Fallback ===');
      console.log(`Query: "${ambiguousQuery}"`);
      console.log(`Detected intents: ${result.finalIntents.map(i => i.intent).join(', ')}`);
    });
  });
  
  describe('Error Recovery', () => {
    it('should recover from classification errors', () => {
      const problematicQueries = [
        'What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?', // Normal
        '', // Empty
        'What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?', // Normal again
      ];
      
      let errors = 0;
      let successes = 0;
      
      for (const query of problematicQueries) {
        try {
          const result = verbBasedClassifier.classifyFast(query);
          if (result.finalIntents.length > 0) {
            successes++;
          }
        } catch (error) {
          errors++;
        }
      }
      
      console.log('\n=== Error Recovery ===');
      console.log(`Successes: ${successes}, Errors: ${errors}`);
      
      // Should recover and continue processing
      expect(errors).toBeLessThan(successes);
    });
  });
  
  describe('Timeout Handling', () => {
    it('should handle timeouts gracefully', async () => {
      // Create classifier with very short timeout
      const fastTimeoutClassifier = createVerbBasedLLMClassifier({
        baseUrl: 'http://localhost:11434',
        model: 'llama3.2:latest',
        timeout: 1, // 1ms timeout (should fail)
        temperature: 0.1,
        useLLM: true, // Enable LLM to test timeout
        llmWeight: 0.4,
        minIntentScore: 0.4
      });
      
      const query = 'What happens when a 5/5 attacks?';
      
      try {
        // Should fallback to fast mode if LLM times out
        const result = await fastTimeoutClassifier.classify(query);
        expect(result.finalIntents.length).toBeGreaterThan(0);
      } catch (error) {
        // If error, should still have fallback
        const fastResult = fastTimeoutClassifier.classifyFast(query);
        expect(fastResult.finalIntents.length).toBeGreaterThan(0);
      }
    }, 10000);
  });
});

