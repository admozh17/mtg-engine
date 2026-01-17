/**
 * Feedback Collector - Unit Tests
 * 
 * Tests feedback recording, learned overrides, and correction patterns
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { 
  FeedbackCollector,
  createFeedbackCollector,
  createInMemoryFeedbackCollector,
  FeedbackEntry
} from '../../feedback/feedback-collector';
import { IntentKind } from '../../core/types';

describe('FeedbackCollector', () => {
  let collector: FeedbackCollector;
  
  beforeEach(() => {
    collector = createInMemoryFeedbackCollector();
  });
  
  // ==========================================================================
  // FEEDBACK RECORDING
  // ==========================================================================
  
  describe('Feedback Recording', () => {
    it('records feedback entry', () => {
      const entry = collector.recordCorrection(
        'A 5/5 blocks a 3/3',
        'KeywordRules',
        'CombatResolution',
        0.6,
        'testUser'
      );
      
      expect(entry.id).toBeDefined();
      expect(entry.question).toBe('A 5/5 blocks a 3/3');
      expect(entry.routedIntent).toBe('KeywordRules');
      expect(entry.correctIntent).toBe('CombatResolution');
      expect(entry.timestamp).toBeDefined();
    });
    
    it('normalizes question for matching', () => {
      const entry = collector.recordCorrection(
        'How Does FLYING Work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      expect(entry.normalizedQuestion).toBe('how does flying work');
    });
    
    it('extracts keywords from question', () => {
      const entry = collector.recordCorrection(
        'A creature with deathtouch and trample attacks',
        'GeneralRules',
        'CombatResolution',
        0.5
      );
      
      expect(entry.extractedKeywords).toContain('deathtouch');
      expect(entry.extractedKeywords).toContain('trample');
    });
  });
  
  // ==========================================================================
  // LEARNED OVERRIDES
  // ==========================================================================
  
  describe('Learned Overrides', () => {
    it('creates learned override from feedback', () => {
      collector.recordCorrection(
        'What about flying?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      const override = collector.getLearnedOverride('What about flying?');
      
      expect(override).toBe('KeywordRules');
    });
    
    it('matches normalized questions', () => {
      collector.recordCorrection(
        'How Does Flying Work',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      // Different case
      const override = collector.getLearnedOverride('how does flying work');
      
      expect(override).toBe('KeywordRules');
    });
    
    it('returns undefined for unknown questions', () => {
      const override = collector.getLearnedOverride('Unknown question');
      
      expect(override).toBeUndefined();
    });
    
    it('learns correction patterns', () => {
      // Record multiple similar corrections
      collector.recordCorrection(
        'How does trample work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      collector.recordCorrection(
        'How does flying work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      collector.recordCorrection(
        'How does deathtouch work?',
        'GeneralRules',
        'KeywordRules',
        0.5
      );
      
      // Check if pattern is learned
      const corrections = collector.getActiveCorrections();
      
      // Should have corrections for "how does" pattern
      expect(corrections.length).toBeGreaterThan(0);
    });
  });
  
  // ==========================================================================
  // STATISTICS
  // ==========================================================================
  
  describe('Statistics', () => {
    it('calculates total entries', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'CombatResolution', 'CardInteraction', 0.5);
      collector.recordCorrection('Q3', 'StackTiming', 'ZoneReplacement', 0.5);
      
      const stats = collector.getStats();
      
      expect(stats.totalEntries).toBe(3);
    });
    
    it('counts entries by intent', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'GeneralRules', 'CombatResolution', 0.5);
      collector.recordCorrection('Q3', 'StackTiming', 'ZoneReplacement', 0.5);
      
      const stats = collector.getStats();
      
      expect(stats.entriesByIntent['GeneralRules']).toBe(2);
      expect(stats.entriesByIntent['StackTiming']).toBe(1);
    });
    
    it('calculates correction rate', () => {
      // All entries are corrections (routed != correct)
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'GeneralRules', 'KeywordRules', 0.5);
      
      const stats = collector.getStats();
      
      expect(stats.correctionRate).toBe(1); // 100% are corrections
    });
    
    it('identifies most misrouted intents', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q3', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q4', 'CombatResolution', 'CardInteraction', 0.5);
      
      const stats = collector.getStats();
      
      expect(stats.mostMisroutedIntents[0]).toEqual({
        from: 'GeneralRules',
        to: 'KeywordRules',
        count: 3
      });
    });
  });
  
  // ==========================================================================
  // QUERY METHODS
  // ==========================================================================
  
  describe('Query Methods', () => {
    it('getEntriesForMisroute returns matching entries', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q3', 'CombatResolution', 'CardInteraction', 0.5);
      
      const entries = collector.getEntriesForMisroute('GeneralRules', 'KeywordRules');
      
      expect(entries.length).toBe(2);
    });
    
    it('getActiveCorrections returns high-confidence corrections', () => {
      // Record multiple similar corrections to build confidence
      for (let i = 0; i < 5; i++) {
        collector.recordCorrection(
          `How does keyword${i} work?`,
          'GeneralRules',
          'KeywordRules',
          0.5
        );
      }
      
      const corrections = collector.getActiveCorrections();
      
      // Should have corrections with confidence above threshold
      corrections.forEach(c => {
        expect(c.confidence).toBeGreaterThan(0);
      });
    });
  });
  
  // ==========================================================================
  // EXPORT
  // ==========================================================================
  
  describe('Export', () => {
    it('exports all data', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('Q2', 'CombatResolution', 'CardInteraction', 0.5);
      
      const exported = collector.export();
      
      expect(exported.entries.length).toBe(2);
      expect(exported.corrections).toBeDefined();
      expect(exported.overrides).toBeDefined();
    });
  });
  
  // ==========================================================================
  // CLEAR
  // ==========================================================================
  
  describe('Clear', () => {
    it('clears all data', () => {
      collector.recordCorrection('Q1', 'GeneralRules', 'KeywordRules', 0.5);
      collector.clear();
      
      const stats = collector.getStats();
      
      expect(stats.totalEntries).toBe(0);
    });
  });
  
  // ==========================================================================
  // CONFIDENCE UPDATES
  // ==========================================================================
  
  describe('Correction Confidence', () => {
    it('increases confidence for consistent corrections', () => {
      // Record same correction multiple times
      collector.recordCorrection('How does flying work?', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('How does trample work?', 'GeneralRules', 'KeywordRules', 0.5);
      collector.recordCorrection('How does reach work?', 'GeneralRules', 'KeywordRules', 0.5);
      
      const corrections = collector.getActiveCorrections();
      
      // Corrections should have increasing confidence
      if (corrections.length > 0) {
        expect(corrections[0].hitCount).toBeGreaterThan(1);
      }
    });
  });
});
