/**
 * Verb-Based Classification Tests
 * 
 * CD19: Tests for verb-based intent detection without card knowledge.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  VerbBasedIntentDetector,
  createVerbBasedDetector,
  VERB_SIGNALS,
  STRUCTURAL_SIGNALS,
  CARD_DOMAIN_DICTIONARY
} from '../semantic/verb-based-detector';
import {
  VerbBasedLLMClassifier,
  createVerbBasedLLMClassifier
} from '../semantic/verb-based-llm-classifier';

// ============================================================================
// VERB-BASED DETECTOR TESTS
// ============================================================================

describe('VerbBasedIntentDetector', () => {
  let detector: VerbBasedIntentDetector;
  
  beforeEach(() => {
    detector = createVerbBasedDetector();
  });
  
  // --------------------------------------------------------------------------
  // VERB DETECTION
  // --------------------------------------------------------------------------
  
  describe('Verb Detection', () => {
    it('should detect combat verbs', () => {
      const result = detector.detect('What happens when a creature blocks another?');
      
      expect(result.verbSignals.verbs).toContain('block');
      expect(result.verbSignals.domains.has('CombatResolution')).toBe(true);
    });
    
    it('should detect attack verb', () => {
      const result = detector.detect('When I attack with my creature');
      
      expect(result.verbSignals.verbs).toContain('attack');
      expect(result.verbSignals.domains.has('CombatResolution')).toBe(true);
    });
    
    it('should detect stack verbs', () => {
      const result = detector.detect('Can I respond to the spell before it resolves?');
      
      expect(result.verbSignals.verbs).toContain('respond');
      expect(result.verbSignals.verbs).toContain('resolve');
      expect(result.verbSignals.domains.has('StackTiming')).toBe(true);
    });
    
    it('should detect zone verbs', () => {
      const result = detector.detect('When the creature dies, it goes to exile');
      
      expect(result.verbSignals.verbs).toContain('die');
      expect(result.verbSignals.verbs).toContain('exile');
      expect(result.verbSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect replacement verb (instead)', () => {
      const result = detector.detect('It goes to exile instead of the graveyard');
      
      expect(result.verbSignals.verbs).toContain('instead');
      expect(result.verbSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect trigger verb', () => {
      const result = detector.detect('Does the ability trigger?');
      
      expect(result.verbSignals.verbs).toContain('trigger');
      expect(result.verbSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect blink/flicker verbs', () => {
      const result = detector.detect('If I blink my creature');
      
      expect(result.verbSignals.verbs).toContain('blink');
      expect(result.verbSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect multiple verbs from different domains', () => {
      const result = detector.detect('Can I respond to the trigger before the creature blocks?');
      
      expect(result.verbSignals.verbs).toContain('respond');
      expect(result.verbSignals.verbs).toContain('trigger');
      expect(result.verbSignals.verbs).toContain('block');
      expect(result.verbSignals.domains.has('StackTiming')).toBe(true);
      expect(result.verbSignals.domains.has('ZoneReplacement')).toBe(true);
      expect(result.verbSignals.domains.has('CombatResolution')).toBe(true);
    });
  });
  
  // --------------------------------------------------------------------------
  // STRUCTURAL DETECTION
  // --------------------------------------------------------------------------
  
  describe('Structural Detection', () => {
    it('should detect P/T pattern', () => {
      const result = detector.detect('A 5/5 creature fights a 3/3');
      
      expect(result.structuralSignals.patterns).toContain('power-toughness');
      expect(result.structuralSignals.domains.has('CombatResolution')).toBe(true);
    });
    
    it('should detect when-clause pattern', () => {
      const result = detector.detect('When a creature enters the battlefield');
      
      expect(result.structuralSignals.patterns).toContain('when-clause');
      expect(result.structuralSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect would-clause pattern', () => {
      const result = detector.detect('If a creature would die');
      
      expect(result.structuralSignals.patterns).toContain('would-clause');
      expect(result.structuralSignals.domains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect timing-clause pattern', () => {
      const result = detector.detect('Before the spell resolves');
      
      expect(result.structuralSignals.patterns).toContain('timing-clause');
      expect(result.structuralSignals.domains.has('StackTiming')).toBe(true);
    });
    
    it('should detect layer reference', () => {
      const result = detector.detect('What layer does this apply in?');
      
      expect(result.structuralSignals.patterns).toContain('layer-reference');
      expect(result.structuralSignals.domains.has('CardInteraction')).toBe(true);
    });
    
    it('should detect SBA reference', () => {
      const result = detector.detect('Does state-based action check happen?');
      
      expect(result.structuralSignals.patterns).toContain('sba-reference');
      expect(result.structuralSignals.domains.has('GeneralRules')).toBe(true);
    });
    
    it('should detect how-works pattern', () => {
      const result = detector.detect('How does flying work?');
      
      expect(result.structuralSignals.patterns).toContain('how-works');
      expect(result.structuralSignals.domains.has('KeywordRules')).toBe(true);
    });
  });
  
  // --------------------------------------------------------------------------
  // CARD DOMAIN DETECTION
  // --------------------------------------------------------------------------
  
  describe('Card Domain Detection', () => {
    it('should detect layer cards → CardInteraction', () => {
      const result = detector.detect('With Humility on the battlefield');
      
      expect(result.cardDomains.has('CardInteraction')).toBe(true);
      expect(result.cardDomains.get('CardInteraction')).toContain('humility');
    });
    
    it('should detect Blood Moon → CardInteraction', () => {
      const result = detector.detect('Blood Moon is in play');
      
      expect(result.cardDomains.has('CardInteraction')).toBe(true);
    });
    
    it('should detect replacement cards → ZoneReplacement', () => {
      const result = detector.detect('Rest in Peace is on the battlefield');
      
      expect(result.cardDomains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should detect multiple cards from different domains', () => {
      const result = detector.detect('Humility and Rest in Peace are both in play');
      
      expect(result.cardDomains.has('CardInteraction')).toBe(true);
      expect(result.cardDomains.has('ZoneReplacement')).toBe(true);
    });
    
    it('should NOT require knowing what cards do', () => {
      // This test verifies the key design principle:
      // The detector maps cards to domains without knowing effects
      
      const result = detector.detect('Humility is on the battlefield');
      
      // We know Humility → CardInteraction, but we don't know it "sets P/T to 1/1"
      expect(result.cardDomains.has('CardInteraction')).toBe(true);
      
      // The detector doesn't contain effect descriptions
      expect(JSON.stringify(result)).not.toContain('1/1');
      expect(JSON.stringify(result)).not.toContain('removes abilities');
    });
  });
  
  // --------------------------------------------------------------------------
  // COMPOUND DETECTION
  // --------------------------------------------------------------------------
  
  describe('Compound Detection', () => {
    it('should detect combat + layer compound', () => {
      const result = detector.detect('What happens when a 5/5 blocks a 2/2 with Humility in play?');
      
      expect(result.isCompound).toBe(true);
      expect(result.recommendedIntents.some(r => r.intent === 'CombatResolution')).toBe(true);
      expect(result.recommendedIntents.some(r => r.intent === 'CardInteraction')).toBe(true);
    });
    
    it('should detect trigger + replacement compound', () => {
      const result = detector.detect('Does Blood Artist trigger with Rest in Peace in play?');
      
      expect(result.isCompound).toBe(true);
      expect(result.recommendedIntents.some(r => r.intent === 'ZoneReplacement')).toBe(true);
    });
    
    it('should detect stack + zone compound', () => {
      const result = detector.detect('Can I respond to the death trigger?');
      
      expect(result.isCompound).toBe(true);
      expect(result.recommendedIntents.some(r => r.intent === 'StackTiming')).toBe(true);
      expect(result.recommendedIntents.some(r => r.intent === 'ZoneReplacement')).toBe(true);
    });
    
    it('should NOT be compound for simple questions', () => {
      const result = detector.detect('How does flying work?');
      
      expect(result.isCompound).toBe(false);
    });
  });
  
  // --------------------------------------------------------------------------
  // EXECUTION ORDER
  // --------------------------------------------------------------------------
  
  describe('Execution Order', () => {
    it('should order CardInteraction before CombatResolution', () => {
      const result = detector.detect('Combat with Humility in play');
      
      const ciIndex = result.executionOrder.indexOf('CardInteraction');
      const crIndex = result.executionOrder.indexOf('CombatResolution');
      
      if (ciIndex >= 0 && crIndex >= 0) {
        expect(ciIndex).toBeLessThan(crIndex);
      }
    });
    
    it('should order ZoneReplacement before StackTiming', () => {
      const result = detector.detect('Respond to the death trigger');
      
      const zrIndex = result.executionOrder.indexOf('ZoneReplacement');
      const stIndex = result.executionOrder.indexOf('StackTiming');
      
      if (zrIndex >= 0 && stIndex >= 0) {
        expect(zrIndex).toBeLessThan(stIndex);
      }
    });
  });
  
  // --------------------------------------------------------------------------
  // SOURCE TRACKING
  // --------------------------------------------------------------------------
  
  describe('Source Tracking', () => {
    it('should track verb sources', () => {
      const result = detector.detect('The creature blocks');
      
      const combatIntent = result.recommendedIntents.find(r => r.intent === 'CombatResolution');
      expect(combatIntent).toBeDefined();
      expect(combatIntent!.sources.some(s => s.startsWith('verb:'))).toBe(true);
    });
    
    it('should track pattern sources', () => {
      const result = detector.detect('A 5/5 creature');
      
      const combatIntent = result.recommendedIntents.find(r => r.intent === 'CombatResolution');
      expect(combatIntent).toBeDefined();
      expect(combatIntent!.sources.some(s => s.startsWith('pattern:'))).toBe(true);
    });
    
    it('should track card sources', () => {
      const result = detector.detect('Humility is in play');
      
      const interactionIntent = result.recommendedIntents.find(r => r.intent === 'CardInteraction');
      expect(interactionIntent).toBeDefined();
      expect(interactionIntent!.sources.some(s => s.startsWith('card:'))).toBe(true);
    });
  });
});

// ============================================================================
// VERB-BASED LLM CLASSIFIER TESTS
// ============================================================================

describe('VerbBasedLLMClassifier', () => {
  let classifier: VerbBasedLLMClassifier;
  
  // Mock LLM responses
  const mockLLMResponse = (question: string): string => {
    if (question.includes('block')) {
      return JSON.stringify({
        intents: [
          { intent: 'CombatResolution', confidence: 0.9, reason: 'verb:block' }
        ],
        verbs_detected: ['block'],
        patterns_detected: []
      });
    }
    if (question.includes('respond')) {
      return JSON.stringify({
        intents: [
          { intent: 'StackTiming', confidence: 0.85, reason: 'verb:respond' }
        ],
        verbs_detected: ['respond'],
        patterns_detected: []
      });
    }
    return JSON.stringify({ intents: [], verbs_detected: [], patterns_detected: [] });
  };
  
  beforeEach(() => {
    classifier = createVerbBasedLLMClassifier({
      useLLM: true,
      llmWeight: 0.4
    });
    
    // Mock fetch
    vi.stubGlobal('fetch', vi.fn((url: string, options: any) => {
      if (url.includes('/api/tags')) {
        return Promise.resolve({ ok: true });
      }
      
      const body = JSON.parse(options.body);
      const question = body.prompt;
      const mockResponse = mockLLMResponse(question);
      
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: mockResponse })
      });
    }));
  });
  
  describe('Fast Classification (No LLM)', () => {
    it('should classify using detector only', () => {
      const result = classifier.classifyFast('A 5/5 blocks a 2/2');
      
      expect(result.llmIntents).toHaveLength(0);
      expect(result.detectorIntents.length).toBeGreaterThan(0);
      expect(result.finalIntents.some(i => i.intent === 'CombatResolution')).toBe(true);
    });
    
    it('should be fast (no async)', () => {
      const start = Date.now();
      classifier.classifyFast('Quick question about blocking');
      const duration = Date.now() - start;
      
      expect(duration).toBeLessThan(50); // Should be very fast
    });
  });
  
  describe('Full Classification (With LLM)', () => {
    it('should combine detector and LLM results', async () => {
      const result = await classifier.classify('A creature blocks another');
      
      expect(result.detectorIntents.length).toBeGreaterThan(0);
      expect(result.finalIntents.length).toBeGreaterThan(0);
    });
    
    it('should weight results correctly', async () => {
      const result = await classifier.classify('Can I respond?');
      
      // Both detector and LLM should contribute
      // Final confidence should reflect weighted combination
      const stackIntent = result.finalIntents.find(i => i.intent === 'StackTiming');
      expect(stackIntent).toBeDefined();
    });
  });
  
  describe('Compound Detection', () => {
    it('should detect compound queries', () => {
      const result = classifier.classifyFast('A 5/5 blocks with Humility in play');
      
      expect(result.isCompound).toBe(true);
    });
  });
  
  describe('Execution Order', () => {
    it('should provide execution order', () => {
      const result = classifier.classifyFast('Combat with Humility');
      
      expect(result.executionOrder.length).toBeGreaterThan(0);
    });
  });
});

// ============================================================================
// REAL-WORLD QUESTION TESTS
// ============================================================================

describe('Real-World Questions (Verb-Based)', () => {
  let detector: VerbBasedIntentDetector;
  
  beforeEach(() => {
    detector = createVerbBasedDetector();
  });
  
  const testCases = [
    {
      question: 'What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?',
      expectedDomains: ['CombatResolution'],
      expectedVerbs: ['block'],
      expectedPatterns: ['power-toughness'],
      shouldBeCompound: false
    },
    {
      question: 'What happens when a 5/5 attacks while Humility is in play?',
      expectedDomains: ['CombatResolution', 'CardInteraction'],
      expectedVerbs: ['attack'],
      shouldBeCompound: true
    },
    {
      question: 'Does Blood Artist trigger if Rest in Peace is on the battlefield?',
      expectedDomains: ['ZoneReplacement'],
      expectedVerbs: ['trigger'],
      shouldBeCompound: false
    },
    {
      question: 'Can I respond to the death trigger before the creature is exiled?',
      expectedDomains: ['StackTiming', 'ZoneReplacement'],
      expectedVerbs: ['respond', 'trigger', 'exile'],
      shouldBeCompound: true
    },
    {
      question: 'How does flying work?',
      expectedDomains: ['KeywordRules'],
      expectedPatterns: ['how-works'],
      shouldBeCompound: false
    },
    {
      question: 'If I blink my creature, does it keep its counters?',
      expectedDomains: ['ZoneReplacement'],
      expectedVerbs: ['blink'],
      shouldBeCompound: false
    },
    {
      question: 'What happens if a creature would die but it has indestructible?',
      expectedDomains: ['ZoneReplacement'],
      expectedVerbs: ['die'],
      expectedPatterns: ['would-clause'],
      shouldBeCompound: false
    }
  ];
  
  for (const tc of testCases) {
    it(`should correctly classify: "${tc.question.slice(0, 50)}..."`, () => {
      const result = detector.detect(tc.question);
      
      // Check expected domains
      for (const domain of tc.expectedDomains) {
        expect(result.recommendedIntents.some(r => r.intent === domain)).toBe(true);
      }
      
      // Check expected verbs
      if (tc.expectedVerbs) {
        for (const verb of tc.expectedVerbs) {
          expect(result.verbSignals.verbs).toContain(verb);
        }
      }
      
      // Check expected patterns
      if (tc.expectedPatterns) {
        for (const pattern of tc.expectedPatterns) {
          expect(result.structuralSignals.patterns).toContain(pattern);
        }
      }
      
      // Check compound status
      expect(result.isCompound).toBe(tc.shouldBeCompound);
    });
  }
});

// ============================================================================
// CARD DICTIONARY TESTS
// ============================================================================

describe('Card Domain Dictionary', () => {
  it('should have layer cards mapped to CardInteraction', () => {
    const layerCards = ['humility', 'blood moon', 'urborg', 'dress down', 'opalescence'];
    
    for (const card of layerCards) {
      expect(CARD_DOMAIN_DICTIONARY[card]).toContain('CardInteraction');
    }
  });
  
  it('should have replacement cards mapped to ZoneReplacement', () => {
    const replacementCards = ['rest in peace', 'leyline of the void'];
    
    for (const card of replacementCards) {
      expect(CARD_DOMAIN_DICTIONARY[card]).toContain('ZoneReplacement');
    }
  });
  
  it('should NOT contain effect descriptions', () => {
    // The dictionary should only map cards to domains, not describe effects
    const dictionaryString = JSON.stringify(CARD_DOMAIN_DICTIONARY);
    
    expect(dictionaryString).not.toContain('1/1');
    expect(dictionaryString).not.toContain('removes abilities');
    expect(dictionaryString).not.toContain('mountain');
    expect(dictionaryString).not.toContain('graveyard');
    expect(dictionaryString).not.toContain('exile instead');
  });
});
