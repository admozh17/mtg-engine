#!/usr/bin/env node

/**
 * MTG Adaptive Router CLI
 * 
 * Command-line interface for:
 * - Testing routing decisions
 * - Generating triage reports
 * - Managing feedback
 * - Viewing telemetry
 * - Auditing routing logs
 * - Managing training data
 */

import { 
  createSemanticOrchestrator,
  createAllHandlers,
  SemanticModularOrchestrator
} from './index';
import { createTriageTools, TriageTools } from './triage/triage-tools';
import { createTelemetryCollector, TelemetryCollector } from './telemetry/telemetry-collector';
import { createTrainingDataLogger, TrainingDataLogger, RoutingLogEntry } from './training/training-data-logger';
import { createTrainingBuffer, TrainingBuffer } from './training/training-buffer';
import { createRoutingAccuracyAuditor, RoutingAccuracyAuditor } from './audit/routing-accuracy-auditor';
import { IntentKind } from './core/types';

// ============================================================================
// CLI ARGUMENTS PARSING
// ============================================================================

interface CLIArgs {
  command: string;
  subcommand?: string;
  options: Record<string, string | boolean>;
  positional: string[];
}

function parseArgs(args: string[]): CLIArgs {
  const result: CLIArgs = {
    command: args[0] || 'help',
    subcommand: undefined,
    options: {},
    positional: []
  };
  
  let i = 1;
  while (i < args.length) {
    const arg = args[i];
    
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const nextArg = args[i + 1];
      
      if (nextArg && !nextArg.startsWith('-')) {
        result.options[key] = nextArg;
        i += 2;
      } else {
        result.options[key] = true;
        i++;
      }
    } else if (arg.startsWith('-')) {
      const key = arg.slice(1);
      result.options[key] = true;
      i++;
    } else if (!result.subcommand) {
      result.subcommand = arg;
      i++;
    } else {
      result.positional.push(arg);
      i++;
    }
  }
  
  return result;
}

// ============================================================================
// CLI COMMANDS
// ============================================================================

async function runTest(args: CLIArgs, orchestrator: SemanticModularOrchestrator): Promise<void> {
  const question = args.positional.join(' ');
  
  if (!question) {
    console.error('Usage: mtg-router test <question>');
    console.error('Example: mtg-router test "What happens when a 5/5 blocks a 3/3?"');
    process.exit(1);
  }
  
  console.log('\n🔍 Testing routing for question...\n');
  
  const triageTools = createTriageTools(
    orchestrator.getRouter().getTraceLogger(),
    orchestrator.getRouter().getFeedbackCollector()
  );
  
  const result = await triageTools.testRouting(question, orchestrator.getRouter());
  console.log(triageTools.formatTestResultForConsole(result));
}

async function runBatchTest(args: CLIArgs, orchestrator: SemanticModularOrchestrator): Promise<void> {
  const questions = [
    'What happens when a 5/5 blocks a 3/3?',
    'How does flying work?',
    'Blood Moon and Urborg are both on the battlefield',
    'Can I respond to a split second spell?',
    'What happens if I flicker a token?',
    'Does indestructible beat deathtouch?',
    'A 4/4 with trample attacks and is blocked by a 2/2',
    'How does the layer system work?',
    'Whats the best deck in modern?',
    'What happens with Humility and Opalescence?'
  ];
  
  console.log('\n📋 Running batch routing test...\n');
  
  const triageTools = createTriageTools(
    orchestrator.getRouter().getTraceLogger(),
    orchestrator.getRouter().getFeedbackCollector()
  );
  
  console.log('Question'.padEnd(50) + 'Intent'.padEnd(20) + 'Confidence'.padEnd(12) + 'Source');
  console.log('─'.repeat(90));
  
  for (const question of questions) {
    const result = await triageTools.testRouting(question, orchestrator.getRouter());
    const shortQ = question.length > 47 ? question.substring(0, 44) + '...' : question;
    console.log(
      shortQ.padEnd(50) +
      result.finalDecision.intent.padEnd(20) +
      `${(result.finalDecision.confidence * 100).toFixed(1)}%`.padEnd(12) +
      result.finalDecision.source
    );
  }
  
  console.log('─'.repeat(90));
}

async function runTriage(args: CLIArgs, orchestrator: SemanticModularOrchestrator): Promise<void> {
  const hours = parseInt(args.options['hours'] as string) || 24;
  
  console.log(`\n📊 Generating triage report for last ${hours} hours...\n`);
  
  const triageTools = createTriageTools(
    orchestrator.getRouter().getTraceLogger(),
    orchestrator.getRouter().getFeedbackCollector()
  );
  
  const report = triageTools.generateTriageReport(hours);
  console.log(triageTools.formatReportForConsole(report));
}

async function runStats(args: CLIArgs, orchestrator: SemanticModularOrchestrator, telemetry: TelemetryCollector): Promise<void> {
  console.log('\n📈 System Statistics\n');
  
  const stats = orchestrator.getStats();
  const dashboard = telemetry.getDashboardSummary();
  
  console.log('ROUTING STATISTICS');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Total Traces: ${stats.routing.traces.totalTraces}`);
  console.log(`Average Confidence: ${(stats.routing.traces.avgConfidence * 100).toFixed(1)}%`);
  console.log(`Average Processing Time: ${stats.routing.traces.avgProcessingTime.toFixed(0)}ms`);
  console.log(`Error Rate: ${(stats.routing.traces.errorRate * 100).toFixed(1)}%`);
  console.log(`Correction Rate: ${(stats.routing.traces.correctionRate * 100).toFixed(1)}%`);
  console.log('');
  
  console.log('By Intent:');
  for (const [intent, count] of Object.entries(stats.routing.traces.byIntent)) {
    console.log(`  ${intent}: ${count}`);
  }
  console.log('');
  
  console.log('FEEDBACK STATISTICS');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Total Feedback Entries: ${stats.routing.feedback.totalEntries}`);
  console.log(`Correction Rate: ${(stats.routing.feedback.correctionRate * 100).toFixed(1)}%`);
  console.log(`Recent Entries (24h): ${stats.routing.feedback.recentEntries}`);
  console.log('');
  
  console.log('SYSTEM CONFIGURATION');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Semantic Routing: ${stats.system.semanticEnabled ? '✅ Enabled' : '❌ Disabled'}`);
  console.log(`LLM Fallback: ${stats.system.llmFallbackEnabled ? '✅ Enabled' : '❌ Disabled'}`);
  console.log(`Personalization: ${stats.system.personalizationEnabled ? '✅ Enabled' : '❌ Disabled'}`);
  console.log(`Blend Strategy: ${stats.system.blendStrategy}`);
  console.log(`Registered Handlers: ${stats.handlers.count}`);
  console.log('');
  
  if (dashboard.alerts.length > 0) {
    console.log('ALERTS');
    console.log('───────────────────────────────────────────────────────────────');
    for (const alert of dashboard.alerts) {
      console.log(alert);
    }
    console.log('');
  }
  
  console.log('TELEMETRY (Last Hour)');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Total Requests: ${dashboard.current.totalRequests}`);
  console.log(`Success Rate: ${((dashboard.current.successfulRequests / Math.max(1, dashboard.current.totalRequests)) * 100).toFixed(1)}%`);
  console.log(`Avg Response Time: ${dashboard.current.avgResponseTimeMs.toFixed(0)}ms`);
  console.log(`P95 Response Time: ${dashboard.current.p95ResponseTimeMs.toFixed(0)}ms`);
  console.log(`LLM Fallback Rate: ${(dashboard.current.llmFallbackRate * 100).toFixed(1)}%`);
  console.log(`Disagreement Rate: ${(dashboard.current.disagreementRate * 100).toFixed(1)}%`);
  console.log('');
}

async function runCorrect(args: CLIArgs, orchestrator: SemanticModularOrchestrator): Promise<void> {
  const question = args.positional[0];
  const correctIntent = args.options['intent'] as string;
  const userId = args.options['user'] as string || 'cli';
  
  if (!question || !correctIntent) {
    console.error('Usage: mtg-router correct "question" --intent <correct-intent>');
    console.error('Example: mtg-router correct "how does flying work" --intent KeywordRules');
    process.exit(1);
  }
  
  // First route to get the current intent
  const result = await orchestrator.processQuestion(question);
  const routedIntent = result.debug?.routedIntent?.primary?.kind || 'GeneralRules';
  
  // Record the correction
  orchestrator.recordFeedback(
    userId,
    question,
    false,
    routedIntent,
    correctIntent as any,
    'CLI correction'
  );
  
  console.log(`\n✅ Correction recorded:`);
  console.log(`   Question: "${question}"`);
  console.log(`   Was: ${routedIntent}`);
  console.log(`   Corrected to: ${correctIntent}`);
  console.log('');
}

async function runPatterns(args: CLIArgs, orchestrator: SemanticModularOrchestrator): Promise<void> {
  console.log('\n🔍 Analyzing misrouted patterns...\n');
  
  const triageTools = createTriageTools(
    orchestrator.getRouter().getTraceLogger(),
    orchestrator.getRouter().getFeedbackCollector()
  );
  
  const patterns = triageTools.analyzeMisroutedPatterns();
  
  if (patterns.length === 0) {
    console.log('No misrouted patterns found yet.');
    return;
  }
  
  console.log('MISROUTED PATTERNS');
  console.log('───────────────────────────────────────────────────────────────');
  
  for (const pattern of patterns) {
    console.log(`\n${pattern.fromIntent} → ${pattern.toIntent} (${pattern.frequency} occurrences)`);
    console.log(`Pattern: "${pattern.pattern}"`);
    console.log('Examples:');
    for (const example of pattern.examples) {
      console.log(`  • ${example}`);
    }
  }
  
  console.log('');
}

// ============================================================================
// AUDIT COMMANDS
// ============================================================================

async function runAudit(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const buffer = createTrainingBuffer();
  
  const filter = args.options['filter'] as string;
  const sort = args.options['sort'] as string || 'timestamp';
  const limit = parseInt(args.options['limit'] as string) || 50;
  
  console.log('\n🔍 Auditing routing logs...\n');
  
  let entries = logger.readEntries({ limit: 1000 });
  
  // Apply filters
  if (filter) {
    const [field, op, value] = parseFilter(filter);
    entries = entries.filter(e => applyFilter(e, field, op, value));
  }
  
  // Sort
  entries = sortEntries(entries, sort);
  
  // Limit
  entries = entries.slice(0, limit);
  
  // Display
  console.log('Question'.padEnd(45) + 'Intent'.padEnd(18) + 'Conf'.padEnd(8) + 'Source'.padEnd(12) + 'Feedback');
  console.log('─'.repeat(100));
  
  for (const entry of entries) {
    const question = entry.question.length > 42 
      ? entry.question.substring(0, 39) + '...' 
      : entry.question;
    const feedback = entry.feedback 
      ? (entry.feedback.wasCorrect ? '✅' : `❌→${entry.feedback.correctIntent}`)
      : '-';
    
    console.log(
      question.padEnd(45) +
      entry.routing.intent.padEnd(18) +
      `${(entry.routing.confidence * 100).toFixed(0)}%`.padEnd(8) +
      entry.routing.source.padEnd(12) +
      feedback
    );
  }
  
  console.log('─'.repeat(100));
  console.log(`Showing ${entries.length} entries`);
  
  // Show stats
  const stats = logger.getStats();
  console.log(`\nTotal in logs: ${stats.totalEntries} | Feedback: ${stats.feedbackCount} | Corrections: ${stats.correctionCount}`);
}

function parseFilter(filter: string): [string, string, string] {
  const match = filter.match(/(\w+)([<>=!]+)(.+)/);
  if (!match) return ['confidence', '<', '1'];
  return [match[1], match[2], match[3]];
}

function applyFilter(entry: RoutingLogEntry, field: string, op: string, value: string): boolean {
  let fieldValue: any;
  
  switch (field) {
    case 'confidence':
      fieldValue = entry.routing.confidence;
      break;
    case 'intent':
      fieldValue = entry.routing.intent;
      break;
    case 'source':
      fieldValue = entry.routing.source;
      break;
    case 'success':
      fieldValue = entry.handler.success;
      break;
    case 'fallback':
      fieldValue = entry.handler.fallbackUsed;
      break;
    default:
      return true;
  }
  
  const numValue = parseFloat(value);
  
  switch (op) {
    case '<':
      return fieldValue < numValue;
    case '<=':
      return fieldValue <= numValue;
    case '>':
      return fieldValue > numValue;
    case '>=':
      return fieldValue >= numValue;
    case '=':
    case '==':
      return fieldValue === value || fieldValue === numValue;
    case '!=':
      return fieldValue !== value && fieldValue !== numValue;
    default:
      return true;
  }
}

function sortEntries(entries: RoutingLogEntry[], sort: string): RoutingLogEntry[] {
  const desc = sort.startsWith('-');
  const field = desc ? sort.substring(1) : sort;
  
  return entries.sort((a, b) => {
    let aVal: any, bVal: any;
    
    switch (field) {
      case 'timestamp':
        aVal = new Date(a.timestamp).getTime();
        bVal = new Date(b.timestamp).getTime();
        break;
      case 'confidence':
        aVal = a.routing.confidence;
        bVal = b.routing.confidence;
        break;
      case 'intent':
        aVal = a.routing.intent;
        bVal = b.routing.intent;
        break;
      default:
        return 0;
    }
    
    const cmp = aVal < bVal ? -1 : aVal > bVal ? 1 : 0;
    return desc ? -cmp : cmp;
  });
}

async function runTrainingStats(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const buffer = createTrainingBuffer();
  
  console.log('\n📊 Training Data Statistics\n');
  
  const logStats = logger.getStats();
  const bufferStats = buffer.getStats();
  
  console.log('ROUTING LOGS');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Total Entries: ${logStats.totalEntries}`);
  console.log(`Average Confidence: ${(logStats.avgConfidence * 100).toFixed(1)}%`);
  console.log(`With Feedback: ${logStats.feedbackCount}`);
  console.log(`Corrections: ${logStats.correctionCount}`);
  console.log('');
  
  console.log('By Intent:');
  for (const [intent, count] of Object.entries(logStats.byIntent)) {
    console.log(`  ${intent}: ${count}`);
  }
  console.log('');
  
  console.log('TRAINING BUFFER');
  console.log('───────────────────────────────────────────────────────────────');
  console.log(`Confirmed Correct: ${bufferStats.correct}`);
  console.log(`Misrouted (with corrections): ${bufferStats.misrouted}`);
  console.log(`Ambiguous (needs review): ${bufferStats.ambiguous}`);
  console.log(`Contrastive Pairs: ${bufferStats.contrastivePairs}`);
  console.log('');
  
  const totalTraining = bufferStats.correct + bufferStats.misrouted;
  console.log(`📈 Total Training Examples: ${totalTraining}`);
  console.log(`📋 Examples Needing Review: ${bufferStats.ambiguous}`);
}

async function runExport(args: CLIArgs): Promise<void> {
  const buffer = createTrainingBuffer();
  const format = (args.options['format'] as string) || 'jsonl';
  
  console.log(`\n📦 Exporting training data as ${format}...\n`);
  
  try {
    const outFile = buffer.exportForTraining(format as any);
    console.log(`✅ Exported to: ${outFile}`);
    
    const stats = buffer.getStats();
    console.log(`   Correct examples: ${stats.correct}`);
    console.log(`   Misrouted examples: ${stats.misrouted}`);
    
    if (format === 'pairs') {
      console.log(`   Contrastive pairs: ${stats.contrastivePairs}`);
    }
  } catch (error) {
    console.error('Export failed:', error);
  }
}

async function runCategorize(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const buffer = createTrainingBuffer();
  
  const days = parseInt(args.options['days'] as string) || 7;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  console.log(`\n📂 Categorizing logs from last ${days} days...\n`);
  
  const results = buffer.categorizeFromLogs(logger, { startDate });
  
  console.log('Categorization complete:');
  console.log(`  ✅ Correct: ${results.correct}`);
  console.log(`  ❌ Misrouted: ${results.misrouted}`);
  console.log(`  ❓ Ambiguous: ${results.ambiguous}`);
  console.log('');
  console.log('Files updated in ./data/training-buffer/');
}

async function runReview(args: CLIArgs): Promise<void> {
  const buffer = createTrainingBuffer();
  const limit = parseInt(args.options['limit'] as string) || 10;
  
  console.log(`\n🔍 Ambiguous cases needing review (showing ${limit}):\n`);
  
  const ambiguous = buffer.readAmbiguousExamples(limit);
  
  if (ambiguous.length === 0) {
    console.log('No ambiguous cases to review! 🎉');
    return;
  }
  
  for (let i = 0; i < ambiguous.length; i++) {
    const e = ambiguous[i];
    console.log(`[${i + 1}] ${e.question}`);
    console.log(`    Current: ${e.intent} (${(e.confidence * 100).toFixed(0)}%)`);
    if (e.context?.alternatives?.length) {
      console.log(`    Alternatives: ${e.context.alternatives.map(a => `${a.intent}:${(a.confidence * 100).toFixed(0)}%`).join(', ')}`);
    }
    console.log(`    ID: ${e.sourceId}`);
    console.log('');
  }
  
  console.log('To mark as correct: mtg-router promote <id> --intent <intent>');
}

async function runPromote(args: CLIArgs): Promise<void> {
  const buffer = createTrainingBuffer();
  const sourceId = args.positional[0];
  const correctIntent = args.options['intent'] as string;
  
  if (!sourceId || !correctIntent) {
    console.error('Usage: mtg-router promote <source-id> --intent <correct-intent>');
    process.exit(1);
  }
  
  buffer.promoteAmbiguous(sourceId, correctIntent as IntentKind);
  
  console.log(`✅ Promoted ${sourceId} with intent ${correctIntent}`);
}

// ============================================================================
// ACCURACY AUDIT COMMANDS
// ============================================================================

async function runAccuracyAudit(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const auditor = createRoutingAccuracyAuditor();
  
  const days = parseInt(args.options['days'] as string) || 7;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  console.log(`\n📊 Loading routing logs from last ${days} days...\n`);
  
  const count = auditor.loadFromLogs(logger, { startDate });
  console.log(`Loaded ${count} entries for analysis.\n`);
  
  if (count === 0) {
    console.log('No entries to analyze. Run some queries first!');
    return;
  }
  
  // Generate and print report
  const report = auditor.generateReport();
  console.log(report);
  
  // Export if requested
  if (args.options['export']) {
    const outFile = auditor.exportResults();
    console.log(`📁 Detailed results exported to: ${outFile}`);
  }
}

async function runDisagreements(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const auditor = createRoutingAccuracyAuditor();
  
  const days = parseInt(args.options['days'] as string) || 7;
  const limit = parseInt(args.options['limit'] as string) || 20;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  console.log(`\n🔍 Finding LLM vs Symbolic disagreements (last ${days} days)...\n`);
  
  auditor.loadFromLogs(logger, { startDate });
  const disagreements = auditor.getDisagreements(limit);
  
  if (disagreements.length === 0) {
    console.log('No disagreements found! LLM and Symbolic are in sync. 🎉');
    return;
  }
  
  console.log('Question'.padEnd(40) + 'Symbolic'.padEnd(18) + 'Semantic'.padEnd(18) + 'Final'.padEnd(18) + 'ΔConf');
  console.log('─'.repeat(100));
  
  for (const d of disagreements) {
    const question = d.question.length > 37 
      ? d.question.substring(0, 34) + '...' 
      : d.question;
    
    console.log(
      question.padEnd(40) +
      d.symbolic.intent.substring(0, 16).padEnd(18) +
      d.semantic.intent.substring(0, 16).padEnd(18) +
      d.final.intent.substring(0, 16).padEnd(18) +
      `${(d.confidenceDelta * 100).toFixed(1)}%`
    );
  }
  
  console.log('─'.repeat(100));
  console.log(`Showing ${disagreements.length} disagreements`);
}

async function runWinsAnalysis(args: CLIArgs): Promise<void> {
  const logger = createTrainingDataLogger();
  const auditor = createRoutingAccuracyAuditor();
  
  const days = parseInt(args.options['days'] as string) || 30;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  
  console.log(`\n🏆 Analyzing wins (last ${days} days)...\n`);
  
  auditor.loadFromLogs(logger, { startDate });
  
  const semanticWins = auditor.getSemanticWins();
  const symbolicWins = auditor.getSymbolicWins();
  const bothWrong = auditor.getBothWrong();
  
  console.log('SEMANTIC WINS (LLM correct, Symbolic wrong)');
  console.log('────────────────────────────────────────────────────────────────');
  if (semanticWins.length === 0) {
    console.log('  None found');
  } else {
    for (const w of semanticWins.slice(0, 10)) {
      console.log(`  "${w.question.substring(0, 50)}..."`);
      console.log(`    Symbolic: ${w.symbolic.intent} | Semantic: ${w.semantic.intent} | Correct: ${w.groundTruth?.intent}`);
    }
    if (semanticWins.length > 10) {
      console.log(`  ... and ${semanticWins.length - 10} more`);
    }
  }
  console.log(`  Total: ${semanticWins.length}`);
  console.log('');
  
  console.log('SYMBOLIC WINS (Symbolic correct, LLM wrong)');
  console.log('────────────────────────────────────────────────────────────────');
  if (symbolicWins.length === 0) {
    console.log('  None found');
  } else {
    for (const w of symbolicWins.slice(0, 10)) {
      console.log(`  "${w.question.substring(0, 50)}..."`);
      console.log(`    Symbolic: ${w.symbolic.intent} | Semantic: ${w.semantic.intent} | Correct: ${w.groundTruth?.intent}`);
    }
    if (symbolicWins.length > 10) {
      console.log(`  ... and ${symbolicWins.length - 10} more`);
    }
  }
  console.log(`  Total: ${symbolicWins.length}`);
  console.log('');
  
  console.log('BOTH WRONG');
  console.log('────────────────────────────────────────────────────────────────');
  if (bothWrong.length === 0) {
    console.log('  None found');
  } else {
    for (const w of bothWrong.slice(0, 10)) {
      console.log(`  "${w.question.substring(0, 50)}..."`);
      console.log(`    Symbolic: ${w.symbolic.intent} | Semantic: ${w.semantic.intent} | Correct: ${w.groundTruth?.intent}`);
    }
    if (bothWrong.length > 10) {
      console.log(`  ... and ${bothWrong.length - 10} more`);
    }
  }
  console.log(`  Total: ${bothWrong.length}`);
  console.log('');
  
  // Summary
  const total = semanticWins.length + symbolicWins.length + bothWrong.length;
  if (total > 0) {
    console.log('SUMMARY');
    console.log('────────────────────────────────────────────────────────────────');
    console.log(`  Semantic Win Rate: ${((semanticWins.length / total) * 100).toFixed(1)}%`);
    console.log(`  Symbolic Win Rate: ${((symbolicWins.length / total) * 100).toFixed(1)}%`);
    console.log(`  Both Wrong Rate: ${((bothWrong.length / total) * 100).toFixed(1)}%`);
  }
}

function showHelp(): void {
  console.log(`
MTG Adaptive Router CLI
========================

Routing Commands:
  test <question>         Test routing for a single question
  batch                   Run batch test with sample questions
  triage [--hours N]      Generate triage report (default: 24 hours)
  stats                   Show system statistics and telemetry
  correct <q> --intent I  Record a routing correction
  patterns                Analyze misrouted patterns

Audit Commands:
  audit [options]         Browse routing logs
    --filter <expr>       Filter expression (e.g., "confidence<0.65")
    --sort <field>        Sort by field (timestamp, confidence, intent)
    --limit N             Max entries to show (default: 50)

Accuracy Audit Commands:
  accuracy [--days N]     Full LLM vs Symbolic accuracy report
    --export              Also export detailed JSON results
  disagreements           Show where LLM and Symbolic disagree
    --days N              Days to analyze (default: 7)
    --limit N             Max entries to show (default: 20)
  wins                    Show where each system outperformed
    --days N              Days to analyze (default: 30)

Training Commands:
  training-stats          Show training data statistics
  categorize [--days N]   Categorize logs into training buffers
  export [--format F]     Export training data (jsonl, csv, pairs)
  review [--limit N]      Review ambiguous cases
  promote <id> --intent I Mark ambiguous case with correct intent

Options:
  --hours N               Time window for triage report
  --intent I              Correct intent for correction/promote commands
  --user U                User ID for correction (default: cli)
  --format F              Export format (jsonl, csv, pairs)
  --days N                Days to look back for categorization

Examples:
  mtg-router test "What happens when a 5/5 blocks a 3/3?"
  mtg-router audit --filter "confidence<0.65" --sort timestamp
  mtg-router triage --hours 48
  mtg-router correct "how does flying work" --intent KeywordRules
  mtg-router categorize --days 7
  mtg-router export --format pairs
  mtg-router review --limit 20
`);
}

// ============================================================================
// MAIN
// ============================================================================

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  
  if (args.command === 'help' || args.options['help'] || args.options['h']) {
    showHelp();
    process.exit(0);
  }
  
  // Commands that don't need full orchestrator
  const lightCommands = ['audit', 'training-stats', 'categorize', 'export', 'review', 'promote', 'accuracy', 'disagreements', 'wins'];
  
  if (lightCommands.includes(args.command)) {
    switch (args.command) {
      case 'audit':
        await runAudit(args);
        break;
      case 'training-stats':
        await runTrainingStats(args);
        break;
      case 'categorize':
        await runCategorize(args);
        break;
      case 'export':
        await runExport(args);
        break;
      case 'review':
        await runReview(args);
        break;
      case 'promote':
        await runPromote(args);
        break;
      case 'accuracy':
        await runAccuracyAudit(args);
        break;
      case 'disagreements':
        await runDisagreements(args);
        break;
      case 'wins':
        await runWinsAnalysis(args);
        break;
    }
    process.exit(0);
  }
  
  // Initialize full system for other commands
  console.log('🔧 Initializing MTG Adaptive Router...');
  
  const orchestrator = createSemanticOrchestrator({
    useSemanticRouter: true,
    enableLearning: true,
    enableTracing: true,
    enableLLMFallback: true
  });
  
  orchestrator.registerHandlers(createAllHandlers());
  
  const telemetry = createTelemetryCollector({
    persistToDisk: true
  });
  
  // Check LLM availability
  const llmAvailable = await orchestrator.isSemanticAvailable();
  if (!llmAvailable) {
    console.log('⚠️  LLM (Ollama) is not available. Semantic routing will be disabled.');
  } else {
    console.log('✅ LLM is available.');
  }
  
  console.log('');
  
  // Run command
  switch (args.command) {
    case 'test':
      await runTest(args, orchestrator);
      break;
    case 'batch':
      await runBatchTest(args, orchestrator);
      break;
    case 'triage':
      await runTriage(args, orchestrator);
      break;
    case 'stats':
      await runStats(args, orchestrator, telemetry);
      break;
    case 'correct':
      await runCorrect(args, orchestrator);
      break;
    case 'patterns':
      await runPatterns(args, orchestrator);
      break;
    default:
      console.error(`Unknown command: ${args.command}`);
      showHelp();
      process.exit(1);
  }
  
  // Cleanup
  telemetry.stop();
}

// Run if executed directly
main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
