#!/usr/bin/env npx ts-node
/**
 * Routing Engine Comparison Script
 * 
 * Compares LLM (semantic) vs Symbolic (feature-based) routing on test batches.
 * 
 * Usage:
 *   npx ts-node scripts/compare-routing-engines.ts [options]
 *   npm run compare-engines [-- options]
 * 
 * Options:
 *   --batch <file>     Path to batch file (default: data/test-batch.txt)
 *   --output <file>    Path to output JSONL (default: data/routing-trace-comparison.jsonl)
 *   --labels <file>    Path to golden labels file (optional)
 *   --verbose          Show detailed output for each question
 *   --summary-only     Only show summary, skip individual results
 */

import * as fs from 'fs';
import * as path from 'path';
import { 
  createHybridAdaptiveRouter,
  createQuestionAnalyzer,
  createSemanticClassifier,
  IntentKind
} from '../src';

// ============================================================================
// TYPES
// ============================================================================

interface ComparisonResult {
  question: string;
  timestamp: string;
  
  symbolic: {
    intent: IntentKind;
    confidence: number;
    features: string[];
    timeMs: number;
  };
  
  semantic: {
    intent: IntentKind | null;
    confidence: number | null;
    available: boolean;
    timeMs: number;
  };
  
  hybrid: {
    intent: IntentKind;
    confidence: number;
    source: 'semantic' | 'scored' | 'ensemble' | 'override';
    timeMs: number;
  };
  
  comparison: {
    agreement: boolean;
    symbolicWins: boolean | null;
    semanticWins: boolean | null;
    correctIntent?: IntentKind;
  };
}

interface ComparisonSummary {
  totalQuestions: number;
  semanticAvailable: number;
  
  agreement: {
    count: number;
    rate: number;
  };
  
  disagreement: {
    count: number;
    rate: number;
    symbolicWins: number;
    semanticWins: number;
    unknown: number;
  };
  
  performance: {
    avgSymbolicTimeMs: number;
    avgSemanticTimeMs: number;
    avgHybridTimeMs: number;
  };
  
  byIntent: Record<IntentKind, {
    total: number;
    symbolicCorrect: number;
    semanticCorrect: number;
  }>;
}

interface GoldenLabel {
  question: string;
  correctIntent: IntentKind;
}

// ============================================================================
// HELPERS
// ============================================================================

function parseArgs(): {
  batchFile: string;
  outputFile: string;
  labelsFile?: string;
  verbose: boolean;
  summaryOnly: boolean;
} {
  const args = process.argv.slice(2);
  let batchFile = 'data/test-batch.txt';
  let outputFile = 'data/routing-trace-comparison.jsonl';
  let labelsFile: string | undefined;
  let verbose = false;
  let summaryOnly = false;
  
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--batch' && args[i + 1]) {
      batchFile = args[++i];
    } else if (args[i] === '--output' && args[i + 1]) {
      outputFile = args[++i];
    } else if (args[i] === '--labels' && args[i + 1]) {
      labelsFile = args[++i];
    } else if (args[i] === '--verbose') {
      verbose = true;
    } else if (args[i] === '--summary-only') {
      summaryOnly = true;
    }
  }
  
  return { batchFile, outputFile, labelsFile, verbose, summaryOnly };
}

function loadBatch(filePath: string): string[] {
  if (!fs.existsSync(filePath)) {
    console.log(`Batch file not found: ${filePath}`);
    console.log('Creating sample batch file...');
    
    const sampleQuestions = [
      'What happens when a 5/5 blocks a 2/2 with deathtouch?',
      'How do Blood Moon and Urborg interact?',
      'How does flying work?',
      'Can I respond to a spell before it resolves?',
      'What happens when I flicker a token?',
      'When does the legend rule get checked?',
      'How much is Black Lotus worth?',
      'What happens if a creature with persist dies in combat?',
      'How do layers work with Humility and Opalescence?',
      'Can I hold priority after casting a spell?',
      'What happens when a 3/3 with first strike blocks a 5/5?',
      'How does trample work with deathtouch?',
      'What is the story of Jace?',
      'When can I activate abilities during combat?',
      'How do state-based actions work with 0 toughness?',
      'What happens if I flicker a creature with counters?',
      'How does the stack resolve with multiple triggers?',
      'Can I counter a mana ability?',
      'What are the best cards in Standard?',
      'How does timestamp order work with continuous effects?'
    ];
    
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    
    fs.writeFileSync(filePath, sampleQuestions.join('\n'));
    return sampleQuestions;
  }
  
  const content = fs.readFileSync(filePath, 'utf-8');
  return content.split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'));
}

function loadLabels(filePath?: string): Map<string, IntentKind> {
  const labels = new Map<string, IntentKind>();
  
  if (!filePath || !fs.existsSync(filePath)) {
    return labels;
  }
  
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  
  for (const line of lines) {
    if (line.includes('|')) {
      const [question, intent] = line.split('|').map(s => s.trim());
      labels.set(question.toLowerCase(), intent as IntentKind);
    }
  }
  
  return labels;
}

// ============================================================================
// MAIN COMPARISON LOGIC
// ============================================================================

async function runComparison(
  questions: string[],
  labels: Map<string, IntentKind>,
  verbose: boolean
): Promise<ComparisonResult[]> {
  const results: ComparisonResult[] = [];
  
  // Create routers
  const router = createHybridAdaptiveRouter({
    useSemanticRouter: true,
    blendStrategy: 'semantic-first',
    semanticConfidenceThreshold: 0.7
  });
  
  const analyzer = createQuestionAnalyzer();
  const semanticClassifier = createSemanticClassifier();
  
  // Check if semantic is available
  const semanticAvailable = await semanticClassifier.isAvailable();
  
  if (!semanticAvailable) {
    console.log('⚠️  Semantic (LLM) classifier not available - running symbolic-only comparison');
  }
  
  console.log(`\n📊 Running comparison on ${questions.length} questions...\n`);
  
  for (let i = 0; i < questions.length; i++) {
    const question = questions[i];
    const correctIntent = labels.get(question.toLowerCase());
    
    // Symbolic routing
    const symbolicStart = Date.now();
    const analysis = analyzer.analyze(question);
    const scoringResult = router.getEnhancedScorer().score(analysis);
    const symbolicTimeMs = Date.now() - symbolicStart;
    
    // Semantic routing (if available)
    let semanticIntent: IntentKind | null = null;
    let semanticConfidence: number | null = null;
    let semanticTimeMs = 0;
    
    if (semanticAvailable) {
      const semanticStart = Date.now();
      try {
        const semanticResult = await semanticClassifier.classify(question, analysis);
        semanticIntent = semanticResult.intent;
        semanticConfidence = semanticResult.confidence;
        semanticTimeMs = Date.now() - semanticStart;
      } catch (e) {
        console.log(`  ⚠️  Semantic classification failed for question ${i + 1}`);
      }
    }
    
    // Hybrid routing
    const hybridStart = Date.now();
    const hybridResult = await router.route(question);
    const hybridTimeMs = Date.now() - hybridStart;
    
    // Build comparison
    const agreement = semanticIntent === null || semanticIntent === scoringResult.primary.intent;
    
    let symbolicWins: boolean | null = null;
    let semanticWins: boolean | null = null;
    
    if (correctIntent) {
      const symbolicCorrect = scoringResult.primary.intent === correctIntent;
      const semanticCorrect = semanticIntent === correctIntent;
      
      if (symbolicCorrect && !semanticCorrect) {
        symbolicWins = true;
        semanticWins = false;
      } else if (!symbolicCorrect && semanticCorrect) {
        symbolicWins = false;
        semanticWins = true;
      }
    }
    
    const result: ComparisonResult = {
      question,
      timestamp: new Date().toISOString(),
      
      symbolic: {
        intent: scoringResult.primary.intent,
        confidence: scoringResult.primary.confidence,
        features: scoringResult.primary.reasons,
        timeMs: symbolicTimeMs
      },
      
      semantic: {
        intent: semanticIntent,
        confidence: semanticConfidence,
        available: semanticAvailable,
        timeMs: semanticTimeMs
      },
      
      hybrid: {
        intent: hybridResult.intent,
        confidence: hybridResult.confidence,
        source: hybridResult.source as any,
        timeMs: hybridTimeMs
      },
      
      comparison: {
        agreement,
        symbolicWins,
        semanticWins,
        correctIntent
      }
    };
    
    results.push(result);
    
    // Verbose output
    if (verbose) {
      const statusIcon = agreement ? '✓' : '⚡';
      const correctIcon = correctIntent 
        ? (result.hybrid.intent === correctIntent ? '✅' : '❌')
        : '❓';
      
      console.log(`${statusIcon} [${i + 1}/${questions.length}] ${question.substring(0, 50)}...`);
      console.log(`   Symbolic: ${scoringResult.primary.intent} (${(scoringResult.primary.confidence * 100).toFixed(1)}%)`);
      if (semanticIntent) {
        console.log(`   Semantic: ${semanticIntent} (${(semanticConfidence! * 100).toFixed(1)}%)`);
      }
      console.log(`   Hybrid:   ${hybridResult.intent} ${correctIcon}`);
      console.log('');
    } else {
      // Progress indicator
      const progress = Math.floor((i + 1) / questions.length * 20);
      process.stdout.write(`\r[${'█'.repeat(progress)}${'.'.repeat(20 - progress)}] ${i + 1}/${questions.length}`);
    }
  }
  
  if (!verbose) {
    console.log('\n');
  }
  
  return results;
}

function calculateSummary(results: ComparisonResult[]): ComparisonSummary {
  const total = results.length;
  const semanticAvailable = results.filter(r => r.semantic.available).length;
  
  const agreements = results.filter(r => r.comparison.agreement);
  const disagreements = results.filter(r => !r.comparison.agreement);
  
  const symbolicWins = disagreements.filter(r => r.comparison.symbolicWins === true);
  const semanticWins = disagreements.filter(r => r.comparison.semanticWins === true);
  const unknown = disagreements.filter(r => 
    r.comparison.symbolicWins === null && r.comparison.semanticWins === null
  );
  
  const avgSymbolicTime = results.reduce((a, r) => a + r.symbolic.timeMs, 0) / total;
  const avgSemanticTime = results.reduce((a, r) => a + r.semantic.timeMs, 0) / total;
  const avgHybridTime = results.reduce((a, r) => a + r.hybrid.timeMs, 0) / total;
  
  // By intent breakdown
  const byIntent: ComparisonSummary['byIntent'] = {} as any;
  const intents: IntentKind[] = [
    'CombatResolution', 'CardInteraction', 'KeywordRules', 'CardRules',
    'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules'
  ];
  
  for (const intent of intents) {
    const intentResults = results.filter(r => r.comparison.correctIntent === intent);
    byIntent[intent] = {
      total: intentResults.length,
      symbolicCorrect: intentResults.filter(r => r.symbolic.intent === intent).length,
      semanticCorrect: intentResults.filter(r => r.semantic.intent === intent).length
    };
  }
  
  return {
    totalQuestions: total,
    semanticAvailable,
    
    agreement: {
      count: agreements.length,
      rate: agreements.length / total
    },
    
    disagreement: {
      count: disagreements.length,
      rate: disagreements.length / total,
      symbolicWins: symbolicWins.length,
      semanticWins: semanticWins.length,
      unknown: unknown.length
    },
    
    performance: {
      avgSymbolicTimeMs: avgSymbolicTime,
      avgSemanticTimeMs: avgSemanticTime,
      avgHybridTimeMs: avgHybridTime
    },
    
    byIntent
  };
}

function printSummary(summary: ComparisonSummary): void {
  console.log('═'.repeat(60));
  console.log('                    ROUTING COMPARISON SUMMARY');
  console.log('═'.repeat(60));
  console.log('');
  
  console.log(`📊 Total Questions: ${summary.totalQuestions}`);
  console.log(`🤖 Semantic Available: ${summary.semanticAvailable}`);
  console.log('');
  
  console.log('┌───────────────────────────────────────┐');
  console.log('│          AGREEMENT / DISAGREEMENT     │');
  console.log('├───────────────────────────────────────┤');
  console.log(`│ Agreement Rate:    ${(summary.agreement.rate * 100).toFixed(1)}% (${summary.agreement.count})`.padEnd(40) + '│');
  console.log(`│ Disagreement Rate: ${(summary.disagreement.rate * 100).toFixed(1)}% (${summary.disagreement.count})`.padEnd(40) + '│');
  console.log('└───────────────────────────────────────┘');
  console.log('');
  
  if (summary.disagreement.count > 0) {
    console.log('┌───────────────────────────────────────┐');
    console.log('│         WHEN THEY DISAGREE...         │');
    console.log('├───────────────────────────────────────┤');
    console.log(`│ Symbolic Wins:  ${summary.disagreement.symbolicWins}`.padEnd(40) + '│');
    console.log(`│ Semantic Wins:  ${summary.disagreement.semanticWins}`.padEnd(40) + '│');
    console.log(`│ Unknown:        ${summary.disagreement.unknown}`.padEnd(40) + '│');
    console.log('└───────────────────────────────────────┘');
    console.log('');
  }
  
  console.log('┌───────────────────────────────────────┐');
  console.log('│           PERFORMANCE (avg)           │');
  console.log('├───────────────────────────────────────┤');
  console.log(`│ Symbolic: ${summary.performance.avgSymbolicTimeMs.toFixed(1)}ms`.padEnd(40) + '│');
  console.log(`│ Semantic: ${summary.performance.avgSemanticTimeMs.toFixed(1)}ms`.padEnd(40) + '│');
  console.log(`│ Hybrid:   ${summary.performance.avgHybridTimeMs.toFixed(1)}ms`.padEnd(40) + '│');
  console.log('└───────────────────────────────────────┘');
  console.log('');
  
  // By intent (only if we have labels)
  const hasLabels = Object.values(summary.byIntent).some(v => v.total > 0);
  if (hasLabels) {
    console.log('┌─────────────────────────────────────────────────────┐');
    console.log('│              ACCURACY BY INTENT                     │');
    console.log('├─────────────────────────────────────────────────────┤');
    
    for (const [intent, stats] of Object.entries(summary.byIntent)) {
      if (stats.total > 0) {
        const symbolicRate = ((stats.symbolicCorrect / stats.total) * 100).toFixed(0);
        const semanticRate = ((stats.semanticCorrect / stats.total) * 100).toFixed(0);
        console.log(`│ ${intent.padEnd(18)} Sym: ${symbolicRate.padStart(3)}%  Sem: ${semanticRate.padStart(3)}%  (${stats.total})`.padEnd(52) + '│');
      }
    }
    
    console.log('└─────────────────────────────────────────────────────┘');
  }
  
  console.log('');
  console.log('═'.repeat(60));
}

function saveResults(results: ComparisonResult[], outputFile: string): void {
  const dir = path.dirname(outputFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  
  const lines = results.map(r => JSON.stringify(r));
  fs.writeFileSync(outputFile, lines.join('\n'));
  
  console.log(`📁 Results saved to: ${outputFile}`);
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
  console.log('🔍 MTG Routing Engine Comparison Tool');
  console.log('');
  
  const { batchFile, outputFile, labelsFile, verbose, summaryOnly } = parseArgs();
  
  console.log(`📄 Batch file: ${batchFile}`);
  console.log(`📁 Output file: ${outputFile}`);
  if (labelsFile) {
    console.log(`🏷️  Labels file: ${labelsFile}`);
  }
  
  const questions = loadBatch(batchFile);
  const labels = loadLabels(labelsFile);
  
  console.log(`📝 Loaded ${questions.length} questions`);
  if (labels.size > 0) {
    console.log(`🏷️  Loaded ${labels.size} golden labels`);
  }
  
  const results = await runComparison(questions, labels, verbose);
  const summary = calculateSummary(results);
  
  printSummary(summary);
  
  if (!summaryOnly) {
    saveResults(results, outputFile);
  }
}

main().catch(console.error);
