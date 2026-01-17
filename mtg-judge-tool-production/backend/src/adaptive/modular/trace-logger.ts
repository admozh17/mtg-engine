/**
 * MTG Adaptive Router - Modular Trace Logger
 * 
 * CD17: Logs full traces for multi-intent routing and module composition.
 */

import {
  MultiIntentResult,
  CompositionResult,
  CompositionTraceEntry,
  MultiIntentTraceEntry,
  ModuleId
} from './types.js';

// ============================================================================
// TRACE ENTRY TYPES
// ============================================================================

export interface ModularTraceEntry {
  timestamp: string;
  question: string;
  
  routing: {
    intents: Array<{
      intent: string;
      confidence: number;
      priority: number;
    }>;
    isCompound: boolean;
    compoundPattern?: string;
    executionOrder: string[];
    trace: MultiIntentTraceEntry[];
  };
  
  composition: {
    modulesExecuted: ModuleId[];
    rulings: Array<{
      type: string;
      subject: string;
      ruling: string;
      citation?: string;
      confidence: number;
    }>;
    citations: string[];
    confidence: number;
    executionTimeMs: number;
    trace: CompositionTraceEntry[];
  };
  
  finalAnswer: string;
}

// ============================================================================
// TRACE LOGGER
// ============================================================================

export class ModularTraceLogger {
  private entries: ModularTraceEntry[] = [];
  private logPath?: string;
  private maxEntries: number = 1000;
  
  constructor(logPath?: string) {
    this.logPath = logPath;
  }
  
  /**
   * Log a complete routing + composition result
   */
  logComposition(
    question: string,
    routing: MultiIntentResult,
    composition: CompositionResult
  ): void {
    const entry: ModularTraceEntry = {
      timestamp: new Date().toISOString(),
      question,
      
      routing: {
        intents: routing.intents.map(i => ({
          intent: i.intent,
          confidence: i.confidence,
          priority: i.priority
        })),
        isCompound: routing.isCompound,
        compoundPattern: routing.compoundPattern,
        executionOrder: routing.executionOrder,
        trace: routing.trace
      },
      
      composition: {
        modulesExecuted: composition.modulesExecuted,
        rulings: composition.rulings.map(r => ({
          type: r.type,
          subject: r.subject,
          ruling: r.ruling,
          citation: r.citation,
          confidence: r.confidence
        })),
        citations: composition.citations,
        confidence: composition.confidence,
        executionTimeMs: composition.totalExecutionTimeMs,
        trace: composition.trace
      },
      
      finalAnswer: composition.answer
    };
    
    this.entries.push(entry);
    
    // Trim if too many entries
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(-this.maxEntries);
    }
  }
  
  /**
   * Get all trace entries
   */
  getEntries(): ModularTraceEntry[] {
    return [...this.entries];
  }
  
  /**
   * Get recent entries
   */
  getRecentEntries(count: number = 10): ModularTraceEntry[] {
    return this.entries.slice(-count);
  }
  
  /**
   * Find entries matching a question pattern
   */
  findEntries(pattern: RegExp): ModularTraceEntry[] {
    return this.entries.filter(e => pattern.test(e.question));
  }
  
  /**
   * Get entries by intent
   */
  getEntriesByIntent(intent: string): ModularTraceEntry[] {
    return this.entries.filter(e => 
      e.routing.intents.some(i => i.intent === intent)
    );
  }
  
  /**
   * Get entries that used a specific module
   */
  getEntriesByModule(moduleId: ModuleId): ModularTraceEntry[] {
    return this.entries.filter(e =>
      e.composition.modulesExecuted.includes(moduleId)
    );
  }
  
  /**
   * Get compound query entries
   */
  getCompoundEntries(): ModularTraceEntry[] {
    return this.entries.filter(e => e.routing.isCompound);
  }
  
  /**
   * Get statistics
   */
  getStatistics(): {
    totalQueries: number;
    compoundQueries: number;
    averageConfidence: number;
    averageExecutionTime: number;
    intentDistribution: Record<string, number>;
    moduleUsage: Record<string, number>;
    compoundPatternUsage: Record<string, number>;
  } {
    const total = this.entries.length;
    
    if (total === 0) {
      return {
        totalQueries: 0,
        compoundQueries: 0,
        averageConfidence: 0,
        averageExecutionTime: 0,
        intentDistribution: {},
        moduleUsage: {},
        compoundPatternUsage: {}
      };
    }
    
    const compoundQueries = this.entries.filter(e => e.routing.isCompound).length;
    
    const avgConfidence = this.entries.reduce(
      (sum, e) => sum + e.composition.confidence, 0
    ) / total;
    
    const avgTime = this.entries.reduce(
      (sum, e) => sum + e.composition.executionTimeMs, 0
    ) / total;
    
    const intentDist: Record<string, number> = {};
    const moduleDist: Record<string, number> = {};
    const patternDist: Record<string, number> = {};
    
    for (const entry of this.entries) {
      // Count primary intent
      const primaryIntent = entry.routing.intents[0]?.intent;
      if (primaryIntent) {
        intentDist[primaryIntent] = (intentDist[primaryIntent] || 0) + 1;
      }
      
      // Count modules
      for (const mod of entry.composition.modulesExecuted) {
        moduleDist[mod] = (moduleDist[mod] || 0) + 1;
      }
      
      // Count compound patterns
      if (entry.routing.compoundPattern) {
        patternDist[entry.routing.compoundPattern] = 
          (patternDist[entry.routing.compoundPattern] || 0) + 1;
      }
    }
    
    return {
      totalQueries: total,
      compoundQueries,
      averageConfidence: avgConfidence,
      averageExecutionTime: avgTime,
      intentDistribution: intentDist,
      moduleUsage: moduleDist,
      compoundPatternUsage: patternDist
    };
  }
  
  /**
   * Export to JSONL format
   */
  toJSONL(): string {
    return this.entries.map(e => JSON.stringify(e)).join('\n');
  }
  
  /**
   * Clear all entries
   */
  clear(): void {
    this.entries = [];
  }
  
  /**
   * Pretty print a trace entry
   */
  static prettyPrint(entry: ModularTraceEntry): string {
    const lines: string[] = [
      '═'.repeat(70),
      `📝 Question: ${entry.question}`,
      `⏰ Timestamp: ${entry.timestamp}`,
      '',
      '── ROUTING ──',
      `Compound: ${entry.routing.isCompound ? 'YES' : 'NO'}${entry.routing.compoundPattern ? ` (${entry.routing.compoundPattern})` : ''}`,
      '',
      'Intents:',
      ...entry.routing.intents.map(i => 
        `  • ${i.intent}: ${(i.confidence * 100).toFixed(1)}% (priority: ${i.priority})`
      ),
      '',
      `Execution Order: ${entry.routing.executionOrder.join(' → ')}`,
      '',
      '── COMPOSITION ──',
      `Modules Executed: ${entry.composition.modulesExecuted.join(', ')}`,
      '',
      'Rulings:',
      ...entry.composition.rulings.map(r =>
        `  • [${r.type}] ${r.subject}: ${r.ruling}${r.citation ? ` (${r.citation})` : ''}`
      ),
      '',
      `Citations: ${entry.composition.citations.join(', ')}`,
      `Confidence: ${(entry.composition.confidence * 100).toFixed(1)}%`,
      `Execution Time: ${entry.composition.executionTimeMs}ms`,
      '',
      '── ANSWER ──',
      entry.finalAnswer,
      '═'.repeat(70)
    ];
    
    return lines.join('\n');
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createModularTraceLogger(logPath?: string): ModularTraceLogger {
  return new ModularTraceLogger(logPath);
}
