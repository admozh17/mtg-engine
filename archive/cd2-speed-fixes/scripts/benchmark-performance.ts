/**
 * Performance Benchmark Script
 * 
 * CD22: Comprehensive benchmarking for all system components.
 * 
 * Run with: npx ts-node scripts/benchmark-performance.ts
 */

import {
  initializePerformanceOptimizations,
  getPerformanceReport,
  getProfiler,
  getLLMCache,
  getCardLookup,
  getParallelExecutor
} from '../src/performance';
import { QuestionAnalyzer } from '../src/core/question-analyzer';
import { MultiIntentRouter, createMultiIntentRouter } from '../src/modular/multi-intent-router';
import {
  IntentCompositionOrchestrator,
  createIntentCompositionOrchestrator
} from '../src/modular/intent-composition-orchestrator';
import { createDefaultModules } from '../src/modular/reasoning-modules';
import { createSmartCardDetector } from '../src/semantic/smart-card-detector';

// ============================================================================
// TEST QUESTIONS
// ============================================================================

const TEST_QUESTIONS = {
  simple: [
    'What does flying do?',
    'Can a 2/2 block a 3/3?',
    'What is first strike?',
    'How does trample work?',
    'What is deathtouch?'
  ],
  
  combat: [
    'What happens if a 5/5 with trample is blocked by a 2/2?',
    'Can a creature with first strike kill a deathtouch creature before it deals damage?',
    'If I attack with a 3/3 double strike and they block with a 2/2, what happens?',
    'What is lethal damage when deathtouch is involved?',
    'How does first strike and double strike interact?'
  ],
  
  layer: [
    'What happens when Humility and Opalescence are both on the battlefield?',
    'If Blood Moon is in play, what mana can my Steam Vents produce?',
    'Dress Down and a creature with flying are on the battlefield. Can the creature be blocked?',
    'How do Urborg and Blood Moon interact?',
    'What is the P/T of Tarmogoyf with Humility in play?'
  ],
  
  complex: [
    'I control Blood Moon, Urborg, and Dryad of the Ilysian Grove. What mana can my Hallowed Fountain produce?',
    'If Humility enters after Opalescence, what are the P/T values of all enchantments?',
    'My opponent casts Lightning Bolt targeting my creature. In response I cast Veil of Summer. What happens?',
    'A 5/5 with trample and deathtouch attacks. It is blocked by three 2/2 creatures. How is damage assigned?',
    'What happens if Rest in Peace and Blood Artist are both in play when a creature dies?'
  ]
};

// ============================================================================
// BENCHMARK FUNCTIONS
// ============================================================================

async function benchmarkCardDetection() {
  console.log('\n=== CARD DETECTION BENCHMARK ===\n');
  
  const detector = createSmartCardDetector({ enableFuzzyMatching: false });
  const profiler = getProfiler();
  
  const allQuestions = [
    ...TEST_QUESTIONS.simple,
    ...TEST_QUESTIONS.combat,
    ...TEST_QUESTIONS.layer,
    ...TEST_QUESTIONS.complex
  ];
  
  // Warm up
  for (const q of allQuestions.slice(0, 5)) {
    detector.detect(q);
  }
  
  // Benchmark
  const iterations = 100;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    for (const q of allQuestions) {
      profiler.time('CardDetection', () => detector.detect(q));
    }
  }
  
  const elapsed = performance.now() - start;
  const totalOps = iterations * allQuestions.length;
  
  console.log(`Total operations: ${totalOps}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per detection: ${(elapsed / totalOps).toFixed(4)}ms`);
  console.log(`Ops/sec: ${(totalOps / (elapsed / 1000)).toFixed(0)}`);
  
  // Show stats
  const stats = profiler.getStats('CardDetection');
  if (stats) {
    console.log(`\nProfiling stats:`);
    console.log(`  Count: ${stats.count}`);
    console.log(`  Avg: ${stats.avgMs.toFixed(4)}ms`);
    console.log(`  P95: ${stats.p95Ms.toFixed(4)}ms`);
    console.log(`  Max: ${stats.maxMs.toFixed(4)}ms`);
  }
}

async function benchmarkCardLookup() {
  console.log('\n=== OPTIMIZED CARD LOOKUP BENCHMARK ===\n');
  
  const lookup = getCardLookup();
  const profiler = getProfiler();
  
  const cardNames = [
    'humility', 'opalescence', 'blood moon', 'urborg',
    'dress down', 'bolt', 'rip', 'fow', 'goyf',
    'tarmogoyf', 'force of will', 'lightning bolt'
  ];
  
  // Warm up
  for (const name of cardNames) {
    lookup.lookup(name);
  }
  
  // Benchmark
  const iterations = 10000;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    for (const name of cardNames) {
      profiler.time('CardLookup', () => lookup.lookup(name));
    }
  }
  
  const elapsed = performance.now() - start;
  const totalOps = iterations * cardNames.length;
  
  console.log(`Total lookups: ${totalOps}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per lookup: ${(elapsed / totalOps).toFixed(6)}ms`);
  console.log(`Ops/sec: ${(totalOps / (elapsed / 1000)).toFixed(0)}`);
  
  // Show lookup stats
  const lookupStats = lookup.getStats();
  console.log(`\nLookup stats:`);
  console.log(`  Hit rate: ${(lookupStats.hitRate * 100).toFixed(1)}%`);
  console.log(`  By name hits: ${lookupStats.byNameHits}`);
  console.log(`  By alias hits: ${lookupStats.byAliasHits}`);
}

async function benchmarkQuestionAnalysis() {
  console.log('\n=== QUESTION ANALYSIS BENCHMARK ===\n');
  
  const analyzer = new QuestionAnalyzer();
  const profiler = getProfiler();
  
  const allQuestions = [
    ...TEST_QUESTIONS.simple,
    ...TEST_QUESTIONS.combat,
    ...TEST_QUESTIONS.layer,
    ...TEST_QUESTIONS.complex
  ];
  
  // Warm up
  for (const q of allQuestions.slice(0, 5)) {
    analyzer.analyze(q);
  }
  
  // Benchmark
  const iterations = 100;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    for (const q of allQuestions) {
      profiler.time('QuestionAnalysis', () => analyzer.analyze(q));
    }
  }
  
  const elapsed = performance.now() - start;
  const totalOps = iterations * allQuestions.length;
  
  console.log(`Total analyses: ${totalOps}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per analysis: ${(elapsed / totalOps).toFixed(4)}ms`);
  console.log(`Ops/sec: ${(totalOps / (elapsed / 1000)).toFixed(0)}`);
}

async function benchmarkRouting() {
  console.log('\n=== INTENT ROUTING BENCHMARK ===\n');
  
  const router = createMultiIntentRouter();
  const profiler = getProfiler();
  
  const allQuestions = [
    ...TEST_QUESTIONS.simple,
    ...TEST_QUESTIONS.combat,
    ...TEST_QUESTIONS.layer,
    ...TEST_QUESTIONS.complex
  ];
  
  // Warm up
  for (const q of allQuestions.slice(0, 5)) {
    router.route(q);
  }
  
  // Benchmark
  const iterations = 50;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    for (const q of allQuestions) {
      profiler.time('IntentRouting', () => router.route(q));
    }
  }
  
  const elapsed = performance.now() - start;
  const totalOps = iterations * allQuestions.length;
  
  console.log(`Total routes: ${totalOps}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per route: ${(elapsed / totalOps).toFixed(4)}ms`);
  console.log(`Ops/sec: ${(totalOps / (elapsed / 1000)).toFixed(0)}`);
}

async function benchmarkModuleExecution() {
  console.log('\n=== MODULE EXECUTION BENCHMARK ===\n');
  
  const orchestrator = createIntentCompositionOrchestrator();
  const modules = createDefaultModules();
  orchestrator.registerModules(modules);
  
  const router = createMultiIntentRouter();
  const profiler = getProfiler();
  
  const testQuestions = [
    'What does flying do?',
    'What happens when Humility and Opalescence are in play?',
    'A 5/5 with deathtouch and trample attacks. It is blocked by a 2/2.'
  ];
  
  // Warm up
  for (const q of testQuestions) {
    const routing = router.route(q);
    await orchestrator.compose(q, routing.analysis, routing);
  }
  
  // Benchmark
  const iterations = 20;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    for (const q of testQuestions) {
      const routing = router.route(q);
      await profiler.timeAsync('ModuleExecution', () =>
        orchestrator.compose(q, routing.analysis, routing)
      );
    }
  }
  
  const elapsed = performance.now() - start;
  const totalOps = iterations * testQuestions.length;
  
  console.log(`Total compositions: ${totalOps}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per composition: ${(elapsed / totalOps).toFixed(2)}ms`);
}

async function benchmarkParallelExecution() {
  console.log('\n=== PARALLEL EXECUTION BENCHMARK ===\n');
  
  const executor = getParallelExecutor();
  const modules = createDefaultModules();
  executor.registerModules(modules);
  
  const analyzer = new QuestionAnalyzer();
  const profiler = getProfiler();
  
  // Test with a question that requires multiple modules
  const question = 'A 5/5 with Humility on the battlefield attacks. What is its P/T?';
  const analysis = analyzer.analyze(question);
  
  const input = {
    question,
    analysis,
    gameState: {
      powerToughness: {},
      abilities: {},
      flags: new Set<string>(),
      continuousEffects: [],
      pendingTriggers: [],
      pendingSBAs: [],
      stack: [],
      metadata: {}
    },
    cards: analysis.cardNames,
    keywords: analysis.keywords,
    context: {}
  };
  
  const moduleIds = ['ContinuousEffects', 'CombatResolution', 'StateBasedActions'] as const;
  
  // Check parallelization benefit
  const wouldBenefit = executor.wouldBenefitFromParallelization([...moduleIds]);
  console.log(`Would benefit from parallelization: ${wouldBenefit}`);
  
  // Create execution plan
  const plan = executor.createExecutionPlan([...moduleIds]);
  console.log(`Execution plan stages: ${plan.stages.length}`);
  console.log(`Independent modules: ${plan.independentModules.join(', ')}`);
  console.log(`Parallelism factor: ${plan.parallelismFactor.toFixed(2)}`);
  
  // Benchmark
  const iterations = 20;
  const start = performance.now();
  
  for (let i = 0; i < iterations; i++) {
    await profiler.timeAsync('ParallelExecution', () =>
      executor.execute([...moduleIds], input)
    );
  }
  
  const elapsed = performance.now() - start;
  
  console.log(`\nTotal executions: ${iterations}`);
  console.log(`Total time: ${elapsed.toFixed(2)}ms`);
  console.log(`Avg per execution: ${(elapsed / iterations).toFixed(2)}ms`);
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  console.log('╔════════════════════════════════════════════════════════════════╗');
  console.log('║         MTG ADAPTIVE ROUTER - PERFORMANCE BENCHMARK            ║');
  console.log('╚════════════════════════════════════════════════════════════════╝');
  
  // Initialize performance optimizations
  console.log('\nInitializing performance optimizations...');
  initializePerformanceOptimizations({
    enableLLMCache: true,
    enableProfiling: true,
    enableCardLookup: true,
    enableParallelExecution: true,
    debug: false
  });
  
  // Run benchmarks
  await benchmarkCardLookup();
  await benchmarkCardDetection();
  await benchmarkQuestionAnalysis();
  await benchmarkRouting();
  await benchmarkModuleExecution();
  await benchmarkParallelExecution();
  
  // Final report
  console.log('\n' + getPerformanceReport());
}

main().catch(console.error);
