/**
 * Routing Trace Logger
 * 
 * Logs complete routing decisions for debugging, analysis,
 * and system improvement. Stores traces with full context
 * for replay and investigation.
 */

import * as fs from 'fs';
import * as path from 'path';
import { 
  IntentKind, 
  RuleTopic, 
  AnalyzedQuestion, 
  ScoredIntent 
} from '../core/types';
import { SemanticClassification } from '../semantic/semantic-intent-classifier';

// ============================================================================
// TYPES
// ============================================================================

export interface RoutingTrace {
  /** Unique trace ID */
  id: string;
  
  /** Timestamp */
  timestamp: number;
  
  /** Original question */
  question: string;
  
  /** User ID if available */
  userId?: string;
  
  /** Question analysis results */
  analysis: {
    cardNames: string[];
    keywords: string[];
    ptValues: Array<{ power: number; toughness: number }>;
    topics: RuleTopic[];
    features: Record<string, boolean | number>;
  };
  
  /** Semantic (LLM) classification results */
  semanticClassification?: {
    intent: IntentKind;
    confidence: number;
    reasons: string[];
    alternatives: Array<{ intent: IntentKind; confidence: number }>;
    processingTimeMs: number;
  };
  
  /** Feature-based scoring results */
  featureScoring?: {
    scores: Array<{ intent: IntentKind; score: number; reasons: string[] }>;
    topIntent: IntentKind;
    topConfidence: number;
  };
  
  /** User profile override if applied */
  userOverride?: {
    overrideIntent: IntentKind;
    source: 'alias' | 'preference' | 'learned' | 'manual';
    reason: string;
  };
  
  /** Feedback override if applied */
  feedbackOverride?: {
    overrideIntent: IntentKind;
    confidence: number;
    sourcePattern: string;
  };
  
  /** Final routing decision */
  finalDecision: {
    intent: IntentKind;
    confidence: number;
    source: 'semantic' | 'scored' | 'override' | 'fallback';
    reasons: string[];
  };
  
  /** Processing metrics */
  metrics: {
    totalTimeMs: number;
    analysisTimeMs: number;
    semanticTimeMs: number;
    scoringTimeMs: number;
  };
  
  /** Any errors during routing */
  errors?: string[];
  
  /** Whether feedback was later recorded for this trace */
  feedbackRecorded?: boolean;
  
  /** If feedback was recorded, what was the correction */
  feedbackCorrection?: IntentKind;
}

export interface TraceLoggerConfig {
  /** Storage path for traces */
  storagePath: string;
  
  /** Enable file logging */
  enableFileLogging: boolean;
  
  /** Enable console logging */
  enableConsoleLogging: boolean;
  
  /** Maximum traces to keep in memory */
  maxMemoryTraces: number;
  
  /** Minimum confidence to log (for filtering low-confidence decisions) */
  minConfidenceToLog: number;
  
  /** Log rotation: max file size in bytes */
  maxFileSize: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_LOGGER_CONFIG: TraceLoggerConfig = {
  storagePath: './data/traces',
  enableFileLogging: true,
  enableConsoleLogging: false,
  maxMemoryTraces: 1000,
  minConfidenceToLog: 0,
  maxFileSize: 10 * 1024 * 1024 // 10MB
};

// ============================================================================
// ROUTING TRACE LOGGER CLASS
// ============================================================================

export class RoutingTraceLogger {
  private config: TraceLoggerConfig;
  private traces: Map<string, RoutingTrace> = new Map();
  private currentLogFile: string;
  private currentLogSize: number = 0;
  
  constructor(config: Partial<TraceLoggerConfig> = {}) {
    this.config = { ...DEFAULT_LOGGER_CONFIG, ...config };
    this.currentLogFile = this.generateLogFileName();
    
    if (this.config.enableFileLogging) {
      this.ensureStorageDirectory();
    }
  }
  
  // --------------------------------------------------------------------------
  // TRACE CREATION
  // --------------------------------------------------------------------------
  
  /**
   * Start a new routing trace
   */
  startTrace(question: string, userId?: string): TraceBuilder {
    return new TraceBuilder(question, userId, this);
  }
  
  /**
   * Log a complete trace
   */
  logTrace(trace: RoutingTrace): void {
    // Store in memory
    this.traces.set(trace.id, trace);
    
    // Prune if needed
    this.pruneTracesIfNeeded();
    
    // Console logging
    if (this.config.enableConsoleLogging) {
      this.logToConsole(trace);
    }
    
    // File logging
    if (this.config.enableFileLogging && trace.finalDecision.confidence >= this.config.minConfidenceToLog) {
      this.logToFile(trace);
    }
  }
  
  // --------------------------------------------------------------------------
  // TRACE QUERY
  // --------------------------------------------------------------------------
  
  /**
   * Get a trace by ID
   */
  getTrace(id: string): RoutingTrace | undefined {
    return this.traces.get(id);
  }
  
  /**
   * Get recent traces
   */
  getRecentTraces(count: number = 10): RoutingTrace[] {
    return Array.from(this.traces.values())
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, count);
  }
  
  /**
   * Get traces by intent
   */
  getTracesByIntent(intent: IntentKind): RoutingTrace[] {
    return Array.from(this.traces.values())
      .filter(t => t.finalDecision.intent === intent);
  }
  
  /**
   * Get traces with low confidence (for review)
   */
  getLowConfidenceTraces(threshold: number = 0.6): RoutingTrace[] {
    return Array.from(this.traces.values())
      .filter(t => t.finalDecision.confidence < threshold)
      .sort((a, b) => a.finalDecision.confidence - b.finalDecision.confidence);
  }
  
  /**
   * Get traces where semantic and scored intents disagree
   */
  getDisagreementTraces(): RoutingTrace[] {
    return Array.from(this.traces.values())
      .filter(t => 
        t.semanticClassification && 
        t.featureScoring &&
        t.semanticClassification.intent !== t.featureScoring.topIntent
      );
  }
  
  /**
   * Get traces with errors
   */
  getErrorTraces(): RoutingTrace[] {
    return Array.from(this.traces.values())
      .filter(t => t.errors && t.errors.length > 0);
  }
  
  /**
   * Get traces that were later corrected
   */
  getCorrectedTraces(): RoutingTrace[] {
    return Array.from(this.traces.values())
      .filter(t => t.feedbackRecorded && t.feedbackCorrection);
  }
  
  // --------------------------------------------------------------------------
  // FEEDBACK LINKAGE
  // --------------------------------------------------------------------------
  
  /**
   * Link feedback to a trace
   */
  linkFeedback(traceId: string, correctIntent: IntentKind): void {
    const trace = this.traces.get(traceId);
    if (trace) {
      trace.feedbackRecorded = true;
      trace.feedbackCorrection = correctIntent;
    }
  }
  
  /**
   * Find trace for a question (approximate match)
   */
  findTraceForQuestion(question: string, timeWindowMs: number = 300000): RoutingTrace | undefined {
    const normalized = question.toLowerCase().trim();
    const now = Date.now();
    
    return Array.from(this.traces.values())
      .filter(t => 
        t.question.toLowerCase().trim() === normalized &&
        now - t.timestamp < timeWindowMs
      )
      .sort((a, b) => b.timestamp - a.timestamp)[0];
  }
  
  // --------------------------------------------------------------------------
  // STATISTICS
  // --------------------------------------------------------------------------
  
  /**
   * Get routing statistics
   */
  getStats(): {
    totalTraces: number;
    byIntent: Record<IntentKind, number>;
    bySource: Record<string, number>;
    avgConfidence: number;
    avgProcessingTime: number;
    errorRate: number;
    correctionRate: number;
  } {
    const traces = Array.from(this.traces.values());
    
    const byIntent: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    let totalConfidence = 0;
    let totalTime = 0;
    let errorCount = 0;
    let correctionCount = 0;
    
    for (const trace of traces) {
      byIntent[trace.finalDecision.intent] = (byIntent[trace.finalDecision.intent] || 0) + 1;
      bySource[trace.finalDecision.source] = (bySource[trace.finalDecision.source] || 0) + 1;
      totalConfidence += trace.finalDecision.confidence;
      totalTime += trace.metrics.totalTimeMs;
      if (trace.errors?.length) errorCount++;
      if (trace.feedbackCorrection) correctionCount++;
    }
    
    return {
      totalTraces: traces.length,
      byIntent: byIntent as Record<IntentKind, number>,
      bySource,
      avgConfidence: traces.length > 0 ? totalConfidence / traces.length : 0,
      avgProcessingTime: traces.length > 0 ? totalTime / traces.length : 0,
      errorRate: traces.length > 0 ? errorCount / traces.length : 0,
      correctionRate: traces.length > 0 ? correctionCount / traces.length : 0
    };
  }
  
  // --------------------------------------------------------------------------
  // FILE LOGGING
  // --------------------------------------------------------------------------
  
  private ensureStorageDirectory(): void {
    try {
      if (!fs.existsSync(this.config.storagePath)) {
        fs.mkdirSync(this.config.storagePath, { recursive: true });
      }
    } catch (error) {
      console.error('Failed to create trace storage directory:', error);
    }
  }
  
  private generateLogFileName(): string {
    const date = new Date().toISOString().split('T')[0];
    return path.join(this.config.storagePath, `traces-${date}.jsonl`);
  }
  
  private logToFile(trace: RoutingTrace): void {
    try {
      // Check if we need to rotate
      const logFile = this.currentLogFile;
      if (fs.existsSync(logFile)) {
        const stats = fs.statSync(logFile);
        if (stats.size > this.config.maxFileSize) {
          this.currentLogFile = this.generateLogFileName();
          this.currentLogSize = 0;
        }
      }
      
      // Append trace as JSON line
      const line = JSON.stringify(trace) + '\n';
      fs.appendFileSync(this.currentLogFile, line);
      this.currentLogSize += line.length;
      
    } catch (error) {
      console.error('Failed to log trace to file:', error);
    }
  }
  
  private logToConsole(trace: RoutingTrace): void {
    const emoji = this.getConfidenceEmoji(trace.finalDecision.confidence);
    console.log(
      `${emoji} [${trace.id}] "${trace.question.substring(0, 50)}..." → ` +
      `${trace.finalDecision.intent} (${(trace.finalDecision.confidence * 100).toFixed(1)}%) ` +
      `via ${trace.finalDecision.source} in ${trace.metrics.totalTimeMs}ms`
    );
  }
  
  private getConfidenceEmoji(confidence: number): string {
    if (confidence >= 0.8) return '🟢';
    if (confidence >= 0.6) return '🟡';
    return '🔴';
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private pruneTracesIfNeeded(): void {
    if (this.traces.size > this.config.maxMemoryTraces) {
      const traces = Array.from(this.traces.entries())
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
      
      const toRemove = traces.slice(0, traces.length - this.config.maxMemoryTraces);
      for (const [id] of toRemove) {
        this.traces.delete(id);
      }
    }
  }
  
  /**
   * Clear all traces from memory
   */
  clear(): void {
    this.traces.clear();
  }
  
  /**
   * Export all traces
   */
  export(): RoutingTrace[] {
    return Array.from(this.traces.values());
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<TraceLoggerConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

// ============================================================================
// TRACE BUILDER
// ============================================================================

export class TraceBuilder {
  private trace: Partial<RoutingTrace>;
  private startTime: number;
  private analysisEndTime?: number;
  private semanticEndTime?: number;
  private logger: RoutingTraceLogger;
  
  constructor(question: string, userId: string | undefined, logger: RoutingTraceLogger) {
    this.logger = logger;
    this.startTime = Date.now();
    this.trace = {
      id: `trace_${Date.now()}_${Math.random().toString(36).substring(7)}`,
      timestamp: Date.now(),
      question,
      userId,
      errors: []
    };
  }
  
  /**
   * Record analysis results
   */
  setAnalysis(analysis: AnalyzedQuestion): this {
    this.analysisEndTime = Date.now();
    this.trace.analysis = {
      cardNames: analysis.cardNames,
      keywords: analysis.keywords,
      ptValues: analysis.ptValues,
      topics: analysis.ruleTopics,
      features: analysis.features as any
    };
    return this;
  }
  
  /**
   * Record semantic classification
   */
  setSemanticClassification(classification: SemanticClassification): this {
    this.semanticEndTime = Date.now();
    this.trace.semanticClassification = {
      intent: classification.intent,
      confidence: classification.confidence,
      reasons: classification.reasons,
      alternatives: classification.alternatives,
      processingTimeMs: classification.processingTimeMs
    };
    return this;
  }
  
  /**
   * Record feature-based scoring
   */
  setFeatureScoring(scores: ScoredIntent[]): this {
    const sorted = [...scores].sort((a, b) => b.confidence - a.confidence);
    this.trace.featureScoring = {
      scores: sorted.map(s => ({
        intent: s.kind,
        score: s.confidence,
        reasons: s.reasons
      })),
      topIntent: sorted[0]?.kind || 'GeneralRules',
      topConfidence: sorted[0]?.confidence || 0
    };
    return this;
  }
  
  /**
   * Record user profile override
   */
  setUserOverride(intent: IntentKind, source: 'alias' | 'preference' | 'learned' | 'manual', reason: string): this {
    this.trace.userOverride = { overrideIntent: intent, source, reason };
    return this;
  }
  
  /**
   * Record feedback override
   */
  setFeedbackOverride(intent: IntentKind, confidence: number, pattern: string): this {
    this.trace.feedbackOverride = {
      overrideIntent: intent,
      confidence,
      sourcePattern: pattern
    };
    return this;
  }
  
  /**
   * Set final decision
   */
  setFinalDecision(
    intent: IntentKind,
    confidence: number,
    source: 'semantic' | 'scored' | 'override' | 'fallback',
    reasons: string[]
  ): this {
    this.trace.finalDecision = { intent, confidence, source, reasons };
    return this;
  }
  
  /**
   * Add an error
   */
  addError(error: string): this {
    this.trace.errors?.push(error);
    return this;
  }
  
  /**
   * Complete and log the trace
   */
  complete(): RoutingTrace {
    const endTime = Date.now();
    
    this.trace.metrics = {
      totalTimeMs: endTime - this.startTime,
      analysisTimeMs: this.analysisEndTime ? this.analysisEndTime - this.startTime : 0,
      semanticTimeMs: this.semanticEndTime && this.analysisEndTime 
        ? this.semanticEndTime - this.analysisEndTime 
        : 0,
      scoringTimeMs: endTime - (this.semanticEndTime || this.analysisEndTime || this.startTime)
    };
    
    // Set default final decision if not set
    if (!this.trace.finalDecision) {
      this.trace.finalDecision = {
        intent: 'GeneralRules',
        confidence: 0,
        source: 'fallback',
        reasons: ['No decision recorded']
      };
    }
    
    const fullTrace = this.trace as RoutingTrace;
    this.logger.logTrace(fullTrace);
    
    return fullTrace;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createRoutingTraceLogger(
  config?: Partial<TraceLoggerConfig>
): RoutingTraceLogger {
  return new RoutingTraceLogger(config);
}
