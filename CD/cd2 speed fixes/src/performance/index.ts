/**
 * MTG Adaptive Router - Performance Module
 * 
 * CD22: Comprehensive performance optimization toolkit.
 * 
 * Components:
 * - LLM Cache Manager: Cache LLM responses for fast retrieval
 * - Performance Profiler: Track and analyze execution times
 * - Optimized Card Lookup: O(1) card name resolution
 * - Parallel Executor: Concurrent module execution
 */

// LLM Response Caching
export {
  LLMCacheManager,
  getLLMCache,
  createLLMCache,
  cachedLLMCall,
  type CacheEntry,
  type CacheStats,
  type LLMCacheConfig
} from './llm-cache';

// Performance Profiler
export {
  PerformanceProfiler,
  getProfiler,
  createProfiler,
  startTimer,
  endTimer,
  time,
  timeAsync,
  logTimer,
  Timed,
  TimedAsync,
  type TimerEntry,
  type TimerStats,
  type ProfilerConfig
} from './profiler';

// Optimized Card Lookup
export {
  OptimizedCardLookup,
  getCardLookup,
  createCardLookup,
  lookupCard,
  isKnownCard,
  getCardDomains,
  type OptimizedCardEntry,
  type LookupResult
} from './optimized-card-lookup';

// Parallel Module Executor
export {
  ParallelModuleExecutor,
  getParallelExecutor,
  createParallelExecutor,
  type ExecutionPlan,
  type ParallelExecutionResult,
  type ParallelExecutorConfig
} from './parallel-executor';

// ============================================================================
// CONVENIENCE WRAPPER
// ============================================================================

import { getLLMCache } from './llm-cache';
import { getProfiler } from './profiler';
import { getCardLookup } from './optimized-card-lookup';
import { getParallelExecutor } from './parallel-executor';

/**
 * Initialize all performance optimizations
 * Call this at application startup
 */
export function initializePerformanceOptimizations(options: {
  enableLLMCache?: boolean;
  enableProfiling?: boolean;
  enableCardLookup?: boolean;
  enableParallelExecution?: boolean;
  cacheDir?: string;
  debug?: boolean;
} = {}): {
  llmCache: ReturnType<typeof getLLMCache> | null;
  profiler: ReturnType<typeof getProfiler> | null;
  cardLookup: ReturnType<typeof getCardLookup> | null;
  parallelExecutor: ReturnType<typeof getParallelExecutor> | null;
} {
  const {
    enableLLMCache = true,
    enableProfiling = true,
    enableCardLookup = true,
    enableParallelExecution = true,
    cacheDir = './cache/llm',
    debug = false
  } = options;
  
  const result: ReturnType<typeof initializePerformanceOptimizations> = {
    llmCache: null,
    profiler: null,
    cardLookup: null,
    parallelExecutor: null
  };
  
  if (enableLLMCache) {
    result.llmCache = getLLMCache({ cacheDir, debug });
    if (debug) console.log('[Performance] LLM Cache initialized');
  }
  
  if (enableProfiling) {
    result.profiler = getProfiler({ enabled: true, enableLogging: debug });
    if (debug) console.log('[Performance] Profiler initialized');
  }
  
  if (enableCardLookup) {
    result.cardLookup = getCardLookup();
    if (debug) console.log('[Performance] Card Lookup initialized');
  }
  
  if (enableParallelExecution) {
    result.parallelExecutor = getParallelExecutor({ debug });
    if (debug) console.log('[Performance] Parallel Executor initialized');
  }
  
  return result;
}

/**
 * Get a performance report from all components
 */
export function getPerformanceReport(): string {
  const lines: string[] = [
    '═══════════════════════════════════════════════════════════════',
    '                    PERFORMANCE REPORT                         ',
    '═══════════════════════════════════════════════════════════════',
    ''
  ];
  
  // LLM Cache Stats
  try {
    const cache = getLLMCache();
    lines.push('LLM CACHE');
    lines.push(cache.getStatsString());
    lines.push('');
  } catch {
    lines.push('LLM CACHE: Not initialized');
    lines.push('');
  }
  
  // Profiler Stats
  try {
    const profiler = getProfiler();
    lines.push('PROFILER');
    lines.push(profiler.generateConsoleReport());
    lines.push('');
  } catch {
    lines.push('PROFILER: Not initialized');
    lines.push('');
  }
  
  // Card Lookup Stats
  try {
    const lookup = getCardLookup();
    const stats = lookup.getStats();
    lines.push('CARD LOOKUP');
    lines.push(`  Total Lookups: ${stats.totalLookups}`);
    lines.push(`  Hit Rate: ${(stats.hitRate * 100).toFixed(1)}%`);
    lines.push(`  Index Size: ${stats.indexSize} cards`);
    lines.push(`  Alias Count: ${stats.aliasCount}`);
    lines.push('');
  } catch {
    lines.push('CARD LOOKUP: Not initialized');
    lines.push('');
  }
  
  lines.push('═══════════════════════════════════════════════════════════════');
  
  return lines.join('\n');
}

/**
 * Reset all performance tracking
 */
export function resetPerformanceTracking(): void {
  try { getProfiler().reset(); } catch {}
  try { getCardLookup().resetStats(); } catch {}
}
