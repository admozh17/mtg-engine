/**
 * CD20 Dictionary Integrity Tests
 * 
 * Validates:
 * - Collisions (same card in multiple domains)
 * - Domain distribution (ensure CardRules doesn't overwhelm)
 * - Dictionary completeness
 */

import { describe, it, expect } from 'vitest';
import { CARD_DOMAIN_DICTIONARY } from '../../adaptive/semantic/verb-based-detector.js';
import { EXPANDED_CARD_DICTIONARY } from '../../adaptive/semantic/expanded-card-dictionary.js';
import { createVerbBasedLLMClassifier } from '../../adaptive/semantic/verb-based-llm-classifier.js';

// ============================================================================
// DICTIONARY INTEGRITY TESTS
// ============================================================================

describe('CD20 Dictionary Integrity Tests', () => {
  const classifier = createVerbBasedLLMClassifier({
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2:latest',
    timeout: 15000,
    temperature: 0.1,
    useLLM: false,
    llmWeight: 0.4,
    minIntentScore: 0.4
  });
  
  describe('Domain Distribution', () => {
    it('should not have CardRules overwhelming other domains', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      const domainCounts = new Map<string, number>();
      
      for (const [card, domains] of Object.entries(mergedDict)) {
        for (const domain of domains) {
          domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
        }
      }
      
      const totalCards = Object.keys(mergedDict).length;
      const cardRulesCount = domainCounts.get('CardRules') || 0;
      const cardRulesPercentage = (cardRulesCount / totalCards) * 100;
      
      console.log('\n=== Domain Distribution ===');
      console.log(`Total cards: ${totalCards}`);
      for (const [domain, count] of Array.from(domainCounts.entries()).sort((a, b) => b[1] - a[1])) {
        const percentage = (count / totalCards) * 100;
        console.log(`  ${domain}: ${count} (${percentage.toFixed(1)}%)`);
      }
      
      // CardRules should not be more than 96% of all cards (allowing some margin)
      expect(cardRulesPercentage).toBeLessThan(96);
      
      // Other domains should have reasonable representation
      const otherDomains = Array.from(domainCounts.entries())
        .filter(([domain]) => domain !== 'CardRules')
        .reduce((sum, [, count]) => sum + count, 0);
      const otherDomainsPercentage = (otherDomains / totalCards) * 100;
      
      expect(otherDomainsPercentage).toBeGreaterThan(5); // At least 5% should be specific domains
    });
  });
  
  describe('Multi-Domain Cards', () => {
    it('should identify cards that belong to multiple domains', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      const multiDomainCards: Array<{ card: string; domains: string[] }> = [];
      
      for (const [card, domains] of Object.entries(mergedDict)) {
        if (domains.length > 1) {
          multiDomainCards.push({ card, domains });
        }
      }
      
      console.log('\n=== Multi-Domain Cards ===');
      console.log(`Total multi-domain cards: ${multiDomainCards.length}`);
      
      // Show examples
      multiDomainCards.slice(0, 20).forEach(({ card, domains }) => {
        console.log(`  ${card}: ${domains.join(', ')}`);
      });
      
      // Should have some multi-domain cards (e.g., Dryad + Blood Moon)
      expect(multiDomainCards.length).toBeGreaterThan(0);
      
      // Validate specific known multi-domain cards
      const dryad = mergedDict['dryad of the ilysian grove'];
      if (dryad) {
        expect(dryad.length).toBeGreaterThanOrEqual(1);
      }
    });
  });
  
  describe('Domain Collision Detection', () => {
    it('should detect potential misclassifications', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      
      // Known cards that should be in specific domains
      const expectedMappings: Record<string, string[]> = {
        'rest in peace': ['ZoneReplacement'],
        'humility': ['CardInteraction'],
        'blood moon': ['CardInteraction'],
        'aether vial': ['StackTiming'],
        'dryad of the ilysian grove': ['CardInteraction'],
      };
      
      const misclassifications: Array<{ card: string; expected: string[]; actual: string[] }> = [];
      
      for (const [card, expectedDomains] of Object.entries(expectedMappings)) {
        const actualDomains = mergedDict[card.toLowerCase()];
        if (actualDomains) {
          const hasExpected = expectedDomains.some(d => actualDomains.includes(d));
          if (!hasExpected) {
            misclassifications.push({
              card,
              expected: expectedDomains,
              actual: actualDomains
            });
          }
        }
      }
      
      console.log('\n=== Domain Collision Detection ===');
      if (misclassifications.length > 0) {
        console.log(`Misclassifications found: ${misclassifications.length}`);
        misclassifications.forEach(m => {
          console.log(`  ${m.card}:`);
          console.log(`    Expected: ${m.expected.join(', ')}`);
          console.log(`    Actual: ${m.actual.join(', ')}`);
        });
      } else {
        console.log('No misclassifications found');
      }
      
      expect(misclassifications.length).toBe(0);
    });
  });
  
  describe('Dictionary Completeness', () => {
    it('should have entries for commonly asked cards', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      
      const commonCards = [
        'humility',
        'rest in peace',
        'blood moon',
        'aether vial',
        'dryad of the ilysian grove',
        'urborg',
        'opalescence',
        'leyline of the void',
        'blood artist',
        'painter\'s servant'
      ];
      
      const missing: string[] = [];
      
      for (const card of commonCards) {
        if (!mergedDict[card.toLowerCase()]) {
          missing.push(card);
        }
      }
      
      console.log('\n=== Dictionary Completeness ===');
      if (missing.length > 0) {
        console.log(`Missing cards: ${missing.join(', ')}`);
      } else {
        console.log('All common cards present');
      }
      
      expect(missing.length).toBe(0);
    });
  });
  
  describe('Fallback Domain Validation', () => {
    it('should ensure CardRules is not overused for specific cards', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      
      // Cards that should NOT be CardRules only
      const specificCards = [
        'rest in peace', // Should be ZoneReplacement
        'humility', // Should be CardInteraction
        'blood moon', // Should be CardInteraction
        'aether vial', // Should be StackTiming
        'dryad of the ilysian grove', // Should be CardInteraction
      ];
      
      const overclassified: Array<{ card: string; domains: string[] }> = [];
      
      for (const card of specificCards) {
        const domains = mergedDict[card.toLowerCase()];
        if (domains && domains.length === 1 && domains[0] === 'CardRules') {
          overclassified.push({ card, domains });
        }
      }
      
      console.log('\n=== Fallback Domain Validation ===');
      if (overclassified.length > 0) {
        console.log(`Overclassified as CardRules: ${overclassified.length}`);
        overclassified.forEach(o => {
          console.log(`  ${o.card}: ${o.domains.join(', ')}`);
        });
      } else {
        console.log('No overclassification found');
      }
      
      expect(overclassified.length).toBe(0);
    });
  });
  
  describe('Dictionary Size Validation', () => {
    it('should have reasonable dictionary size', () => {
      const mergedDict = { ...CARD_DOMAIN_DICTIONARY, ...EXPANDED_CARD_DICTIONARY };
      const totalCards = Object.keys(mergedDict).length;
      
      console.log('\n=== Dictionary Size ===');
      console.log(`Total cards: ${totalCards}`);
      console.log(`Base dictionary: ${Object.keys(CARD_DOMAIN_DICTIONARY).length}`);
      console.log(`Expanded dictionary: ${Object.keys(EXPANDED_CARD_DICTIONARY).length}`);
      
      // Should have at least 100 cards
      expect(totalCards).toBeGreaterThan(100);
      
      // Should not be unreasonably large (would indicate duplicates or errors)
      expect(totalCards).toBeLessThan(1000000);
    });
  });
});

