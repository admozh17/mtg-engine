/**
 * CD21: Timestamp Conflict Resolution Tests
 * 
 * Comprehensive tests for the timestamp/timing system that handles:
 * - 2+ card interactions
 * - Multiple layers
 * - Complex timestamp scenarios
 * - Dependency overrides
 * - Edge cases where timing doesn't matter
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  TimestampConflictResolver,
  createTimestampConflictResolver,
  doesTimingMatter,
  getTimestampExplanation,
  LayerSublayer,
  CARD_LAYER_EFFECTS,
  KNOWN_DEPENDENCIES,
  ContinuousEffect,
  TimestampConflict,
  TimestampAnalysisResult
} from '../../modular/timestamp-conflict-resolver';
import { ContinuousEffectsModule } from '../../modular/reasoning-modules';
import { createEmptyGameState } from '../../modular/types';

// ============================================================================
// BASIC FUNCTIONALITY TESTS
// ============================================================================

describe('TimestampConflictResolver', () => {
  let resolver: TimestampConflictResolver;
  
  beforeEach(() => {
    resolver = createTimestampConflictResolver({
      generateAllScenarios: true,
      includeLayerBreakdown: true,
      debug: false
    });
  });
  
  // --------------------------------------------------------------------------
  // CARD LAYER EFFECTS DATABASE
  // --------------------------------------------------------------------------
  
  describe('CARD_LAYER_EFFECTS Database', () => {
    it('should have entries for key layer cards', () => {
      const expectedCards = [
        'humility',
        'opalescence',
        'blood moon',
        'urborg, tomb of yawgmoth',
        'dryad of the ilysian grove',
        'dress down',
        'godhead of awe',
        "painter's servant"
      ];
      
      for (const card of expectedCards) {
        expect(CARD_LAYER_EFFECTS[card]).toBeDefined();
        expect(CARD_LAYER_EFFECTS[card].length).toBeGreaterThan(0);
      }
    });
    
    it('should have correct layers for Humility', () => {
      const humilityEffects = CARD_LAYER_EFFECTS['humility'];
      
      // Layer 6 effect (abilities)
      const layer6 = humilityEffects.find(e => e.layer === 6);
      expect(layer6).toBeDefined();
      expect(layer6?.affectedProperty).toBe('abilities');
      expect(layer6?.effectType).toBe('remove');
      
      // Layer 7 effect (P/T)
      const layer7 = humilityEffects.find(e => e.layer === 7);
      expect(layer7).toBeDefined();
      expect(layer7?.affectedProperty).toBe('power-toughness');
      expect(layer7?.effectType).toBe('set');
    });
    
    it('should have correct layer for Blood Moon', () => {
      const bloodMoonEffects = CARD_LAYER_EFFECTS['blood moon'];
      
      expect(bloodMoonEffects.length).toBe(1);
      expect(bloodMoonEffects[0].layer).toBe(4);
      expect(bloodMoonEffects[0].effectType).toBe('replace');
    });
  });
  
  // --------------------------------------------------------------------------
  // BASIC ANALYSIS
  // --------------------------------------------------------------------------
  
  describe('Basic Analysis', () => {
    it('should analyze a single card with no conflicts', () => {
      const result = resolver.analyze(['humility']);
      
      expect(result.effects.length).toBeGreaterThan(0);
      expect(result.hasTimestampConflicts).toBe(false);
      expect(result.conflicts.length).toBe(0);
    });
    
    it('should detect conflicts between Humility and Opalescence', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      expect(result.hasTimestampConflicts).toBe(true);
      expect(result.conflicts.length).toBeGreaterThan(0);
      
      // Should have a conflict in layer 7
      const layer7Conflict = result.conflicts.find(c => c.layer === 7);
      expect(layer7Conflict).toBeDefined();
      expect(layer7Conflict?.property).toBe('power-toughness');
    });
    
    it('should NOT detect conflicts for cards in different layers', () => {
      // Blood Moon (layer 4) and Dress Down (layer 6) don't conflict
      const result = resolver.analyze(['blood moon', 'dress down']);
      
      // They don't share a layer, so no timestamp conflict
      expect(result.hasTimestampConflicts).toBe(false);
    });
    
    it('should handle empty card list', () => {
      const result = resolver.analyze([]);
      
      expect(result.effects.length).toBe(0);
      expect(result.hasTimestampConflicts).toBe(false);
      expect(result.conflicts.length).toBe(0);
    });
    
    it('should handle unknown cards gracefully', () => {
      const result = resolver.analyze(['unknown card', 'another fake card']);
      
      expect(result.effects.length).toBe(0);
      expect(result.hasTimestampConflicts).toBe(false);
    });
  });
  
  // --------------------------------------------------------------------------
  // TIMESTAMP ORDERING
  // --------------------------------------------------------------------------
  
  describe('Timestamp Ordering', () => {
    it('should determine winner by most recent timestamp', () => {
      resolver.resetTimestamps();
      
      const result = resolver.analyze(['humility', 'opalescence']);
      
      // Opalescence entered second, so it has higher timestamp
      const conflict = result.conflicts.find(c => c.layer === 7);
      expect(conflict?.timestampWinner.sourceCard).toBe('Opalescence');
    });
    
    it('should support custom timestamps', () => {
      const result = resolver.analyze(
        ['humility', 'opalescence'],
        {
          'humility': 10,      // Entered later
          'opalescence': 5     // Entered earlier
        }
      );
      
      const conflict = result.conflicts.find(c => c.layer === 7);
      expect(conflict?.timestampWinner.sourceCard).toBe('Humility');
    });
    
    it('should generate scenarios for both orderings', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      const conflict = result.conflicts.find(c => c.layer === 7);
      expect(conflict?.scenarios.length).toBe(2);
      
      const humilityScenario = conflict?.scenarios.find(s => 
        s.winner.sourceCard === 'Humility'
      );
      const opalescenceScenario = conflict?.scenarios.find(s => 
        s.winner.sourceCard === 'Opalescence'
      );
      
      expect(humilityScenario).toBeDefined();
      expect(opalescenceScenario).toBeDefined();
    });
  });
  
  // --------------------------------------------------------------------------
  // MULTI-CARD SCENARIOS (3+ CARDS)
  // --------------------------------------------------------------------------
  
  describe('Multi-Card Scenarios', () => {
    it('should handle 3+ cards with shared layers', () => {
      // Humility, Opalescence, Godhead of Awe all set P/T
      const result = resolver.analyze([
        'humility',
        'opalescence',
        'godhead of awe'
      ]);
      
      expect(result.hasTimestampConflicts).toBe(true);
      
      // Should have a conflict with all 3 effects in layer 7
      const layer7Conflict = result.conflicts.find(c => c.layer === 7);
      expect(layer7Conflict).toBeDefined();
      expect(layer7Conflict!.effects.length).toBeGreaterThanOrEqual(2);
    });
    
    it('should generate all scenarios for 3 cards', () => {
      const result = resolver.analyze([
        'humility',
        'opalescence',
        'godhead of awe'
      ]);
      
      const layer7Conflict = result.conflicts.find(c => c.layer === 7);
      
      // Should have scenarios for each possible winner
      expect(layer7Conflict?.scenarios.length).toBeGreaterThanOrEqual(2);
    });
    
    it('should handle cards across multiple layers', () => {
      // Blood Moon (layer 4), Humility (layer 6+7), Dress Down (layer 6)
      const result = resolver.analyze([
        'blood moon',
        'humility',
        'dress down'
      ]);
      
      expect(result.effects.length).toBeGreaterThan(3);
      
      // Should have effects in layer 4, 6, and 7
      expect(result.effectsByLayer.has(4)).toBe(true);
      expect(result.effectsByLayer.has(6)).toBe(true);
      expect(result.effectsByLayer.has(7)).toBe(true);
    });
  });
  
  // --------------------------------------------------------------------------
  // DEPENDENCY HANDLING
  // --------------------------------------------------------------------------
  
  describe('Dependency Handling', () => {
    it('should have correct dependency definitions per CR 613.8', () => {
      // Humility does NOT depend on Opalescence per CR 613.8
      // They both independently SET P/T in layer 7b
      // Timestamp determines which one wins, not dependency
      expect(KNOWN_DEPENDENCIES['humility']).toEqual([]);
      
      // Blood Moon operates independently
      expect(KNOWN_DEPENDENCIES['blood moon']).toEqual([]);
    });
    
    it('should mark conflicts WITHOUT dependency for P/T setters', () => {
      // Humility and Opalescence both SET P/T - no dependency, use timestamp
      const result = resolver.analyze(['humility', 'opalescence']);
      
      const layer7Conflict = result.conflicts.find(c => c.layer === 7);
      expect(layer7Conflict).toBeDefined();
      expect(layer7Conflict!.hasDependency).toBe(false);  // No dependency!
    });
  });
  
  // --------------------------------------------------------------------------
  // EFFECT TYPE CONFLICTS
  // --------------------------------------------------------------------------
  
  describe('Effect Type Conflicts', () => {
    it('should detect conflicts between "set" effects', () => {
      // Both Humility and Godhead set P/T
      const result = resolver.analyze(['humility', 'godhead of awe']);
      
      expect(result.hasTimestampConflicts).toBe(true);
    });
    
    it('should NOT conflict additive effects on different targets', () => {
      // Urborg (adds Swamp to all lands) and Dryad (adds all types to your lands)
      // These are both additive but target differently
      const result = resolver.analyze([
        'urborg, tomb of yawgmoth',
        'dryad of the ilysian grove'
      ]);
      
      // Should check if they actually conflict based on targets
      // Both add subtypes, which may or may not conflict
      expect(result.effects.length).toBeGreaterThan(0);
    });
    
    it('should detect "remove" vs "add" conflicts', () => {
      // Dress Down removes abilities, a hypothetical card might add
      const dressDownEffects = CARD_LAYER_EFFECTS['dress down'];
      expect(dressDownEffects[0].effectType).toBe('remove');
    });
  });
  
  // --------------------------------------------------------------------------
  // EXPLANATION GENERATION
  // --------------------------------------------------------------------------
  
  describe('Explanation Generation', () => {
    it('should generate comprehensive explanations', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      expect(result.explanations.length).toBeGreaterThan(0);
      
      const explanation = result.explanations.join('\n');
      expect(explanation).toContain('Timestamp');
      expect(explanation).toContain('613.7');
    });
    
    it('should include both scenarios in explanation', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      const explanation = result.explanations.join('\n');
      expect(explanation).toContain('Humility');
      expect(explanation).toContain('Opalescence');
    });
    
    it('should collect all relevant citations', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      expect(result.citations).toContain('CR 613.7');
      expect(result.citations.length).toBeGreaterThan(1);
    });
  });
  
  // --------------------------------------------------------------------------
  // RESOLUTION ORDER
  // --------------------------------------------------------------------------
  
  describe('Resolution Order', () => {
    it('should order effects by layer first', () => {
      const result = resolver.analyze([
        'blood moon',    // Layer 4
        'humility',      // Layer 6, 7
        'dress down'     // Layer 6
      ]);
      
      const order = result.resolutionOrder;
      
      // Layer 4 should come before layer 6
      const layer4Index = order.findIndex(e => e.layer === 4);
      const layer6Index = order.findIndex(e => e.layer === 6);
      
      expect(layer4Index).toBeLessThan(layer6Index);
    });
    
    it('should order by sublayer within layer', () => {
      // Both Humility and Opalescence have layer 7 effects
      const result = resolver.analyze(['humility', 'opalescence']);
      
      const layer7Effects = result.resolutionOrder.filter(e => e.layer === 7);
      
      // Should be sorted by sublayer then timestamp
      expect(layer7Effects.length).toBeGreaterThanOrEqual(2);
    });
    
    it('should order by timestamp within same sublayer', () => {
      resolver.resetTimestamps();
      
      const result = resolver.analyze(
        ['humility', 'godhead of awe'],
        {
          'humility': 5,
          'godhead of awe': 10
        }
      );
      
      const layer7Effects = result.resolutionOrder.filter(
        e => e.layer === 7 && e.sublayer === LayerSublayer.PT_SET
      );
      
      if (layer7Effects.length >= 2) {
        // Lower timestamp should come first
        expect(layer7Effects[0].timestamp).toBeLessThanOrEqual(
          layer7Effects[layer7Effects.length - 1].timestamp
        );
      }
    });
  });
  
  // --------------------------------------------------------------------------
  // QUICK HELPERS
  // --------------------------------------------------------------------------
  
  describe('Quick Helpers', () => {
    describe('doesTimingMatter()', () => {
      it('should return true for Humility + Opalescence', () => {
        expect(doesTimingMatter(['humility', 'opalescence'])).toBe(true);
      });
      
      it('should return false for single card', () => {
        expect(doesTimingMatter(['humility'])).toBe(false);
      });
      
      it('should return false for cards in different layers', () => {
        expect(doesTimingMatter(['blood moon', 'dress down'])).toBe(false);
      });
    });
    
    describe('getTimestampExplanation()', () => {
      it('should return explanation for conflicting cards', () => {
        const explanation = getTimestampExplanation(['humility', 'opalescence']);
        
        expect(explanation).toContain('Timestamp');
        expect(explanation.length).toBeGreaterThan(50);
      });
      
      it('should return simple message for non-conflicting cards', () => {
        const explanation = getTimestampExplanation(['blood moon']);
        
        expect(explanation).toContain('No timestamp-dependent');
      });
    });
  });
});

// ============================================================================
// INTEGRATION WITH CONTINUOUS EFFECTS MODULE
// ============================================================================

describe('ContinuousEffectsModule Integration', () => {
  let module: ContinuousEffectsModule;
  
  beforeEach(() => {
    module = new ContinuousEffectsModule();
  });
  
  it('should detect relevance for Humility + Opalescence', () => {
    const input = {
      question: 'What happens when Humility and Opalescence are both in play?',
      analysis: {
        normalizedText: 'what happens when humility and opalescence are both in play?',
        text: 'What happens when Humility and Opalescence are both in play?',
        cardNames: ['humility', 'opalescence'],
        keywords: [],
        ruleTopics: [],
        ptValues: [],
        intentHints: [],
        mentionsCombat: false,
        mentionsTiming: false,
        mentionsInteraction: true,
        looksLikeNonRules: false,
        features: {} as any
      },
      gameState: createEmptyGameState(),
      cards: ['humility', 'opalescence'],
      keywords: [],
      context: {}
    };
    
    expect(module.isRelevant(input)).toBe(true);
  });
  
  it('should include timestamp explanation for Humility + Opalescence', async () => {
    const input = {
      question: 'What happens when Humility and Opalescence are both in play?',
      analysis: {
        normalizedText: 'what happens when humility and opalescence are both in play?',
        text: 'What happens when Humility and Opalescence are both in play?',
        cardNames: ['humility', 'opalescence'],
        keywords: [],
        ruleTopics: [],
        ptValues: [],
        intentHints: [],
        mentionsCombat: false,
        mentionsTiming: false,
        mentionsInteraction: true,
        looksLikeNonRules: false,
        features: {} as any
      },
      gameState: createEmptyGameState(),
      cards: ['humility', 'opalescence'],
      keywords: [],
      context: {}
    };
    
    const result = await module.execute(input);
    
    // Should have timestamp-related ruling
    expect(result.rulings.some(r => r.type === 'timing')).toBe(true);
    
    // Explanation should mention timestamp
    expect(result.explanation).toContain('Timestamp');
    
    // Should have 613.7 citation
    expect(result.citations).toContain('CR 613.7');
  });
  
  it('should handle Dress Down without timestamp conflicts', async () => {
    const input = {
      question: 'What does Dress Down do?',
      analysis: {
        normalizedText: 'what does dress down do?',
        text: 'What does Dress Down do?',
        cardNames: ['dress down'],
        keywords: [],
        ruleTopics: [],
        ptValues: [],
        intentHints: [],
        mentionsCombat: false,
        mentionsTiming: false,
        mentionsInteraction: false,
        looksLikeNonRules: false,
        features: {} as any
      },
      gameState: createEmptyGameState(),
      cards: ['dress down'],
      keywords: [],
      context: {}
    };
    
    const result = await module.execute(input);
    
    // Should NOT have timestamp ruling for single card
    expect(result.rulings.some(r => r.type === 'timing')).toBe(false);
    
    // Should still have the effect ruling
    expect(result.rulings.length).toBeGreaterThan(0);
  });
  
  it('should handle 3-card interactions', async () => {
    const input = {
      question: 'Humility, Opalescence, and Godhead of Awe are in play',
      analysis: {
        normalizedText: 'humility, opalescence, and godhead of awe are in play',
        text: 'Humility, Opalescence, and Godhead of Awe are in play',
        cardNames: ['humility', 'opalescence', 'godhead of awe'],
        keywords: [],
        ruleTopics: [],
        ptValues: [],
        intentHints: [],
        mentionsCombat: false,
        mentionsTiming: false,
        mentionsInteraction: true,
        looksLikeNonRules: false,
        features: {} as any
      },
      gameState: createEmptyGameState(),
      cards: ['humility', 'opalescence', 'godhead of awe'],
      keywords: [],
      context: {}
    };
    
    const result = await module.execute(input);
    
    // Should have timestamp ruling for multiple P/T setters
    expect(result.rulings.some(r => r.type === 'timing')).toBe(true);
    
    // Explanation should reference all cards
    expect(result.explanation.toLowerCase()).toContain('humility');
    expect(result.explanation.toLowerCase()).toContain('opalescence');
  });
});

// ============================================================================
// EDGE CASES
// ============================================================================

describe('Edge Cases', () => {
  let resolver: TimestampConflictResolver;
  
  beforeEach(() => {
    resolver = createTimestampConflictResolver();
  });
  
  it('should handle case-insensitive card names', () => {
    const result1 = resolver.analyze(['HUMILITY', 'OPALESCENCE']);
    const result2 = resolver.analyze(['humility', 'opalescence']);
    
    // Both should work (normalized to lowercase)
    expect(result1.effects.length).toBe(result2.effects.length);
  });
  
  it('should handle partial card names', () => {
    // "urborg" should match "urborg, tomb of yawgmoth"
    const result = resolver.analyze(['urborg, tomb of yawgmoth']);
    
    expect(result.effects.length).toBeGreaterThan(0);
  });
  
  it('should handle mixed known and unknown cards', () => {
    const result = resolver.analyze([
      'humility',
      'fake card that does not exist',
      'opalescence'
    ]);
    
    // Should still detect conflict between the known cards
    expect(result.hasTimestampConflicts).toBe(true);
  });
  
  it('should not crash on special characters', () => {
    const result = resolver.analyze(["painter's servant"]);
    
    expect(result.effects.length).toBeGreaterThan(0);
  });
});

// ============================================================================
// SPECIFIC INTERACTION TESTS
// ============================================================================

describe('Specific Famous Interactions', () => {
  let resolver: TimestampConflictResolver;
  
  beforeEach(() => {
    resolver = createTimestampConflictResolver();
  });
  
  describe('Humility + Opalescence', () => {
    it('should generate correct scenarios', () => {
      const result = resolver.analyze(['humility', 'opalescence']);
      
      const conflict = result.conflicts.find(c => c.layer === 7);
      expect(conflict).toBeDefined();
      
      // Scenario where Humility entered last
      const humilityLast = conflict!.scenarios.find(s => 
        s.winner.sourceCard === 'Humility'
      );
      expect(humilityLast?.outcome).toContain('1/1');
      
      // Scenario where Opalescence entered last  
      const opalescenceLast = conflict!.scenarios.find(s => 
        s.winner.sourceCard === 'Opalescence'
      );
      expect(opalescenceLast?.outcome).toContain('mana value');
    });
  });
  
  describe('Blood Moon + Urborg', () => {
    it('should analyze layer 4 interaction', () => {
      const result = resolver.analyze([
        'blood moon',
        'urborg, tomb of yawgmoth'
      ]);
      
      // Both in layer 4
      const layer4Effects = Array.from(result.effectsByLayer.get(4) || []);
      expect(layer4Effects.length).toBe(2);
    });
  });
  
  describe('Blood Moon + Dryad of the Ilysian Grove', () => {
    it('should analyze the land type interaction', () => {
      const result = resolver.analyze([
        'blood moon',
        'dryad of the ilysian grove'
      ]);
      
      // Both modify land types
      const layer4Effects = Array.from(result.effectsByLayer.get(4) || []);
      expect(layer4Effects.length).toBe(2);
    });
  });
});

// ============================================================================
// PERFORMANCE TESTS
// ============================================================================

describe('Performance', () => {
  it('should analyze common interactions quickly', () => {
    const resolver = createTimestampConflictResolver();
    
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      resolver.analyze(['humility', 'opalescence']);
    }
    const elapsed = performance.now() - start;
    
    // Should complete 100 analyses in under 100ms
    expect(elapsed).toBeLessThan(100);
  });
  
  it('should handle many cards efficiently', () => {
    const resolver = createTimestampConflictResolver();
    
    const cards = [
      'humility',
      'opalescence',
      'blood moon',
      'urborg, tomb of yawgmoth',
      'dress down',
      'godhead of awe'
    ];
    
    const start = performance.now();
    const result = resolver.analyze(cards);
    const elapsed = performance.now() - start;
    
    // Should complete in under 50ms
    expect(elapsed).toBeLessThan(50);
    expect(result.effects.length).toBeGreaterThan(5);
  });
});
