/**
 * CD20: Card Detection Benchmark Script
 * 
 * Measures performance of the smart card detection system.
 * Run with: npm run benchmark:cards
 */

import { performance } from 'perf_hooks';
import {
  createSmartCardDetector,
  detectCards,
  KNOWN_CARD_NAMES,
  COMMON_ALIASES,
  EXPANDED_CARD_DICTIONARY
} from '../src/semantic/smart-card-detector.js';

// ============================================================================
// TEST QUERIES
// ============================================================================

const SIMPLE_QUERIES = [
  'What does Humility do?',
  'Cast Lightning Bolt',
  'Blood Moon in play',
  'I have Rest in Peace',
  'Force of Will counter'
];

const COMPOUND_QUERIES = [
  'What happens when Blood Moon and Urborg are both in play?',
  'Does Rest in Peace stop Blood Artist triggers?',
  'How does Humility interact with Opalescence?',
  'Can I respond to pod activation with removal?',
  'What if dress down and panharmonicon are both out?'
];

const ALIAS_QUERIES = [
  'I bolt your creature',
  'Does RIP stop triggers?',
  'Can I activate Pod at instant speed?',
  'Path your creature',
  'Wrath clears the board'
];

const COMPLEX_QUERIES = [
  'A 5/5 creature with trample and lifelink blocks a 2/2 with deathtouch while Humility is on the battlefield. Does the attacking player gain life?',
  'If I have Panharmonicon and Yarok, the Desecrated in play and cast a creature with an ETB trigger, how many times does it trigger?',
  'Blood Moon is in play. My opponent controls Urborg, Tomb of Yawgmoth and Dryad of the Ilysian Grove. What mana can their nonbasic lands produce?',
  'I control Rest in Peace. My opponent controls Blood Artist. If a creature dies, does Blood Artist trigger?',
  'With Grafdigger\'s Cage in play, can I cast creatures from my graveyard using Yawgmoth\'s Will?'
];

// ============================================================================
// BENCHMARK FUNCTIONS
// ============================================================================

function runBenchmark(
  name: string,
  queries: string[],
  iterations: number = 1000
): void {
  const detector = createSmartCardDetector({ debug: false });
  
  // Warmup
  for (let i = 0; i < 10; i++) {
    queries.forEach(q => detector.detect(q));
  }
  
  // Actual benchmark
  const times: number[] = [];
  
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    queries.forEach(q => detector.detect(q));
    const elapsed = performance.now() - start;
    times.push(elapsed);
  }
  
  // Calculate statistics
  const total = times.reduce((a, b) => a + b, 0);
  const avg = total / iterations;
  const sorted = [...times].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(iterations * 0.5)];
  const p95 = sorted[Math.floor(iterations * 0.95)];
  const p99 = sorted[Math.floor(iterations * 0.99)];
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  
  console.log(`\n📊 ${name}`);
  console.log(`   Queries: ${queries.length} × ${iterations} iterations = ${queries.length * iterations} detections`);
  console.log(`   Total time: ${total.toFixed(2)}ms`);
  console.log(`   Per iteration (${queries.length} queries):`);
  console.log(`     Avg: ${avg.toFixed(3)}ms`);
  console.log(`     P50: ${p50.toFixed(3)}ms`);
  console.log(`     P95: ${p95.toFixed(3)}ms`);
  console.log(`     P99: ${p99.toFixed(3)}ms`);
  console.log(`     Min: ${min.toFixed(3)}ms`);
  console.log(`     Max: ${max.toFixed(3)}ms`);
  console.log(`   Per query: ${(avg / queries.length).toFixed(4)}ms`);
}

function benchmarkDetectorCreation(iterations: number = 1000): void {
  const times: number[] = [];
  
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    createSmartCardDetector();
    const elapsed = performance.now() - start;
    times.push(elapsed);
  }
  
  const avg = times.reduce((a, b) => a + b, 0) / iterations;
  const sorted = [...times].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(iterations * 0.95)];
  
  console.log(`\n🏗️  Detector Creation`);
  console.log(`   Iterations: ${iterations}`);
  console.log(`   Avg: ${avg.toFixed(3)}ms`);
  console.log(`   P95: ${p95.toFixed(3)}ms`);
}

function benchmarkSingletonVsNew(): void {
  const iterations = 1000;
  const query = 'Blood Moon and Humility are in play';
  
  // Using singleton (detectCards)
  const singletonTimes: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    detectCards(query);
    const elapsed = performance.now() - start;
    singletonTimes.push(elapsed);
  }
  
  // Using new detector each time
  const newTimes: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const detector = createSmartCardDetector();
    detector.detect(query);
    const elapsed = performance.now() - start;
    newTimes.push(elapsed);
  }
  
  const singletonAvg = singletonTimes.reduce((a, b) => a + b, 0) / iterations;
  const newAvg = newTimes.reduce((a, b) => a + b, 0) / iterations;
  
  console.log(`\n🔄 Singleton vs New Detector`);
  console.log(`   Singleton (detectCards): ${singletonAvg.toFixed(3)}ms avg`);
  console.log(`   New each time: ${newAvg.toFixed(3)}ms avg`);
  console.log(`   Difference: ${((newAvg - singletonAvg) / singletonAvg * 100).toFixed(1)}% slower`);
}

function showDictionaryStats(): void {
  console.log('\n📚 Dictionary Statistics');
  console.log(`   KNOWN_CARD_NAMES: ${KNOWN_CARD_NAMES.size} cards`);
  console.log(`   COMMON_ALIASES: ${Object.keys(COMMON_ALIASES).length} aliases`);
  console.log(`   EXPANDED_CARD_DICTIONARY: ${Object.keys(EXPANDED_CARD_DICTIONARY).length} cards`);
}

// ============================================================================
// MAIN
// ============================================================================

console.log('═══════════════════════════════════════════════════════════════');
console.log('  CD20: Smart Card Detection - Performance Benchmark');
console.log('═══════════════════════════════════════════════════════════════');

showDictionaryStats();

benchmarkDetectorCreation();

runBenchmark('Simple Queries (known cards)', SIMPLE_QUERIES);
runBenchmark('Compound Queries (2+ cards)', COMPOUND_QUERIES);
runBenchmark('Alias Queries (common aliases)', ALIAS_QUERIES);
runBenchmark('Complex Queries (full sentences)', COMPLEX_QUERIES);

benchmarkSingletonVsNew();

console.log('\n═══════════════════════════════════════════════════════════════');
console.log('  Benchmark Complete');
console.log('═══════════════════════════════════════════════════════════════\n');
