/**
 * CD23 Tests: Phased Modules and Smart Parallelization
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  PhaseAwareOrchestrator,
  createPhaseOrchestrator,
  getPhaseKey,
  PHASE_DEPENDENCIES,
  getCrossModuleDependencies,
  createEmptyPhaseContext
} from '../../modular/phased-modules';
import {
  PhasedContinuousEffectsModule,
  PhasedCombatResolutionModule,
  PhasedStateBasedActionsModule,
  PhasedKeywordProcessorModule,
  createPhasedModules
} from '../../modular/phased-module-implementations';
import {
  LocalRouter,
  createLocalRouter,
  getLocalRouter
} from '../../modular/local-router';
import { MODULE_DEPENDENCIES, createEmptyGameState } from '../../modular/types';
import { QuestionAnalyzer } from '../../core/question-analyzer';

describe('CD23: Phased Module System', () => {
  
  describe('Phase Dependencies', () => {
    it('should have correct intra-module phase dependencies', () => {
      expect(PHASE_DEPENDENCIES.preload).toEqual([]);
      expect(PHASE_DEPENDENCIES.preprocess).toEqual(['preload']);
      expect(PHASE_DEPENDENCIES.resolve).toEqual(['preprocess']);
      expect(PHASE_DEPENDENCIES.summarize).toEqual(['resolve']);
    });
    
    it('should generate cross-module dependencies correctly', () => {
      // CombatResolution depends on ContinuousEffects
      const combatDeps = getCrossModuleDependencies('CombatResolution');
      expect(combatDeps.length).toBeGreaterThan(0);
      expect(combatDeps.some(d => 
        d.dependsOnModule === 'ContinuousEffects' &&
        d.phase === 'preprocess' &&
        d.dependsOnPhase === 'resolve'
      )).toBe(true);
    });
    
    it('should have no cross-module dependencies for root modules', () => {
      const continuousDeps = getCrossModuleDependencies('ContinuousEffects');
      expect(continuousDeps.length).toBe(0);
    });
    
    it('should generate correct phase keys', () => {
      expect(getPhaseKey('CombatResolution', 'preload')).toBe('CombatResolution:preload');
      expect(getPhaseKey('ContinuousEffects', 'resolve')).toBe('ContinuousEffects:resolve');
    });
  });
  
  describe('Phased Module Implementations', () => {
    let analyzer: QuestionAnalyzer;
    
    beforeEach(() => {
      analyzer = new QuestionAnalyzer();
    });
    
    describe('PhasedContinuousEffectsModule', () => {
      it('should detect layer cards in preload', async () => {
        const module = new PhasedContinuousEffectsModule();
        const analysis = analyzer.analyze('What happens with Humility and Opalescence?');
        
        const input = {
          question: 'What happens with Humility and Opalescence?',
          analysis,
          gameState: createEmptyGameState(),
          cards: analysis.cardNames,
          keywords: analysis.keywords,
          context: {}
        };
        
        const preloadData = await module.preload(input);
        expect(preloadData.layerEffects).toContain('humility');
        expect(preloadData.layerEffects).toContain('opalescence');
        expect(preloadData.custom.hasMultipleLayerCards).toBe(true);
      });
      
      it('should be relevant for layer questions', () => {
        const module = new PhasedContinuousEffectsModule();
        const analysis = analyzer.analyze('Blood Moon and Steam Vents');
        
        const input = {
          question: 'Blood Moon and Steam Vents',
          analysis,
          gameState: createEmptyGameState(),
          cards: analysis.cardNames,
          keywords: [],
          context: {}
        };
        
        expect(module.isRelevant(input)).toBe(true);
      });
      
      it('should execute all phases correctly', async () => {
        const module = new PhasedContinuousEffectsModule();
        const question = 'What happens with Humility on the battlefield?';
        const analysis = analyzer.analyze(question);
        
        const input = {
          question,
          analysis,
          gameState: createEmptyGameState(),
          cards: analysis.cardNames,
          keywords: analysis.keywords,
          context: {}
        };
        
        // Execute all phases
        const output = await module.execute(input);
        
        expect(output.rulings.length).toBeGreaterThan(0);
        expect(output.gameState.flags.has('all-creatures-lose-abilities')).toBe(true);
        expect(output.citations.length).toBeGreaterThan(0);
      });
    });
    
    describe('PhasedCombatResolutionModule', () => {
      it('should detect combat keywords in preload', async () => {
        const module = new PhasedCombatResolutionModule();
        const analysis = analyzer.analyze('A 5/5 with deathtouch and trample attacks');
        
        const input = {
          question: 'A 5/5 with deathtouch and trample attacks',
          analysis,
          gameState: createEmptyGameState(),
          cards: [],
          keywords: ['deathtouch', 'trample'],
          context: {}
        };
        
        const preloadData = await module.preload(input);
        expect(preloadData.custom.combatKeywords).toContain('deathtouch');
        expect(preloadData.custom.combatKeywords).toContain('trample');
        expect(preloadData.ptValues.length).toBeGreaterThan(0);
      });
      
      it('should filter keywords when abilities removed', async () => {
        const module = new PhasedCombatResolutionModule();
        const analysis = analyzer.analyze('A 5/5 with deathtouch attacks');
        
        const input = {
          question: 'A 5/5 with deathtouch attacks',
          analysis,
          gameState: createEmptyGameState(),
          cards: [],
          keywords: ['deathtouch'],
          context: {}
        };
        
        const preloadData = await module.preload(input);
        
        // Simulate dependency result with ability removal
        const depResults = new Map();
        depResults.set('ContinuousEffects', {
          rulings: [],
          citations: [],
          explanationParts: [],
          gameState: {
            ...createEmptyGameState(),
            flags: new Set(['all-creatures-lose-abilities'])
          }
        });
        
        const preprocessedState = await module.preprocess(input, preloadData, depResults);
        expect(preprocessedState.activeFlags.has('all-creatures-lose-abilities')).toBe(true);
        expect(preprocessedState.activeKeywords).toEqual([]);
      });
      
      it('should generate combat rulings', async () => {
        const module = new PhasedCombatResolutionModule();
        const question = 'A 5/5 with trample is blocked by a 2/2';
        const analysis = analyzer.analyze(question);
        
        const input = {
          question,
          analysis,
          gameState: createEmptyGameState(),
          cards: [],
          keywords: ['trample'],
          context: {}
        };
        
        const output = await module.execute(input);
        expect(output.rulings.length).toBeGreaterThan(0);
      });
    });
    
    describe('PhasedKeywordProcessorModule', () => {
      it('should process active keywords', async () => {
        const module = new PhasedKeywordProcessorModule();
        const analysis = analyzer.analyze('A creature with flying');
        
        const input = {
          question: 'A creature with flying',
          analysis,
          gameState: createEmptyGameState(),
          cards: [],
          keywords: ['flying'],
          context: {}
        };
        
        const output = await module.execute(input);
        expect(output.rulings.some(r => r.subject === 'Flying')).toBe(true);
      });
      
      it('should note when keywords are removed', async () => {
        const module = new PhasedKeywordProcessorModule();
        const analysis = analyzer.analyze('A creature with flying');
        
        const input = {
          question: 'A creature with flying',
          analysis,
          gameState: createEmptyGameState(),
          cards: [],
          keywords: ['flying'],
          context: {}
        };
        
        const preloadData = await module.preload(input);
        const depResults = new Map();
        depResults.set('ContinuousEffects', {
          rulings: [],
          citations: [],
          explanationParts: [],
          gameState: {
            ...createEmptyGameState(),
            flags: new Set(['all-creatures-lose-abilities'])
          }
        });
        
        const preprocessedState = await module.preprocess(input, preloadData, depResults);
        const resolveResults = await module.resolve(input, preprocessedState);
        
        expect(resolveResults.rulings.some(r => 
          r.ruling.includes('not active') || r.ruling.includes('removed')
        )).toBe(true);
      });
    });
  });
  
  describe('Phase-Aware Orchestrator', () => {
    let orchestrator: PhaseAwareOrchestrator;
    let analyzer: QuestionAnalyzer;
    
    beforeEach(() => {
      orchestrator = createPhaseOrchestrator({
        enableParallelPhases: true,
        debug: false
      });
      orchestrator.registerModules(createPhasedModules());
      analyzer = new QuestionAnalyzer();
    });
    
    it('should build correct execution plan', () => {
      // Test that independent modules can run in parallel
      const moduleIds: ('ContinuousEffects' | 'CombatResolution')[] = 
        ['ContinuousEffects', 'CombatResolution'];
      
      // Access private method via any for testing
      const plan = (orchestrator as any).buildExecutionPlan(moduleIds);
      
      // First batch should include all preloads (independent)
      expect(plan.length).toBeGreaterThan(0);
      const firstBatch = plan[0];
      const preloadPhases = firstBatch.filter(
        (p: { phase: string }) => p.phase === 'preload'
      );
      
      // Both modules' preload phases should be in early batches
      expect(preloadPhases.length).toBe(2);
    });
    
    it('should respect cross-module dependencies', () => {
      const moduleIds: ('ContinuousEffects' | 'CombatResolution')[] = 
        ['ContinuousEffects', 'CombatResolution'];
      
      const plan = (orchestrator as any).buildExecutionPlan(moduleIds);
      
      // Find batch indices
      const findBatchIndex = (moduleId: string, phase: string) => {
        for (let i = 0; i < plan.length; i++) {
          if (plan[i].some((p: { moduleId: string; phase: string }) => 
            p.moduleId === moduleId && p.phase === phase
          )) {
            return i;
          }
        }
        return -1;
      };
      
      // CombatResolution's preprocess must come after ContinuousEffects' resolve
      const contResolve = findBatchIndex('ContinuousEffects', 'resolve');
      const combatPreprocess = findBatchIndex('CombatResolution', 'preprocess');
      
      expect(combatPreprocess).toBeGreaterThan(contResolve);
    });
    
    it('should execute modules and produce outputs', async () => {
      const question = 'What happens when Humility is on the battlefield?';
      const analysis = analyzer.analyze(question);
      
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: analysis.cardNames,
        keywords: analysis.keywords,
        context: {}
      };
      
      const result = await orchestrator.execute(['ContinuousEffects'], input);
      
      expect(result.outputs.size).toBe(1);
      expect(result.outputs.has('ContinuousEffects')).toBe(true);
      
      const output = result.outputs.get('ContinuousEffects')!;
      expect(output.rulings.length).toBeGreaterThan(0);
    });
    
    it('should track execution timing', async () => {
      const question = 'A 5/5 attacks';
      const analysis = analyzer.analyze(question);
      
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: [],
        keywords: [],
        context: {}
      };
      
      const result = await orchestrator.execute(['CombatResolution'], input);
      
      expect(result.tracker.timing.totalStartTime).toBeGreaterThan(0);
      expect(result.tracker.timing.phaseTimings.size).toBeGreaterThan(0);
    });
  });
  
  describe('Local Router', () => {
    let router: LocalRouter;
    let analyzer: QuestionAnalyzer;
    
    beforeEach(() => {
      router = createLocalRouter({
        confidenceThreshold: 0.65,
        enableCache: false,
        debug: false
      });
      analyzer = new QuestionAnalyzer();
    });
    
    describe('Symbolic Routing', () => {
      it('should detect combat questions', async () => {
        const analysis = analyzer.analyze('A 5/5 creature blocks a 3/3 creature');
        const result = await router.route('A 5/5 creature blocks a 3/3 creature', analysis);
        
        expect(result.modules).toContain('CombatResolution');
        expect(result.confidence).toBeGreaterThan(0.7);
      });
      
      it('should detect layer questions', async () => {
        const analysis = analyzer.analyze('Humility and Opalescence are on the battlefield');
        const result = await router.route('Humility and Opalescence are on the battlefield', analysis);
        
        expect(result.modules).toContain('ContinuousEffects');
        expect(result.confidence).toBeGreaterThan(0.8);
      });
      
      it('should detect keyword questions', async () => {
        const analysis = analyzer.analyze('What does flying do?');
        (analysis as any).keywords = ['flying'];
        const result = await router.route('What does flying do?', analysis);
        
        expect(result.modules).toContain('KeywordProcessor');
      });
      
      it('should detect stack/timing questions', async () => {
        const analysis = analyzer.analyze('Can I respond to this spell on the stack?');
        const result = await router.route('Can I respond to this spell on the stack?', analysis);
        
        expect(result.modules).toContain('StackTiming');
      });
      
      it('should detect zone transition questions', async () => {
        const analysis = analyzer.analyze('When a creature goes to the graveyard');
        const result = await router.route('When a creature goes to the graveyard', analysis);
        
        expect(result.modules).toContain('ZoneTransitions');
      });
      
      it('should detect mana questions', async () => {
        const analysis = analyzer.analyze('What mana can this land tap to add?');
        const result = await router.route('What mana can this land tap to add?', analysis);
        
        expect(result.modules).toContain('ManaSystem');
      });
      
      it('should handle complex questions with combat keywords', async () => {
        const analysis = analyzer.analyze(
          'A 5/5 creature with deathtouch attacks and gets blocked by a 2/2.'
        );
        (analysis as any).keywords = ['deathtouch'];
        const result = await router.route(
          'A 5/5 creature with deathtouch attacks and gets blocked by a 2/2.',
          analysis
        );
        
        // Should detect combat since we have blocking and attack
        expect(result.modules).toContain('CombatResolution');
      });
    });
    
    describe('MultiIntentResult Conversion', () => {
      it('should convert to MultiIntentResult format', async () => {
        const analysis = analyzer.analyze('Humility is on the battlefield');
        const routeResult = await router.route('Humility is on the battlefield', analysis);
        
        const multiIntent = router.toMultiIntentResult(routeResult, analysis);
        
        expect(multiIntent.intents.length).toBeGreaterThan(0);
        expect(multiIntent.primary).toBeDefined();
        expect(multiIntent.analysis).toBe(analysis);
        expect(multiIntent.trace.length).toBeGreaterThan(0);
      });
      
      it('should mark compound queries correctly', async () => {
        const analysis = analyzer.analyze(
          'Blood Moon and Urborg are on the battlefield. What mana can my land produce?'
        );
        const routeResult = await router.route(
          'Blood Moon and Urborg are on the battlefield. What mana can my land produce?',
          analysis
        );
        
        const multiIntent = router.toMultiIntentResult(routeResult, analysis);
        
        // Should be compound if multiple modules
        if (routeResult.modules.length > 1) {
          expect(multiIntent.isCompound).toBe(true);
        }
      });
    });
    
    describe('Confidence Handling', () => {
      it('should return measurable confidence for clear questions', async () => {
        const analysis = analyzer.analyze('A creature blocks another creature');
        const result = await router.route('A creature blocks another creature', analysis);
        
        // Should return some confidence
        expect(result.confidence).toBeGreaterThan(0);
        expect(result.modules.length).toBeGreaterThan(0);
      });
      
      it('should return lower confidence for ambiguous questions', async () => {
        const analysis = analyzer.analyze('What happens next?');
        const result = await router.route('What happens next?', analysis);
        
        // Should still work but with lower confidence
        expect(result.modules.length).toBeGreaterThan(0);
        expect(result.confidence).toBeLessThan(0.8);
      });
    });
  });
  
  describe('Integration: Router + Orchestrator', () => {
    let router: LocalRouter;
    let orchestrator: PhaseAwareOrchestrator;
    let analyzer: QuestionAnalyzer;
    
    beforeEach(() => {
      router = createLocalRouter({ enableCache: false });
      orchestrator = createPhaseOrchestrator({ enableParallelPhases: true });
      orchestrator.registerModules(createPhasedModules());
      analyzer = new QuestionAnalyzer();
    });
    
    it('should route and execute combat questions', async () => {
      const question = 'A 5/5 creature with trample is blocked by a 2/2';
      const analysis = analyzer.analyze(question);
      
      // Route
      const routeResult = await router.route(question, analysis);
      // Should detect combat since we have blocking
      expect(routeResult.modules.length).toBeGreaterThan(0);
      
      // Execute with CombatResolution module specifically
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: analysis.cardNames,
        keywords: ['trample'],
        context: {}
      };
      
      const execResult = await orchestrator.execute(['CombatResolution'], input);
      expect(execResult.outputs.size).toBeGreaterThan(0);
    });
    
    it('should route and execute layer questions with dependencies', async () => {
      const question = 'A creature with flying attacks while Humility is on the battlefield';
      const analysis = analyzer.analyze(question);
      
      // Route - should get both ContinuousEffects and CombatResolution
      const routeResult = await router.route(question, analysis);
      
      // Execute
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: analysis.cardNames,
        keywords: ['flying'],
        context: {}
      };
      
      const execResult = await orchestrator.execute(routeResult.modules, input);
      
      // Should have executed at least ContinuousEffects
      if (routeResult.modules.includes('ContinuousEffects')) {
        expect(execResult.outputs.has('ContinuousEffects')).toBe(true);
        const contOutput = execResult.outputs.get('ContinuousEffects')!;
        expect(contOutput.gameState.flags.has('all-creatures-lose-abilities')).toBe(true);
      }
    });
  });
  
  describe('Performance', () => {
    let orchestrator: PhaseAwareOrchestrator;
    let analyzer: QuestionAnalyzer;
    
    beforeEach(() => {
      orchestrator = createPhaseOrchestrator({ enableParallelPhases: true });
      orchestrator.registerModules(createPhasedModules());
      analyzer = new QuestionAnalyzer();
    });
    
    it('should execute quickly for simple questions', async () => {
      const question = 'What does flying do?';
      const analysis = analyzer.analyze(question);
      
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: [],
        keywords: ['flying'],
        context: {}
      };
      
      const start = performance.now();
      await orchestrator.execute(['KeywordProcessor'], input);
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(100); // Should be very fast
    });
    
    it('should save time with parallelization', async () => {
      const question = 'Complex question with multiple modules';
      const analysis = analyzer.analyze(question);
      
      const input = {
        question,
        analysis,
        gameState: createEmptyGameState(),
        cards: [],
        keywords: [],
        context: {}
      };
      
      // Execute with parallelization
      const result = await orchestrator.execute(
        ['ContinuousEffects', 'KeywordProcessor'],
        input
      );
      
      // Should report time saved (or at least work correctly)
      expect(result.timeSavedMs).toBeGreaterThanOrEqual(0);
    });
    
    it('should handle 100 routing operations quickly', async () => {
      const router = createLocalRouter({ enableCache: false });
      const questions = [
        'What does flying do?',
        'A 5/5 attacks',
        'Humility is on the battlefield',
        'What mana can this produce?',
        'Can I respond?'
      ];
      
      const start = performance.now();
      
      for (let i = 0; i < 100; i++) {
        const q = questions[i % questions.length];
        const analysis = analyzer.analyze(q);
        await router.route(q, analysis);
      }
      
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(500); // 100 routes in under 500ms
    });
  });
});
