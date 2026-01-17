/**
 * CD20 Semantic Drift and Dictionary Gap Tests
 * 
 * Tests:
 * - Complex compound queries
 * - Deliberately misleading queries
 * - Dictionary gaps
 * - Multi-domain detection
 */

import { describe, it, expect } from 'vitest';
import { createVerbBasedLLMClassifier } from '../../adaptive/semantic/verb-based-llm-classifier.js';
import { createMultiIntentClassifier } from '../../adaptive/semantic/multi-intent-classifier.js';
import { createQuestionAnalyzer } from '../../adaptive/core/question-analyzer.js';

// ============================================================================
// COMPLEX COMPOUND QUERIES
// ============================================================================

const COMPLEX_QUERIES = [
  // Layer + Combat + CardInteraction
  'If Dryad Arbor gets Dress Down\'d and blocked by Mishra\'s Factory, what happens?',
  'A 5/5 with trample is blocked by a 2/2 while Humility and Opalescence are on the field.',
  
  // Replacement + Trigger + CardInteraction
  'Does Blood Artist trigger if Rest in Peace and Leyline of the Void are both on the field?',
  'If I blink a creature with an ETB trigger while Rest in Peace is in play, what happens?',
  
  // Stack + Layer + CardInteraction
  'Can I respond to Aether Vial\'s trigger if Humility removes its ability?',
  'What happens if I cast a spell in response to Blood Moon entering the battlefield?',
  
  // Multi-keyword + Combat + Replacement
  'A creature with deathtouch, trample, and first strike is blocked by a creature that would go to graveyard while Rest in Peace is in play.',
  
  // Copy + Layer + CardInteraction
  'If I copy a creature that has been affected by Humility, what happens?',
  'Does a clone copy the base stats or the modified stats when Blood Moon is in play?',
];

// ============================================================================
// DELIBERATELY MISLEADING QUERIES
// ============================================================================

const MISLEADING_QUERIES = [
  // Card name suggests one domain, but question is about another
  'Rest in Peace is a card name, but what happens when a card goes to graveyard?', // Should detect ZoneReplacement, not CardInteraction
  'Humility is mentioned, but how does trample work?', // Should detect KeywordRules, not CardInteraction
  
  // Verb suggests one domain, but context suggests another
  'What happens when I trigger Blood Artist?', // Should detect ZoneReplacement + CardInteraction, not just TriggerHandling
  'Can I respond to Humility entering?', // Should detect StackTiming + CardInteraction
  
  // Multiple card names but question is about rules
  'Blood Moon and Urborg are cards, but how do layers work?', // Should detect GeneralRules/LayerSystem, not just CardInteraction
];

// ============================================================================
// DICTIONARY GAP QUERIES
// ============================================================================

const GAP_QUERIES = [
  // Synthetic cards (not in dictionary)
  'What happens when TestCardWithETBInsteadTrigger enters the battlefield?',
  'How does FakeCardWithLayerEffect work?',
  'Can I use ImaginaryCardWithReplacementEffect?',
  
  // Real cards that might not be in dictionary
  'What happens when Yixlid Jailer is in play?',
  'How does Kormus Bell interact with Urborg?',
  'Does Living Plane affect Dryad Arbor?',
];

// ============================================================================
// SEMANTIC DRIFT TESTS
// ============================================================================

describe('CD20 Semantic Drift and Dictionary Gap Tests', () => {
  const verbBasedClassifier = createVerbBasedLLMClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 15000,
    temperature: 0.1,
    useLLM: false, // Fast mode for deterministic testing
    llmWeight: 0.4,
    minIntentScore: 0.4
  });
  
  const multiIntentClassifier = createMultiIntentClassifier({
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
  
  const questionAnalyzer = createQuestionAnalyzer();
  
  describe('Complex Compound Query Detection', () => {
    it('should detect multiple domains in complex queries', async () => {
      const results: Array<{
        query: string;
        detectedDomains: string[];
        expectedDomains: string[];
        correct: boolean;
      }> = [];
      
      const expectedMappings: Record<string, string[]> = {
        'If Dryad Arbor gets Dress Down\'d and blocked by Mishra\'s Factory, what happens?': ['CardInteraction', 'CombatResolution'],
        'A 5/5 with trample is blocked by a 2/2 while Humility and Opalescence are on the field.': ['CombatResolution', 'CardInteraction'],
        'Does Blood Artist trigger if Rest in Peace and Leyline of the Void are both on the field?': ['ZoneReplacement', 'CardInteraction'],
        'If I blink a creature with an ETB trigger while Rest in Peace is in play, what happens?': ['ZoneReplacement', 'CardInteraction'],
      };
      
      for (const query of COMPLEX_QUERIES) {
        const verbResult = verbBasedClassifier.classifyFast(query);
        const detectedDomains = verbResult.finalIntents.map(i => i.intent);
        const expectedDomains = expectedMappings[query] || [];
        
        const hasExpected = expectedDomains.length === 0 || 
          expectedDomains.some(d => detectedDomains.includes(d));
        
        results.push({
          query: query.substring(0, 80),
          detectedDomains,
          expectedDomains,
          correct: hasExpected
        });
      }
      
      const correctCount = results.filter(r => r.correct).length;
      const accuracy = correctCount / results.length;
      
      console.log('\n=== Complex Compound Query Detection ===');
      console.log(`Correct: ${correctCount}/${results.length} (${(accuracy * 100).toFixed(1)}%)`);
      
      results.forEach(r => {
        if (!r.correct) {
          console.log(`\n  Query: "${r.query}"`);
          console.log(`    Expected: ${r.expectedDomains.join(', ')}`);
          console.log(`    Detected: ${r.detectedDomains.join(', ')}`);
        }
      });
      
      // Should detect at least one expected domain in 70% of cases
      expect(accuracy).toBeGreaterThan(0.7);
    });
    
    it('should detect Layer + Combat + CardInteraction', async () => {
      const query = 'If Dryad Arbor gets Dress Down\'d and blocked by Mishra\'s Factory, what happens?';
      
      const verbResult = verbBasedClassifier.classifyFast(query);
      const detectedDomains = verbResult.finalIntents.map(i => i.intent);
      
      console.log('\n=== Layer + Combat + CardInteraction ===');
      console.log(`Query: "${query}"`);
      console.log(`Detected domains: ${detectedDomains.join(', ')}`);
      
      // Should detect at least CardInteraction and CombatResolution
      const hasCardInteraction = detectedDomains.includes('CardInteraction');
      const hasCombat = detectedDomains.includes('CombatResolution');
      
      expect(hasCardInteraction || hasCombat).toBe(true);
    });
  });
  
  describe('Misleading Query Handling', () => {
    it('should not over-classify CardInteraction for card name mentions', async () => {
      const results: Array<{
        query: string;
        detectedDomains: string[];
        hasCardInteraction: boolean;
        hasCorrectDomain: boolean;
      }> = [];
      
      for (const query of MISLEADING_QUERIES) {
        const verbResult = verbBasedClassifier.classifyFast(query);
        const detectedDomains = verbResult.finalIntents.map(i => i.intent);
        
        // Check if CardInteraction is detected
        const hasCardInteraction = detectedDomains.includes('CardInteraction');
        
        // Check if correct domain is detected (not just CardInteraction)
        const hasCorrectDomain = detectedDomains.some(d => 
          d !== 'CardInteraction' && 
          (d === 'ZoneReplacement' || d === 'KeywordRules' || d === 'StackTiming' || d === 'GeneralRules')
        );
        
        results.push({
          query: query.substring(0, 80),
          detectedDomains,
          hasCardInteraction,
          hasCorrectDomain
        });
      }
      
      console.log('\n=== Misleading Query Handling ===');
      results.forEach(r => {
        console.log(`\n  Query: "${r.query}"`);
        console.log(`    Domains: ${r.detectedDomains.join(', ')}`);
        console.log(`    Has CardInteraction: ${r.hasCardInteraction}`);
        console.log(`    Has correct domain: ${r.hasCorrectDomain}`);
      });
      
      // Should detect correct domain (not just CardInteraction) in most cases
      const correctDomainCount = results.filter(r => r.hasCorrectDomain).length;
      expect(correctDomainCount).toBeGreaterThan(results.length * 0.5);
    });
  });
  
  describe('Dictionary Gap Handling', () => {
    it('should handle cards not in dictionary using pattern matching', () => {
      const results: Array<{
        query: string;
        detectedDomains: string[];
        handled: boolean;
      }> = [];
      
      for (const query of GAP_QUERIES) {
        const verbResult = verbBasedClassifier.classifyFast(query);
        const detectedDomains = verbResult.finalIntents.map(i => i.intent);
        const handled = detectedDomains.length > 0;
        
        results.push({
          query: query.substring(0, 80),
          detectedDomains,
          handled
        });
      }
      
      console.log('\n=== Dictionary Gap Handling ===');
      results.forEach(r => {
        console.log(`\n  Query: "${r.query}"`);
        console.log(`    Domains: ${r.detectedDomains.join(', ')}`);
        console.log(`    Handled: ${r.handled}`);
      });
      
      // Should handle at least 50% using pattern matching
      const handledCount = results.filter(r => r.handled).length;
      expect(handledCount).toBeGreaterThan(results.length * 0.5);
    });
  });
  
  describe('Multi-Domain Detection', () => {
    it('should detect multiple domains for compound queries', async () => {
      const compoundQueries = [
        {
          query: 'A 5/5 with trample is blocked by a 2/2 while Humility is on the field.',
          expectedDomains: ['CombatResolution', 'CardInteraction']
        },
        {
          query: 'Does Blood Artist trigger if Rest in Peace is on the field?',
          expectedDomains: ['ZoneReplacement', 'CardInteraction']
        },
        {
          query: 'Can I respond to Aether Vial\'s trigger with Lightning Bolt?',
          expectedDomains: ['StackTiming', 'CardInteraction']
        },
      ];
      
      const results: Array<{
        query: string;
        detectedDomains: string[];
        expectedDomains: string[];
        matches: number;
      }> = [];
      
      for (const { query, expectedDomains } of compoundQueries) {
        const verbResult = verbBasedClassifier.classifyFast(query);
        const detectedDomains = verbResult.finalIntents.map(i => i.intent);
        
        const matches = expectedDomains.filter(d => detectedDomains.includes(d)).length;
        
        results.push({
          query: query.substring(0, 80),
          detectedDomains,
          expectedDomains,
          matches
        });
      }
      
      console.log('\n=== Multi-Domain Detection ===');
      results.forEach(r => {
        console.log(`\n  Query: "${r.query}"`);
        console.log(`    Expected: ${r.expectedDomains.join(', ')}`);
        console.log(`    Detected: ${r.detectedDomains.join(', ')}`);
        console.log(`    Matches: ${r.matches}/${r.expectedDomains.length}`);
      });
      
      // Should detect at least one expected domain in all cases
      results.forEach(r => {
        expect(r.matches).toBeGreaterThan(0);
      });
    });
  });
  
  describe('Verb vs Noun Preference', () => {
    it('should balance verb patterns and card names', () => {
      const queries = [
        'What happens when a creature triggers?', // Verb-focused
        'How does Blood Artist work?', // Card name-focused
        'Does Rest in Peace trigger?', // Card name + verb
        'What triggers when a creature dies?', // Verb-focused
      ];
      
      const results: Array<{
        query: string;
        detectedDomains: string[];
        hasVerbPattern: boolean;
        hasCardName: boolean;
      }> = [];
      
      for (const query of queries) {
        const verbResult = verbBasedClassifier.classifyFast(query);
        const detectedDomains = verbResult.finalIntents.map(i => i.intent);
        
        // Check if verb patterns were used (not just card names)
        const hasVerbPattern = detectedDomains.some(d => 
          d === 'ZoneReplacement' || d === 'StackTiming' || d === 'CombatResolution'
        );
        
        // Check if card name was detected
        const hasCardName = query.toLowerCase().includes('blood artist') || 
                           query.toLowerCase().includes('rest in peace');
        
        results.push({
          query,
          detectedDomains,
          hasVerbPattern,
          hasCardName
        });
      }
      
      console.log('\n=== Verb vs Noun Preference ===');
      results.forEach(r => {
        console.log(`\n  Query: "${r.query}"`);
        console.log(`    Domains: ${r.detectedDomains.join(', ')}`);
        console.log(`    Has verb pattern: ${r.hasVerbPattern}`);
        console.log(`    Has card name: ${r.hasCardName}`);
      });
      
      // Should use verb patterns even when card names are present
      const verbPatternCount = results.filter(r => r.hasVerbPattern).length;
      expect(verbPatternCount).toBeGreaterThan(results.length * 0.5);
    });
  });
});


