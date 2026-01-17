/**
 * Question Analyzer - Comprehensive Unit Tests
 * 
 * Tests feature extraction from MTG rules questions including:
 * - Card name normalization
 * - Keyword detection
 * - P/T value extraction
 * - Rule topic classification
 * - Question pattern recognition
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createQuestionAnalyzer, QuestionAnalyzer } from '../../adaptive/core/question-analyzer.js';
import { UserProfile } from '../../adaptive/core/types.js';

describe('QuestionAnalyzer', () => {
  let analyzer: QuestionAnalyzer;
  
  beforeEach(() => {
    analyzer = createQuestionAnalyzer();
  });
  
  // ==========================================================================
  // POWER/TOUGHNESS EXTRACTION
  // ==========================================================================
  
  describe('Power/Toughness Extraction', () => {
    it('extracts single P/T value', () => {
      const result = analyzer.analyze('What happens to a 5/5 creature?');
      expect(result.ptValues).toHaveLength(1);
      expect(result.ptValues[0]).toEqual({ power: 5, toughness: 5 });
    });
    
    it('extracts two P/T values for combat', () => {
      const result = analyzer.analyze('A 3/3 blocks a 2/2 with deathtouch');
      expect(result.ptValues).toHaveLength(2);
      expect(result.ptValues[0]).toEqual({ power: 3, toughness: 3 });
      expect(result.ptValues[1]).toEqual({ power: 2, toughness: 2 });
    });
    
    it('extracts asymmetric P/T values', () => {
      const result = analyzer.analyze('A 6/1 with first strike attacks into a 1/7');
      expect(result.ptValues).toContainEqual({ power: 6, toughness: 1 });
      expect(result.ptValues).toContainEqual({ power: 1, toughness: 7 });
    });
    
    it('handles 0/X creatures', () => {
      const result = analyzer.analyze('What happens if a 0/4 defender blocks?');
      expect(result.ptValues).toContainEqual({ power: 0, toughness: 4 });
    });
    
    it('handles X/0 creatures', () => {
      const result = analyzer.analyze('Can a 3/0 creature deal damage?');
      expect(result.ptValues).toContainEqual({ power: 3, toughness: 0 });
    });
    
    it('extracts multiple P/T for complex scenarios', () => {
      const result = analyzer.analyze('A 4/4 and a 2/2 double block a 5/5 with trample');
      expect(result.ptValues.length).toBeGreaterThanOrEqual(3);
    });
    
    it('returns empty array when no P/T present', () => {
      const result = analyzer.analyze('How does flying work?');
      expect(result.ptValues).toHaveLength(0);
    });
  });
  
  // ==========================================================================
  // KEYWORD EXTRACTION
  // ==========================================================================
  
  describe('Keyword Extraction', () => {
    describe('Combat Keywords', () => {
      it('extracts flying', () => {
        const result = analyzer.analyze('Can a creature with flying be blocked?');
        expect(result.keywords).toContain('flying');
      });
      
      it('extracts first strike', () => {
        const result = analyzer.analyze('How does first strike work in combat?');
        expect(result.keywords).toContain('first strike');
      });
      
      it('extracts double strike', () => {
        const result = analyzer.analyze('Does double strike mean it hits twice?');
        expect(result.keywords).toContain('double strike');
      });
      
      it('extracts deathtouch', () => {
        const result = analyzer.analyze('A creature with deathtouch deals 1 damage');
        expect(result.keywords).toContain('deathtouch');
      });
      
      it('extracts trample', () => {
        const result = analyzer.analyze('How much trample damage goes through?');
        expect(result.keywords).toContain('trample');
      });
      
      it('extracts lifelink', () => {
        const result = analyzer.analyze('Does lifelink trigger with combat damage?');
        expect(result.keywords).toContain('lifelink');
      });
      
      it('extracts vigilance', () => {
        const result = analyzer.analyze('A creature with vigilance attacks');
        expect(result.keywords).toContain('vigilance');
      });
      
      it('extracts menace', () => {
        const result = analyzer.analyze('How many blockers for menace?');
        expect(result.keywords).toContain('menace');
      });
      
      it('extracts reach', () => {
        const result = analyzer.analyze('Can reach block flying?');
        expect(result.keywords).toContain('reach');
      });
    });
    
    describe('Protection Keywords', () => {
      it('extracts indestructible', () => {
        const result = analyzer.analyze('Does indestructible prevent all damage?');
        expect(result.keywords).toContain('indestructible');
      });
      
      it('extracts hexproof', () => {
        const result = analyzer.analyze('Can I target a hexproof creature?');
        expect(result.keywords).toContain('hexproof');
      });
      
      it('extracts shroud', () => {
        const result = analyzer.analyze('What is the difference between shroud and hexproof?');
        expect(result.keywords).toContain('shroud');
      });
      
      it('extracts protection', () => {
        const result = analyzer.analyze('What does protection from red prevent?');
        expect(result.keywords).toContain('protection');
      });
    });
    
    describe('Zone Keywords', () => {
      it('extracts persist', () => {
        const result = analyzer.analyze('How does persist work with +1/+1 counters?');
        expect(result.keywords).toContain('persist');
      });
      
      it('extracts undying', () => {
        const result = analyzer.analyze('Can undying trigger multiple times?');
        expect(result.keywords).toContain('undying');
      });
      
      it('extracts dredge', () => {
        const result = analyzer.analyze('How does dredge replace the draw?');
        expect(result.keywords).toContain('dredge');
      });
      
      it('extracts flashback', () => {
        const result = analyzer.analyze('Can I cast flashback at instant speed?');
        expect(result.keywords).toContain('flashback');
      });
    });
    
    describe('Multiple Keywords', () => {
      it('extracts multiple combat keywords', () => {
        const result = analyzer.analyze('A creature with flying and first strike attacks a creature with reach');
        expect(result.keywords).toContain('flying');
        expect(result.keywords).toContain('first strike');
        expect(result.keywords).toContain('reach');
      });
      
      it('extracts deathtouch + trample combo', () => {
        const result = analyzer.analyze('How does deathtouch work with trample?');
        expect(result.keywords).toContain('deathtouch');
        expect(result.keywords).toContain('trample');
      });
      
      it('extracts deathtouch + indestructible combo', () => {
        const result = analyzer.analyze('Does deathtouch beat indestructible?');
        expect(result.keywords).toContain('deathtouch');
        expect(result.keywords).toContain('indestructible');
      });
    });
  });
  
  // ==========================================================================
  // CARD NAME DETECTION
  // ==========================================================================
  
  describe('Card Name Detection', () => {
    describe('Known Cards', () => {
      it('detects Blood Moon', () => {
        const result = analyzer.analyze('How does Blood Moon affect dual lands?');
        expect(result.cardNames).toContain('blood moon');
      });
      
      it('detects Urborg', () => {
        const result = analyzer.analyze('Does Urborg make lands swamps?');
        expect(result.cardNames).toContain('urborg');
      });
      
      it('detects Humility', () => {
        const result = analyzer.analyze('What happens with Humility on the battlefield?');
        expect(result.cardNames).toContain('humility');
      });
      
      it('detects Opalescence', () => {
        const result = analyzer.analyze('How does Opalescence turn enchantments into creatures?');
        expect(result.cardNames).toContain('opalescence');
      });
      
      it('detects Rest in Peace', () => {
        const result = analyzer.analyze('Does Rest in Peace stop death triggers?');
        expect(result.cardNames).toContain('rest in peace');
      });
      
      it('detects Lightning Bolt', () => {
        const result = analyzer.analyze('Can Lightning Bolt target planeswalkers?');
        expect(result.cardNames).toContain('lightning bolt');
      });
      
      it('detects Blood Artist', () => {
        const result = analyzer.analyze('How many Blood Artist triggers?');
        expect(result.cardNames).toContain('blood artist');
      });
    });
    
    describe('Layer Cards', () => {
      it('detects Blood Moon + Urborg interaction', () => {
        const result = analyzer.analyze('What happens with Blood Moon and Urborg?');
        expect(result.cardNames).toContain('blood moon');
        expect(result.cardNames).toContain('urborg');
        expect(result.features.hasLayerCards).toBe(true);
      });
      
      it('detects Humility + Opalescence interaction', () => {
        const result = analyzer.analyze('Humility and Opalescence are both on the battlefield');
        expect(result.cardNames).toContain('humility');
        expect(result.cardNames).toContain('opalescence');
        expect(result.features.hasLayerCards).toBe(true);
      });
    });
    
    describe('User Aliases', () => {
      const userProfile: UserProfile = {
        userId: 'test',
        aliases: {
          'bob': 'dark confidant',
          'goyf': 'tarmogoyf',
          'snap': 'snapcaster mage'
        },
        preferredIntents: [],
        frequentTopics: [],
        failedIntents: [],
        routingAdjustments: [],
        recentQuestions: [],
        skillLevel: 'intermediate',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      it('resolves user alias "bob" to Dark Confidant', () => {
        const result = analyzer.analyze('How does bob work?', userProfile);
        expect(result.cardNames).toContain('dark confidant');
      });
      
      it('resolves multiple aliases', () => {
        const result = analyzer.analyze('Can snap target goyf?', userProfile);
        expect(result.cardNames).toContain('snapcaster mage');
        expect(result.cardNames).toContain('tarmogoyf');
      });
    });
  });
  
  // ==========================================================================
  // RULE TOPIC DETECTION
  // ==========================================================================
  
  describe('Rule Topic Detection', () => {
    it('detects combat topic from blocks/attacks', () => {
      const result = analyzer.analyze('A 5/5 blocks a 3/3');
      expect(result.ruleTopics).toContain('combat');
    });
    
    it('detects combat topic from combat keywords', () => {
      const result = analyzer.analyze('Does first strike kill before regular damage?');
      expect(result.ruleTopics).toContain('combat');
    });
    
    it('detects layers topic from layer cards', () => {
      const result = analyzer.analyze('How do Humility and Opalescence interact?');
      expect(result.ruleTopics).toContain('layers');
    });
    
    it('detects stack topic from response keywords', () => {
      const result = analyzer.analyze('Can I respond to the spell on the stack?');
      expect(result.ruleTopics).toContain('stack');
    });
    
    it('detects triggers topic from trigger language', () => {
      const result = analyzer.analyze('When does the ETB trigger go on the stack?');
      expect(result.ruleTopics).toContain('triggers');
    });
    
    it('detects replacement topic from replacement cards', () => {
      const result = analyzer.analyze('Does Rest in Peace exile instead of going to graveyard?');
      expect(result.ruleTopics).toContain('replacement');
    });
    
    it('detects keywords topic', () => {
      const result = analyzer.analyze('How does flying work?');
      expect(result.ruleTopics).toContain('keywords');
    });
    
    it('detects zone-move topic', () => {
      const result = analyzer.analyze('What happens when I blink a creature?');
      expect(result.ruleTopics).toContain('zone-move');
    });
  });
  
  // ==========================================================================
  // QUESTION PATTERN DETECTION
  // ==========================================================================
  
  describe('Question Pattern Detection', () => {
    it('detects "how does X work" pattern', () => {
      const result = analyzer.analyze('How does flying work?');
      expect(result.features.isHowDoesWork).toBe(true);
    });
    
    it('detects "what happens" pattern', () => {
      const result = analyzer.analyze('What happens when a creature dies?');
      expect(result.features.isWhatHappens).toBe(true);
    });
    
    it('detects "can I" pattern', () => {
      const result = analyzer.analyze('Can I cast a sorcery during combat?');
      expect(result.features.isCanQuestion).toBe(true);
    });
    
    it('detects "why" pattern', () => {
      const result = analyzer.analyze('Why does the creature die?');
      expect(result.features.isWhyQuestion).toBe(true);
    });
  });
  
  // ==========================================================================
  // COMBAT FEATURE DETECTION
  // ==========================================================================
  
  describe('Combat Feature Detection', () => {
    it('sets hasBlocksAttacks for blocking scenario', () => {
      const result = analyzer.analyze('A 5/5 blocks a 2/2');
      expect(result.features.hasBlocksAttacks).toBe(true);
    });
    
    it('sets hasBlocksAttacks for attacking scenario', () => {
      const result = analyzer.analyze('My creature attacks the opponent');
      expect(result.features.hasBlocksAttacks).toBe(true);
    });
    
    it('sets hasDamageWords for damage mentions', () => {
      const result = analyzer.analyze('How much damage does it deal?');
      expect(result.features.hasDamageWords).toBe(true);
    });
    
    it('sets hasCombatKeywords for combat abilities', () => {
      const result = analyzer.analyze('A creature with first strike and lifelink');
      expect(result.features.hasCombatKeywords).toBe(true);
    });
    
    it('sets mentionsCombat for combat scenarios', () => {
      const result = analyzer.analyze('During combat, my 3/3 blocks their 2/2');
      expect(result.mentionsCombat).toBe(true);
    });
    
    it('sets hasPowerToughness when P/T present', () => {
      const result = analyzer.analyze('What happens to a 4/4?');
      expect(result.features.hasPowerToughness).toBe(true);
    });
  });
  
  // ==========================================================================
  // STACK/TIMING FEATURE DETECTION
  // ==========================================================================
  
  describe('Stack/Timing Feature Detection', () => {
    it('sets hasResponseWords for "in response"', () => {
      const result = analyzer.analyze('In response to the spell, I cast...');
      expect(result.features.hasResponseWords).toBe(true);
    });
    
    it('sets hasStackWords for stack mentions', () => {
      const result = analyzer.analyze('When does the spell resolve from the stack?');
      expect(result.features.hasStackWords).toBe(true);
    });
    
    it('sets hasPriorityWords for priority', () => {
      const result = analyzer.analyze('When do I get priority?');
      expect(result.features.hasPriorityWords).toBe(true);
    });
    
    it('sets mentionsTiming for timing questions', () => {
      const result = analyzer.analyze('Can I respond before it resolves?');
      expect(result.mentionsTiming).toBe(true);
    });
  });
  
  // ==========================================================================
  // NON-RULES DETECTION
  // ==========================================================================
  
  describe('Non-Rules Detection', () => {
    it('detects meme card questions', () => {
      const result = analyzer.analyze('Is Storm Crow the best card ever?');
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('detects lore questions', () => {
      const result = analyzer.analyze("What's the lore behind Nicol Bolas?");
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('detects story questions', () => {
      const result = analyzer.analyze('What is the story of the Eldrazi?');
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('detects flavor questions', () => {
      const result = analyzer.analyze('What does the flavor text say?');
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('does NOT flag rules questions as non-rules', () => {
      const result = analyzer.analyze('What happens when deathtouch meets indestructible?');
      expect(result.looksLikeNonRules).toBe(false);
    });
    
    it('does NOT flag combat questions as non-rules', () => {
      const result = analyzer.analyze('A 5/5 blocks a 3/3 with first strike');
      expect(result.looksLikeNonRules).toBe(false);
    });
  });
  
  // ==========================================================================
  // EDGE CASES
  // ==========================================================================
  
  describe('Edge Cases', () => {
    it('handles empty string', () => {
      const result = analyzer.analyze('');
      expect(result.cardNames).toHaveLength(0);
      expect(result.keywords).toHaveLength(0);
    });
    
    it('handles very long questions', () => {
      const longQuestion = 'What happens when ' + 'a 3/3 creature '.repeat(50) + 'blocks?';
      const result = analyzer.analyze(longQuestion);
      expect(result).toBeDefined();
    });
    
    it('normalizes case for keywords', () => {
      const result = analyzer.analyze('FLYING and DEATHTOUCH');
      expect(result.keywords).toContain('flying');
      expect(result.keywords).toContain('deathtouch');
    });
    
    it('handles special characters', () => {
      const result = analyzer.analyze('What about +1/+1 counters?');
      expect(result).toBeDefined();
    });
    
    it('handles apostrophes in questions', () => {
      const result = analyzer.analyze("What's the deal with Urza's Saga?");
      expect(result).toBeDefined();
    });
  });
});
