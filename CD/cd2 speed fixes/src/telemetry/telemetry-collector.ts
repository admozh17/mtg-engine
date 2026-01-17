/**
 * Telemetry & Metrics System
 * 
 * Tracks live traffic metrics for monitoring and analysis:
 * - Average confidence per intent over time
 * - Routing disagreements (semantic vs scored)
 * - Correction rates via feedback
 * - LLM fallback rates
 * - Response times and error rates
 */

import * as fs from 'fs';
import * as path from 'path';
import { IntentKind} from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface MetricSnapshot {
  timestamp: number;
  window: 'minute' | 'hour' | 'day';
  
  // Volume metrics
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  
  // Confidence metrics
  avgConfidence: number;
  avgConfidenceByIntent: Record<IntentKind, number>;
  lowConfidenceCount: number; // Below threshold
  
  // Routing disagreements
  semanticVsScoredDisagreements: number;
  disagreementRate: number;
  
  // Feedback metrics
  totalFeedback: number;
  correctionsReceived: number;
  correctionRate: number;
  
  // LLM metrics
  llmFallbackCount: number;
  llmFallbackRate: number;
  llmUnavailableCount: number;
  avgLLMLatencyMs: number;
  
  // Semantic classifier metrics
  semanticUsedCount: number;
  semanticSkippedCount: number;
  avgSemanticConfidence: number;
  
  // Response time metrics
  avgResponseTimeMs: number;
  p50ResponseTimeMs: number;
  p95ResponseTimeMs: number;
  p99ResponseTimeMs: number;
  
  // Error metrics
  errorCount: number;
  errorRate: number;
  timeoutCount: number;
}

export interface RequestMetric {
  timestamp: number;
  requestId: string;
  intent: IntentKind;
  confidence: number;
  semanticIntent?: IntentKind;
  semanticConfidence?: number;
  scoredIntent: IntentKind;
  scoredConfidence: number;
  finalSource: 'semantic' | 'scored' | 'override' | 'fallback';
  usedLLMFallback: boolean;
  llmAvailable: boolean;
  responseTimeMs: number;
  success: boolean;
  error?: string;
  timedOut: boolean;
}

export interface FeedbackMetric {
  timestamp: number;
  userId?: string;
  routedIntent: IntentKind;
  correctIntent: IntentKind;
  wasCorrect: boolean;
}

export interface TelemetryConfig {
  /** Enable telemetry collection */
  enabled: boolean;
  
  /** Storage path for metrics */
  storagePath: string;
  
  /** Persist metrics to disk */
  persistToDisk: boolean;
  
  /** Rolling window sizes */
  minuteWindowSize: number;
  hourWindowSize: number;
  
  /** Low confidence threshold for counting */
  lowConfidenceThreshold: number;
  
  /** Metrics flush interval (ms) */
  flushIntervalMs: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_TELEMETRY_CONFIG: TelemetryConfig = {
  enabled: true,
  storagePath: './data/telemetry',
  persistToDisk: true,
  minuteWindowSize: 60,    // Keep last 60 minutes
  hourWindowSize: 24,      // Keep last 24 hours
  lowConfidenceThreshold: 0.6,
  flushIntervalMs: 60000   // Flush every minute
};

// ============================================================================
// TELEMETRY COLLECTOR CLASS
// ============================================================================

export class TelemetryCollector {
  private config: TelemetryConfig;
  
  // Rolling buffers
  private requestMetrics: RequestMetric[] = [];
  private feedbackMetrics: FeedbackMetric[] = [];
  
  // Aggregated snapshots
  private minuteSnapshots: MetricSnapshot[] = [];
  private hourSnapshots: MetricSnapshot[] = [];
  
  // Current window accumulators
  private currentMinuteStart: number = 0;
  private currentHourStart: number = 0;
  
  // Response time tracking for percentiles
  private responseTimes: number[] = [];
  
  // Flush timer
  private flushTimer?: NodeJS.Timeout;
  
  constructor(config: Partial<TelemetryConfig> = {}) {
    this.config = { ...DEFAULT_TELEMETRY_CONFIG, ...config };
    
    if (this.config.enabled) {
      this.initializeWindows();
      
      if (this.config.persistToDisk) {
        this.ensureStorageDirectory();
        this.loadFromDisk();
      }
      
      this.startFlushTimer();
    }
  }
  
  // --------------------------------------------------------------------------
  // METRIC RECORDING
  // --------------------------------------------------------------------------
  
  /**
   * Record a request metric
   */
  recordRequest(metric: RequestMetric): void {
    if (!this.config.enabled) return;
    
    this.requestMetrics.push(metric);
    this.responseTimes.push(metric.responseTimeMs);
    
    // Prune old metrics (keep last hour)
    const hourAgo = Date.now() - 3600000;
    this.requestMetrics = this.requestMetrics.filter(m => m.timestamp > hourAgo);
    this.responseTimes = this.responseTimes.slice(-10000); // Keep last 10k for percentiles
  }
  
  /**
   * Record feedback metric
   */
  recordFeedback(metric: FeedbackMetric): void {
    if (!this.config.enabled) return;
    
    this.feedbackMetrics.push(metric);
    
    // Prune old metrics
    const hourAgo = Date.now() - 3600000;
    this.feedbackMetrics = this.feedbackMetrics.filter(m => m.timestamp > hourAgo);
  }
  
  /**
   * Quick helper for recording from orchestrator
   */
  recordFromResponse(
    requestId: string,
    routedIntent: any,
    response: any,
    responseTimeMs: number
  ): void {
    const semanticTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'semantic' && t.details?.confidence
    );
    const scoredTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'scoring'
    );
    const blendTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'blend'
    );
    
    this.recordRequest({
      timestamp: Date.now(),
      requestId,
      intent: routedIntent.primary?.kind || 'GeneralRules',
      confidence: routedIntent.primary?.confidence || 0,
      semanticIntent: semanticTrace?.details?.intent,
      semanticConfidence: semanticTrace?.details?.confidence,
      scoredIntent: scoredTrace?.details?.topIntent || routedIntent.primary?.kind,
      scoredConfidence: scoredTrace?.details?.confidence || 0,
      finalSource: blendTrace?.details?.strategy || 'unknown',
      usedLLMFallback: response.debug?.llmFallbackUsed || false,
      llmAvailable: !routedIntent.routingTrace?.some(
        (t: any) => t.result?.includes('unavailable')
      ),
      responseTimeMs,
      success: response.success,
      error: response.success ? undefined : response.answer,
      timedOut: false
    });
  }
  
  // --------------------------------------------------------------------------
  // SNAPSHOT GENERATION
  // --------------------------------------------------------------------------
  
  /**
   * Generate current minute snapshot
   */
  getCurrentSnapshot(window: 'minute' | 'hour' = 'minute'): MetricSnapshot {
    const now = Date.now();
    const windowMs = window === 'minute' ? 60000 : 3600000;
    const windowStart = now - windowMs;
    
    const requests = this.requestMetrics.filter(m => m.timestamp > windowStart);
    const feedback = this.feedbackMetrics.filter(m => m.timestamp > windowStart);
    
    // Calculate metrics
    const totalRequests = requests.length;
    const successfulRequests = requests.filter(r => r.success).length;
    const failedRequests = requests.filter(r => !r.success).length;
    
    // Confidence metrics
    const confidences = requests.map(r => r.confidence);
    const avgConfidence = confidences.length > 0 
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length 
      : 0;
    
    const avgConfidenceByIntent: Record<string, number> = {};
    const intentGroups: Record<string, number[]> = {};
    for (const r of requests) {
      if (!intentGroups[r.intent]) intentGroups[r.intent] = [];
      intentGroups[r.intent].push(r.confidence);
    }
    for (const [intent, confs] of Object.entries(intentGroups)) {
      avgConfidenceByIntent[intent] = confs.reduce((a, b) => a + b, 0) / confs.length;
    }
    
    const lowConfidenceCount = requests.filter(
      r => r.confidence < this.config.lowConfidenceThreshold
    ).length;
    
    // Disagreements
    const disagreements = requests.filter(r => 
      r.semanticIntent && r.scoredIntent && r.semanticIntent !== r.scoredIntent
    ).length;
    const disagreementRate = totalRequests > 0 ? disagreements / totalRequests : 0;
    
    // Feedback
    const corrections = feedback.filter(f => !f.wasCorrect).length;
    const correctionRate = feedback.length > 0 ? corrections / feedback.length : 0;
    
    // LLM metrics
    const llmFallbacks = requests.filter(r => r.usedLLMFallback).length;
    const llmFallbackRate = totalRequests > 0 ? llmFallbacks / totalRequests : 0;
    const llmUnavailable = requests.filter(r => !r.llmAvailable).length;
    
    const semanticRequests = requests.filter(r => r.semanticConfidence !== undefined);
    const avgSemanticConfidence = semanticRequests.length > 0
      ? semanticRequests.reduce((a, r) => a + (r.semanticConfidence || 0), 0) / semanticRequests.length
      : 0;
    
    // Response times
    const times = requests.map(r => r.responseTimeMs).sort((a, b) => a - b);
    const avgResponseTimeMs = times.length > 0 
      ? times.reduce((a, b) => a + b, 0) / times.length 
      : 0;
    const p50ResponseTimeMs = this.percentile(times, 50);
    const p95ResponseTimeMs = this.percentile(times, 95);
    const p99ResponseTimeMs = this.percentile(times, 99);
    
    // Errors
    const errorCount = failedRequests;
    const errorRate = totalRequests > 0 ? errorCount / totalRequests : 0;
    const timeoutCount = requests.filter(r => r.timedOut).length;
    
    return {
      timestamp: now,
      window,
      totalRequests,
      successfulRequests,
      failedRequests,
      avgConfidence,
      avgConfidenceByIntent: avgConfidenceByIntent as Record<IntentKind, number>,
      lowConfidenceCount,
      semanticVsScoredDisagreements: disagreements,
      disagreementRate,
      totalFeedback: feedback.length,
      correctionsReceived: corrections,
      correctionRate,
      llmFallbackCount: llmFallbacks,
      llmFallbackRate,
      llmUnavailableCount: llmUnavailable,
      avgLLMLatencyMs: 0, // TODO: Track separately
      semanticUsedCount: semanticRequests.length,
      semanticSkippedCount: requests.length - semanticRequests.length,
      avgSemanticConfidence,
      avgResponseTimeMs,
      p50ResponseTimeMs,
      p95ResponseTimeMs,
      p99ResponseTimeMs,
      errorCount,
      errorRate,
      timeoutCount
    };
  }
  
  /**
   * Get historical snapshots
   */
  getMinuteSnapshots(count: number = 60): MetricSnapshot[] {
    return this.minuteSnapshots.slice(-count);
  }
  
  getHourSnapshots(count: number = 24): MetricSnapshot[] {
    return this.hourSnapshots.slice(-count);
  }
  
  // --------------------------------------------------------------------------
  // DASHBOARD DATA
  // --------------------------------------------------------------------------
  
  /**
   * Get dashboard-friendly summary
   */
  getDashboardSummary(): {
    current: MetricSnapshot;
    trends: {
      confidenceTrend: number[];
      disagreementTrend: number[];
      llmFallbackTrend: number[];
      responseTimeTrend: number[];
    };
    alerts: string[];
  } {
    const current = this.getCurrentSnapshot('hour');
    const recentMinutes = this.getMinuteSnapshots(30);
    
    // Calculate trends
    const confidenceTrend = recentMinutes.map(s => s.avgConfidence);
    const disagreementTrend = recentMinutes.map(s => s.disagreementRate);
    const llmFallbackTrend = recentMinutes.map(s => s.llmFallbackRate);
    const responseTimeTrend = recentMinutes.map(s => s.avgResponseTimeMs);
    
    // Generate alerts
    const alerts: string[] = [];
    
    if (current.disagreementRate > 0.3) {
      alerts.push(`⚠️ High disagreement rate: ${(current.disagreementRate * 100).toFixed(1)}%`);
    }
    if (current.llmFallbackRate > 0.2) {
      alerts.push(`⚠️ High LLM fallback rate: ${(current.llmFallbackRate * 100).toFixed(1)}%`);
    }
    if (current.avgConfidence < 0.6) {
      alerts.push(`⚠️ Low average confidence: ${(current.avgConfidence * 100).toFixed(1)}%`);
    }
    if (current.errorRate > 0.05) {
      alerts.push(`🚨 Elevated error rate: ${(current.errorRate * 100).toFixed(1)}%`);
    }
    if (current.p95ResponseTimeMs > 2000) {
      alerts.push(`⚠️ High p95 latency: ${current.p95ResponseTimeMs.toFixed(0)}ms`);
    }
    if (current.llmUnavailableCount > 0) {
      alerts.push(`⚠️ LLM unavailable: ${current.llmUnavailableCount} requests affected`);
    }
    
    return {
      current,
      trends: {
        confidenceTrend,
        disagreementTrend,
        llmFallbackTrend,
        responseTimeTrend
      },
      alerts
    };
  }
  
  // --------------------------------------------------------------------------
  // PERSISTENCE
  // --------------------------------------------------------------------------
  
  private ensureStorageDirectory(): void {
    try {
      if (!fs.existsSync(this.config.storagePath)) {
        fs.mkdirSync(this.config.storagePath, { recursive: true });
      }
    } catch (error) {
      console.error('Failed to create telemetry storage directory:', error);
    }
  }
  
  private flush(): void {
    if (!this.config.enabled) return;
    
    const now = Date.now();
    
    // Generate and store minute snapshot
    const minuteSnapshot = this.getCurrentSnapshot('minute');
    this.minuteSnapshots.push(minuteSnapshot);
    
    // Prune old minute snapshots
    const minuteCutoff = now - this.config.minuteWindowSize * 60000;
    this.minuteSnapshots = this.minuteSnapshots.filter(s => s.timestamp > minuteCutoff);
    
    // Check if we should generate hour snapshot
    if (now - this.currentHourStart > 3600000) {
      const hourSnapshot = this.getCurrentSnapshot('hour');
      this.hourSnapshots.push(hourSnapshot);
      this.currentHourStart = now;
      
      // Prune old hour snapshots
      const hourCutoff = now - this.config.hourWindowSize * 3600000;
      this.hourSnapshots = this.hourSnapshots.filter(s => s.timestamp > hourCutoff);
    }
    
    // Persist to disk
    if (this.config.persistToDisk) {
      this.saveToDisk();
    }
  }
  
  private saveToDisk(): void {
    try {
      const data = {
        minuteSnapshots: this.minuteSnapshots,
        hourSnapshots: this.hourSnapshots,
        savedAt: Date.now()
      };
      
      const filePath = path.join(this.config.storagePath, 'telemetry.json');
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
    } catch (error) {
      console.error('Failed to save telemetry:', error);
    }
  }
  
  private loadFromDisk(): void {
    try {
      const filePath = path.join(this.config.storagePath, 'telemetry.json');
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        this.minuteSnapshots = data.minuteSnapshots || [];
        this.hourSnapshots = data.hourSnapshots || [];
        console.log(`📊 Loaded ${this.minuteSnapshots.length} minute snapshots, ${this.hourSnapshots.length} hour snapshots`);
      }
    } catch (error) {
      console.error('Failed to load telemetry:', error);
    }
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private initializeWindows(): void {
    const now = Date.now();
    this.currentMinuteStart = Math.floor(now / 60000) * 60000;
    this.currentHourStart = Math.floor(now / 3600000) * 3600000;
  }
  
  private startFlushTimer(): void {
    this.flushTimer = setInterval(() => {
      this.flush();
    }, this.config.flushIntervalMs);
  }
  
  private percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)];
  }
  
  /**
   * Stop telemetry collection
   */
  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
    }
    this.flush(); // Final flush
  }
  
  /**
   * Clear all metrics
   */
  clear(): void {
    this.requestMetrics = [];
    this.feedbackMetrics = [];
    this.minuteSnapshots = [];
    this.hourSnapshots = [];
    this.responseTimes = [];
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createTelemetryCollector(
  config?: Partial<TelemetryConfig>
): TelemetryCollector {
  return new TelemetryCollector(config);
}
