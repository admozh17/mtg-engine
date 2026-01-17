/**
 * CD20 Performance Benchmark Suite
 * 
 * Benchmarks fast mode (detector-only) vs full mode (detector + LLM)
 * for verb-based classifier and multi-intent classifier.
 */

import { createVerbBasedLLMClassifier } from '../src/adaptive/semantic/verb-based-llm-classifier.js';
import { createMultiIntentClassifier } from '../src/adaptive/semantic/multi-intent-classifier.js';
import { createQuestionAnalyzer } from '../src/adaptive/core/question-analyzer.js';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';

// ============================================================================
// TEST CORPUS
// ============================================================================

const TEST_QUERIES = [
  // Combat queries
  { question: "What happens when a 3/3 attacks a 1/1?", type: 'Combat', expected: ['CombatResolution'] },
  { question: "A 5/5 with trample is blocked by a 2/2 with deathtouch. How is damage assigned?", type: 'Combat', expected: ['CombatResolution', 'KeywordRules'] },
  
  // Stack/Timing queries
  { question: "Can I respond to a spell with Aether Vial?", type: 'Stack', expected: ['StackTiming'] },
  { question: "What resolves first: my trigger or my spell?", type: 'Stack', expected: ['StackTiming'] },
  
  // Replacement queries
  { question: "Does Blood Artist trigger if Rest in Peace is on the field?", type: 'Replacement', expected: ['ZoneReplacement', 'CardInteraction'] },
  { question: "Can I dredge if Leyline of the Void is in play?", type: 'Replacement', expected: ['ZoneReplacement'] },
  
  // Layer queries
  { question: "What happens when Blood Moon and Urborg are both in play?", type: 'Layer', expected: ['CardInteraction'] },
  { question: "Does Dryad of the Ilysian Grove override Blood Moon?", type: 'Layer', expected: ['CardInteraction'] },
  
  // Keyword queries
  { question: "How does deathtouch interact with trample?", type: 'Keyword', expected: ['KeywordRules', 'CombatResolution'] },
  { question: "How does flying work?", type: 'Keyword', expected: ['KeywordRules'] },
  
  // Compound queries
  { question: "A 5/5 with trample is blocked by a 2/2 while Humility is on the field. What happens?", type: 'Compound', expected: ['CombatResolution', 'CardInteraction'] },
  { question: "If I blink a creature with an enters-the-battlefield effect, does it trigger?", type: 'Compound', expected: ['ZoneReplacement', 'KeywordRules'] },
];

// ============================================================================
// BENCHMARK SUITE
// ============================================================================

interface BenchmarkResult {
  query: string;
  type: string;
  expected: string[];
  mode: 'fast' | 'full';
  classifier: 'verb-based' | 'multi-intent';
  latency: number;
  intents: Array<{ intent: string; confidence: number }>;
  accuracy: number;
  correct: boolean;
}

class BenchmarkSuite {
  private verbBasedClassifier = createVerbBasedLLMClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 15000,
    temperature: 0.1,
    useLLM: false, // Will toggle
    llmWeight: 0.4,
    minIntentScore: 0.4
  });
  
  private multiIntentClassifier = createMultiIntentClassifier({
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
  
  private questionAnalyzer = createQuestionAnalyzer();
  
  /**
   * Run benchmark for a single query
   */
  async benchmarkQuery(
    query: typeof TEST_QUERIES[0],
    mode: 'fast' | 'full',
    classifier: 'verb-based' | 'multi-intent'
  ): Promise<BenchmarkResult> {
    const startTime = Date.now();
    let intents: Array<{ intent: string; confidence: number }> = [];
    
    try {
      if (classifier === 'verb-based') {
        // Update config for mode
        this.verbBasedClassifier.updateConfig({ useLLM: mode === 'full' });
        
        const result = mode === 'fast'
          ? this.verbBasedClassifier.classifyFast(query.question)
          : await this.verbBasedClassifier.classify(query.question);
        
        intents = result.finalIntents.map(i => ({
          intent: i.intent,
          confidence: i.confidence
        }));
      } else {
        // Multi-intent classifier
        const analysis = this.questionAnalyzer.analyze(query.question);
        const result = await this.multiIntentClassifier.classify(query.question, analysis);
        
        intents = result.intents.map(i => ({
          intent: i.intent,
          confidence: i.confidence
        }));
      }
    } catch (error) {
      console.error(`Error benchmarking ${classifier} ${mode} mode:`, error);
    }
    
    const latency = Date.now() - startTime;
    
    // Calculate accuracy
    const detectedIntents = intents.map(i => i.intent);
    const correctIntents = query.expected.filter(e => detectedIntents.includes(e));
    const accuracy = query.expected.length > 0 
      ? correctIntents.length / query.expected.length 
      : 0;
    const correct = accuracy >= 0.5; // At least 50% of expected intents detected
    
    return {
      query: query.question,
      type: query.type,
      expected: query.expected,
      mode,
      classifier,
      latency,
      intents,
      accuracy,
      correct
    };
  }
  
  /**
   * Run full benchmark suite
   */
  async runBenchmark(): Promise<{
    verbBased: { fast: BenchmarkResult[]; full: BenchmarkResult[] };
    multiIntent: { fast: BenchmarkResult[]; full: BenchmarkResult[] };
    summary: {
      verbBased: { fast: any; full: any };
      multiIntent: { fast: any; full: any };
    };
  }> {
    console.log('Starting benchmark suite...\n');
    
    const results = {
      verbBased: { fast: [] as BenchmarkResult[], full: [] as BenchmarkResult[] },
      multiIntent: { fast: [] as BenchmarkResult[], full: [] as BenchmarkResult[] }
    };
    
    // Benchmark verb-based classifier
    console.log('Benchmarking verb-based classifier (fast mode)...');
    for (const query of TEST_QUERIES) {
      const result = await this.benchmarkQuery(query, 'fast', 'verb-based');
      results.verbBased.fast.push(result);
      console.log(`  ${query.type}: ${result.latency}ms, accuracy: ${(result.accuracy * 100).toFixed(1)}%`);
    }
    
    console.log('\nBenchmarking verb-based classifier (full mode)...');
    for (const query of TEST_QUERIES) {
      const result = await this.benchmarkQuery(query, 'full', 'verb-based');
      results.verbBased.full.push(result);
      console.log(`  ${query.type}: ${result.latency}ms, accuracy: ${(result.accuracy * 100).toFixed(1)}%`);
    }
    
    // Benchmark multi-intent classifier (always uses LLM, so only "full" mode)
    console.log('\nBenchmarking multi-intent classifier...');
    for (const query of TEST_QUERIES) {
      const result = await this.benchmarkQuery(query, 'full', 'multi-intent');
      results.multiIntent.full.push(result);
      console.log(`  ${query.type}: ${result.latency}ms, accuracy: ${(result.accuracy * 100).toFixed(1)}%`);
    }
    
    // Calculate summary statistics
    const summary = {
      verbBased: {
        fast: this.calculateSummary(results.verbBased.fast),
        full: this.calculateSummary(results.verbBased.full)
      },
      multiIntent: {
        full: this.calculateSummary(results.multiIntent.full)
      }
    };
    
    return { ...results, summary };
  }
  
  /**
   * Calculate summary statistics
   */
  private calculateSummary(results: BenchmarkResult[]): any {
    const latencies = results.map(r => r.latency);
    const accuracies = results.map(r => r.accuracy);
    const correct = results.filter(r => r.correct).length;
    
    return {
      totalQueries: results.length,
      correct: correct,
      accuracy: (correct / results.length) * 100,
      avgLatency: latencies.reduce((a, b) => a + b, 0) / latencies.length,
      minLatency: Math.min(...latencies),
      maxLatency: Math.max(...latencies),
      avgAccuracy: accuracies.reduce((a, b) => a + b, 0) / accuracies.length
    };
  }
  
  /**
   * Generate benchmark report
   */
  generateReport(benchmarkResults: Awaited<ReturnType<typeof this.runBenchmark>>): string {
    const { summary } = benchmarkResults;
    
    let report = '# CD20 Classifier Performance Benchmark\n\n';
    report += `Generated: ${new Date().toISOString()}\n\n`;
    
    report += '## Summary\n\n';
    report += '| Classifier | Mode | Avg Latency | Min Latency | Max Latency | Accuracy | Avg Intent Accuracy |\n';
    report += '|------------|------|-------------|-------------|-------------|----------|---------------------|\n';
    
    report += `| Verb-Based | Fast | ${summary.verbBased.fast.avgLatency.toFixed(1)}ms | ${summary.verbBased.fast.minLatency}ms | ${summary.verbBased.fast.maxLatency}ms | ${summary.verbBased.fast.accuracy.toFixed(1)}% | ${(summary.verbBased.fast.avgAccuracy * 100).toFixed(1)}% |\n`;
    report += `| Verb-Based | Full | ${summary.verbBased.full.avgLatency.toFixed(1)}ms | ${summary.verbBased.full.minLatency}ms | ${summary.verbBased.full.maxLatency}ms | ${summary.verbBased.full.accuracy.toFixed(1)}% | ${(summary.verbBased.full.avgAccuracy * 100).toFixed(1)}% |\n`;
    report += `| Multi-Intent | Full | ${summary.multiIntent.full.avgLatency.toFixed(1)}ms | ${summary.multiIntent.full.minLatency}ms | ${summary.multiIntent.full.maxLatency}ms | ${summary.multiIntent.full.accuracy.toFixed(1)}% | ${(summary.multiIntent.full.avgAccuracy * 100).toFixed(1)}% |\n`;
    
    report += '\n## Detailed Results\n\n';
    
    report += '### Verb-Based Classifier (Fast Mode)\n\n';
    report += '| Query Type | Latency | Accuracy | Detected Intents |\n';
    report += '|------------|---------|----------|------------------|\n';
    for (const result of benchmarkResults.verbBased.fast) {
      const detected = result.intents.map(i => i.intent).join(', ') || 'none';
      report += `| ${result.type} | ${result.latency}ms | ${(result.accuracy * 100).toFixed(1)}% | ${detected} |\n`;
    }
    
    report += '\n### Verb-Based Classifier (Full Mode)\n\n';
    report += '| Query Type | Latency | Accuracy | Detected Intents |\n';
    report += '|------------|---------|----------|------------------|\n';
    for (const result of benchmarkResults.verbBased.full) {
      const detected = result.intents.map(i => i.intent).join(', ') || 'none';
      report += `| ${result.type} | ${result.latency}ms | ${(result.accuracy * 100).toFixed(1)}% | ${detected} |\n`;
    }
    
    report += '\n### Multi-Intent Classifier\n\n';
    report += '| Query Type | Latency | Accuracy | Detected Intents |\n';
    report += '|------------|---------|----------|------------------|\n';
    for (const result of benchmarkResults.multiIntent.full) {
      const detected = result.intents.map(i => i.intent).join(', ') || 'none';
      report += `| ${result.type} | ${result.latency}ms | ${(result.accuracy * 100).toFixed(1)}% | ${detected} |\n`;
    }
    
    return report;
  }
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  const suite = new BenchmarkSuite();
  
  console.log('CD20 Performance Benchmark Suite');
  console.log('================================\n');
  
  const results = await suite.runBenchmark();
  const report = suite.generateReport(results);
  
  // Save report
  const reportDir = join(process.cwd(), 'reports');
  if (!existsSync(reportDir)) {
    mkdirSync(reportDir, { recursive: true });
  }
  
  const reportFile = join(reportDir, `benchmark-${Date.now()}.md`);
  writeFileSync(reportFile, report, 'utf-8');
  
  console.log('\n\n' + report);
  console.log(`\nReport saved to: ${reportFile}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { BenchmarkSuite };


