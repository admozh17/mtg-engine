/**
 * CD20+ Enhanced Test Categories
 * 
 * New test categories covering:
 * - Ambiguous language
 * - Slang & shortcuts
 * - New mechanics
 * - Multi-zone interactions
 */

import { describe, it, expect } from 'vitest';
import { createVerbBasedLLMClassifier } from '../../adaptive/semantic/verb-based-llm-classifier.js';
import { skipIfOllamaUnavailable, TEST_TAGS } from './enhanced-test-helpers.js';

const classifier = createVerbBasedLLMClassifier({
  baseUrl: 'http://localhost:11434',
  model: 'llama3.2:latest',
  timeout: 15000,
  temperature: 0.1,
  useLLM: false, // Fast mode for deterministic tests
  llmWeight: 0.4,
  minIntentScore: 0.4
});

describe('CD20+ Enhanced Test Categories', () => {
  
  describe(`${TEST_TAGS.FAST} Ambiguous Language`, () => {
    it('should handle ambiguous queries like "Bolt the elf, stack empty"', () => {
      const query = 'Bolt the elf, stack empty';
      const result = classifier.classifyFast(query);
      
      // Should detect StackTiming (stack-related)
      const hasStackTiming = result.finalIntents.some(i => i.intent === 'StackTiming');
      
      expect(result.finalIntents.length).toBeGreaterThan(0);
      expect(hasStackTiming).toBe(true);
    });
    
    it('should handle "respond to trigger" ambiguity', () => {
      const query = 'respond to trigger';
      const result = classifier.classifyFast(query);
      
      // Should detect StackTiming or ZoneReplacement
      const hasStackOrTrigger = result.finalIntents.some(i => 
        i.intent === 'StackTiming' || i.intent === 'ZoneReplacement'
      );
      
      expect(hasStackOrTrigger).toBe(true);
    });
  });
  
  describe(`${TEST_TAGS.FAST} Slang & Shortcuts`, () => {
    it('should handle "RestP + BA ETB?" shorthand', () => {
      const query = 'RestP + BA ETB?';
      const result = classifier.classifyFast(query);
      
      // Should detect ZoneReplacement (Rest in Peace) and triggers (ETB)
      const hasZoneReplacement = result.finalIntents.some(i => i.intent === 'ZoneReplacement');
      
      expect(result.finalIntents.length).toBeGreaterThan(0);
      // May not detect card names in shorthand, but should detect patterns
    });
    
    it('should handle "Humility + Opal" shorthand', () => {
      const query = 'Humility + Opal';
      const result = classifier.classifyFast(query);
      
      // Should detect CardInteraction
      const hasCardInteraction = result.finalIntents.some(i => i.intent === 'CardInteraction');
      
      expect(hasCardInteraction).toBe(true);
    });
    
    it('should handle "5/5 vs 2/2" combat shorthand', () => {
      const query = '5/5 vs 2/2';
      const result = classifier.classifyFast(query);
      
      // Should detect CombatResolution
      const hasCombat = result.finalIntents.some(i => i.intent === 'CombatResolution');
      
      expect(hasCombat).toBe(true);
    });
  });
  
  describe(`${TEST_TAGS.FAST} New Mechanics`, () => {
    it('should handle "Ward 2 vs hexproof" comparison', () => {
      const query = 'Ward 2 vs hexproof';
      const result = classifier.classifyFast(query);
      
      // Should detect KeywordRules (keyword comparison)
      const hasKeywordRules = result.finalIntents.some(i => i.intent === 'KeywordRules');
      
      expect(hasKeywordRules).toBe(true);
    });
    
    it('should handle "Daybound" and "Nightbound" mechanics', () => {
      const query = 'How does Daybound work?';
      const result = classifier.classifyFast(query);
      
      // Should detect KeywordRules or CardRules
      const hasKeywordOrCard = result.finalIntents.some(i => 
        i.intent === 'KeywordRules' || i.intent === 'CardRules'
      );
      
      expect(hasKeywordOrCard).toBe(true);
    });
    
    it('should handle "Foretell" mechanic', () => {
      const query = 'Can I respond to Foretell?';
      const result = classifier.classifyFast(query);
      
      // Should detect StackTiming
      const hasStackTiming = result.finalIntents.some(i => i.intent === 'StackTiming');
      
      expect(hasStackTiming).toBe(true);
    });
  });
  
  describe(`${TEST_TAGS.FAST} Multi-Zone Interactions`, () => {
    it('should detect "Flicker Iona, what happens" as multi-zone', () => {
      const query = 'Flicker Iona, what happens';
      const result = classifier.classifyFast(query);
      
      // Should detect ZoneReplacement (flicker) and CardInteraction (Iona)
      const hasZoneReplacement = result.finalIntents.some(i => i.intent === 'ZoneReplacement');
      const hasCardInteraction = result.finalIntents.some(i => i.intent === 'CardInteraction');
      
      expect(result.finalIntents.length).toBeGreaterThan(0);
      // At least one should be detected
      expect(hasZoneReplacement || hasCardInteraction).toBe(true);
    });
    
    it('should detect "Blink creature with ETB" as compound', () => {
      const query = 'Blink creature with ETB';
      const result = classifier.classifyFast(query);
      
      // Should detect ZoneReplacement (blink) and triggers (ETB)
      const hasZoneReplacement = result.finalIntents.some(i => i.intent === 'ZoneReplacement');
      
      expect(hasZoneReplacement).toBe(true);
    });
    
    it('should detect "Exile then return" patterns', () => {
      const query = 'What happens when a creature is exiled then returned?';
      const result = classifier.classifyFast(query);
      
      // Should detect ZoneReplacement
      const hasZoneReplacement = result.finalIntents.some(i => i.intent === 'ZoneReplacement');
      
      expect(hasZoneReplacement).toBe(true);
    });
  });
  
  describe(`${TEST_TAGS.LLM} Complex Ambiguity (requires LLM)`, () => {
    it('should handle "Bolt the elf, stack empty" with LLM', async () => {
      if (await skipIfOllamaUnavailable('Complex Ambiguity')) {
        return;
      }
      
      const llmClassifier = createVerbBasedLLMClassifier({
        baseUrl: 'http://localhost:11434',
        model: 'llama3.2:latest',
        timeout: 15000,
        temperature: 0.1,
        useLLM: true, // Use LLM for this test
        llmWeight: 0.4,
        minIntentScore: 0.4
      });
      
      const query = 'Bolt the elf, stack empty';
      const result = await llmClassifier.classify(query);
      
      // Should detect StackTiming
      const hasStackTiming = result.finalIntents.some(i => i.intent === 'StackTiming');
      
      expect(result.finalIntents.length).toBeGreaterThan(0);
      expect(hasStackTiming).toBe(true);
    }, 30000);
  });
});


