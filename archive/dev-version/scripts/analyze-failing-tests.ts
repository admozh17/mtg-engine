/**
 * Script to analyze failing tests and capture detailed debug information
 * including LLM responses, routing decisions, and component contributions
 */

import { createCD12Orchestrator } from '../src/adaptive/cd12-orchestrator.js';
import { RulesKernel } from '../src/rules-kernel.js';

const FAILING_TEST_CASES = [
  {
    id: 'MULTI-2',
    question: "If I dredge when I would draw a card with Rest in Peace on the field, what happens?",
    expectedIntents: ['ZoneReplacement', 'CardInteraction'],
    description: "Triggers + Replacement: Dredge replaces draw, RIP prevents cards from going to graveyard"
  },
  {
    id: 'MULTI-3',
    question: "If I respond to Aether Vial's trigger with Lightning Bolt, what resolves first?",
    expectedIntents: ['StackTiming'],
    description: "ETB + Stack Timing: Vial trigger vs. Bolt resolution timing"
  },
  {
    id: 'MULTI-4',
    question: "What happens if a creature has both Hexproof and Protection from White and is targeted by a white spell?",
    expectedIntents: ['KeywordRules', 'CardInteraction'],
    description: "Keyword Conflicts: Test how overlapping protections and targeting rules interact"
  },
  {
    id: 'MULTI-5',
    question: "What happens when a 3/3 with double strike and flying is blocked by a creature that has lost flying due to Gravity Well?",
    expectedIntents: ['CombatResolution', 'CardInteraction'],
    description: "Static Layer Effects + Combat: Gravity Well static effect applies before combat calculations"
  },
  {
    id: 'MULTI-6',
    question: "If I copy a creature that has +1/+1 counters, what happens to its power and toughness?",
    expectedIntents: ['CardInteraction', 'GeneralRules'],
    description: "Copy + Layer System: Copy sets base stats, counters apply after"
  },
  {
    id: 'SINGLE-1',
    question: "If my 2/2 blocks a 3/3, what happens?",
    expectedIntents: ['CombatResolution'],
    description: "Pure Combat: One dies, one survives"
  },
  {
    id: 'SINGLE-2',
    question: "What happens if a card would go to the graveyard while Rest in Peace is on the battlefield?",
    expectedIntents: ['ZoneReplacement'],
    description: "Simple Replacement: Card is exiled"
  },
  {
    id: 'SINGLE-4',
    question: "How are power and toughness determined with multiple effects?",
    expectedIntents: ['GeneralRules'],
    description: "Layer System: Use CR 613"
  },
  {
    id: 'SINGLE-5',
    question: "If I control two Blood Artists, how many life triggers happen when a creature dies?",
    expectedIntents: ['StackTiming'],
    description: "Trigger Resolution: Two"
  },
  {
    id: 'SINGLE-6',
    question: "Does a clone copy +1/+1 counters?",
    expectedIntents: ['CardRules'],
    description: "Copying: No"
  },
  {
    id: 'STRESS-1',
    question: "A 1/1 with deathtouch and trample is blocked by a 3/3 with protection from green, and Humility is on the field. What happens?",
    expectedIntents: ['CombatResolution', 'KeywordRules', 'CardInteraction'],
    description: "Triple Intent (Stress): Humility overrides abilities, protection matters"
  },
  {
    id: 'STRESS-2',
    question: "If a creature dies while Leyline of the Void and Tormod's Crypt are active, do I get a trigger?",
    expectedIntents: ['ZoneReplacement', 'StackTiming', 'CardInteraction'],
    description: "Timing + Zones + Triggers: Leyline exiles → Crypt can't trigger graveyard event"
  }
];

async function analyzeTest(testCase: typeof FAILING_TEST_CASES[0]) {
  console.log(`\n${'='.repeat(80)}`);
  console.log(`TEST: ${testCase.id} - ${testCase.description}`);
  console.log(`${'='.repeat(80)}`);
  console.log(`Question: ${testCase.question}`);
  console.log(`Expected Intents: ${testCase.expectedIntents.join(', ')}`);
  console.log(`\n${'-'.repeat(80)}\n`);
  
  const kernel = new RulesKernel();
  const orchestrator = createCD12Orchestrator({
    enableModularSystem: true,
    enableMultiIntentClassifier: true,
    useSemanticRouter: true,
    enableLLMFallback: true
  }, kernel);
  
  const result = await orchestrator.processQuestion(testCase.question);
  
  // Extract debug information
  const debug = result.debug || {};
  const routedIntent = debug.routedIntent;
  const modularSystem = debug.modularSystem;
  const analysis = routedIntent?.analysis;
  
  console.log('📊 ROUTING RESULTS:');
  console.log(`   Routed Intent: ${routedIntent?.primary?.kind || 'N/A'}`);
  console.log(`   Confidence: ${routedIntent?.primary?.confidence?.toFixed(3) || 'N/A'}`);
  console.log(`   Routing Reason: ${routedIntent?.primary?.routingReason || 'N/A'}`);
  
  if (routedIntent?.alternatives && routedIntent.alternatives.length > 0) {
    console.log(`   Alternative Intents:`);
    routedIntent.alternatives.forEach((alt: any, i: number) => {
      console.log(`     ${i + 1}. ${alt.kind} (${alt.confidence?.toFixed(3)})`);
    });
  }
  
  console.log(`\n🔍 FEATURE ANALYSIS:`);
  if (analysis) {
    const features = analysis.features || {};
    const featureKeys = Object.keys(features).filter(k => features[k] === true);
    console.log(`   Detected Features: ${featureKeys.join(', ') || 'None'}`);
    
    if (analysis.keywords && analysis.keywords.length > 0) {
      console.log(`   Keywords: ${analysis.keywords.join(', ')}`);
    }
    
    if (analysis.cards && analysis.cards.length > 0) {
      console.log(`   Cards Mentioned: ${analysis.cards.join(', ')}`);
    }
  }
  
  console.log(`\n🤖 LLM CLASSIFICATION:`);
  if (debug.semanticRouting) {
    console.log(`   LLM Enabled: ${debug.semanticRouting.enabled}`);
    console.log(`   LLM Confidence: ${debug.semanticRouting.semanticConfidence?.toFixed(3) || 'N/A'}`);
    console.log(`   Final Source: ${debug.semanticRouting.finalSource || 'N/A'}`);
  }
  
  // Check for multi-intent classifier results
  if (analysis?.multiIntentClassification) {
    const llmResult = analysis.multiIntentClassification;
    console.log(`   Multi-Intent Classifier Used: Yes`);
    console.log(`   Overall Confidence: ${llmResult.overallConfidence?.toFixed(3) || 'N/A'}`);
    console.log(`   Is Compound: ${llmResult.isCompound || false}`);
    console.log(`   Classified Intents:`);
    if (llmResult.intents) {
      llmResult.intents.forEach((intent: any, i: number) => {
        console.log(`     ${i + 1}. ${intent.intent} (${intent.confidence?.toFixed(3)}) - ${intent.reason || 'N/A'}`);
      });
    }
    if (llmResult.chainOfThought) {
      console.log(`   Chain of Thought: ${llmResult.chainOfThought.substring(0, 200)}...`);
    }
    if (llmResult.rawResponse) {
      console.log(`   Raw LLM Response: ${llmResult.rawResponse.substring(0, 500)}...`);
    }
  }
  
  // Check if multi-intent classifier was used
  if (modularSystem) {
    console.log(`\n🧩 MODULAR SYSTEM:`);
    console.log(`   Enabled: ${modularSystem.enabled}`);
    console.log(`   Is Compound: ${modularSystem.isCompound}`);
    console.log(`   Compound Pattern: ${modularSystem.compoundPattern || 'N/A'}`);
    if (modularSystem.modulesExecuted) {
      console.log(`   Modules Executed: ${modularSystem.modulesExecuted.join(', ')}`);
    }
  }
  
  // Check routing trace
  if (routedIntent?.routingTrace) {
    console.log(`\n📝 ROUTING TRACE:`);
    routedIntent.routingTrace.forEach((step: any, i: number) => {
      console.log(`   ${i + 1}. ${step.step}: ${JSON.stringify(step.details || {})}`);
    });
  }
  
  console.log(`\n💬 ANSWER:`);
  console.log(`   ${result.answer.substring(0, 300)}${result.answer.length > 300 ? '...' : ''}`);
  
  console.log(`\n📚 CITATIONS:`);
  if (result.citations && result.citations.length > 0) {
    result.citations.forEach((cite: any, i: number) => {
      const rule = typeof cite === 'string' ? cite : cite.rule;
      console.log(`   ${i + 1}. ${rule}`);
    });
  } else {
    console.log(`   None`);
  }
  
  // Check if test would pass
  const actualIntent = routedIntent?.primary?.kind;
  const wouldPass = testCase.expectedIntents.includes(actualIntent);
  
  console.log(`\n✅ TEST RESULT:`);
  console.log(`   Expected: ${testCase.expectedIntents.join(' OR ')}`);
  console.log(`   Actual: ${actualIntent || 'NONE'}`);
  console.log(`   Status: ${wouldPass ? '✅ PASS' : '❌ FAIL'}`);
  
  // Full debug dump
  console.log(`\n🔧 FULL DEBUG DUMP:`);
  console.log(JSON.stringify(debug, null, 2));
  
  return {
    testId: testCase.id,
    passed: wouldPass,
    routedIntent: actualIntent,
    expectedIntents: testCase.expectedIntents,
    confidence: routedIntent?.primary?.confidence,
    debug
  };
}

async function main() {
  console.log('🔬 FAILING TEST ANALYSIS');
  console.log('='.repeat(80));
  
  const results = [];
  
  for (const testCase of FAILING_TEST_CASES) {
    try {
      const result = await analyzeTest(testCase);
      results.push(result);
      
      // Small delay between tests
      await new Promise(resolve => setTimeout(resolve, 1000));
    } catch (error) {
      console.error(`\n❌ ERROR analyzing ${testCase.id}:`, error);
      results.push({
        testId: testCase.id,
        passed: false,
        error: String(error)
      });
    }
  }
  
  console.log(`\n\n${'='.repeat(80)}`);
  console.log('📊 SUMMARY');
  console.log(`${'='.repeat(80)}`);
  
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  
  console.log(`Total Tests: ${results.length}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  
  console.log(`\n❌ FAILING TESTS:`);
  results.filter(r => !r.passed).forEach(r => {
    console.log(`   ${r.testId}: Expected ${r.expectedIntents?.join(' OR ')}, Got ${r.routedIntent || 'NONE'} (confidence: ${r.confidence?.toFixed(3) || 'N/A'})`);
  });
}

main().catch(console.error);

