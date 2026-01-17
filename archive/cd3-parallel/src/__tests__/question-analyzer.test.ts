/**
 * Question Analyzer Tests
 * 
 * Tests for feature extraction from questions
 */

import { describe, it, expect } from 'vitest';
import { createQuestionAnalyzer } from '../core/question-analyzer';

const analyzer = createQuestionAnalyzer();

describe('QuestionAnalyzer', () => {
  
  describe('P/T Value Extraction', () => {
    it('extracts single P/T value', () => {
      const result = analyzer.analyze('What happens to a 5/5 creature?');
      expect(result.ptValues).toHaveLength(1);
      expect(result.ptValues[0]).toEqual({ power: 5, toughness: 5 });
    });
    
    it('extracts multiple P/T values', () => {
      const result = analyzer.analyze('A 3/3 blocks a 2/2 with deathtouch');
      expect(result.ptValues).toHaveLength(2);
      expect(result.ptValues[0]).toEqual({ power: 3, toughness: 3 });
      expect(result.ptValues[1]).toEqual({ power: 2, toughness: 2 });
    });
    
    it('handles no P/T values', () => {
      const result = analyzer.analyze('How does flying work?');
      expect(result.ptValues).toHaveLength(0);
    });
  });
  
  describe('Keyword Extraction', () => {
    it('extracts combat keywords', () => {
      const result = analyzer.analyze('A creature with flying and first strike attacks');
      expect(result.keywords).toContain('flying');
      expect(result.keywords).toContain('first strike');
    });
    
    it('extracts deathtouch', () => {
      const result = analyzer.analyze('Does deathtouch work with trample?');
      expect(result.keywords).toContain('deathtouch');
      expect(result.keywords).toContain('trample');
    });
    
    it('extracts protection', () => {
      const result = analyzer.analyze('What does protection from red mean?');
      expect(result.keywords).toContain('protection');
    });
  });
  
  describe('Card Name Detection', () => {
    it('detects known card names', () => {
      const result = analyzer.analyze('How does Blood Moon interact with Urborg?');
      expect(result.cardNames).toContain('blood moon');
      expect(result.cardNames).toContain('urborg');
    });
    
    it('detects Humility and Opalescence', () => {
      const result = analyzer.analyze('What happens with Humility and Opalescence?');
      expect(result.cardNames).toContain('humility');
      expect(result.cardNames).toContain('opalescence');
    });
  });
  
  describe('Topic Detection', () => {
    it('detects combat topic', () => {
      const result = analyzer.analyze('What happens when a 5/5 blocks a 3/3?');
      expect(result.ruleTopics).toContain('combat');
    });
    
    it('detects layers topic', () => {
      const result = analyzer.analyze('How do Humility and Opalescence interact?');
      expect(result.ruleTopics).toContain('layers');
    });
    
    it('detects stack topic', () => {
      const result = analyzer.analyze('Can I respond to a spell on the stack?');
      expect(result.ruleTopics).toContain('stack');
    });
  });
  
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
  });
  
  describe('Combat Feature Detection', () => {
    it('detects blocks/attacks', () => {
      const result = analyzer.analyze('A 5/5 blocks a 2/2');
      expect(result.features.hasBlocksAttacks).toBe(true);
    });
    
    it('detects combat keywords', () => {
      const result = analyzer.analyze('A creature with first strike and lifelink');
      expect(result.features.hasCombatKeywords).toBe(true);
    });
    
    it('sets mentionsCombat for combat scenarios', () => {
      const result = analyzer.analyze('During combat, my 3/3 blocks their 2/2');
      expect(result.mentionsCombat).toBe(true);
    });
  });
  
  describe('Non-Rules Detection', () => {
    it('detects meme questions', () => {
      const result = analyzer.analyze('Is Storm Crow the best card ever?');
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('detects lore questions', () => {
      const result = analyzer.analyze("What's the lore behind Nicol Bolas?");
      expect(result.looksLikeNonRules).toBe(true);
    });
    
    it('does not flag rules questions as non-rules', () => {
      const result = analyzer.analyze('What happens when deathtouch meets indestructible?');
      expect(result.looksLikeNonRules).toBe(false);
    });
  });
  
  describe('User Profile Alias Resolution', () => {
    it('resolves aliases when profile provided', () => {
      const profile = {
        userId: 'test',
        aliases: { 'bob': 'dark confidant', 'snek': 'ophidian' },
        preferredIntents: [],
        frequentTopics: [],
        failedIntents: [],
        routingAdjustments: [],
        recentQuestions: [],
        skillLevel: 'intermediate' as const,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      
      const result = analyzer.analyze('How does bob work?', profile);
      expect(result.cardNames).toContain('dark confidant');
    });
  });
});
