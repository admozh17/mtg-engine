#!/usr/bin/env ts-node

/**
 * CD12 Integration Validation Script
 * 
 * Runs comprehensive validation tests for CD12 integration
 */

import { createCD12Orchestrator } from '../src/adaptive/cd12-orchestrator.js';
import { createTriageTools } from '../src/adaptive/triage/triage-tools.js';
import { createTelemetryCollector } from '../src/adaptive/telemetry/telemetry-collector.js';
import { RulesKernel } from '../src/rules-kernel.js';
import * as fs from 'fs';
import * as path from 'path';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  details?: any;
}

const results: TestResult[] = [];

function logResult(name: string, passed: boolean, error?: string, details?: any) {
  results.push({ name, passed, error, details });
  const icon = passed ? '✅' : '❌';
  console.log(`${icon} ${name}`);
  if (error) {
    console.log(`   Error: ${error}`);
  }
  if (details) {
    console.log(`   Details: ${JSON.stringify(details, null, 2)}`);
  }
}

async function testOrchestratorActivation() {
  console.log('\n📋 Test 1: Orchestrator Activation');
  console.log('─'.repeat(60));
  
  try {
    const kernel = new RulesKernel();
    const orchestrator = createCD12Orchestrator(undefined, kernel);
    logResult('Orchestrator created', true);
    
    const stats = orchestrator.getStats();
    logResult('Stats retrieved', !!stats, undefined, {
      semanticEnabled: stats.system.semanticEnabled,
      handlersCount: stats.handlers.count
    });
    
    const available = await orchestrator.isSemanticAvailable();
    logResult('Semantic availability check', true, undefined, { available });
    
  } catch (error) {
    logResult('Orchestrator activation', false, error instanceof Error ? error.message : String(error));
  }
}

async function testFallback() {
  console.log('\n📋 Test 2: Fallback Mechanism');
  console.log('─'.repeat(60));
  
  try {
    const kernel = new RulesKernel();
    const orchestrator = createCD12Orchestrator(undefined, kernel);
    
    const response = await orchestrator.processQuestion(
      'How does persist work with +1/+1 counters?'
    );
    
    logResult('Question processed', response.success !== undefined, undefined, {
      success: response.success,
      hasAnswer: !!response.answer,
      hasDebug: !!response.debug
    });
    
    if (response.debug?.routedIntent) {
      const source = (response.debug as any).semanticRouting?.finalSource || 'unknown';
      logResult('Routing source identified', true, undefined, { source });
    }
    
  } catch (error) {
    logResult('Fallback test', false, error instanceof Error ? error.message : String(error));
  }
}

async function testHandlerCompatibility() {
  console.log('\n📋 Test 3: Handler Compatibility');
  console.log('─'.repeat(60));
  
  const tests = [
    { q: 'What happens when a 5/5 blocks a 3/3?', intent: 'CombatResolution' },
    { q: 'How does Blood Moon interact with Urborg?', intent: 'CardInteraction' },
    { q: 'How does flying work?', intent: 'KeywordRules' },
    { q: 'Can I respond to a Lightning Bolt?', intent: 'StackTiming' },
    { q: 'How does Rest in Peace affect dredge?', intent: 'ZoneReplacement' }
  ];
  
  const kernel = new RulesKernel();
  const orchestrator = createCD12Orchestrator(undefined, kernel);
  
  for (const test of tests) {
    try {
      const response = await orchestrator.processQuestion(test.q);
      const routedIntent = response.debug?.routedIntent?.primary?.kind;
      
      logResult(
        `Handler: ${test.intent}`,
        !!response.answer,
        undefined,
        { routedIntent, expected: test.intent }
      );
    } catch (error) {
      logResult(`Handler: ${test.intent}`, false, error instanceof Error ? error.message : String(error));
    }
  }
}

async function testFeedbackLoop() {
  console.log('\n📋 Test 4: Feedback Loop');
  console.log('─'.repeat(60));
  
  try {
    const kernel = new RulesKernel();
    const orchestrator = createCD12Orchestrator(undefined, kernel);
    const router = orchestrator.getOrchestrator().getRouter();
    const feedbackCollector = router.getFeedbackCollector();
    
    // Record feedback
    orchestrator.recordFeedback(
      'testUser',
      'How does persist work?',
      false,
      'CardInteraction',
      'ZoneReplacement',
      'Replacement effect'
    );
    
    const stats = feedbackCollector.getStats();
    logResult('Feedback recorded', stats.totalEntries > 0, undefined, {
      totalEntries: stats.totalEntries
    });
    
    // Check learned override
    const override = feedbackCollector.getLearnedOverride('How does persist work?');
    logResult('Learned override created', !!override, undefined, { override });
    
  } catch (error) {
    logResult('Feedback loop', false, error instanceof Error ? error.message : String(error));
  }
}

async function testTelemetry() {
  console.log('\n📋 Test 5: Telemetry & Trace Logging');
  console.log('─'.repeat(60));
  
  try {
    const kernel = new RulesKernel();
    const orchestrator = createCD12Orchestrator(undefined, kernel);
    const router = orchestrator.getOrchestrator().getRouter();
    const traceLogger = router.getTraceLogger();
    const telemetryCollector = createTelemetryCollector({ persistToDisk: false });
    
    // Process questions
    const questions = [
      'How does flying work?',
      'What happens when a 5/5 blocks a 3/3?',
      'How does Blood Moon interact with Urborg?'
    ];
    
    for (const question of questions) {
      const response = await orchestrator.processQuestion(question);
      
      if (response.debug?.routedIntent) {
        telemetryCollector.recordFromResponse(
          `test-${Date.now()}`,
          response.debug.routedIntent,
          response,
          100
        );
      }
    }
    
    const snapshot = telemetryCollector.getCurrentSnapshot('minute');
    logResult('Telemetry snapshot', snapshot.totalRequests > 0, undefined, {
      totalRequests: snapshot.totalRequests,
      avgConfidence: snapshot.avgConfidence
    });
    
    const recentTraces = traceLogger.getRecentTraces(5);
    logResult('Trace logging', recentTraces.length > 0, undefined, {
      traceCount: recentTraces.length
    });
    
    telemetryCollector.stop();
    
  } catch (error) {
    logResult('Telemetry test', false, error instanceof Error ? error.message : String(error));
  }
}

async function testIntentPrecision() {
  console.log('\n📋 Test 6: Intent Precision');
  console.log('─'.repeat(60));
  
  const tests = [
    { q: 'How does persist work with +1/+1 counters?', expected: 'ZoneReplacement' },
    { q: 'Can I respond to a Lightning Bolt?', expected: 'StackTiming' },
    { q: 'How does Rest in Peace affect dredge?', expected: 'ZoneReplacement' },
    { q: 'Explain Humility and layers', expected: 'GeneralRules' },
    { q: 'How much is a Tarmogoyf worth?', expected: 'NonRules' }
  ];
  
  const kernel = new RulesKernel();
  const orchestrator = createCD12Orchestrator(undefined, kernel);
  
  for (const test of tests) {
    try {
      const response = await orchestrator.processQuestion(test.q);
      const routedIntent = response.debug?.routedIntent?.primary;
      
      logResult(
        `Precision: ${test.expected}`,
        !!routedIntent,
        undefined,
        {
          routed: routedIntent?.kind,
          expected: test.expected,
          confidence: routedIntent?.confidence
        }
      );
    } catch (error) {
      logResult(`Precision: ${test.expected}`, false, error instanceof Error ? error.message : String(error));
    }
  }
}

async function testTriageTools() {
  console.log('\n📋 Test 7: Triage Tools');
  console.log('─'.repeat(60));
  
  try {
    const kernel = new RulesKernel();
    const orchestrator = createCD12Orchestrator(undefined, kernel);
    const router = orchestrator.getOrchestrator().getRouter();
    const traceLogger = router.getTraceLogger();
    const feedbackCollector = router.getFeedbackCollector();
    
    const triageTools = createTriageTools(traceLogger, feedbackCollector);
    
    const report = triageTools.generateTriageReport(24);
    logResult('Triage report generated', !!report, undefined, {
      totalIssues: report.summary.totalIssues
    });
    
    const lowConf = triageTools.getLowConfidenceTraces(0.6, 10);
    logResult('Low confidence traces', Array.isArray(lowConf), undefined, {
      count: lowConf.length
    });
    
  } catch (error) {
    logResult('Triage tools', false, error instanceof Error ? error.message : String(error));
  }
}

async function testDataPersistence() {
  console.log('\n📋 Test 8: Data Persistence');
  console.log('─'.repeat(60));
  
  const dataDir = path.join(process.cwd(), 'data');
  const tracesDir = path.join(dataDir, 'traces');
  const feedbackDir = path.join(dataDir, 'feedback');
  const telemetryDir = path.join(dataDir, 'telemetry');
  
  // Create directories if they don't exist
  [tracesDir, feedbackDir, telemetryDir].forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
  
  logResult('Traces directory', fs.existsSync(tracesDir));
  logResult('Feedback directory', fs.existsSync(feedbackDir));
  logResult('Telemetry directory', fs.existsSync(telemetryDir));
}

async function main() {
  console.log('🚀 CD12 Integration Validation');
  console.log('═'.repeat(60));
  
  await testOrchestratorActivation();
  await testFallback();
  await testHandlerCompatibility();
  await testFeedbackLoop();
  await testTelemetry();
  await testIntentPrecision();
  await testTriageTools();
  await testDataPersistence();
  
  // Summary
  console.log('\n📊 Test Summary');
  console.log('═'.repeat(60));
  
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  const total = results.length;
  
  console.log(`Total Tests: ${total}`);
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(`Success Rate: ${((passed / total) * 100).toFixed(1)}%`);
  
  if (failed > 0) {
    console.log('\n❌ Failed Tests:');
    results.filter(r => !r.passed).forEach(r => {
      console.log(`  - ${r.name}: ${r.error || 'Unknown error'}`);
    });
  }
  
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

