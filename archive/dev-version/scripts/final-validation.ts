/**
 * Final Validation Script
 * 
 * Comprehensive validation tests for CD12 system
 */

import { createCD12Orchestrator } from '../src/adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../src/rules-kernel.js';
import { createTriageTools } from '../src/adaptive/triage/triage-tools.js';
import * as fs from 'fs';
import * as path from 'path';

const kernel = new RulesKernel();
const orchestrator = createCD12Orchestrator({
  useSemanticRouter: true,
  semanticConfidenceThreshold: 0.7,
  blendStrategy: 'semantic-first',
  enableLLMFallback: true,
  enablePersonalization: true,
  enableLearning: true,
  enableTracing: true
}, kernel);

const router = orchestrator.getOrchestrator().getRouter();
const triageTools = createTriageTools(
  router.getTraceLogger(),
  router.getFeedbackCollector()
);

async function testQuestion(question: string, expectedIntent?: string) {
  console.log(`\n📝 Testing: "${question}"`);
  console.log('─'.repeat(80));
  
  const response = await orchestrator.processQuestion(question);
  const intent = response.debug?.routedIntent?.primary?.kind || 
                 response.debug?.routedIntent?.kind;
  const confidence = response.debug?.routedIntent?.primary?.confidence || 
                    (response.debug?.routedIntent as any)?.confidence || 0;
  const source = (response.debug?.routedIntent as any)?.source || 
                (response.debug?.routedIntent?.primary as any)?.source || 'unknown';
  
  console.log(`✅ Routed to: ${intent}`);
  console.log(`📊 Confidence: ${(confidence * 100).toFixed(1)}%`);
  console.log(`🔧 Source: ${source}`);
  console.log(`✅ Success: ${response.success}`);
  
  if (expectedIntent) {
    if (intent === expectedIntent) {
      console.log(`✅ Correct routing!`);
    } else {
      console.log(`⚠️  Expected ${expectedIntent}, got ${intent}`);
    }
  }
  
  return { intent, confidence, source, success: response.success };
}

async function main() {
  console.log('🚀 CD12 Final Validation Tests');
  console.log('═'.repeat(80));
  
  // A. Semantic Routing Validation
  console.log('\n\n📋 A. Semantic Routing Validation');
  console.log('═'.repeat(80));
  
  const results = [];
  
  results.push(await testQuestion(
    'How does the layer system work?',
    'GeneralRules'
  ));
  
  results.push(await testQuestion(
    'What happens if I flicker a token?',
    'ZoneReplacement'
  ));
  
  results.push(await testQuestion(
    'How does Rest in Peace interact with dredge?',
    'ZoneReplacement'
  ));
  
  // B. Triage Report
  console.log('\n\n📋 B. Triage Report');
  console.log('═'.repeat(80));
  
  const report = triageTools.generateTriageReport(24);
  console.log(triageTools.formatReportForConsole(report));
  
  // C. Batch Test
  console.log('\n\n📋 C. Batch Stress Test');
  console.log('═'.repeat(80));
  
  const batchFile = path.join(process.cwd(), 'batch.txt');
  if (fs.existsSync(batchFile)) {
    const questions = fs.readFileSync(batchFile, 'utf-8')
      .split('\n')
      .filter(q => q.trim().length > 0)
      .slice(0, 20); // Test first 20 questions
    
    console.log(`\nTesting ${questions.length} questions from batch.txt...\n`);
    
    let correct = 0;
    let totalConfidence = 0;
    let fallbackCount = 0;
    
    for (const question of questions) {
      const result = await testQuestion(question);
      totalConfidence += result.confidence;
      if (result.source.includes('fallback') || result.source.includes('scored')) {
        fallbackCount++;
      }
      // Small delay to avoid overwhelming
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    
    console.log('\n📊 Batch Test Results:');
    console.log(`   Questions tested: ${questions.length}`);
    console.log(`   Average confidence: ${((totalConfidence / questions.length) * 100).toFixed(1)}%`);
    console.log(`   Fallback rate: ${((fallbackCount / questions.length) * 100).toFixed(1)}%`);
  } else {
    console.log('⚠️  batch.txt not found, skipping batch test');
  }
  
  // D. Feedback Loop Check
  console.log('\n\n📋 D. Feedback Loop Check');
  console.log('═'.repeat(80));
  
  const testQuestionText = 'How does persist work?';
  const testUserId = 'validation-test-user';
  
  console.log(`\n1. Initial routing for: "${testQuestionText}"`);
  const initialResult = await testQuestion(testQuestionText);
  
  console.log(`\n2. Recording feedback correction...`);
  orchestrator.recordFeedback(
    testUserId,
    testQuestionText,
    false,
    initialResult.intent,
    'ZoneReplacement',
    'This is about replacement effects'
  );
  
  await new Promise(resolve => setTimeout(resolve, 200));
  
  console.log(`\n3. Re-routing after feedback...`);
  const afterFeedbackResult = await testQuestion(testQuestionText, 'ZoneReplacement');
  
  if (afterFeedbackResult.intent === 'ZoneReplacement') {
    console.log(`✅ Feedback override applied successfully!`);
  } else {
    console.log(`⚠️  Feedback override not applied (got ${afterFeedbackResult.intent})`);
  }
  
  // Summary
  console.log('\n\n📊 Validation Summary');
  console.log('═'.repeat(80));
  console.log(`✅ All tests completed`);
  console.log(`📝 Check trace logs in data/traces/ for detailed routing decisions`);
  console.log(`📊 Check triage report above for routing patterns`);
}

main().catch(console.error);



