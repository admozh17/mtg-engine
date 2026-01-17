/**
 * Parallel Module Executor
 * 
 * CD22: Execute independent modules concurrently.
 * Respects dependency ordering while parallelizing where possible.
 * 
 * Features:
 * - Automatic dependency graph analysis
 * - Parallel execution of independent modules
 * - Timeout handling per module
 * - Execution tracing and timing
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ReasoningModule,
  MODULE_DEPENDENCIES,
  MODULE_PRIORITY
} from '../modular/types';
import { getProfiler } from './profiler';

// ============================================================================
// TYPES
// ============================================================================

export interface ExecutionPlan {
  /** Stages of execution (each stage runs in parallel) */
  stages: ModuleId[][];
  
  /** Modules that can run immediately */
  independentModules: ModuleId[];
  
  /** Modules that have dependencies */
  dependentModules: ModuleId[];
  
  /** Total estimated parallelism */
  parallelismFactor: number;
}

export interface ParallelExecutionResult {
  /** Results from all modules */
  results: Map<ModuleId, ModuleOutput>;
  
  /** Modules that timed out */
  timedOut: ModuleId[];
  
  /** Modules that failed */
  failed: Map<ModuleId, Error>;
  
  /** Total execution time */
  totalTimeMs: number;
  
  /** Time saved by parallelization (estimated) */
  timeSavedMs: number;
  
  /** Execution stages actually run */
  executedStages: {
    stage: number;
    modules: ModuleId[];
    timeMs: number;
  }[];
}

export interface ParallelExecutorConfig {
  /** Timeout per module (ms) */
  moduleTimeoutMs: number;
  
  /** Maximum concurrent modules */
  maxConcurrent: number;
  
  /** Enable timing profiler */
  enableProfiling: boolean;
  
  /** Enable debug logging */
  debug: boolean;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: ParallelExecutorConfig = {
  moduleTimeoutMs: 5000,
  maxConcurrent: 10,
  enableProfiling: true,
  debug: false
};

// ============================================================================
// PARALLEL MODULE EXECUTOR
// ============================================================================

export class ParallelModuleExecutor {
  private config: ParallelExecutorConfig;
  private modules: Map<ModuleId, ReasoningModule> = new Map();
  
  constructor(config: Partial<ParallelExecutorConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  /**
   * Register modules for execution
   */
  registerModules(modules: ReasoningModule[]): void {
    for (const module of modules) {
      this.modules.set(module.id, module);
    }
  }
  
  // --------------------------------------------------------------------------
  // EXECUTION PLANNING
  // --------------------------------------------------------------------------
  
  /**
   * Create an execution plan for a set of modules
   */
  createExecutionPlan(moduleIds: ModuleId[]): ExecutionPlan {
    const stages: ModuleId[][] = [];
    const remaining = new Set(moduleIds);
    const executed = new Set<ModuleId>();
    
    while (remaining.size > 0) {
      const stage: ModuleId[] = [];
      
      // Find modules whose dependencies are all satisfied
      for (const moduleId of Array.from(remaining)) {
        const deps = MODULE_DEPENDENCIES[moduleId] || [];
        const unsatisfiedDeps = deps.filter(d => 
          moduleIds.includes(d) && !executed.has(d)
        );
        
        if (unsatisfiedDeps.length === 0) {
          stage.push(moduleId);
        }
      }
      
      if (stage.length === 0) {
        // Cycle detected or invalid dependencies
        // Fall back to priority order
        const sorted = Array.from(remaining).sort((a, b) =>
          (MODULE_PRIORITY[a] || 99) - (MODULE_PRIORITY[b] || 99)
        );
        stage.push(sorted[0]);
      }
      
      // Sort stage by priority for consistent ordering
      stage.sort((a, b) => (MODULE_PRIORITY[a] || 99) - (MODULE_PRIORITY[b] || 99));
      
      stages.push(stage);
      
      for (const moduleId of stage) {
        remaining.delete(moduleId);
        executed.add(moduleId);
      }
    }
    
    // Identify independent vs dependent modules
    const independentModules = stages.length > 0 ? stages[0] : [];
    const dependentModules = moduleIds.filter(m => !independentModules.includes(m));
    
    // Calculate parallelism factor
    const maxStageSize = Math.max(...stages.map(s => s.length), 1);
    const parallelismFactor = moduleIds.length > 0 
      ? moduleIds.length / stages.length 
      : 1;
    
    return {
      stages,
      independentModules,
      dependentModules,
      parallelismFactor
    };
  }
  
  // --------------------------------------------------------------------------
  // EXECUTION
  // --------------------------------------------------------------------------
  
  /**
   * Execute modules in parallel where possible
   */
  async execute(
    moduleIds: ModuleId[],
    input: ModuleInput
  ): Promise<ParallelExecutionResult> {
    const startTime = performance.now();
    const profiler = this.config.enableProfiling ? getProfiler() : null;
    
    const plan = this.createExecutionPlan(moduleIds);
    const results = new Map<ModuleId, ModuleOutput>();
    const timedOut: ModuleId[] = [];
    const failed = new Map<ModuleId, Error>();
    const executedStages: ParallelExecutionResult['executedStages'] = [];
    
    let currentInput = { ...input };
    let serialTime = 0;
    
    // Execute stages
    for (let stageNum = 0; stageNum < plan.stages.length; stageNum++) {
      const stage = plan.stages[stageNum];
      const stageStart = performance.now();
      
      if (this.config.debug) {
        console.log(`[ParallelExecutor] Stage ${stageNum + 1}: ${stage.join(', ')}`);
      }
      
      // Execute all modules in this stage concurrently
      const stagePromises = stage.map(moduleId => 
        this.executeModule(moduleId, currentInput, profiler)
      );
      
      const stageResults = await Promise.all(stagePromises);
      
      // Process results
      for (let i = 0; i < stage.length; i++) {
        const moduleId = stage[i];
        const result = stageResults[i];
        
        if (result.success) {
          results.set(moduleId, result.output!);
          // Merge game state for next stage
          if (result.output!.gameState) {
            currentInput = {
              ...currentInput,
              gameState: {
                ...currentInput.gameState,
                ...result.output!.gameState
              }
            };
          }
        } else if (result.timedOut) {
          timedOut.push(moduleId);
        } else if (result.error) {
          failed.set(moduleId, result.error);
        }
        
        // Track serial time for comparison
        serialTime += result.timeMs;
      }
      
      const stageTime = performance.now() - stageStart;
      executedStages.push({
        stage: stageNum + 1,
        modules: stage,
        timeMs: stageTime
      });
    }
    
    const totalTime = performance.now() - startTime;
    const timeSaved = Math.max(0, serialTime - totalTime);
    
    return {
      results,
      timedOut,
      failed,
      totalTimeMs: totalTime,
      timeSavedMs: timeSaved,
      executedStages
    };
  }
  
  /**
   * Execute a single module with timeout
   */
  private async executeModule(
    moduleId: ModuleId,
    input: ModuleInput,
    profiler: ReturnType<typeof getProfiler> | null
  ): Promise<{
    success: boolean;
    output?: ModuleOutput;
    error?: Error;
    timedOut?: boolean;
    timeMs: number;
  }> {
    const startTime = performance.now();
    const module = this.modules.get(moduleId);
    
    if (!module) {
      return {
        success: false,
        error: new Error(`Module not found: ${moduleId}`),
        timeMs: performance.now() - startTime
      };
    }
    
    // Start profiler timer if enabled
    const timerId = profiler?.startTimer(`Module.${moduleId}`);
    
    try {
      // Create timeout promise
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error(`Module ${moduleId} timed out after ${this.config.moduleTimeoutMs}ms`));
        }, this.config.moduleTimeoutMs);
      });
      
      // Race execution against timeout
      const output = await Promise.race([
        module.execute(input),
        timeoutPromise
      ]);
      
      const timeMs = performance.now() - startTime;
      
      if (timerId) profiler?.endTimer(timerId);
      
      return {
        success: true,
        output,
        timeMs
      };
    } catch (error) {
      const timeMs = performance.now() - startTime;
      
      if (timerId) profiler?.endTimer(timerId);
      
      if (error instanceof Error && error.message.includes('timed out')) {
        return {
          success: false,
          timedOut: true,
          timeMs
        };
      }
      
      return {
        success: false,
        error: error instanceof Error ? error : new Error(String(error)),
        timeMs
      };
    }
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  /**
   * Check if parallelization would help for a set of modules
   */
  wouldBenefitFromParallelization(moduleIds: ModuleId[]): boolean {
    const plan = this.createExecutionPlan(moduleIds);
    return plan.independentModules.length > 1;
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<ParallelExecutorConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get configuration
   */
  getConfig(): ParallelExecutorConfig {
    return { ...this.config };
  }
}

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

let globalExecutor: ParallelModuleExecutor | null = null;

export function getParallelExecutor(
  config?: Partial<ParallelExecutorConfig>
): ParallelModuleExecutor {
  if (!globalExecutor) {
    globalExecutor = new ParallelModuleExecutor(config);
  }
  return globalExecutor;
}

export function createParallelExecutor(
  config?: Partial<ParallelExecutorConfig>
): ParallelModuleExecutor {
  return new ParallelModuleExecutor(config);
}
