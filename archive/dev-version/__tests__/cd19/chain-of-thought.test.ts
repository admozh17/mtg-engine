/**
 * Chain-of-Thought Test Harness
 * 
 * Tests that validate LLM provides reasoning when classifying questions.
 * Ensures chain-of-thought is actually being used, not just requested.
 */

import { describe, it, expect } from 'vitest';
import { createMultiIntentClassifier } from '../../adaptive/semantic/multi-intent-classifier.js';
import { IntentKind } from '../../adaptive/core/types.js';

describe('Chain-of-Thought Validation', () => {
  const classifier = createMultiIntentClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 20000,
    temperature: 0.1,
    enableChainOfThought: true,
    enableFewShot: true,
    enableContextInjection: true,
    minIntentConfidence: 0.3
  });

  const TEST_CASES = [
    {
      question: "What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?",
      expectedTerms: ['power', 'toughness', 'keyword', 'combat'],
      expectedIntents: ['CombatResolution', 'KeywordRules'],
      description: "Should mention P/T and keywords in reasoning"
    },
    {
      question: "If I respond to Aether Vial's trigger with Lightning Bolt, what resolves first?",
      expectedTerms: ['stack', 'resolve', 'priority', 'trigger'],
      expectedIntents: ['StackTiming'],
      description: "Should mention stack mechanics in reasoning"
    },
    {
      question: "What happens if a card would go to the graveyard while Rest in Peace is on the battlefield?",
      expectedTerms: ['replacement', 'exile', 'graveyard'],
      expectedIntents: ['ZoneReplacement'],
      description: "Should mention replacement effects in reasoning"
    },
    {
      question: "A 5/5 with trample is blocked by a 2/2 while Humility is on the field. What happens?",
      expectedTerms: ['layer', 'power', 'toughness', 'combat'],
      expectedIntents: ['CardInteraction', 'CombatResolution'],
      description: "Should mention layers and combat in reasoning"
    }
  ];

  TEST_CASES.forEach((testCase, index) => {
    it(`Test ${index + 1}: ${testCase.description}`, async () => {
      const result = await classifier.classify(testCase.question);
      
      // Validate chain-of-thought is present
      expect(result.chainOfThought).toBeDefined();
      expect(result.chainOfThought?.length).toBeGreaterThan(0);
      
      const cotLower = result.chainOfThought!.toLowerCase();
      
      // Validate expected terms are mentioned in reasoning
      for (const term of testCase.expectedTerms) {
        expect(cotLower).toContain(term.toLowerCase());
      }
      
      // Validate expected intents are classified
      const classifiedIntents = result.intents.map(i => i.intent);
      for (const expectedIntent of testCase.expectedIntents) {
        expect(classifiedIntents).toContain(expectedIntent);
      }
      
      // Validate reasoning explains the classification
      expect(result.chainOfThought).toMatch(/because|since|due to|indicates|triggers|suggests/i);
      
      // Log for debugging
      console.log(`\n=== Test ${index + 1}: ${testCase.description} ===`);
      console.log(`Question: ${testCase.question}`);
      console.log(`Chain of Thought: ${result.chainOfThought}`);
      console.log(`Classified Intents: ${classifiedIntents.join(', ')}`);
      console.log(`Expected Terms Found: ${testCase.expectedTerms.filter(t => cotLower.includes(t.toLowerCase())).join(', ')}`);
    }, 30000);
  });

  it('should include reasoning terms when classifying compound queries', async () => {
    const question = "A 1/1 with deathtouch and trample is blocked by a 3/3 with protection from green, and Humility is on the field. What happens?";
    
    const result = await classifier.classify(question);
    
    expect(result.chainOfThought).toBeDefined();
    const cotLower = result.chainOfThought!.toLowerCase();
    
    // Should mention multiple domains
    const domainTerms = ['combat', 'keyword', 'layer', 'protection', 'humility'];
    const foundTerms = domainTerms.filter(term => cotLower.includes(term));
    
    expect(foundTerms.length).toBeGreaterThanOrEqual(2);
    
    // Should be compound
    expect(result.isCompound).toBe(true);
    expect(result.intents.length).toBeGreaterThan(1);
    
    console.log(`\n=== Compound Query Test ===`);
    console.log(`Chain of Thought: ${result.chainOfThought}`);
    console.log(`Found Domain Terms: ${foundTerms.join(', ')}`);
    console.log(`Intents: ${result.intents.map(i => `${i.intent} (${i.confidence.toFixed(2)})`).join(', ')}`);
  }, 30000);

  it('should validate reasoning mentions specific routing signals', async () => {
    const question = "If my 2/2 blocks a 3/3, what happens?";
    
    const result = await classifier.classify(question);
    
    expect(result.chainOfThought).toBeDefined();
    const cotLower = result.chainOfThought!.toLowerCase();
    
    // Should mention P/T or combat
    const hasCombatSignal = /power|toughness|p\/t|\d+\/\d+|combat|block/i.test(cotLower);
    expect(hasCombatSignal).toBe(true);
    
    // Should route to CombatResolution
    expect(result.intents.some(i => i.intent === 'CombatResolution')).toBe(true);
    
    console.log(`\n=== Signal Detection Test ===`);
    console.log(`Chain of Thought: ${result.chainOfThought}`);
    console.log(`Has Combat Signal: ${hasCombatSignal}`);
  }, 30000);
});


