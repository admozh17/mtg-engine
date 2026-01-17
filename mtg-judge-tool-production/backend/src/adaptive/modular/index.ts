/**
 * MTG Adaptive Router - Modular System
 * 
 * CD17: Multi-intent routing with module composition.
 */

// Types
export * from './types.js';

// Multi-Intent Router
export { 
  MultiIntentRouter,
  createMultiIntentRouter,
  type MultiIntentRouterConfig 
} from './multi-intent-router.js';

// Intent Composition Orchestrator
export {
  IntentCompositionOrchestrator,
  createIntentCompositionOrchestrator,
  type OrchestratorConfig
} from './intent-composition-orchestrator.js';

// Reasoning Modules
export {
  ContinuousEffectsModule,
  StateBasedActionsModule,
  CombatResolutionModule,
  ZoneTransitionsModule,
  KeywordProcessorModule,
  createDefaultModules,
  getDefaultModule
} from './reasoning-modules.js';

// Trace Logger
export {
  ModularTraceLogger,
  createModularTraceLogger
} from './trace-logger.js';

// ============================================================================
// CONVENIENCE FACTORY
// ============================================================================

import { createMultiIntentRouter } from './multi-intent-router.js';
import { createIntentCompositionOrchestrator } from './intent-composition-orchestrator.js';
import { createDefaultModules } from './reasoning-modules.js';
import { createModularTraceLogger } from './trace-logger.js';
import { MultiIntentResult, CompositionResult } from './types.js';
import { AnalyzedQuestion } from '../core/types.js';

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
