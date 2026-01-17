/**
 * Phased Module System
 * 
 * CD23: Smart parallelization with phase-aware execution.
 * 
 * Allows modules to be split into phases that can be parallelized
 * even when the overall module has dependencies on others.
 * 
 * Key insight: Even dependent modules have independent phases.
 * - Loading card data can happen in parallel across all modules
 * - Keyword extraction can happen in parallel
 * - Only the "resolve" phase needs dependency ordering
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  EvaluatedGameState,
  ModuleRuling,
  MODULE_DEPENDENCIES,
  MODULE_PRIORITY,
  createEmptyGameState
} from './types';

// ============================================================================
// PHASE DEFINITIONS
// ============================================================================

/**
 * Module execution phases
 * 
 * preload:    Load card data, extract entities (PARALLELIZABLE)
 * preprocess: Apply modifications from dependencies (WAITS for deps)
 * resolve:    Core logic execution (WAITS for preprocess)
 * summarize:  Format output and rulings (PARALLELIZABLE after resolve)
 */
export type ModulePhase = 'preload' | 'preprocess' | 'resolve' | 'summarize';

/**
 * Phase dependency configuration
 * Which phases must complete before this phase can run
 */
export const PHASE_DEPENDENCIES: Record<ModulePhase, ModulePhase[]> = {
  preload: [],                    // Can run immediately
  preprocess: ['preload'],        // Needs data loaded
  resolve: ['preprocess'],        // Needs preprocessing done
  summarize: ['resolve']          // Needs resolution complete
};

/**
 * Cross-module phase dependencies
 * Which phases from OTHER modules must complete before this phase
 */
export interface CrossModuleDependency {
  /** The phase that has a dependency */
  phase: ModulePhase;
  
  /** Module this dependency is on */
  dependsOnModule: ModuleId;
  
  /** Phase that must complete in the other module */
  dependsOnPhase: ModulePhase;
}

/**
 * Default cross-module dependencies based on MODULE_DEPENDENCIES
 * For a module that depends on another:
 * - preload can still run in parallel
 * - preprocess must wait for dependency's resolve
 */
export function getCrossModuleDependencies(moduleId: ModuleId): CrossModuleDependency[] {
  const deps = MODULE_DEPENDENCIES[moduleId] || [];
  const crossDeps: CrossModuleDependency[] = [];
  
  for (const depModule of deps) {
    // preprocess of this module must wait for resolve of dependency
    crossDeps.push({
      phase: 'preprocess',
      dependsOnModule: depModule,
      dependsOnPhase: 'resolve'
    });
  }
  
  return crossDeps;
}

// ============================================================================
// PHASE CONTEXT (Shared State)
// ============================================================================

/**
 * Context passed between phases within a module
 */
export interface PhaseContext {
  /** Input to the module */
  input: ModuleInput;
  
  /** Data loaded in preload phase */
  preloadData: {
    /** Cards detected in the question */
    cards: string[];
    
    /** Keywords detected */
    keywords: string[];
    
    /** P/T values parsed */
    ptValues: Array<{ power: number; toughness: number }>;
    
    /** Layer effects detected */
    layerEffects: string[];
    
    /** Any custom data the module wants to store */
    custom: Record<string, unknown>;
  };
  
  /** State after preprocessing */
  preprocessedState: {
    /** Game state with modifications from dependencies */
    gameState: EvaluatedGameState;
    
    /** Keywords that are still active (after ability removal) */
    activeKeywords: string[];
    
    /** Flags from continuous effects */
    activeFlags: Set<string>;
  };
  
  /** Results from resolve phase */
  resolveResults: {
    /** Rulings generated */
    rulings: ModuleRuling[];
    
    /** Citations used */
    citations: string[];
    
    /** Explanation parts */
    explanationParts: string[];
    
    /** Updated game state */
    gameState: EvaluatedGameState;
  };
}

/**
 * Create empty phase context
 */
export function createEmptyPhaseContext(input: ModuleInput): PhaseContext {
  return {
    input,
    preloadData: {
      cards: [],
      keywords: [],
      ptValues: [],
      layerEffects: [],
      custom: {}
    },
    preprocessedState: {
      gameState: createEmptyGameState(),
      activeKeywords: [],
      activeFlags: new Set()
    },
    resolveResults: {
      rulings: [],
      citations: [],
      explanationParts: [],
      gameState: createEmptyGameState()
    }
  };
}

// ============================================================================
// PHASED MODULE INTERFACE
// ============================================================================

/**
 * A module that supports phased execution for parallelization
 */
export interface PhasedReasoningModule {
  /** Module identifier */
  id: ModuleId;
  
  /** Human-readable name */
  name: string;
  
  /** Check if module is relevant to the input */
  isRelevant(input: ModuleInput): boolean;
  
  /**
   * PRELOAD PHASE (Parallelizable)
   * Load card data, extract entities, parse input
   * No dependencies - can run immediately
   */
  preload(input: ModuleInput): Promise<PhaseContext['preloadData']>;
  
  /**
   * PREPROCESS PHASE (Waits for dependency's resolve)
   * Apply modifications from earlier modules
   * E.g., check if Humility removes keywords
   */
  preprocess(
    input: ModuleInput,
    preloadData: PhaseContext['preloadData'],
    dependencyResults: Map<ModuleId, PhaseContext['resolveResults']>
  ): Promise<PhaseContext['preprocessedState']>;
  
  /**
   * RESOLVE PHASE (Waits for preprocess)
   * Core logic - generate rulings and update state
   */
  resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']>;
  
  /**
   * SUMMARIZE PHASE (Parallelizable after resolve)
   * Format final output
   */
  summarize(
    input: ModuleInput,
    resolveResults: PhaseContext['resolveResults'],
    startTime: number
  ): Promise<ModuleOutput>;
  
  /**
   * Legacy execute method for backward compatibility
   * Runs all phases in sequence
   */
  execute(input: ModuleInput): Promise<ModuleOutput>;
}

// ============================================================================
// PHASE EXECUTION TRACKER
// ============================================================================

export type PhaseStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface PhaseExecutionState {
  moduleId: ModuleId;
  phase: ModulePhase;
  status: PhaseStatus;
  startTime?: number;
  endTime?: number;
  error?: Error;
}

export interface ExecutionTracker {
  /** All phase states */
  phases: Map<string, PhaseExecutionState>;
  
  /** Phase results by module */
  results: Map<ModuleId, {
    preloadData?: PhaseContext['preloadData'];
    preprocessedState?: PhaseContext['preprocessedState'];
    resolveResults?: PhaseContext['resolveResults'];
    output?: ModuleOutput;
  }>;
  
  /** Timing info */
  timing: {
    totalStartTime: number;
    phaseTimings: Map<string, number>;
  };
}

/**
 * Create phase key for tracking
 */
export function getPhaseKey(moduleId: ModuleId, phase: ModulePhase): string {
  return `${moduleId}:${phase}`;
}

/**
 * Create new execution tracker
 */
export function createExecutionTracker(moduleIds: ModuleId[]): ExecutionTracker {
  const phases = new Map<string, PhaseExecutionState>();
  const results = new Map<ModuleId, {}>();
  
  // Initialize all phases as pending
  for (const moduleId of moduleIds) {
    for (const phase of ['preload', 'preprocess', 'resolve', 'summarize'] as ModulePhase[]) {
      phases.set(getPhaseKey(moduleId, phase), {
        moduleId,
        phase,
        status: 'pending'
      });
    }
    results.set(moduleId, {});
  }
  
  return {
    phases,
    results,
    timing: {
      totalStartTime: performance.now(),
      phaseTimings: new Map()
    }
  };
}

// ============================================================================
// PHASE-AWARE ORCHESTRATOR
// ============================================================================

export interface PhaseOrchestratorConfig {
  /** Enable parallel execution of independent phases */
  enableParallelPhases: boolean;
  
  /** Maximum concurrent phases */
  maxConcurrentPhases: number;
  
  /** Timeout per phase (ms) */
  phaseTimeoutMs: number;
  
  /** Enable detailed timing logs */
  enableTimingLogs: boolean;
  
  /** Enable debug output */
  debug: boolean;
}

const DEFAULT_PHASE_CONFIG: PhaseOrchestratorConfig = {
  enableParallelPhases: true,
  maxConcurrentPhases: 10,
  phaseTimeoutMs: 3000,
  enableTimingLogs: true,
  debug: false
};

/**
 * Phase-aware orchestrator for smart parallelization
 */
export class PhaseAwareOrchestrator {
  private config: PhaseOrchestratorConfig;
  private modules: Map<ModuleId, PhasedReasoningModule> = new Map();
  
  constructor(config: Partial<PhaseOrchestratorConfig> = {}) {
    this.config = { ...DEFAULT_PHASE_CONFIG, ...config };
  }
  
  /**
   * Register a phased module
   */
  registerModule(module: PhasedReasoningModule): void {
    this.modules.set(module.id, module);
  }
  
  /**
   * Register multiple modules
   */
  registerModules(modules: PhasedReasoningModule[]): void {
    for (const module of modules) {
      this.registerModule(module);
    }
  }
  
  /**
   * Execute modules with smart phase parallelization
   */
  async execute(
    moduleIds: ModuleId[],
    input: ModuleInput
  ): Promise<{
    outputs: Map<ModuleId, ModuleOutput>;
    tracker: ExecutionTracker;
    timeSavedMs: number;
  }> {
    const tracker = createExecutionTracker(moduleIds);
    
    if (!this.config.enableParallelPhases) {
      // Fall back to sequential execution
      return this.executeSequential(moduleIds, input, tracker);
    }
    
    // Build execution plan
    const plan = this.buildExecutionPlan(moduleIds);
    
    if (this.config.debug) {
      console.log('[PhaseOrchestrator] Execution plan:');
      for (const batch of plan) {
        console.log(`  Batch: ${batch.map(p => `${p.moduleId}:${p.phase}`).join(', ')}`);
      }
    }
    
    // Execute phases in batches
    for (const batch of plan) {
      await this.executeBatch(batch, input, tracker);
    }
    
    // Collect outputs
    const outputs = new Map<ModuleId, ModuleOutput>();
    for (const moduleId of moduleIds) {
      const result = tracker.results.get(moduleId);
      if (result?.output) {
        outputs.set(moduleId, result.output);
      }
    }
    
    // Calculate time saved
    const actualTime = performance.now() - tracker.timing.totalStartTime;
    const serialTime = Array.from(tracker.timing.phaseTimings.values())
      .reduce((sum, t) => sum + t, 0);
    const timeSavedMs = Math.max(0, serialTime - actualTime);
    
    return { outputs, tracker, timeSavedMs };
  }
  
  /**
   * Build execution plan - batches of phases that can run in parallel
   */
  private buildExecutionPlan(
    moduleIds: ModuleId[]
  ): Array<Array<{ moduleId: ModuleId; phase: ModulePhase }>> {
    const plan: Array<Array<{ moduleId: ModuleId; phase: ModulePhase }>> = [];
    const completed = new Set<string>();
    
    const allPhases: Array<{ moduleId: ModuleId; phase: ModulePhase }> = [];
    for (const moduleId of moduleIds) {
      for (const phase of ['preload', 'preprocess', 'resolve', 'summarize'] as ModulePhase[]) {
        allPhases.push({ moduleId, phase });
      }
    }
    
    while (completed.size < allPhases.length) {
      const batch: Array<{ moduleId: ModuleId; phase: ModulePhase }> = [];
      
      for (const { moduleId, phase } of allPhases) {
        const key = getPhaseKey(moduleId, phase);
        if (completed.has(key)) continue;
        
        // Check if all dependencies are satisfied
        if (this.areDependenciesSatisfied(moduleId, phase, completed, moduleIds)) {
          batch.push({ moduleId, phase });
        }
      }
      
      if (batch.length === 0) {
        // Avoid infinite loop - something is wrong with dependencies
        console.error('[PhaseOrchestrator] No phases ready to execute, breaking loop');
        break;
      }
      
      plan.push(batch);
      
      // Mark batch as completed
      for (const { moduleId, phase } of batch) {
        completed.add(getPhaseKey(moduleId, phase));
      }
    }
    
    return plan;
  }
  
  /**
   * Check if a phase's dependencies are satisfied
   */
  private areDependenciesSatisfied(
    moduleId: ModuleId,
    phase: ModulePhase,
    completed: Set<string>,
    activeModules: ModuleId[]
  ): boolean {
    // 1. Check intra-module dependencies
    const intraDeps = PHASE_DEPENDENCIES[phase];
    for (const depPhase of intraDeps) {
      if (!completed.has(getPhaseKey(moduleId, depPhase))) {
        return false;
      }
    }
    
    // 2. Check cross-module dependencies
    const crossDeps = getCrossModuleDependencies(moduleId);
    for (const dep of crossDeps) {
      // Only check if the dependency module is in our active set
      if (!activeModules.includes(dep.dependsOnModule)) continue;
      
      if (dep.phase === phase) {
        if (!completed.has(getPhaseKey(dep.dependsOnModule, dep.dependsOnPhase))) {
          return false;
        }
      }
    }
    
    return true;
  }
  
  /**
   * Execute a batch of phases in parallel
   */
  private async executeBatch(
    batch: Array<{ moduleId: ModuleId; phase: ModulePhase }>,
    input: ModuleInput,
    tracker: ExecutionTracker
  ): Promise<void> {
    const promises = batch.map(({ moduleId, phase }) =>
      this.executePhase(moduleId, phase, input, tracker)
    );
    
    await Promise.all(promises);
  }
  
  /**
   * Execute a single phase
   */
  private async executePhase(
    moduleId: ModuleId,
    phase: ModulePhase,
    input: ModuleInput,
    tracker: ExecutionTracker
  ): Promise<void> {
    const key = getPhaseKey(moduleId, phase);
    const state = tracker.phases.get(key)!;
    const module = this.modules.get(moduleId);
    
    if (!module) {
      state.status = 'failed';
      state.error = new Error(`Module not found: ${moduleId}`);
      return;
    }
    
    state.status = 'running';
    state.startTime = performance.now();
    
    try {
      const result = tracker.results.get(moduleId)!;
      
      switch (phase) {
        case 'preload':
          result.preloadData = await module.preload(input);
          break;
          
        case 'preprocess':
          // Gather dependency results
          const depResults = new Map<ModuleId, PhaseContext['resolveResults']>();
          const deps = MODULE_DEPENDENCIES[moduleId] || [];
          for (const dep of deps) {
            const depResult = tracker.results.get(dep);
            if (depResult?.resolveResults) {
              depResults.set(dep, depResult.resolveResults);
            }
          }
          result.preprocessedState = await module.preprocess(
            input,
            result.preloadData!,
            depResults
          );
          break;
          
        case 'resolve':
          result.resolveResults = await module.resolve(
            input,
            result.preprocessedState!
          );
          break;
          
        case 'summarize':
          result.output = await module.summarize(
            input,
            result.resolveResults!,
            tracker.timing.totalStartTime
          );
          break;
      }
      
      state.status = 'completed';
      state.endTime = performance.now();
      
      const duration = state.endTime - state.startTime;
      tracker.timing.phaseTimings.set(key, duration);
      
      if (this.config.enableTimingLogs) {
        console.log(`[TIMER][${moduleId}:${phase}] ${duration.toFixed(2)}ms`);
      }
      
    } catch (error) {
      state.status = 'failed';
      state.endTime = performance.now();
      state.error = error instanceof Error ? error : new Error(String(error));
      
      if (this.config.debug) {
        console.error(`[PhaseOrchestrator] Phase ${key} failed:`, error);
      }
    }
  }
  
  /**
   * Sequential execution fallback
   */
  private async executeSequential(
    moduleIds: ModuleId[],
    input: ModuleInput,
    tracker: ExecutionTracker
  ): Promise<{
    outputs: Map<ModuleId, ModuleOutput>;
    tracker: ExecutionTracker;
    timeSavedMs: number;
  }> {
    const outputs = new Map<ModuleId, ModuleOutput>();
    let currentInput = { ...input };
    
    // Sort by priority
    const sortedIds = [...moduleIds].sort((a, b) =>
      (MODULE_PRIORITY[a] || 99) - (MODULE_PRIORITY[b] || 99)
    );
    
    for (const moduleId of sortedIds) {
      const module = this.modules.get(moduleId);
      if (!module) continue;
      
      // Use legacy execute method
      const output = await module.execute(currentInput);
      outputs.set(moduleId, output);
      
      // Update input for next module
      currentInput = {
        ...currentInput,
        gameState: output.gameState
      };
    }
    
    return { outputs, tracker, timeSavedMs: 0 };
  }
  
  /**
   * Get execution statistics
   */
  getExecutionStats(tracker: ExecutionTracker): {
    totalPhases: number;
    completedPhases: number;
    failedPhases: number;
    totalTime: number;
    parallelBatches: number;
    avgBatchSize: number;
  } {
    let completed = 0;
    let failed = 0;
    
    for (const state of Array.from(tracker.phases.values())) {
      if (state.status === 'completed') completed++;
      if (state.status === 'failed') failed++;
    }
    
    return {
      totalPhases: tracker.phases.size,
      completedPhases: completed,
      failedPhases: failed,
      totalTime: performance.now() - tracker.timing.totalStartTime,
      parallelBatches: 0, // Would need to track during execution
      avgBatchSize: 0
    };
  }
}

// ============================================================================
// FACTORY & EXPORTS
// ============================================================================

let globalPhaseOrchestrator: PhaseAwareOrchestrator | null = null;

export function getPhaseOrchestrator(
  config?: Partial<PhaseOrchestratorConfig>
): PhaseAwareOrchestrator {
  if (!globalPhaseOrchestrator) {
    globalPhaseOrchestrator = new PhaseAwareOrchestrator(config);
  }
  return globalPhaseOrchestrator;
}

export function createPhaseOrchestrator(
  config?: Partial<PhaseOrchestratorConfig>
): PhaseAwareOrchestrator {
  return new PhaseAwareOrchestrator(config);
}
