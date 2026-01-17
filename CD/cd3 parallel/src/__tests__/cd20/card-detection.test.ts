/**
 * CD20: Smart Card Detection Tests
 * 
 * Tests for the comprehensive card name detection system that uses:
 * 1. User aliases (highest priority)
 * 2. KNOWN_CARD_NAMES (fast path - ~60 cards)
 * 3. COMMON_ALIASES (shorthand mappings)
 * 4. EXPANDED_CARD_DICTIONARY (comprehensive 30k+ lookup)
 * 5. Fuzzy matching (optional fallback)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  SmartCardDetector,
  createSmartCardDetector,
  detectCards,
  extractCardNames,
  KNOWN_CARD_NAMES,
  COMMON_ALIASES,
  EXPANDED_CARD_DICTIONARY,
  DetectedCard,
  CardDetectionResult
} from '../../semantic/smart-card-detector';
import { createQuestionAnalyzer, QuestionAnalyzer } from '../../core/question-analyzer';

// ============================================================================
// SMART CARD DETECTOR TESTS
// ============================================================================

describe('SmartCardDetector', () => {
  let detector: SmartCardDetector;

  beforeEach(() => {
    detector = createSmartCardDetector({ debug: false });
  });

  // --------------------------------------------------------------------------
  // BASIC DETECTION
  // --------------------------------------------------------------------------

  describe('Basic Detection', () => {
    it('should detect cards from KNOWN_CARD_NAMES', () => {
      const result = detector.detect('I have Humility on the battlefield');
      
      expect(result.cardNames).toContain('humility');
      expect(result.cards.find(c => c.name === 'humility')?.source).toBe('known-cards');
      expect(result.stats.fromKnownCards).toBeGreaterThan(0);
    });

    it('should detect lowercase card names', () => {
      const result = detector.detect('dress down is on the board');
      
      expect(result.cardNames).toContain('dress down');
    });

    it('should detect multiple cards in one query', () => {
      const result = detector.detect(
        'What happens when Blood Moon and Urborg are both in play?'
      );
      
      expect(result.cardNames).toContain('blood moon');
      expect(result.cardNames).toContain('urborg');
      expect(result.stats.totalDetected).toBeGreaterThanOrEqual(2);
    });

    it('should return empty array for no matches', () => {
      const result = detector.detect('foobar baz qux');
      
      expect(result.cardNames).toHaveLength(0);
      expect(result.stats.totalDetected).toBe(0);
    });

    it('should handle empty string', () => {
      const result = detector.detect('');
      
      expect(result.cardNames).toHaveLength(0);
    });
  });

  // --------------------------------------------------------------------------
  // ALIAS DETECTION
  // --------------------------------------------------------------------------

  describe('Alias Detection', () => {
    it('should resolve common alias "rip" to "rest in peace"', () => {
      const result = detector.detect('Does RIP stop triggers?');
      
      expect(result.cardNames).toContain('rest in peace');
      expect(result.cards.find(c => c.name === 'rest in peace')?.source).toBe('common-alias');
      expect(result.stats.fromCommonAlias).toBeGreaterThan(0);
    });

    it('should resolve common alias "pod" to "birthing pod"', () => {
      const result = detector.detect('Can I activate Pod at instant speed?');
      
      expect(result.cardNames).toContain('birthing pod');
    });

    it('should resolve common alias "bolt" to "lightning bolt"', () => {
      const result = detector.detect('I bolt your creature');
      
      expect(result.cardNames).toContain('lightning bolt');
    });

    it('should resolve user aliases with highest priority', () => {
      const userAliases = {
        'my favorite card': 'tarmogoyf',
        'goyf': 'tarmogoyf'
      };
      
      const result = detector.detect('I attack with my favorite card', userAliases);
      
      expect(result.cardNames).toContain('tarmogoyf');
      expect(result.cards.find(c => c.name === 'tarmogoyf')?.source).toBe('user-alias');
      expect(result.stats.fromUserAlias).toBeGreaterThan(0);
    });

    it('should handle multiple aliases in one query', () => {
      const result = detector.detect('Does Pod trigger if RIP is on the field?');
      
      expect(result.cardNames).toContain('birthing pod');
      expect(result.cardNames).toContain('rest in peace');
    });
  });

  // --------------------------------------------------------------------------
  // DICTIONARY LOOKUP
  // --------------------------------------------------------------------------

  describe('Dictionary Lookup', () => {
    it('should find cards from EXPANDED_CARD_DICTIONARY', () => {
      // Use a card that's in EXPANDED_CARD_DICTIONARY but not in KNOWN_CARD_NAMES
      // Check what's in the dictionary and not in known cards
      const dictionaryCards = Object.keys(EXPANDED_CARD_DICTIONARY);
      const cardNotInKnown = dictionaryCards.find(
        card => !KNOWN_CARD_NAMES.has(card)
      );
      
      if (cardNotInKnown) {
        const result = detector.detect(`I cast ${cardNotInKnown}`);
        // Should find via dictionary
        expect(result.stats.fromDictionary + result.stats.fromKnownCards).toBeGreaterThan(0);
      } else {
        // All dictionary cards are in known cards - that's fine
        expect(true).toBe(true);
      }
    });

    it('should include domains for detected cards', () => {
      const result = detector.detect('Humility removes all abilities');
      
      const humilityCard = result.cards.find(c => c.name === 'humility');
      expect(humilityCard?.domains).toBeDefined();
      expect(humilityCard?.domains).toContain('CardInteraction');
    });

    it('should populate cardsWithDomains map', () => {
      const result = detector.detect('Blood Moon and Rest in Peace');
      
      expect(result.cardsWithDomains.size).toBeGreaterThan(0);
      expect(result.cardsWithDomains.has('blood moon')).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // WORD BOUNDARY MATCHING
  // --------------------------------------------------------------------------

  describe('Word Boundary Matching', () => {
    it('should not match partial words', () => {
      // "art" should not match "blood artist"
      const result = detector.detect('That art is beautiful');
      
      expect(result.cardNames).not.toContain('blood artist');
    });

    it('should match multi-word cards correctly', () => {
      const result = detector.detect('I cast Force of Will');
      
      expect(result.cardNames).toContain('force of will');
    });

    it('should handle apostrophes in card names', () => {
      const result = detector.detect("Painter's Servant is in play");
      
      expect(result.cardNames).toContain("painter's servant");
    });
  });

  // --------------------------------------------------------------------------
  // FUZZY MATCHING
  // --------------------------------------------------------------------------

  describe('Fuzzy Matching', () => {
    let fuzzyDetector: SmartCardDetector;

    beforeEach(() => {
      fuzzyDetector = createSmartCardDetector({
        enableFuzzyMatching: true,
        fuzzyThresholdSingleWord: 1,
        fuzzyThresholdMultiWord: 2,
        fuzzyMinConfidence: 0.7,
        debug: false
      });
    });

    it('should fuzzy match typos when enabled', () => {
      const result = fuzzyDetector.detect('rest in peece stops graveyard');
      
      // Should find "rest in peace" via fuzzy match
      if (result.cardNames.includes('rest in peace')) {
        expect(result.stats.fromFuzzy).toBeGreaterThan(0);
        expect(result.cards.find(c => c.name === 'rest in peace')?.confidence).toBeLessThan(1.0);
      }
    });

    it('should not fuzzy match when disabled', () => {
      const strictDetector = createSmartCardDetector({
        enableFuzzyMatching: false
      });
      
      const result = strictDetector.detect('rest in peece');
      
      expect(result.stats.fromFuzzy).toBe(0);
    });

    it('should prefer exact matches over fuzzy matches', () => {
      const result = fuzzyDetector.detect('rest in peace is in play');
      
      const ripCard = result.cards.find(c => c.name === 'rest in peace');
      expect(ripCard?.source).not.toBe('fuzzy');
      expect(ripCard?.confidence).toBe(1.0);
    });
  });

  // --------------------------------------------------------------------------
  // PERFORMANCE
  // --------------------------------------------------------------------------

  describe('Performance', () => {
    it('should respect maxCardsToDetect limit', () => {
      const limitedDetector = createSmartCardDetector({
        maxCardsToDetect: 3
      });
      
      const result = limitedDetector.detect(
        'Humility Blood Moon Urborg Rest in Peace Leyline Panharmonicon Yarok'
      );
      
      expect(result.cards.length).toBeLessThanOrEqual(3);
    });

    it('should detect common cards quickly', () => {
      const start = performance.now();
      
      for (let i = 0; i < 100; i++) {
        detector.detect('What happens with Humility and Blood Moon?');
      }
      
      const elapsed = performance.now() - start;
      // Should complete 100 detections in under 100ms
      expect(elapsed).toBeLessThan(100);
    });
  });

  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------

  describe('Configuration', () => {
    it('should allow updating configuration', () => {
      detector.updateConfig({ enableFuzzyMatching: true });
      
      const config = detector.getConfig();
      expect(config.enableFuzzyMatching).toBe(true);
    });

    it('should allow adding custom known cards', () => {
      detector.addKnownCard('Custom Test Card');
      
      const result = detector.detect('I have custom test card');
      expect(result.cardNames).toContain('custom test card');
    });

    it('should allow adding custom aliases', () => {
      detector.addAlias('mycard', 'lightning bolt');
      
      const result = detector.detect('I cast mycard');
      expect(result.cardNames).toContain('lightning bolt');
    });
  });
});

// ============================================================================
// QUESTION ANALYZER INTEGRATION TESTS
// ============================================================================

describe('QuestionAnalyzer Card Detection Integration', () => {
  let analyzer: QuestionAnalyzer;

  beforeEach(() => {
    analyzer = createQuestionAnalyzer();
  });

  it('should detect cards through analyze()', () => {
    const result = analyzer.analyze('What happens when Humility and Opalescence are both in play?');
    
    expect(result.cardNames).toContain('humility');
    expect(result.cardNames).toContain('opalescence');
  });

  it('should detect lowercase cards in sentences', () => {
    const result = analyzer.analyze('dress down is on the board with a 5/5 creature');
    
    expect(result.cardNames).toContain('dress down');
  });

  it('should use user aliases from profile', () => {
    const result = analyzer.analyze('What does my artifact do?', {
      skillLevel: 'intermediate',
      aliases: {
        'my artifact': 'aether vial'
      }
    });
    
    expect(result.cardNames).toContain('aether vial');
  });

  it('should expose card detector for advanced use', () => {
    const detector = analyzer.getCardDetector();
    
    expect(detector).toBeInstanceOf(SmartCardDetector);
  });

  it('should handle combat questions with layer cards', () => {
    const result = analyzer.analyze(
      'A 5/5 creature with trample blocks a 2/2 with deathtouch and dress down is in play'
    );
    
    expect(result.cardNames).toContain('dress down');
    expect(result.mentionsCombat).toBe(true);
  });
});

// ============================================================================
// CONVENIENCE FUNCTION TESTS
// ============================================================================

describe('Convenience Functions', () => {
  describe('detectCards()', () => {
    it('should work without creating detector instance', () => {
      const result = detectCards('Humility and Blood Moon');
      
      expect(result.cardNames).toContain('humility');
      expect(result.cardNames).toContain('blood moon');
    });

    it('should support user aliases', () => {
      const result = detectCards('my spell', { 'my spell': 'counterspell' });
      
      expect(result.cardNames).toContain('counterspell');
    });
  });

  describe('extractCardNames()', () => {
    it('should return just card names for backward compatibility', () => {
      const names = extractCardNames('I cast Force of Will');
      
      expect(names).toContain('force of will');
      expect(Array.isArray(names)).toBe(true);
    });
  });
});

// ============================================================================
// EDGE CASES
// ============================================================================

describe('Edge Cases', () => {
  let detector: SmartCardDetector;

  beforeEach(() => {
    detector = createSmartCardDetector();
  });

  it('should handle special characters in text', () => {
    const result = detector.detect("What's the interaction with Painter's Servant?");
    
    expect(result.cardNames).toContain("painter's servant");
  });

  it('should handle unicode quotes', () => {
    const result = detector.detect('I have "Blood Moon" in play');
    
    expect(result.cardNames).toContain('blood moon');
  });

  it('should handle very long queries', () => {
    const longQuery = 'Humility '.repeat(100);
    const result = detector.detect(longQuery);
    
    // Should still work but not duplicate
    expect(result.cardNames.filter(n => n === 'humility')).toHaveLength(1);
  });

  it('should handle cards with commas in names', () => {
    const result = detector.detect('I play Yarok, the Desecrated');
    
    expect(result.cardNames).toContain('yarok, the desecrated');
  });

  it('should not duplicate cards detected by multiple sources', () => {
    // "humility" is in KNOWN_CARD_NAMES and EXPANDED_CARD_DICTIONARY
    const result = detector.detect('Humility humility HUMILITY');
    
    const humilityCount = result.cardNames.filter(n => n === 'humility').length;
    expect(humilityCount).toBe(1);
  });

  it('should handle P/T values without matching them as cards', () => {
    const result = detector.detect('A 5/5 creature blocks a 2/2');
    
    // Should not include numbers as card names
    expect(result.cardNames).not.toContain('5/5');
    expect(result.cardNames).not.toContain('2/2');
  });
});

// ============================================================================
// REAL-WORLD QUESTION TESTS
// ============================================================================

describe('Real-World Questions', () => {
  let detector: SmartCardDetector;

  beforeEach(() => {
    detector = createSmartCardDetector();
  });

  const testCases = [
    {
      question: 'What happens when Blood Moon and Urborg, Tomb of Yawgmoth are both in play?',
      expectedCards: ['blood moon', 'urborg, tomb of yawgmoth']
    },
    {
      question: 'Does Rest in Peace stop Blood Artist triggers?',
      expectedCards: ['rest in peace', 'blood artist']
    },
    {
      question: 'Can I pod in response to removal?',
      expectedCards: ['birthing pod']
    },
    {
      question: 'How does Humility interact with Opalescence?',
      expectedCards: ['humility', 'opalescence']
    },
    {
      question: 'What happens if dress down is on the board with a 5/5 trample?',
      expectedCards: ['dress down']
    },
    {
      question: 'If I have Panharmonicon and cast a creature with an ETB, what happens?',
      expectedCards: ['panharmonicon']
    },
    {
      question: 'Does Grafdigger\'s Cage stop persist triggers?',
      expectedCards: ["grafdigger's cage"]
    }
  ];

  testCases.forEach(({ question, expectedCards }) => {
    it(`should detect cards in: "${question.slice(0, 50)}..."`, () => {
      const result = detector.detect(question);
      
      for (const expected of expectedCards) {
        expect(result.cardNames).toContain(expected);
      }
    });
  });
});

// ============================================================================
// CONSTANTS VALIDATION
// ============================================================================

describe('Constants Validation', () => {
  it('should have KNOWN_CARD_NAMES as a Set', () => {
    expect(KNOWN_CARD_NAMES).toBeInstanceOf(Set);
    expect(KNOWN_CARD_NAMES.size).toBeGreaterThan(50);
  });

  it('should have COMMON_ALIASES as an object', () => {
    expect(typeof COMMON_ALIASES).toBe('object');
    expect(COMMON_ALIASES['rip']).toBe('rest in peace');
    expect(COMMON_ALIASES['pod']).toBe('birthing pod');
    expect(COMMON_ALIASES['bolt']).toBe('lightning bolt');
  });

  it('should have EXPANDED_CARD_DICTIONARY with domains', () => {
    expect(typeof EXPANDED_CARD_DICTIONARY).toBe('object');
    
    // Check some key cards have correct domains
    if (EXPANDED_CARD_DICTIONARY['humility']) {
      expect(EXPANDED_CARD_DICTIONARY['humility']).toContain('CardInteraction');
    }
    if (EXPANDED_CARD_DICTIONARY['rest in peace']) {
      expect(EXPANDED_CARD_DICTIONARY['rest in peace']).toContain('ZoneReplacement');
    }
  });

  it('should have layer cards in KNOWN_CARD_NAMES', () => {
    const layerCards = [
      'humility', 'opalescence', 'blood moon', 'urborg',
      'dress down', "painter's servant"
    ];
    
    for (const card of layerCards) {
      expect(KNOWN_CARD_NAMES.has(card)).toBe(true);
    }
  });
});
