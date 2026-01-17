/**
 * MTG Adaptive Router - Modular System
 * 
 * CD17: Multi-intent routing with module composition.
 * CD21: Timestamp conflict resolution for layer effects.
 * CD23: Smart parallelization with phased modules.
 */

// Types
export * from './types';

// Multi-Intent Router
export { 
  MultiIntentRouter,
  createMultiIntentRouter,
  type MultiIntentRouterConfig 
} from './multi-intent-router';

// Intent Composition Orchestrator
export {
  IntentCompositionOrchestrator,
  createIntentCompositionOrchestrator,
  type OrchestratorConfig
} from './intent-composition-orchestrator';

// Reasoning Modules
export {
  ContinuousEffectsModule,
  StateBasedActionsModule,
  CombatResolutionModule,
  ZoneTransitionsModule,
  KeywordProcessorModule,
  createDefaultModules,
  getDefaultModule
} from './reasoning-modules';

// Timestamp Conflict Resolution (CD21)
export {
  TimestampConflictResolver,
  createTimestampConflictResolver,
  doesTimingMatter,
  getTimestampExplanation,
  LayerSublayer,
  CARD_LAYER_EFFECTS,
  KNOWN_DEPENDENCIES,
  type ContinuousEffect,
  type TimestampConflict,
  type ConflictScenario,
  type TimestampAnalysisResult,
  type TimestampResolverConfig,
  type EffectType
} from './timestamp-conflict-resolver';

// Trace Logger
export {
  ModularTraceLogger,
  createModularTraceLogger
} from './trace-logger';

// CD23: Phased Module System
export {
  PhaseAwareOrchestrator,
  createPhaseOrchestrator,
  getPhaseOrchestrator,
  getPhaseKey,
  createEmptyPhaseContext,
  createExecutionTracker,
  getCrossModuleDependencies,
  PHASE_DEPENDENCIES,
  type ModulePhase,
  type PhasedReasoningModule,
  type PhaseContext,
  type PhaseOrchestratorConfig,
  type ExecutionTracker,
  type PhaseExecutionState,
  type CrossModuleDependency
} from './phased-modules';

// CD23: Phased Module Implementations
export {
  BasePhasedModule,
  PhasedContinuousEffectsModule,
  PhasedCombatResolutionModule,
  PhasedStateBasedActionsModule,
  PhasedKeywordProcessorModule,
  createPhasedModules,
  getPhasedModule
} from './phased-module-implementations';

// CD23: Local/Fast Router
export {
  LocalRouter,
  createLocalRouter,
  getLocalRouter,
  quickRoute,
  type LocalRouterConfig
} from './local-router';

// ============================================================================
// CONVENIENCE FACTORY
// ============================================================================

import { createMultiIntentRouter } from './multi-intent-router';
import { createIntentCompositionOrchestrator } from './intent-composition-orchestrator';
import { createDefaultModules } from './reasoning-modules';
import { createModularTraceLogger } from './trace-logger';
import { MultiIntentResult, CompositionResult } from './types';
import { AnalyzedQuestion } from '../core/types';

export interface ModularEngineConfig {
  /** Multi-intent router config */
  routerConfig?: Parameters<typeof createMultiIntentRouter>[0];
  
  /** Orchestrator config */
  orchestratorConfig?: Parameters<typeof createIntentCompositionOrchestrator>[0];
  
  /** Enable trace logging */
  enableTracing?: boolean;
  
  /** Trace log file path */
  traceLogPath?: string;
}

/**
 * Create a complete modular engine with all components
 */
export function createModularEngine(config: ModularEngineConfig = {}) {
  const router = createMultiIntentRouter(config.routerConfig);
  const orchestrator = createIntentCompositionOrchestrator(config.orchestratorConfig);
  const modules = createDefaultModules();
  const traceLogger = config.enableTracing 
    ? createModularTraceLogger(config.traceLogPath)
    : null;
  
  // Register all modules
  orchestrator.registerModules(modules);
  
  return {
    router,
    orchestrator,
    modules,
    traceLogger,
    
    /**
     * Route and compose a question
     */
    async process(question: string): Promise<{
      routing: MultiIntentResult;
      composition: CompositionResult;
    }> {
      // Route the question
      const routing = router.route(question);
      
      // Compose with modules
      const composition = await orchestrator.compose(
        question,
        routing.analysis,
        routing
      );
      
      // Log trace if enabled
      if (traceLogger) {
        traceLogger.logComposition(question, routing, composition);
      }
      
      return { routing, composition };
    }
  };
}
