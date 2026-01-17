/**
 * Performance Timer and Profiler
 * 
 * CD22: Centralized performance instrumentation.
 * Track execution times for modules, functions, and operations.
 * 
 * Features:
 * - Named timers with automatic tracking
 * - Hierarchical timing (parent-child operations)
 * - Statistical aggregation (min, max, avg, p95)
 * - Formatted reporting
 * - Export to JSON/CSV
 */

// ============================================================================
// TYPES
// ============================================================================

export interface TimerEntry {
  /** Timer name */
  name: string;
  
  /** Start time (high-resolution) */
  startTime: number;
  
  /** End time (if completed) */
  endTime?: number;
  
  /** Duration in milliseconds */
  durationMs?: number;
  
  /** Parent timer (for hierarchical timing) */
  parent?: string;
  
  /** Metadata */
  metadata?: Record<string, unknown>;
}

export interface TimerStats {
  /** Timer name */
  name: string;
  
  /** Number of times called */
  count: number;
  
  /** Total time across all calls */
  totalMs: number;
  
  /** Minimum duration */
  minMs: number;
  
  /** Maximum duration */
  maxMs: number;
  
  /** Average duration */
  avgMs: number;
  
  /** 95th percentile duration */
  p95Ms: number;
  
  /** Standard deviation */
  stdDevMs: number;
  
  /** All recorded durations */
  durations: number[];
}

export interface ProfilerConfig {
  /** Enable profiling (can disable for production) */
  enabled: boolean;
  
  /** Maximum history entries per timer */
  maxHistorySize: number;
  
  /** Log slow operations above this threshold (ms) */
  slowThresholdMs: number;
  
  /** Enable console logging */
  enableLogging: boolean;
  
  /** Prefix for log messages */
  logPrefix: string;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: ProfilerConfig = {
  enabled: true,
  maxHistorySize: 1000,
  slowThresholdMs: 1000, // 1 second
  enableLogging: false,
  logPrefix: '[TIMER]'
};

// ============================================================================
// PERFORMANCE PROFILER
// ============================================================================

export class PerformanceProfiler {
  private config: ProfilerConfig;
  private activeTimers: Map<string, TimerEntry>;
  private stats: Map<string, TimerStats>;
  private timerCounter = 0;
  
  constructor(config: Partial<ProfilerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.activeTimers = new Map();
    this.stats = new Map();
  }
  
  // --------------------------------------------------------------------------
  // TIMER OPERATIONS
  // --------------------------------------------------------------------------
  
  /**
   * Start a named timer
   * Returns a timer ID for stopping
   */
  startTimer(name: string, metadata?: Record<string, unknown>): string {
    if (!this.config.enabled) return '';
    
    const timerId = `${name}_${++this.timerCounter}`;
    const entry: TimerEntry = {
      name,
      startTime: performance.now(),
      metadata
    };
    
    this.activeTimers.set(timerId, entry);
    
    if (this.config.enableLogging) {
      console.log(`${this.config.logPrefix}[${name}] Started`);
    }
    
    return timerId;
  }
  
  /**
   * Stop a timer and record the duration
   */
  endTimer(timerId: string): number {
    if (!this.config.enabled || !timerId) return 0;
    
    const entry = this.activeTimers.get(timerId);
    if (!entry) {
      console.warn(`${this.config.logPrefix} Timer not found: ${timerId}`);
      return 0;
    }
    
    const endTime = performance.now();
    const durationMs = endTime - entry.startTime;
    
    entry.endTime = endTime;
    entry.durationMs = durationMs;
    
    // Record in stats
    this.recordDuration(entry.name, durationMs);
    
    // Log if slow
    if (durationMs > this.config.slowThresholdMs) {
      console.warn(`${this.config.logPrefix}[${entry.name}] SLOW: ${durationMs.toFixed(2)}ms`);
    } else if (this.config.enableLogging) {
      console.log(`${this.config.logPrefix}[${entry.name}] ${durationMs.toFixed(2)}ms`);
    }
    
    this.activeTimers.delete(timerId);
    
    return durationMs;
  }
  
  /**
   * Time a synchronous function
   */
  time<T>(name: string, fn: () => T): T {
    const timerId = this.startTimer(name);
    try {
      return fn();
    } finally {
      this.endTimer(timerId);
    }
  }
  
  /**
   * Time an async function
   */
  async timeAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const timerId = this.startTimer(name);
    try {
      return await fn();
    } finally {
      this.endTimer(timerId);
    }
  }
  
  /**
   * Create a timed wrapper for a function
   */
  wrap<T extends (...args: any[]) => any>(name: string, fn: T): T {
    const profiler = this;
    return function(this: any, ...args: any[]) {
      return profiler.time(name, () => fn.apply(this, args));
    } as T;
  }
  
  /**
   * Create a timed wrapper for an async function
   */
  wrapAsync<T extends (...args: any[]) => Promise<any>>(name: string, fn: T): T {
    const profiler = this;
    return async function(this: any, ...args: any[]) {
      return profiler.timeAsync(name, () => fn.apply(this, args));
    } as T;
  }
  
  // --------------------------------------------------------------------------
  // STATS RECORDING
  // --------------------------------------------------------------------------
  
  private recordDuration(name: string, durationMs: number): void {
    let stat = this.stats.get(name);
    
    if (!stat) {
      stat = {
        name,
        count: 0,
        totalMs: 0,
        minMs: Infinity,
        maxMs: 0,
        avgMs: 0,
        p95Ms: 0,
        stdDevMs: 0,
        durations: []
      };
      this.stats.set(name, stat);
    }
    
    stat.count++;
    stat.totalMs += durationMs;
    stat.minMs = Math.min(stat.minMs, durationMs);
    stat.maxMs = Math.max(stat.maxMs, durationMs);
    stat.avgMs = stat.totalMs / stat.count;
    
    // Track individual durations for percentiles
    stat.durations.push(durationMs);
    
    // Limit history size
    if (stat.durations.length > this.config.maxHistorySize) {
      stat.durations.shift();
    }
    
    // Calculate p95 and stdDev
    this.updateAdvancedStats(stat);
  }
  
  private updateAdvancedStats(stat: TimerStats): void {
    if (stat.durations.length < 2) {
      stat.p95Ms = stat.avgMs;
      stat.stdDevMs = 0;
      return;
    }
    
    // Sort for percentile calculation
    const sorted = [...stat.durations].sort((a, b) => a - b);
    const p95Index = Math.floor(sorted.length * 0.95);
    stat.p95Ms = sorted[p95Index];
    
    // Calculate standard deviation
    const variance = stat.durations.reduce(
      (sum, dur) => sum + Math.pow(dur - stat.avgMs, 2),
      0
    ) / stat.durations.length;
    stat.stdDevMs = Math.sqrt(variance);
  }
  
  // --------------------------------------------------------------------------
  // REPORTING
  // --------------------------------------------------------------------------
  
  /**
   * Get stats for a specific timer
   */
  getStats(name: string): TimerStats | undefined {
    return this.stats.get(name);
  }
  
  /**
   * Get all stats
   */
  getAllStats(): TimerStats[] {
    return Array.from(this.stats.values());
  }
  
  /**
   * Get stats sorted by total time (most expensive first)
   */
  getStatsByTotalTime(): TimerStats[] {
    return this.getAllStats().sort((a, b) => b.totalMs - a.totalMs);
  }
  
  /**
   * Get stats sorted by average time
   */
  getStatsByAvgTime(): TimerStats[] {
    return this.getAllStats().sort((a, b) => b.avgMs - a.avgMs);
  }
  
  /**
   * Get stats sorted by call count
   */
  getStatsByCount(): TimerStats[] {
    return this.getAllStats().sort((a, b) => b.count - a.count);
  }
  
  /**
   * Generate formatted report
   */
  generateReport(sortBy: 'total' | 'avg' | 'count' = 'total'): string {
    let stats: TimerStats[];
    switch (sortBy) {
      case 'avg':
        stats = this.getStatsByAvgTime();
        break;
      case 'count':
        stats = this.getStatsByCount();
        break;
      default:
        stats = this.getStatsByTotalTime();
    }
    
    const lines: string[] = [
      '╔════════════════════════════════════════════════════════════════════════════════╗',
      '║                           PERFORMANCE REPORT                                   ║',
      '╠════════════════════════════════════════════════════════════════════════════════╣',
      '║ Timer                    │ Count  │ Total(ms)  │ Avg(ms)  │ p95(ms)  │ Max(ms) ║',
      '╠════════════════════════════════════════════════════════════════════════════════╣'
    ];
    
    for (const stat of stats) {
      const name = stat.name.padEnd(24).slice(0, 24);
      const count = stat.count.toString().padStart(6);
      const total = stat.totalMs.toFixed(1).padStart(10);
      const avg = stat.avgMs.toFixed(2).padStart(8);
      const p95 = stat.p95Ms.toFixed(2).padStart(8);
      const max = stat.maxMs.toFixed(2).padStart(7);
      
      lines.push(`║ ${name} │ ${count} │ ${total} │ ${avg} │ ${p95} │ ${max} ║`);
    }
    
    lines.push('╚════════════════════════════════════════════════════════════════════════════════╝');
    
    return lines.join('\n');
  }
  
  /**
   * Generate console-friendly report
   */
  generateConsoleReport(): string {
    const stats = this.getStatsByTotalTime();
    
    const lines: string[] = [
      '\n=== PERFORMANCE REPORT ===\n',
      'Timer                    | Count  | Total(ms) | Avg(ms) | p95(ms) | Max(ms)',
      '-------------------------|--------|-----------|---------|---------|--------'
    ];
    
    for (const stat of stats) {
      const name = stat.name.padEnd(24).slice(0, 24);
      const count = stat.count.toString().padStart(6);
      const total = stat.totalMs.toFixed(1).padStart(9);
      const avg = stat.avgMs.toFixed(2).padStart(7);
      const p95 = stat.p95Ms.toFixed(2).padStart(7);
      const max = stat.maxMs.toFixed(2).padStart(7);
      
      lines.push(`${name} | ${count} | ${total} | ${avg} | ${p95} | ${max}`);
    }
    
    return lines.join('\n');
  }
  
  /**
   * Export stats to JSON
   */
  exportJSON(): string {
    return JSON.stringify(this.getAllStats(), null, 2);
  }
  
  /**
   * Export stats to CSV
   */
  exportCSV(): string {
    const headers = 'name,count,totalMs,avgMs,minMs,maxMs,p95Ms,stdDevMs';
    const rows = this.getAllStats().map(s =>
      `${s.name},${s.count},${s.totalMs},${s.avgMs},${s.minMs},${s.maxMs},${s.p95Ms},${s.stdDevMs}`
    );
    return [headers, ...rows].join('\n');
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  /**
   * Reset all stats
   */
  reset(): void {
    this.stats.clear();
    this.activeTimers.clear();
    this.timerCounter = 0;
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<ProfilerConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get config
   */
  getConfig(): ProfilerConfig {
    return { ...this.config };
  }
  
  /**
   * Log current stats to console
   */
  logStats(): void {
    console.log(this.generateConsoleReport());
  }
}

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

let globalProfiler: PerformanceProfiler | null = null;

export function getProfiler(config?: Partial<ProfilerConfig>): PerformanceProfiler {
  if (!globalProfiler) {
    globalProfiler = new PerformanceProfiler(config);
  }
  return globalProfiler;
}

export function createProfiler(config?: Partial<ProfilerConfig>): PerformanceProfiler {
  return new PerformanceProfiler(config);
}

// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================

/**
 * Start a timer using the global profiler
 */
export function startTimer(name: string): string {
  return getProfiler().startTimer(name);
}

/**
 * End a timer using the global profiler
 */
export function endTimer(timerId: string): number {
  return getProfiler().endTimer(timerId);
}

/**
 * Time a synchronous function
 */
export function time<T>(name: string, fn: () => T): T {
  return getProfiler().time(name, fn);
}

/**
 * Time an async function
 */
export async function timeAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  return getProfiler().timeAsync(name, fn);
}

/**
 * Log timer to console in standard format
 */
export function logTimer(name: string, durationMs: number): void {
  console.log(`[TIMER][${name}] ${durationMs.toFixed(2)}ms`);
}

// ============================================================================
// DECORATORS (for class methods)
// ============================================================================

/**
 * Decorator to time a method
 */
export function Timed(name?: string) {
  return function(
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;
    const timerName = name || `${target.constructor.name}.${propertyKey}`;
    
    descriptor.value = function(...args: any[]) {
      return getProfiler().time(timerName, () => originalMethod.apply(this, args));
    };
    
    return descriptor;
  };
}

/**
 * Decorator to time an async method
 */
export function TimedAsync(name?: string) {
  return function(
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;
    const timerName = name || `${target.constructor.name}.${propertyKey}`;
    
    descriptor.value = async function(...args: any[]) {
      return getProfiler().timeAsync(timerName, () => originalMethod.apply(this, args));
    };
    
    return descriptor;
  };
}
