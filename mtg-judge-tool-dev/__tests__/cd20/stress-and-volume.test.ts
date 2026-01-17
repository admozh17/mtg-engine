/**
 * CD20 Stress and Volume Tests
 * 
 * Tests the classifier with high-volume queries (500-1000+) to evaluate:
 * - Average and max latency
 * - Memory usage and garbage collection
 * - Performance degradation under load
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createVerbBasedLLMClassifier } from '../../adaptive/semantic/verb-based-llm-classifier.js';
import { createMultiIntentClassifier } from '../../adaptive/semantic/multi-intent-classifier.js';
import { createQuestionAnalyzer } from '../../adaptive/core/question-analyzer.js';

// ============================================================================
// TEST DATA GENERATION
// ============================================================================

/**
 * Generate synthetic queries for stress testing
 */
function generateSyntheticQueries(count: number): string[] {
  const templates = [
    // Combat queries
    'What happens when a {power}/{toughness} attacks a {power}/{toughness}?',
    'A {power}/{toughness} with {keyword} is blocked by a {power}/{toughness} with {keyword}.',
    'How does {keyword} interact with {keyword} in combat?',
    
    // Stack queries
    'Can I respond to {card} with {card}?',
    'What resolves first: {card} trigger or {card} spell?',
    'If I cast {card} in response to {card}, what happens?',
    
    // Replacement queries
    'Does {card} trigger if {card} is on the field?',
    'Can I {action} if {card} is in play?',
    'What happens when {card} would go to graveyard while {card} is on the battlefield?',
    
    // Layer queries
    'What happens when {card} and {card} are both in play?',
    'Does {card} override {card}?',
    'How do {card} and {card} interact?',
    
    // Keyword queries
    'How does {keyword} work?',
    'What happens if a creature has both {keyword} and {keyword}?',
    'Can {keyword} target {keyword}?',
    
    // Compound queries
    'A {power}/{toughness} with {keyword} is blocked by a {power}/{toughness} while {card} is on the field.',
    'If I {action} when {card} is in play, does {card} trigger?',
  ];
  
  const keywords = ['trample', 'deathtouch', 'first strike', 'flying', 'hexproof', 'protection', 'lifelink', 'vigilance'];
  const cards = ['Humility', 'Rest in Peace', 'Blood Moon', 'Aether Vial', 'Dryad of the Ilysian Grove', 'Urborg', 'Opalescence', 'Leyline of the Void'];
  const actions = ['dredge', 'blink', 'flicker', 'sacrifice', 'exile'];
  const powers = [1, 2, 3, 4, 5, 6];
  const toughnesses = [1, 2, 3, 4, 5, 6];
  
  const queries: string[] = [];
  
  for (let i = 0; i < count; i++) {
    const template = templates[Math.floor(Math.random() * templates.length)];
    let query = template;
    
    // Replace placeholders
    query = query.replace(/{power}/g, () => powers[Math.floor(Math.random() * powers.length)].toString());
    query = query.replace(/{toughness}/g, () => toughnesses[Math.floor(Math.random() * toughnesses.length)].toString());
    query = query.replace(/{keyword}/g, () => keywords[Math.floor(Math.random() * keywords.length)]);
    query = query.replace(/{card}/g, () => cards[Math.floor(Math.random() * cards.length)]);
    query = query.replace(/{action}/g, () => actions[Math.floor(Math.random() * actions.length)]);
    
    queries.push(query);
  }
  
  return queries;
}

/**
 * Generate real-world-like queries from patterns
 */
function generateRealWorldQueries(): string[] {
  return [
    // Combat
    'What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?',
    'A 3/3 with first strike attacks a 1/1. How is damage assigned?',
    'Can a 2/2 with flying block a creature without flying?',
    
    // Stack
    'Can I respond to Aether Vial\'s trigger with Lightning Bolt?',
    'What resolves first: my trigger or my spell?',
    'If I cast Counterspell in response to a spell, what happens?',
    
    // Replacement
    'Does Blood Artist trigger if Rest in Peace is on the field?',
    'Can I dredge if Leyline of the Void is in play?',
    'What happens when a card would go to graveyard while Rest in Peace is on the battlefield?',
    
    // Layers
    'What happens when Blood Moon and Urborg are both in play?',
    'Does Dryad of the Ilysian Grove override Blood Moon?',
    'How do Humility and Opalescence interact?',
    
    // Keywords
    'How does deathtouch interact with trample?',
    'What happens if a creature has both Hexproof and Protection from White?',
    'Can Hexproof target Protection?',
    
    // Compound
    'A 5/5 with trample is blocked by a 2/2 while Humility is on the field. What happens?',
    'If I blink a creature when Rest in Peace is in play, does it trigger?',
  ];
}

// ============================================================================
// STRESS TEST SUITE
// ============================================================================

describe('CD20 Stress and Volume Tests', () => {
  const verbBasedClassifier = createVerbBasedLLMClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 15000,
    temperature: 0.1,
    useLLM: false, // Fast mode for stress tests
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
    enableChainOfThought: false, // Disable CoT for performance
    enableFewShot: true,
    enableContextInjection: true,
    useCondensedContext: true, // Use condensed for performance
    minSignalsForContext: 2,
    cacheMaxSize: 1000 // Larger cache for stress tests
  });
  
  const questionAnalyzer = createQuestionAnalyzer();
  
  // Memory tracking
  let initialMemory: NodeJS.MemoryUsage;
  
  beforeAll(() => {
    initialMemory = process.memoryUsage();
  });
  
  afterAll(() => {
    const finalMemory = process.memoryUsage();
    console.log('\n=== Memory Usage ===');
    console.log(`Initial heap: ${(initialMemory.heapUsed / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Final heap: ${(finalMemory.heapUsed / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Delta: ${((finalMemory.heapUsed - initialMemory.heapUsed) / 1024 / 1024).toFixed(2)} MB`);
  });
  
  describe('Volume Tests - Verb-Based Fast Mode', () => {
    it('should handle 500 queries in fast mode', async () => {
      const queries = generateSyntheticQueries(500);
      const latencies: number[] = [];
      let errors: number = 0;
      
      const startTime = Date.now();
      
      for (const query of queries) {
        try {
          const queryStart = Date.now();
          const result = verbBasedClassifier.classifyFast(query);
          const queryLatency = Date.now() - queryStart;
          latencies.push(queryLatency);
          
          expect(result.finalIntents.length).toBeGreaterThan(0);
        } catch (error) {
          errors++;
        }
      }
      
      const totalTime = Date.now() - startTime;
      const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
      const maxLatency = Math.max(...latencies);
      const minLatency = Math.min(...latencies);
      
      console.log('\n=== Verb-Based Fast Mode (500 queries) ===');
      console.log(`Total time: ${totalTime}ms`);
      console.log(`Average latency: ${avgLatency.toFixed(2)}ms`);
      console.log(`Min latency: ${minLatency}ms`);
      console.log(`Max latency: ${maxLatency}ms`);
      console.log(`Errors: ${errors}`);
      console.log(`Queries/sec: ${(queries.length / (totalTime / 1000)).toFixed(2)}`);
      
      // Allow some errors (e.g., edge cases) but should be minimal
      expect(errors).toBeLessThan(queries.length * 0.05); // Less than 5% errors
      expect(avgLatency).toBeLessThan(50); // Should be very fast
      expect(maxLatency).toBeLessThan(200); // Even max should be fast
    }, 60000);
    
    it('should handle 1000 queries in fast mode', async () => {
      const queries = generateSyntheticQueries(1000);
      const latencies: number[] = [];
      let errors: number = 0;
      
      const startTime = Date.now();
      
      for (const query of queries) {
        try {
          const queryStart = Date.now();
          const result = verbBasedClassifier.classifyFast(query);
          const queryLatency = Date.now() - queryStart;
          latencies.push(queryLatency);
          
          expect(result.finalIntents.length).toBeGreaterThan(0);
        } catch (error) {
          errors++;
        }
      }
      
      const totalTime = Date.now() - startTime;
      const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
      const maxLatency = Math.max(...latencies);
      
      console.log('\n=== Verb-Based Fast Mode (1000 queries) ===');
      console.log(`Total time: ${totalTime}ms`);
      console.log(`Average latency: ${avgLatency.toFixed(2)}ms`);
      console.log(`Max latency: ${maxLatency}ms`);
      console.log(`Errors: ${errors}`);
      console.log(`Queries/sec: ${(queries.length / (totalTime / 1000)).toFixed(2)}`);
      
      // Allow some errors but should be minimal
      expect(errors).toBeLessThan(queries.length * 0.05); // Less than 5% errors
      expect(avgLatency).toBeLessThan(50);
    }, 120000);
  });
  
  describe('Latency Distribution Analysis', () => {
    it('should analyze latency distribution for 200 queries', async () => {
      const queries = generateRealWorldQueries().concat(generateSyntheticQueries(200));
      const latencies: number[] = [];
      
      for (const query of queries) {
        const start = Date.now();
        verbBasedClassifier.classifyFast(query);
        latencies.push(Date.now() - start);
      }
      
      // Calculate percentiles
      const sorted = [...latencies].sort((a, b) => a - b);
      const p50 = sorted[Math.floor(sorted.length * 0.5)];
      const p75 = sorted[Math.floor(sorted.length * 0.75)];
      const p90 = sorted[Math.floor(sorted.length * 0.90)];
      const p95 = sorted[Math.floor(sorted.length * 0.95)];
      const p99 = sorted[Math.floor(sorted.length * 0.99)];
      
      console.log('\n=== Latency Distribution (200 queries) ===');
      console.log(`P50 (median): ${p50}ms`);
      console.log(`P75: ${p75}ms`);
      console.log(`P90: ${p90}ms`);
      console.log(`P95: ${p95}ms`);
      console.log(`P99: ${p99}ms`);
      
      expect(p95).toBeLessThan(100); // 95% should be under 100ms
    }, 60000);
  });
  
  describe('Memory Usage Under Load', () => {
    it('should not leak memory during 500 queries', async () => {
      const queries = generateSyntheticQueries(500);
      const memorySamples: number[] = [];
      
      // Force garbage collection if available
      if (global.gc) {
        global.gc();
      }
      
      const initialMemory = process.memoryUsage().heapUsed;
      
      for (let i = 0; i < queries.length; i++) {
        verbBasedClassifier.classifyFast(queries[i]);
        
        // Sample memory every 100 queries
        if (i % 100 === 0) {
          if (global.gc) {
            global.gc();
          }
          memorySamples.push(process.memoryUsage().heapUsed);
        }
      }
      
      // Force final GC
      if (global.gc) {
        global.gc();
      }
      const finalMemory = process.memoryUsage().heapUsed;
      
      const memoryGrowth = finalMemory - initialMemory;
      const memoryGrowthMB = memoryGrowth / 1024 / 1024;
      
      console.log('\n=== Memory Usage (500 queries) ===');
      console.log(`Initial: ${(initialMemory / 1024 / 1024).toFixed(2)} MB`);
      console.log(`Final: ${(finalMemory / 1024 / 1024).toFixed(2)} MB`);
      console.log(`Growth: ${memoryGrowthMB.toFixed(2)} MB`);
      console.log(`Samples: ${memorySamples.map(m => (m / 1024 / 1024).toFixed(2)).join(', ')} MB`);
      
      // Memory growth should be reasonable (< 150MB for 500 queries - allowing for Node.js overhead)
      expect(memoryGrowthMB).toBeLessThan(150);
    }, 60000);
  });
  
  describe('Performance Degradation Check', () => {
    it('should maintain consistent performance over 1000 queries', async () => {
      const queries = generateSyntheticQueries(1000);
      const batchSize = 100;
      const batchLatencies: number[] = [];
      
      for (let i = 0; i < queries.length; i += batchSize) {
        const batch = queries.slice(i, i + batchSize);
        const batchStart = Date.now();
        
        for (const query of batch) {
          verbBasedClassifier.classifyFast(query);
        }
        
        const batchTime = Date.now() - batchStart;
        const avgBatchLatency = batchTime / batch.length;
        batchLatencies.push(avgBatchLatency);
      }
      
      // Check for performance degradation (later batches shouldn't be significantly slower)
      const firstBatchAvg = batchLatencies[0];
      const lastBatchAvg = batchLatencies[batchLatencies.length - 1];
      const degradation = (lastBatchAvg - firstBatchAvg) / firstBatchAvg;
      
      console.log('\n=== Performance Degradation Check ===');
      console.log(`First batch avg: ${firstBatchAvg.toFixed(2)}ms`);
      console.log(`Last batch avg: ${lastBatchAvg.toFixed(2)}ms`);
      console.log(`Degradation: ${(degradation * 100).toFixed(2)}%`);
      console.log(`Batch latencies: ${batchLatencies.map(l => l.toFixed(2)).join(', ')}ms`);
      
      // Degradation should be less than 50%
      expect(degradation).toBeLessThan(0.5);
    }, 120000);
  });
});

