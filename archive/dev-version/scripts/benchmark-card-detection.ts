/**
 * CD21: Card Name Detection Performance Benchmark
 * 
 * Measures performance of the enhanced extractCardNames() function
 * with KNOWN_CARD_NAMES, COMMON_ALIASES, and EXPANDED_CARD_DICTIONARY.
 */

import { performance } from 'perf_hooks';
import { QuestionAnalyzer } from '../src/adaptive/core/question-analyzer.js';

// Test queries covering different detection paths
const TEST_QUERIES = {
  // Fast path (KNOWN_CARD_NAMES)
  knownCards: [
    'humility is on the board',
    'dress down removes abilities',
    'blood moon changes lands',
    'lightning bolt deals damage',
  ],
  
  // Common aliases
  aliases: [
    'rip is on the board',
    'pod triggers',
    'bolt the creature',
    'finks persists',
    'vial triggers',
  ],
  
  // Dictionary lookup (slower)
  dictionary: [
    'flickerwisp exiles and returns',
    'restoration angel blinks',
    'ephemerate flickers',
  ],
  
  // Complex queries (multiple cards)
  complex: [
    'Does pod trigger if rip is on the field?',
    'humility and dress down are both on the board',
    'rip with vial triggers',
  ],
  
  // No cards (negative cases)
  noCards: [
    'What is combat damage?',
    'How does the stack work?',
    'Explain deathtouch',
  ],
};

interface BenchmarkResult {
  category: string;
  queryCount: number;
  totalTimeMs: number;
  avgTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  cardsDetected: number;
}

function benchmarkCategory(
  category: string,
  queries: string[],
  analyzer: QuestionAnalyzer
): BenchmarkResult {
  const times: number[] = [];
  let totalCards = 0;
  
  // Warmup run (not counted)
  queries.forEach(q => analyzer.analyze(q));
  
  // Actual benchmark
  for (const query of queries) {
    const start = performance.now();
    const analyzed = analyzer.analyze(query);
    const duration = performance.now() - start;
    
    times.push(duration);
    totalCards += analyzed.cardNames.length;
  }
  
  const totalTime = times.reduce((a, b) => a + b, 0);
  const avgTime = totalTime / times.length;
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  
  return {
    category,
    queryCount: queries.length,
    totalTimeMs: Math.round(totalTime * 100) / 100,
    avgTimeMs: Math.round(avgTime * 100) / 100,
    minTimeMs: Math.round(minTime * 100) / 100,
    maxTimeMs: Math.round(maxTime * 100) / 100,
    cardsDetected: totalCards,
  };
}

function printResults(results: BenchmarkResult[]): void {
  console.log('\n' + '='.repeat(80));
  console.log('CD21: Card Name Detection Performance Benchmark');
  console.log('='.repeat(80) + '\n');
  
  console.log('Category'.padEnd(20) + 
              'Queries'.padStart(10) + 
              'Total (ms)'.padStart(15) + 
              'Avg (ms)'.padStart(15) + 
              'Min (ms)'.padStart(15) + 
              'Max (ms)'.padStart(15) + 
              'Cards'.padStart(10));
  console.log('-'.repeat(100));
  
  for (const result of results) {
    console.log(
      result.category.padEnd(20) +
      result.queryCount.toString().padStart(10) +
      result.totalTimeMs.toFixed(2).padStart(15) +
      result.avgTimeMs.toFixed(2).padStart(15) +
      result.minTimeMs.toFixed(2).padStart(15) +
      result.maxTimeMs.toFixed(2).padStart(15) +
      result.cardsDetected.toString().padStart(10)
    );
  }
  
  console.log('\n' + '='.repeat(80));
  
  // Summary statistics
  const totalQueries = results.reduce((sum, r) => sum + r.queryCount, 0);
  const totalTime = results.reduce((sum, r) => sum + r.totalTimeMs, 0);
  const overallAvg = totalTime / totalQueries;
  
  console.log(`\nTotal Queries: ${totalQueries}`);
  console.log(`Total Time: ${totalTime.toFixed(2)}ms`);
  console.log(`Overall Average: ${overallAvg.toFixed(2)}ms per query`);
  console.log(`Throughput: ${(1000 / overallAvg).toFixed(2)} queries/second\n`);
  
  // Performance targets
  console.log('Performance Targets:');
  console.log('  ✅ Fast path (KNOWN_CARD_NAMES): < 10ms average');
  console.log('  ✅ Common aliases: < 15ms average');
  console.log('  ✅ Dictionary lookup: < 50ms average');
  console.log('  ✅ Overall: < 25ms average\n');
  
  // Check if targets are met
  const knownCardsResult = results.find(r => r.category === 'Known Cards');
  const aliasesResult = results.find(r => r.category === 'Aliases');
  const dictionaryResult = results.find(r => r.category === 'Dictionary');
  
  if (knownCardsResult && knownCardsResult.avgTimeMs < 10) {
    console.log('✅ Fast path target met');
  } else {
    console.log('⚠️  Fast path target not met');
  }
  
  if (aliasesResult && aliasesResult.avgTimeMs < 15) {
    console.log('✅ Aliases target met');
  } else {
    console.log('⚠️  Aliases target not met');
  }
  
  if (dictionaryResult && dictionaryResult.avgTimeMs < 50) {
    console.log('✅ Dictionary lookup target met');
  } else {
    console.log('⚠️  Dictionary lookup target not met');
  }
  
  if (overallAvg < 25) {
    console.log('✅ Overall target met\n');
  } else {
    console.log('⚠️  Overall target not met\n');
  }
}

function main(): void {
  console.log('Starting CD21 Card Detection Benchmark...\n');
  
  const analyzer = new QuestionAnalyzer();
  const results: BenchmarkResult[] = [];
  
  // Benchmark each category
  for (const [category, queries] of Object.entries(TEST_QUERIES)) {
    const categoryName = category
      .split(/(?=[A-Z])/)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    
    const result = benchmarkCategory(categoryName, queries, analyzer);
    results.push(result);
  }
  
  // Print results
  printResults(results);
  
  // Stress test: 1000 queries
  console.log('\n' + '='.repeat(80));
  console.log('Stress Test: 1000 Queries');
  console.log('='.repeat(80) + '\n');
  
  const stressQueries = Array.from({ length: 1000 }, (_, i) => {
    const templates = [
      `Can ${i % 2 ? 'pod' : 'humility'} trigger?`,
      `${i % 3 === 0 ? 'rip' : 'dress down'} is on the board`,
      'A creature with flying attacks',
    ];
    return templates[i % templates.length];
  });
  
  const stressStart = performance.now();
  stressQueries.forEach(q => analyzer.analyze(q));
  const stressDuration = performance.now() - stressStart;
  
  console.log(`1000 queries completed in ${stressDuration.toFixed(2)}ms`);
  console.log(`Average: ${(stressDuration / 1000).toFixed(2)}ms per query`);
  console.log(`Throughput: ${(1000 / (stressDuration / 1000)).toFixed(2)} queries/second\n`);
  
  if (stressDuration < 5000) {
    console.log('✅ Stress test passed (< 5 seconds for 1000 queries)\n');
  } else {
    console.log('⚠️  Stress test failed (> 5 seconds for 1000 queries)\n');
  }
}

// Run benchmark
main();

