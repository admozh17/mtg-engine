/**
 * MTG Adaptive Router - Modular System Tests
 * 
 * CD17: Tests for multi-intent routing and module composition.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  createMultiIntentRouter,
  createIntentCompositionOrchestrator,
  createDefaultModules,
  createModularEngine,
  COMPOUND_PATTERNS,
  MODULE_DEPENDENCIES,
  MODULE_PRIORITY
} from '../modular';

describe('Multi-Intent Router', () => {
  const router = createMultiIntentRouter();
  
  describe('Basic Routing', () => {
    it('should route simple combat question', () => {
      const result = router.route('What happens when a 5/5 blocks a 2/2?');
      
      expect(result.primary.intent).toBe('CombatResolution');
      expect(result.isCompound).toBe(false);
      expect(result.intents.length).toBeGreaterThanOrEqual(1);
    });
    
    it('should route keyword question', () => {
      const result = router.route('How does flying work?');
      
      expect(result.primary.intent).toBe('KeywordRules');
    });
    
    it('should route layer question', () => {
      const result = router.route('How do Humility and Opalescence interact?');
      
      expect(result.primary.intent).toBe('CardInteraction');
      expect(result.intents.some(i => i.intent === 'CardInteraction')).toBe(true);
    });
  });
  
  describe('Compound Query Detection', () => {
    it('should detect combat-with-layers pattern', () => {
      const result = router.route(
        'What happens when a 5/5 with trample is blocked by a 2/2 with Humility in play?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('combat-with-layers');
    });
    
    it('should detect trigger-with-replacement pattern', () => {
      const result = router.route(
        'Does Blood Artist trigger if Rest in Peace is in play?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('trigger-with-replacement');
    });
    
    it('should detect keyword-conflict pattern', () => {
      const result = router.route(
        'How does deathtouch work with first strike?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('keyword-conflict');
    });
    
    it('should detect layers-interaction pattern', () => {
      const result = router.route(
        'How do Blood Moon and Urborg interact?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('layers-interaction');
    });
    
    it('should detect etb-with-blink pattern', () => {
      const result = router.route(
        'What happens when I blink a creature with an ETB trigger?'
      );
      
      expect(result.isCompound).toBe(true);
      expect(result.compoundPattern).toBe('etb-with-blink');
    });
  });
  
  describe('Execution Order', () => {
    it('should order intents by priority', () => {
      const result = router.route(
        'What happens when a 5/5 with trample is blocked by a 2/2 with Humility in play?'
      );
      
      // CardInteraction (layers) should be before CombatResolution
      const ciIndex = result.executionOrder.indexOf('CardInteraction');
      const crIndex = result.executionOrder.indexOf('CombatResolution');
      
      if (ciIndex >= 0 && crIndex >= 0) {
        expect(ciIndex).toBeLessThan(crIndex);
      }
    });
  });
  
  describe('Compound Feature Detection', () => {
    it('should detect hasGlobalModifierAndCombat', () => {
      const result = router.route('Combat with Humility in play');
      const features = router.detectCompoundFeatures(result.analysis);
      
      expect(features.hasGlobalModifierAndCombat).toBe(true);
    });
    
    it('should detect hasKeywordInteractionConflict', () => {
      const result = router.route('A creature with deathtouch and trample attacks');
      const features = router.detectCompoundFeatures(result.analysis);
      
      expect(features.hasKeywordInteractionConflict).toBe(true);
    });
  });
});

describe('Intent Composition Orchestrator', () => {
  let orchestrator: ReturnType<typeof createIntentCompositionOrchestrator>;
  
  beforeEach(() => {
    orchestrator = createIntentCompositionOrchestrator();
    orchestrator.registerModules(createDefaultModules());
  });
  
  describe('Module Registration', () => {
    it('should register all default modules', () => {
      const modules = createDefaultModules();
      
      for (const mod of modules) {
        expect(orchestrator.getModule(mod.id)).toBeDefined();
      }
    });
  });
  
  describe('Composition', () => {
    it('should compose combat question', async () => {
      const router = createMultiIntentRouter();
      const question = 'What happens when a 5/5 blocks a 2/2 with deathtouch?';
      const routing = router.route(question);
      
      const result = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      expect(result.modulesExecuted.length).toBeGreaterThan(0);
      expect(result.rulings.length).toBeGreaterThan(0);
      expect(result.confidence).toBeGreaterThan(0);
    });
    
    it('should process Humility correctly', async () => {
      const router = createMultiIntentRouter();
      const question = 'What happens when Humility is in play?';
      const routing = router.route(question);
      
      const result = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      expect(result.modulesExecuted).toContain('ContinuousEffects');
      expect(result.rulings.some(r => 
        r.ruling.toLowerCase().includes('1/1') ||
        r.ruling.toLowerCase().includes('lose') ||
        r.ruling.toLowerCase().includes('abilities')
      )).toBe(true);
    });
    
    it('should process Rest in Peace correctly', async () => {
      const router = createMultiIntentRouter();
      const question = 'How does Rest in Peace affect death triggers?';
      const routing = router.route(question);
      
      const result = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      expect(result.modulesExecuted).toContain('ZoneTransitions');
      expect(result.rulings.some(r => 
        r.ruling.toLowerCase().includes('exile') ||
        r.ruling.toLowerCase().includes('trigger')
      )).toBe(true);
    });
    
    it('should handle compound queries with multiple modules', async () => {
      const router = createMultiIntentRouter();
      const question = 'What happens when a 5/5 with trample is blocked by a 2/2 with Humility in play?';
      const routing = router.route(question);
      
      const result = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      // Should use both ContinuousEffects and CombatResolution
      expect(result.modulesExecuted.length).toBeGreaterThanOrEqual(2);
      expect(result.rulings.some(r => 
        r.ruling.toLowerCase().includes('humility') ||
        r.ruling.toLowerCase().includes('1/1')
      )).toBe(true);
    });
  });
  
  describe('Trace Generation', () => {
    it('should generate trace entries', async () => {
      const router = createMultiIntentRouter();
      const question = 'How does combat work?';
      const routing = router.route(question);
      
      const result = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      expect(result.trace.length).toBeGreaterThan(0);
      expect(result.trace.some(t => t.phase === 'check')).toBe(true);
    });
  });
});

describe('Modular Engine Integration', () => {
  it('should create a complete engine', () => {
    const engine = createModularEngine();
    
    expect(engine.router).toBeDefined();
    expect(engine.orchestrator).toBeDefined();
    expect(engine.modules.length).toBeGreaterThan(0);
  });
  
  it('should process a question end-to-end', async () => {
    const engine = createModularEngine({ enableTracing: true });
    
    const { routing, composition } = await engine.process(
      'What happens when a 5/5 with trample blocks a 2/2 with deathtouch?'
    );
    
    expect(routing.primary).toBeDefined();
    expect(composition.answer).toBeTruthy();
    expect(composition.rulings.length).toBeGreaterThan(0);
  });
  
  it('should handle compound queries', async () => {
    const engine = createModularEngine();
    
    const { routing, composition } = await engine.process(
      'What happens when a creature with deathtouch and first strike attacks?'
    );
    
    expect(routing.isCompound).toBe(true);
    expect(composition.modulesExecuted.length).toBeGreaterThan(1);
  });
});

describe('Module Dependencies', () => {
  it('should have valid dependency graph', () => {
    for (const [moduleId, deps] of Object.entries(MODULE_DEPENDENCIES)) {
      for (const dep of deps) {
        // Dependency should also be a valid module
        expect(MODULE_PRIORITY[dep]).toBeDefined();
        
        // Dependency should have lower or equal priority (runs earlier)
        expect(MODULE_PRIORITY[dep]).toBeLessThanOrEqual(MODULE_PRIORITY[moduleId as keyof typeof MODULE_PRIORITY]);
      }
    }
  });
  
  it('should have no circular dependencies', () => {
    const visited = new Set<string>();
    const visiting = new Set<string>();
    
    const hasCycle = (moduleId: string): boolean => {
      if (visiting.has(moduleId)) return true;
      if (visited.has(moduleId)) return false;
      
      visiting.add(moduleId);
      const deps = MODULE_DEPENDENCIES[moduleId as keyof typeof MODULE_DEPENDENCIES] || [];
      
      for (const dep of deps) {
        if (hasCycle(dep)) return true;
      }
      
      visiting.delete(moduleId);
      visited.add(moduleId);
      return false;
    };
    
    for (const moduleId of Object.keys(MODULE_DEPENDENCIES)) {
      expect(hasCycle(moduleId)).toBe(false);
    }
  });
});

describe('Compound Patterns', () => {
  it('should have valid patterns', () => {
    for (const pattern of COMPOUND_PATTERNS) {
      expect(pattern.id).toBeTruthy();
      expect(pattern.description).toBeTruthy();
      expect(pattern.requiredModules.length).toBeGreaterThan(0);
      expect(pattern.executionOrder.length).toBeGreaterThan(0);
      expect(pattern.examples.length).toBeGreaterThan(0);
    }
  });
  
  it('should match example queries', () => {
    const router = createMultiIntentRouter();
    
    for (const pattern of COMPOUND_PATTERNS) {
      for (const example of pattern.examples) {
        const result = router.route(example);
        
        // The pattern should be detected
        expect(result.compoundPattern).toBe(pattern.id);
      }
    }
  });
});
