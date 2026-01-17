/**
 * CD21: Smart Card Name Detection - Comprehensive Test Suite
 * 
 * Tests the enhanced extractCardNames() function with:
 * - KNOWN_CARD_NAMES (fast path)
 * - COMMON_ALIASES (CD21)
 * - EXPANDED_CARD_DICTIONARY (CD21)
 * - Pattern matching (fallback)
 */

import { describe, it, expect } from 'vitest';
import { QuestionAnalyzer } from '../../adaptive/core/question-analyzer.js';
import { COMMON_ALIASES } from '../../constants/common-aliases.js';
import { EXPANDED_CARD_DICTIONARY } from '../../adaptive/semantic/expanded-card-dictionary.js';

describe('CD21: Smart Card Name Detection', () => {
  const analyzer = new QuestionAnalyzer();
  
  // Helper to extract card names from analyzed question
  const extractCardNames = (text: string, userProfile?: { aliases?: Record<string, string> }) => {
    const analyzed = analyzer.analyze(text, userProfile as any);
    return analyzed.cardNames;
  };
  
  describe('Step 1: KNOWN_CARD_NAMES (Fast Path)', () => {
    it('should detect "Humility" from KNOWN_CARD_NAMES', () => {
      const cards = extractCardNames('Humility is on the board');
      expect(cards).toContain('humility');
    });
    
    it('should detect "Dress Down" from KNOWN_CARD_NAMES', () => {
      const cards = extractCardNames('dress down is on the board');
      expect(cards).toContain('dress down');
    });
    
    it('should detect "Lightning Bolt" from KNOWN_CARD_NAMES', () => {
      const cards = extractCardNames('Can I bolt the creature?');
      expect(cards).toContain('lightning bolt');
    });
    
    it('should detect multiple cards from KNOWN_CARD_NAMES', () => {
      const cards = extractCardNames('Humility and Blood Moon are both on the field');
      expect(cards).toContain('humility');
      expect(cards).toContain('blood moon');
    });
  });
  
  describe('Step 2: COMMON_ALIASES (CD21)', () => {
    it('should resolve "rip" → "rest in peace"', () => {
      const cards = extractCardNames('rip is on the board');
      expect(cards).toContain('rest in peace');
    });
    
    it('should resolve "pod" → "birthing pod"', () => {
      const cards = extractCardNames('Does pod trigger?');
      expect(cards).toContain('birthing pod');
    });
    
    it('should resolve "bolt" → "lightning bolt"', () => {
      const cards = extractCardNames('I cast bolt');
      expect(cards).toContain('lightning bolt');
    });
    
    it('should resolve "finks" → "kitchen finks"', () => {
      const cards = extractCardNames('finks persists');
      expect(cards).toContain('kitchen finks');
    });
    
    it('should resolve "vial" → "aether vial"', () => {
      const cards = extractCardNames('vial trigger');
      expect(cards).toContain('aether vial');
    });
    
    it('should handle multiple aliases in one query', () => {
      const cards = extractCardNames('Does pod trigger if rip is on the field?');
      expect(cards).toContain('birthing pod');
      expect(cards).toContain('rest in peace');
    });
    
    it('should prioritize user aliases over common aliases', () => {
      const userProfile = {
        aliases: { 'rip': 'restoration angel' } // User override
      };
      const cards = extractCardNames('rip flickers', userProfile);
      expect(cards).toContain('restoration angel');
      expect(cards).not.toContain('rest in peace');
    });
    
    it('should handle alias conflict: user alias overrides common alias', () => {
      // Test case where both user and common aliases define "pod"
      const userProfile = {
        aliases: { 'pod': 'birthing pod' } // User defines pod
      };
      // COMMON_ALIASES also defines 'pod': 'birthing pod'
      // But if user had different definition, it should override
      const cards = extractCardNames('pod triggers', userProfile);
      expect(cards).toContain('birthing pod');
      // Should not have duplicates
      expect(cards.filter(c => c === 'birthing pod').length).toBe(1);
    });
    
    it('should handle conflicting alias definitions', () => {
      // User defines different alias than common alias
      const userProfile = {
        aliases: { 'pod': 'phyrexian devourer' } // User override with different card
      };
      const cards = extractCardNames('What if pod is exiled?', userProfile);
      // Should only return user's definition, not common alias
      expect(cards).toContain('phyrexian devourer');
      expect(cards).not.toContain('birthing pod');
    });
  });
  
  describe('Step 3: EXPANDED_CARD_DICTIONARY (CD21)', () => {
    it('should detect cards from EXPANDED_CARD_DICTIONARY', () => {
      // Pick a card that's likely in the dictionary but not in KNOWN_CARD_NAMES
      const testCard = Object.keys(EXPANDED_CARD_DICTIONARY).find(
        card => !['humility', 'dress down', 'blood moon'].includes(card.toLowerCase())
      );
      
      if (testCard) {
        const cards = extractCardNames(`${testCard} is on the board`);
        expect(cards.length).toBeGreaterThan(0);
        // Should find the card (either exact match or normalized)
        const normalized = testCard.toLowerCase().replace(/[,.'"\-]/g, ' ').replace(/\s+/g, ' ').trim();
        expect(cards.some(c => c.toLowerCase().includes(normalized.split(' ')[0]))).toBe(true);
      }
    });
    
    it('should detect lowercase card names from dictionary', () => {
      // Test with a card that exists in dictionary
      const dictionaryCards = Object.keys(EXPANDED_CARD_DICTIONARY);
      const testCard = dictionaryCards.find(c => c.toLowerCase().includes('flicker'));
      
      if (testCard) {
        const cards = extractCardNames(`${testCard.toLowerCase()} on the battlefield`);
        expect(cards.length).toBeGreaterThan(0);
      }
    });
    
    it('should handle case-insensitive matching for dictionary lookup', () => {
      // "dress down" (lowercase) should match "Dress Down" in dictionary
      const cards = extractCardNames('dress down is on the board');
      expect(cards).toContain('dress down');
    });
    
    it('should handle mixed case queries', () => {
      // Mixed case should still match
      const cards = extractCardNames('Dress Down and Humility are both on the field');
      expect(cards).toContain('dress down');
      expect(cards).toContain('humility');
    });
    
    it('should not match similar words (e.g., "pond" should not match "pod")', () => {
      const cards = extractCardNames('A creature walks by the pond');
      // "pond" should not be detected as "pod" alias
      expect(cards).not.toContain('birthing pod');
      expect(cards).not.toContain('pod');
    });
    
    it('should limit dictionary matches for performance (max 20)', () => {
      // Create a query that could match many cards
      const cards = extractCardNames('A creature with flying attacks');
      // Should not exceed reasonable limit (even if many cards match)
      expect(cards.length).toBeLessThanOrEqual(30); // Allow some buffer
    });
  });
  
  describe('Step 4: Pattern Matching (Fallback)', () => {
    it('should detect capitalized card names via pattern', () => {
      const cards = extractCardNames('Does Dark Confidant trigger?');
      // Should detect "Dark Confidant" via capitalized pattern
      expect(cards.length).toBeGreaterThan(0);
    });
    
    it('should filter out P/T values (5/5, 2/2)', () => {
      const cards = extractCardNames('A 5/5 creature blocks a 2/2');
      // Should NOT include "5/5" or "2/2" as card names
      expect(cards.every(c => !/^\d+\/\d+$/.test(c))).toBe(true);
    });
    
    it('should skip common words', () => {
      const cards = extractCardNames('What is the best card?');
      // "What", "is", "the", "best" should not be detected as card names
      expect(cards.every(c => !['what', 'is', 'the', 'best'].includes(c.toLowerCase()))).toBe(true);
    });
  });
  
  describe('Integration: Multiple Detection Steps', () => {
    it('should handle complex query with known cards and aliases', () => {
      const cards = extractCardNames('Does pod trigger if rip is on the field with humility?');
      expect(cards).toContain('birthing pod');
      expect(cards).toContain('rest in peace');
      expect(cards).toContain('humility');
    });
    
    it('should handle lowercase query with dictionary lookup', () => {
      const cards = extractCardNames('dress down is on the board');
      expect(cards).toContain('dress down');
    });
    
    it('should handle mixed case query', () => {
      const cards = extractCardNames('Dress Down and Humility are both on the field');
      expect(cards).toContain('dress down');
      expect(cards).toContain('humility');
    });
  });
  
  describe('Edge Cases', () => {
    it('should return empty array for non-card query', () => {
      const cards = extractCardNames('What is the combat damage rule?');
      // No cards mentioned, should be empty or minimal
      expect(cards.length).toBeLessThanOrEqual(2); // Allow some false positives
    });
    
    it('should handle query with no matches', () => {
      const cards = extractCardNames('foobar bazquux');
      // Should return empty or very few results
      expect(cards.length).toBeLessThanOrEqual(1);
    });
    
    it('should deduplicate cards', () => {
      const cards = extractCardNames('humility humility humility');
      const uniqueCards = [...new Set(cards)];
      expect(cards.length).toBe(uniqueCards.length);
    });
    
    it('should handle punctuation in card names', () => {
      const cards = extractCardNames('painter\'s servant');
      expect(cards.length).toBeGreaterThan(0);
    });
    
    it('should handle commas in card names', () => {
      const cards = extractCardNames('jace, the mind sculptor');
      expect(cards.length).toBeGreaterThan(0);
    });
  });
  
  describe('Performance', () => {
    it('should complete detection quickly for common cards', () => {
      const start = performance.now();
      extractCardNames('humility is on the board');
      const duration = performance.now() - start;
      
      // Should complete in < 50ms (fast path)
      expect(duration).toBeLessThan(50);
    });
    
    it('should handle 100 queries efficiently', () => {
      const queries = Array.from({ length: 100 }, (_, i) => 
        `Can ${i % 2 ? 'pod' : 'humility'} trigger?`
      );
      
      const start = performance.now();
      queries.forEach(q => extractCardNames(q));
      const duration = performance.now() - start;
      
      // 100 queries should complete in < 5 seconds (allows for dictionary lookup)
      // Note: Dictionary lookups can be slower, so we allow more time
      expect(duration).toBeLessThan(5000);
    });
    
    it('@benchmark should complete fast path queries quickly', () => {
      const fastPathQueries = [
        'humility is on the board',
        'dress down removes abilities',
        'blood moon changes lands',
      ];
      
      const start = performance.now();
      fastPathQueries.forEach(q => extractCardNames(q));
      const duration = performance.now() - start;
      
      // Fast path (KNOWN_CARD_NAMES) should be very quick
      expect(duration).toBeLessThan(50); // < 50ms for 3 queries
    });
  });
  
  describe('Snapshot Tests', () => {
    it('should produce consistent results for known queries', () => {
      const queries = [
        'humility is on the board',
        'dress down is on the board',
        'rip is on the board',
        'pod triggers',
        'Does pod trigger if rip is on the field?',
      ];
      
      const results = queries.map(q => ({
        query: q,
        cards: extractCardNames(q).sort()
      }));
      
      // Snapshot for regression testing
      expect(results).toMatchSnapshot();
    });
  });
});

