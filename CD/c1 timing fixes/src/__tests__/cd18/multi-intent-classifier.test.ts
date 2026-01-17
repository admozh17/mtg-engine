/**
 * Multi-Intent Classifier Tests
 * 
 * CD18: Tests for multi-intent semantic classification and orchestration.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  MultiIntentClassifier,
  createMultiIntentClassifier,
  toMultiIntentResult
} from '../semantic/multi-intent-classifier';
import {
  MultiIntentSemanticOrchestrator,
  createMultiIntentSemanticOrchestrator
} from '../semantic/multi-intent-orchestrator';
import {
  RoutingContextLoader,
  createRoutingContextLoader,
  detectRoutingSignals,
  needsRoutingContext
} from '../semantic/context';
import { createQuestionAnalyzer } from '../core/question-analyzer';

// ============================================================================
// MOCK RESPONSES
// ============================================================================

const MOCK_RESPONSES: Record<string, string> = {
  'combat-simple': JSON.stringify({
    intents: [
      { intent: 'CombatResolution', confidence: 0.95, reason: 'Combat with P/T values' }
    ],
    executionHint: ['CombatResolution'],
    topics: ['combat'],
    chainOfThought: 'Simple combat question'
  }),
  
  'combat-with-humility': JSON.stringify({
    intents: [
      { intent: 'CardInteraction', confidence: 0.95, reason: 'Humility affects P/T via layers' },
      { intent: 'CombatResolution', confidence: 0.90, reason: 'Combat scenario with blocking' }
    ],
    executionHint: ['CardInteraction', 'CombatResolution'],
    compoundPattern: 'combat-with-layers',
    topics: ['combat', 'layers', 'continuous'],
    chainOfThought: 'Humility modifies P/T, then combat resolves with modified stats'
  }),
  
  'deathtouch-first-strike': JSON.stringify({
    intents: [
      { intent: 'CombatResolution', confidence: 0.90, reason: 'Combat scenario' },
      { intent: 'KeywordRules', confidence: 0.90, reason: 'Keyword interaction' }
    ],
    executionHint: ['KeywordRules', 'CombatResolution'],
    compoundPattern: 'keyword-conflict',
    topics: ['combat', 'keywords'],
    chainOfThought: 'Keywords affect damage timing and lethality'
  }),
  
  'blood-artist-rip': JSON.stringify({
    intents: [
      { intent: 'ZoneReplacement', confidence: 0.95, reason: 'Rest in Peace replacement effect' },
      { intent: 'CardInteraction', confidence: 0.85, reason: 'Card interaction' }
    ],
    executionHint: ['ZoneReplacement', 'CardInteraction'],
    compoundPattern: 'trigger-with-replacement',
    topics: ['replacement', 'triggers'],
    chainOfThought: 'RIP replaces graveyard, Blood Artist needs graveyard'
  }),
  
  'flying-simple': JSON.stringify({
    intents: [
      { intent: 'KeywordRules', confidence: 0.98, reason: 'Simple keyword question' }
    ],
    executionHint: ['KeywordRules'],
    topics: ['keywords'],
    chainOfThought: 'Single keyword rules question'
  }),
  
  'blood-moon-urborg': JSON.stringify({
    intents: [
      { intent: 'CardInteraction', confidence: 0.95, reason: 'Layer interaction between cards' },
      { intent: 'GeneralRules', confidence: 0.70, reason: 'Layer system knowledge needed' }
    ],
    executionHint: ['GeneralRules', 'CardInteraction'],
    compoundPattern: 'layers-interaction',
    topics: ['layers', 'continuous', 'mana'],
    chainOfThought: 'Both apply in layer 4, timestamp determines order'
  })
};

// Mock Ollama responses
function mockOllamaResponse(question: string): string {
  const q = question.toLowerCase();
  
  if (q.includes('humility')) {
    return MOCK_RESPONSES['combat-with-humility'];
  }
  if (q.includes('deathtouch') && q.includes('first strike')) {
    return MOCK_RESPONSES['deathtouch-first-strike'];
  }
  if (q.includes('blood artist') || q.includes('rest in peace')) {
    return MOCK_RESPONSES['blood-artist-rip'];
  }
  if (q.includes('blood moon') && q.includes('urborg')) {
    return MOCK_RESPONSES['blood-moon-urborg'];
  }
  if (q.includes('flying') && !q.includes('block') && !q.includes('combat')) {
    return MOCK_RESPONSES['flying-simple'];
  }
  if (q.includes('block') || q.includes('attack') || /\d+\/\d+/.test(q)) {
    return MOCK_RESPONSES['combat-simple'];
  }
  
  return MOCK_RESPONSES['combat-simple'];
}

// ============================================================================
// UNIT TESTS: Multi-Intent Classifier
// ============================================================================

describe('MultiIntentClassifier', () => {
  let classifier: MultiIntentClassifier;
  
  beforeEach(() => {
    classifier = createMultiIntentClassifier({
      enableChainOfThought: true,
      enableFewShot: true,
      minIntentConfidence: 0.4
    });
    
    // Mock fetch for Ollama
    vi.stubGlobal('fetch', vi.fn((url: string, options: any) => {
      if (url.includes('/api/tags')) {
        return Promise.resolve({ ok: true });
      }
      
      const body = JSON.parse(options.body);
      const question = body.prompt;
      const mockResponse = mockOllamaResponse(question);
      
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: mockResponse })
      });
    }));
  });
  
  describe('Simple Intent Classification', () => {
    it('should classify simple combat question', async () => {
      const result = await classifier.classify('What happens when a 5/5 blocks a 2/2?');
      
      expect(result.primary.intent).toBe('CombatResolution');
      expect(result.intents.length).toBe(1);
      expect(result.isCompound).toBe(false);
    });
    
    it('should classify simple keyword question', async () => {
      const result = await classifier.classify('How does flying work?');
      
      expect(result.primary.intent).toBe('KeywordRules');
      expect(result.intents.length).toBe(1);
      expect(result.isCompound).toBe(false);
    });
  });
  
  describe('Compound Intent Classification', () => {
    it('should detect combat + layers compound', async () => {
      const result = await classifier.classify(
        'What happens when a 5/5 with trample is blocked by a 2/2 while Humility is on the battlefield?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.intents.length).toBeGreaterThan(1);
      expect(result.compoundPattern).toBe('combat-with-layers');
      expect(result.intents.some(i => i.intent === 'CardInteraction')).toBe(true);
      expect(result.intents.some(i => i.intent === 'CombatResolution')).toBe(true);
    });
    
    it('should detect keyword conflict compound', async () => {
      const result = await classifier.classify(
        'How does a creature with deathtouch and first strike work in combat?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('keyword-conflict');
      expect(result.intents.some(i => i.intent === 'KeywordRules')).toBe(true);
      expect(result.intents.some(i => i.intent === 'CombatResolution')).toBe(true);
    });
    
    it('should detect trigger + replacement compound', async () => {
      const result = await classifier.classify(
        'Does Blood Artist trigger if Rest in Peace is on the battlefield?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('trigger-with-replacement');
      expect(result.intents.some(i => i.intent === 'ZoneReplacement')).toBe(true);
    });
    
    it('should detect layers interaction compound', async () => {
      const result = await classifier.classify(
        'How do Blood Moon and Urborg interact?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('layers-interaction');
      expect(result.intents.some(i => i.intent === 'CardInteraction')).toBe(true);
    });
  });
  
  describe('Execution Hints', () => {
    it('should provide execution order for compound queries', async () => {
      const result = await classifier.classify(
        'What happens when a 5/5 with trample is blocked by a 2/2 while Humility is on the battlefield?'
      );
      
      expect(result.executionHint.length).toBeGreaterThan(0);
      // CardInteraction (layers) should come before CombatResolution
      const ciIndex = result.executionHint.indexOf('CardInteraction');
      const crIndex = result.executionHint.indexOf('CombatResolution');
      
      if (ciIndex >= 0 && crIndex >= 0) {
        expect(ciIndex).toBeLessThan(crIndex);
      }
    });
  });
  
  describe('Chain of Thought', () => {
    it('should include chain of thought reasoning', async () => {
      const result = await classifier.classify(
        'Does Blood Artist trigger if Rest in Peace is on the battlefield?'
      );
      
      expect(result.chainOfThought).toBeTruthy();
      expect(result.chainOfThought!.length).toBeGreaterThan(0);
    });
  });
  
  describe('Confidence Filtering', () => {
    it('should filter out low-confidence intents', async () => {
      const lowConfClassifier = createMultiIntentClassifier({
        minIntentConfidence: 0.85
      });
      
      // Mock with low confidence secondary intent
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          response: JSON.stringify({
            intents: [
              { intent: 'CombatResolution', confidence: 0.95, reason: 'High confidence' },
              { intent: 'KeywordRules', confidence: 0.50, reason: 'Low confidence' }
            ],
            executionHint: ['CombatResolution']
          })
        })
      })));
      
      const result = await lowConfClassifier.classify('Combat question');
      
      // Low confidence intent should be filtered out
      expect(result.intents.every(i => i.confidence >= 0.85)).toBe(true);
    });
  });
  
  describe('toMultiIntentResult Adapter', () => {
    it('should convert classification to routing format', async () => {
      const analyzer = createQuestionAnalyzer();
      const analysis = analyzer.analyze('Combat with Humility');
      
      const classification = await classifier.classify('Combat with Humility');
      const routing = toMultiIntentResult(classification, analysis);
      
      expect(routing.primary).toBeDefined();
      expect(routing.intents.length).toBeGreaterThan(0);
      expect(routing.analysis).toBe(analysis);
      expect(routing.trace.length).toBeGreaterThan(0);
    });
  });
});

// ============================================================================
// INTEGRATION TESTS: Multi-Intent Orchestrator
// ============================================================================

describe('MultiIntentSemanticOrchestrator', () => {
  let orchestrator: MultiIntentSemanticOrchestrator;
  
  beforeEach(async () => {
    orchestrator = createMultiIntentSemanticOrchestrator({
      enableSemanticClassification: true,
      enableFeatureFallback: true
    });
    
    // Initialize with default modules
    await orchestrator.initialize();
    
    // Mock fetch
    vi.stubGlobal('fetch', vi.fn((url: string, options: any) => {
      if (url.includes('/api/tags')) {
        return Promise.resolve({ ok: true });
      }
      
      const body = JSON.parse(options.body);
      const mockResponse = mockOllamaResponse(body.prompt);
      
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: mockResponse })
      });
    }));
  });
  
  describe('Full Pipeline Processing', () => {
    it('should process simple question', async () => {
      const result = await orchestrator.process('What happens when a 5/5 blocks a 2/2?');
      
      expect(result.question).toBeTruthy();
      expect(result.classification.primary).toBeDefined();
      expect(result.routing.primary).toBeDefined();
      expect(result.composition.modulesExecuted.length).toBeGreaterThan(0);
    });
    
    it('should process compound question with multiple modules', async () => {
      const result = await orchestrator.process(
        'What happens when a 5/5 with trample is blocked by a 2/2 while Humility is on the battlefield?'
      );
      
      expect(result.classification.isCompound).toBe(true);
      expect(result.routing.isCompound).toBe(true);
      expect(result.composition.modulesExecuted.length).toBeGreaterThanOrEqual(2);
    });
  });
  
  describe('Classification-Only Mode', () => {
    it('should return classification without module execution', async () => {
      const result = await orchestrator.process('Combat question', { classifyOnly: true });
      
      expect(result.classification.primary).toBeDefined();
      expect(result.composition.modulesExecuted.length).toBe(0);
    });
  });
  
  describe('Forced Intents', () => {
    it('should use forced intents for testing', async () => {
      const result = await orchestrator.process('Any question', {
        forceIntents: ['CardInteraction', 'CombatResolution']
      });
      
      expect(result.classification.intents[0].intent).toBe('CardInteraction');
      expect(result.classification.intents[1].intent).toBe('CombatResolution');
      expect(result.classification.isCompound).toBe(true);
    });
  });
  
  describe('Bypass LLM Mode', () => {
    it('should use feature-based routing when LLM is bypassed', async () => {
      const result = await orchestrator.process(
        'What happens when a 5/5 blocks a 2/2?',
        { bypassLLM: true }
      );
      
      expect(result.routing.primary).toBeDefined();
      // Should still route correctly via features
      expect(result.routing.primary.intent).toBe('CombatResolution');
    });
  });
  
  describe('Timing Information', () => {
    it('should provide timing breakdown', async () => {
      const result = await orchestrator.process('Simple question');
      
      expect(result.timing.analysisMs).toBeGreaterThanOrEqual(0);
      expect(result.timing.classificationMs).toBeGreaterThanOrEqual(0);
      expect(result.timing.compositionMs).toBeGreaterThanOrEqual(0);
      expect(result.totalTimeMs).toBeGreaterThan(0);
    });
  });
});

// ============================================================================
// EDGE CASE TESTS
// ============================================================================

describe('Edge Cases', () => {
  let classifier: MultiIntentClassifier;
  
  beforeEach(() => {
    classifier = createMultiIntentClassifier();
    
    vi.stubGlobal('fetch', vi.fn((url: string, options: any) => {
      if (url.includes('/api/tags')) {
        return Promise.resolve({ ok: true });
      }
      
      const body = JSON.parse(options.body);
      const mockResponse = mockOllamaResponse(body.prompt);
      
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: mockResponse })
      });
    }));
  });
  
  describe('Malformed LLM Response', () => {
    it('should handle invalid JSON gracefully', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: 'Not valid JSON at all' })
      })));
      
      const result = await classifier.classify('Any question');
      
      // Should fall back gracefully
      expect(result.primary).toBeDefined();
      expect(result.primary.intent).toBeDefined();
    });
    
    it('should handle missing fields', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          response: JSON.stringify({ intents: [] }) // Missing required fields
        })
      })));
      
      const result = await classifier.classify('Any question');
      
      expect(result.primary).toBeDefined();
    });
  });
  
  describe('Network Errors', () => {
    it('should handle timeout gracefully', async () => {
      vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('Timeout'))));
      
      const result = await classifier.classify('Any question');
      
      // Should return fallback classification
      expect(result.primary).toBeDefined();
      expect(result.rawResponse).toContain('Timeout');
    });
  });
  
  describe('Cache Behavior', () => {
    it('should cache and return cached results', async () => {
      const result1 = await classifier.classify('Same question');
      const result2 = await classifier.classify('Same question');
      
      // Second call should be from cache (0ms processing time)
      expect(result2.processingTimeMs).toBe(0);
    });
    
    it('should clear cache when requested', async () => {
      await classifier.classify('Cached question');
      classifier.clearCache();
      
      const result = await classifier.classify('Cached question');
      
      // Should not be from cache
      expect(result.processingTimeMs).toBeGreaterThan(0);
    });
  });
});

// ============================================================================
// ROUTING CONTEXT LOADER TESTS
// ============================================================================

describe('RoutingContextLoader', () => {
  let loader: RoutingContextLoader;
  
  beforeEach(() => {
    loader = createRoutingContextLoader({
      enabled: true,
      minSignalsForInjection: 1
    });
  });
  
  describe('Signal Detection', () => {
    it('should detect power/toughness', () => {
      const signals = loader.detectSignals('A 5/5 creature attacks');
      expect(signals.hasPowerToughness).toBe(true);
    });
    
    it('should detect keywords', () => {
      const signals = loader.detectSignals('A creature with trample and deathtouch');
      expect(signals.hasKeywords).toContain('trample');
      expect(signals.hasKeywords).toContain('deathtouch');
      expect(signals.hasKeywords.length).toBe(2);
    });
    
    it('should detect stack language', () => {
      const signals = loader.detectSignals('Can I respond to the trigger?');
      expect(signals.hasStackLanguage).toBe(true);
    });
    
    it('should detect replacement language', () => {
      const signals = loader.detectSignals('Rest in Peace exiles instead');
      expect(signals.hasReplacementLanguage).toBe(true);
    });
    
    it('should detect layer cards', () => {
      const signals = loader.detectSignals('Humility is on the battlefield');
      expect(signals.hasLayerCards).toBe(true);
    });
    
    it('should detect zone language', () => {
      const signals = loader.detectSignals('When it enters the battlefield');
      expect(signals.hasZoneLanguage).toBe(true);
    });
    
    it('should detect trigger language', () => {
      const signals = loader.detectSignals('Whenever a creature dies');
      expect(signals.hasTriggerLanguage).toBe(true);
    });
    
    it('should count multiple signals correctly', () => {
      const signals = loader.detectSignals(
        'A 5/5 with trample and deathtouch attacks while Humility is in play'
      );
      
      expect(signals.signalCount).toBeGreaterThanOrEqual(3);
      expect(signals.hasPowerToughness).toBe(true);
      expect(signals.hasKeywords.length).toBe(2);
      expect(signals.hasLayerCards).toBe(true);
    });
  });
  
  describe('Context Injection', () => {
    it('should inject context when signals detected', () => {
      const context = loader.getContext('A 5/5 with trample blocks a 2/2');
      
      expect(context.wasInjected).toBe(true);
      expect(context.content.length).toBeGreaterThan(0);
    });
    
    it('should not inject context when no signals', () => {
      const disabledLoader = createRoutingContextLoader({
        enabled: true,
        minSignalsForInjection: 10 // Very high threshold
      });
      
      const context = disabledLoader.getContext('Simple question');
      expect(context.wasInjected).toBe(false);
    });
    
    it('should estimate tokens', () => {
      const context = loader.getContext('A 5/5 with trample attacks');
      
      expect(context.tokenEstimate).toBeGreaterThan(0);
      expect(context.tokenEstimate).toBeLessThan(2000);
    });
  });
  
  describe('Abbreviation Expansion', () => {
    it('should expand known abbreviations', () => {
      const context = loader.getContext('Does RIP stop ETB triggers?');
      
      // Should include abbreviation expansions
      expect(context.content).toContain('Rest in Peace');
      expect(context.content).toContain('Enters the Battlefield');
    });
    
    it('should allow adding custom abbreviations', () => {
      loader.addAbbreviation('LED', "Lion's Eye Diamond");
      
      const context = loader.getContext('Can I crack LED in response?');
      expect(context.content).toContain("Lion's Eye Diamond");
    });
  });
  
  describe('Condensed Mode', () => {
    it('should use condensed hints when configured', () => {
      const condensedLoader = createRoutingContextLoader({
        enabled: true,
        useCondensedHints: true,
        minSignalsForInjection: 1
      });
      
      const fullLoader = createRoutingContextLoader({
        enabled: true,
        useCondensedHints: false,
        minSignalsForInjection: 1
      });
      
      const condensed = condensedLoader.getContext('A 5/5 with trample');
      const full = fullLoader.getContext('A 5/5 with trample');
      
      // Condensed should be shorter
      expect(condensed.tokenEstimate).toBeLessThan(full.tokenEstimate);
    });
  });
});

describe('Standalone Signal Helpers', () => {
  it('detectRoutingSignals should work without loader', () => {
    const signals = detectRoutingSignals('5/5 with trample');
    
    expect(signals.hasPowerToughness).toBe(true);
    expect(signals.hasKeywords).toContain('trample');
  });
  
  it('needsRoutingContext should return boolean', () => {
    expect(needsRoutingContext('5/5 with trample', 1)).toBe(true);
    expect(needsRoutingContext('hello', 5)).toBe(false);
  });
});

// ============================================================================
// CONTEXT INTEGRATION TESTS
// ============================================================================

describe('Classifier with Context Injection', () => {
  let classifier: MultiIntentClassifier;
  
  beforeEach(() => {
    classifier = createMultiIntentClassifier({
      enableContextInjection: true,
      useCondensedContext: false,
      minSignalsForContext: 2
    });
    
    // Mock fetch
    vi.stubGlobal('fetch', vi.fn((url: string, options: any) => {
      if (url.includes('/api/tags')) {
        return Promise.resolve({ ok: true });
      }
      
      const body = JSON.parse(options.body);
      const mockResponse = mockOllamaResponse(body.prompt);
      
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ response: mockResponse })
      });
    }));
  });
  
  it('should detect signals through classifier', () => {
    const signals = classifier.detectSignals('5/5 trample blocks 2/2 deathtouch with Humility');
    
    expect(signals.hasPowerToughness).toBe(true);
    expect(signals.hasKeywords.length).toBeGreaterThan(0);
    expect(signals.hasLayerCards).toBe(true);
  });
  
  it('should get injected context through classifier', () => {
    const context = classifier.getInjectedContext('5/5 trample blocks 2/2 with Humility');
    
    expect(context.wasInjected).toBe(true);
    expect(context.signals.signalCount).toBeGreaterThan(0);
  });
  
  it('should allow adding abbreviations through classifier', () => {
    classifier.addAbbreviation('SFM', 'Stoneforge Mystic');
    
    const context = classifier.getInjectedContext('SFM equips Batterskull');
    // Abbreviation should be in the loader
    expect(classifier.getContextLoader().getAbbreviations()['sfm']).toBe('Stoneforge Mystic');
  });
});
