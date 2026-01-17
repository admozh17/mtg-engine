/**
 * Routing Accuracy Auditor
 * 
 * Compares LLM (semantic) vs Symbolic (feature-based) routing accuracy.
 * Tracks disagreements, confidence deltas, and accuracy by domain.
 * 
 * Key metrics:
 * - Disagreement rate: How often LLM and symbolic pick different intents
 * - Accuracy (with ground truth): Who's right more often
 * - Confidence gain: How much does each system outperform
 * - Domain impact: Accuracy breakdown by topic
 */

import * as fs from 'fs';
import * as path from 'path';
import { IntentKind } from '../core/types';
import { RoutingLogEntry, TrainingDataLogger } from '../training/training-data-logger';

// ============================================================================
// TYPES
// ============================================================================

export interface AuditEntry {
  /** Log entry ID */
  id: string;
  
  /** Original question */
  question: string;
  
  /** Timestamp */
  timestamp: string;
  
  /** Symbolic (feature-based) routing */
  symbolic: {
    intent: IntentKind;
    confidence: number;
  };
  
  /** Semantic (LLM) routing */
  semantic: {
    intent: IntentKind;
    confidence: number;
    available: boolean;
  };
  
  /** Final routing decision */
  final: {
    intent: IntentKind;
    confidence: number;
    source: 'semantic' | 'scored' | 'override' | 'fallback' | 'learned';
  };
  
  /** Whether the two systems disagreed */
  disagreement: boolean;
  
  /** Confidence delta (semantic - symbolic) */
  confidenceDelta: number;
  
  /** Ground truth (if feedback available) */
  groundTruth?: {
    intent: IntentKind;
    symbolicCorrect: boolean;
    semanticCorrect: boolean;
    finalCorrect: boolean;
  };
  
  /** Handler success */
  success: boolean;
  
  /** Fallback was used */
  fallbackUsed: boolean;
}

export interface AccuracyMetrics {
  /** Total entries analyzed */
  totalEntries: number;
  
  /** Entries with ground truth */
  entriesWithGroundTruth: number;
  
  /** Entries where LLM was available */
  semanticAvailable: number;
  
  /** Disagreement metrics */
  disagreement: {
    count: number;
    rate: number;
    byIntent: Record<string, { symbolic: number; semantic: number }>;
  };
  
  /** Accuracy metrics (only for entries with ground truth) */
  accuracy: {
    symbolic: { correct: number; total: number; rate: number };
    semantic: { correct: number; total: number; rate: number };
    final: { correct: number; total: number; rate: number };
  };
  
  /** Confidence metrics */
  confidence: {
    symbolicAvg: number;
    semanticAvg: number;
    deltaAvg: number;
    semanticHigherCount: number;
    symbolicHigherCount: number;
  };
  
  /** By intent breakdown */
  byIntent: Record<IntentKind, {
    total: number;
    disagreements: number;
    symbolicAccuracy: number;
    semanticAccuracy: number;
    avgConfidenceDelta: number;
  }>;
  
  /** Fallback impact */
  fallback: {
    usageRate: number;
    successRate: number;
    successWithoutFallback: number;
  };
  
  /** Time-based trends */
  trends: {
    hourly: Array<{
      hour: string;
      disagreementRate: number;
      symbolicAccuracy: number;
      semanticAccuracy: number;
    }>;
  };
}

export interface AuditConfig {
  /** Storage path for audit results */
  storagePath: string;
  
  /** Include entries without LLM available */
  includeNoSemantic: boolean;
  
  /** Minimum confidence delta to flag */
  significantDeltaThreshold: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_AUDIT_CONFIG: AuditConfig = {
  storagePath: './data/audit',
  includeNoSemantic: true,
  significantDeltaThreshold: 0.15
};

// ============================================================================
// ROUTING ACCURACY AUDITOR CLASS
// ============================================================================

export class RoutingAccuracyAuditor {
  private config: AuditConfig;
  private entries: AuditEntry[] = [];
  
  constructor(config: Partial<AuditConfig> = {}) {
    this.config = { ...DEFAULT_AUDIT_CONFIG, ...config };
    this.ensureStorageDirectory();
  }
  
  // --------------------------------------------------------------------------
  // LOADING DATA
  // --------------------------------------------------------------------------
  
  /**
   * Load entries from training logs
   */
  loadFromLogs(logger: TrainingDataLogger, options: {
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  } = {}): number {
    const logEntries = logger.readEntries(options);
    
    this.entries = logEntries
      .filter(e => this.config.includeNoSemantic || e.routing.semanticIntent)
      .map(e => this.convertToAuditEntry(e));
    
    return this.entries.length;
  }
  
  /**
   * Add a single entry for auditing
   */
  addEntry(entry: AuditEntry): void {
    this.entries.push(entry);
  }
  
  /**
   * Convert routing log entry to audit entry
   */
  private convertToAuditEntry(log: RoutingLogEntry): AuditEntry {
    const symbolicIntent = log.routing.scoredIntent || log.routing.intent;
    const symbolicConf = log.routing.scoredConfidence || log.routing.confidence;
    const semanticIntent = log.routing.semanticIntent;
    const semanticConf = log.routing.semanticConfidence || 0;
    const semanticAvailable = !!log.routing.semanticIntent;
    
    const disagreement = semanticAvailable && symbolicIntent !== semanticIntent;
    const confidenceDelta = semanticAvailable ? semanticConf - symbolicConf : 0;
    
    let groundTruth: AuditEntry['groundTruth'];
    if (log.feedback) {
      const correctIntent = log.feedback.correctIntent || log.routing.intent;
      groundTruth = {
        intent: correctIntent,
        symbolicCorrect: symbolicIntent === correctIntent,
        semanticCorrect: semanticIntent === correctIntent,
        finalCorrect: log.routing.intent === correctIntent
      };
    }
    
    return {
      id: log.id,
      question: log.question,
      timestamp: log.timestamp,
      symbolic: {
        intent: symbolicIntent as IntentKind,
        confidence: symbolicConf
      },
      semantic: {
        intent: (semanticIntent || symbolicIntent) as IntentKind,
        confidence: semanticConf,
        available: semanticAvailable
      },
      final: {
        intent: log.routing.intent,
        confidence: log.routing.confidence,
        source: log.routing.source
      },
      disagreement,
      confidenceDelta,
      groundTruth,
      success: log.handler.success,
      fallbackUsed: log.handler.fallbackUsed
    };
  }
  
  // --------------------------------------------------------------------------
  // ANALYSIS
  // --------------------------------------------------------------------------
  
  /**
   * Calculate comprehensive accuracy metrics
   */
  calculateMetrics(): AccuracyMetrics {
    const total = this.entries.length;
    const withGroundTruth = this.entries.filter(e => e.groundTruth);
    const withSemantic = this.entries.filter(e => e.semantic.available);
    const disagreements = this.entries.filter(e => e.disagreement);
    
    // Disagreement by intent
    const disagreementByIntent: Record<string, { symbolic: number; semantic: number }> = {};
    for (const e of disagreements) {
      const symKey = e.symbolic.intent;
      const semKey = e.semantic.intent;
      
      if (!disagreementByIntent[symKey]) {
        disagreementByIntent[symKey] = { symbolic: 0, semantic: 0 };
      }
      disagreementByIntent[symKey].symbolic++;
      
      if (!disagreementByIntent[semKey]) {
        disagreementByIntent[semKey] = { symbolic: 0, semantic: 0 };
      }
      disagreementByIntent[semKey].semantic++;
    }
    
    // Accuracy calculations
    const symbolicCorrect = withGroundTruth.filter(e => e.groundTruth!.symbolicCorrect).length;
    const semanticCorrect = withGroundTruth.filter(e => e.groundTruth!.semanticCorrect).length;
    const finalCorrect = withGroundTruth.filter(e => e.groundTruth!.finalCorrect).length;
    
    // Confidence calculations
    const symbolicConfSum = this.entries.reduce((sum, e) => sum + e.symbolic.confidence, 0);
    const semanticConfSum = withSemantic.reduce((sum, e) => sum + e.semantic.confidence, 0);
    const deltaSum = withSemantic.reduce((sum, e) => sum + e.confidenceDelta, 0);
    
    // By intent breakdown
    const byIntent = this.calculateByIntent();
    
    // Fallback metrics
    const withFallback = this.entries.filter(e => e.fallbackUsed);
    const withoutFallback = this.entries.filter(e => !e.fallbackUsed);
    
    // Hourly trends
    const trends = this.calculateHourlyTrends();
    
    return {
      totalEntries: total,
      entriesWithGroundTruth: withGroundTruth.length,
      semanticAvailable: withSemantic.length,
      
      disagreement: {
        count: disagreements.length,
        rate: withSemantic.length > 0 ? disagreements.length / withSemantic.length : 0,
        byIntent: disagreementByIntent
      },
      
      accuracy: {
        symbolic: {
          correct: symbolicCorrect,
          total: withGroundTruth.length,
          rate: withGroundTruth.length > 0 ? symbolicCorrect / withGroundTruth.length : 0
        },
        semantic: {
          correct: semanticCorrect,
          total: withGroundTruth.length,
          rate: withGroundTruth.length > 0 ? semanticCorrect / withGroundTruth.length : 0
        },
        final: {
          correct: finalCorrect,
          total: withGroundTruth.length,
          rate: withGroundTruth.length > 0 ? finalCorrect / withGroundTruth.length : 0
        }
      },
      
      confidence: {
        symbolicAvg: total > 0 ? symbolicConfSum / total : 0,
        semanticAvg: withSemantic.length > 0 ? semanticConfSum / withSemantic.length : 0,
        deltaAvg: withSemantic.length > 0 ? deltaSum / withSemantic.length : 0,
        semanticHigherCount: withSemantic.filter(e => e.confidenceDelta > 0).length,
        symbolicHigherCount: withSemantic.filter(e => e.confidenceDelta < 0).length
      },
      
      byIntent,
      
      fallback: {
        usageRate: total > 0 ? withFallback.length / total : 0,
        successRate: withFallback.length > 0 
          ? withFallback.filter(e => e.success).length / withFallback.length 
          : 0,
        successWithoutFallback: withoutFallback.length > 0
          ? withoutFallback.filter(e => e.success).length / withoutFallback.length
          : 0
      },
      
      trends
    };
  }
  
  private calculateByIntent(): AccuracyMetrics['byIntent'] {
    const byIntent: AccuracyMetrics['byIntent'] = {} as any;
    
    const intents: IntentKind[] = [
      'CombatResolution', 'CardInteraction', 'KeywordRules', 'CardRules',
      'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules'
    ];
    
    for (const intent of intents) {
      const matching = this.entries.filter(e => 
        e.symbolic.intent === intent || e.semantic.intent === intent || e.final.intent === intent
      );
      
      const disagreements = matching.filter(e => e.disagreement);
      const withGT = matching.filter(e => e.groundTruth);
      const symbolicCorrect = withGT.filter(e => e.groundTruth!.symbolicCorrect);
      const semanticCorrect = withGT.filter(e => e.groundTruth!.semanticCorrect);
      
      const withSemantic = matching.filter(e => e.semantic.available);
      const deltaSum = withSemantic.reduce((sum, e) => sum + e.confidenceDelta, 0);
      
      byIntent[intent] = {
        total: matching.length,
        disagreements: disagreements.length,
        symbolicAccuracy: withGT.length > 0 ? symbolicCorrect.length / withGT.length : 0,
        semanticAccuracy: withGT.length > 0 ? semanticCorrect.length / withGT.length : 0,
        avgConfidenceDelta: withSemantic.length > 0 ? deltaSum / withSemantic.length : 0
      };
    }
    
    return byIntent;
  }
  
  private calculateHourlyTrends(): AccuracyMetrics['trends'] {
    const hourlyBuckets: Record<string, AuditEntry[]> = {};
    
    for (const entry of this.entries) {
      const hour = entry.timestamp.substring(0, 13); // YYYY-MM-DDTHH
      if (!hourlyBuckets[hour]) {
        hourlyBuckets[hour] = [];
      }
      hourlyBuckets[hour].push(entry);
    }
    
    const hourly = Object.entries(hourlyBuckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-24) // Last 24 hours
      .map(([hour, entries]) => {
        const withSemantic = entries.filter(e => e.semantic.available);
        const disagreements = entries.filter(e => e.disagreement);
        const withGT = entries.filter(e => e.groundTruth);
        
        return {
          hour,
          disagreementRate: withSemantic.length > 0 
            ? disagreements.length / withSemantic.length 
            : 0,
          symbolicAccuracy: withGT.length > 0
            ? withGT.filter(e => e.groundTruth!.symbolicCorrect).length / withGT.length
            : 0,
          semanticAccuracy: withGT.length > 0
            ? withGT.filter(e => e.groundTruth!.semanticCorrect).length / withGT.length
            : 0
        };
      });
    
    return { hourly };
  }
  
  // --------------------------------------------------------------------------
  // QUERIES
  // --------------------------------------------------------------------------
  
  /**
   * Get entries where systems disagreed
   */
  getDisagreements(limit?: number): AuditEntry[] {
    const disagreements = this.entries.filter(e => e.disagreement);
    return limit ? disagreements.slice(0, limit) : disagreements;
  }
  
  /**
   * Get entries with significant confidence delta
   */
  getSignificantDeltas(threshold?: number): AuditEntry[] {
    const t = threshold ?? this.config.significantDeltaThreshold;
    return this.entries.filter(e => 
      e.semantic.available && Math.abs(e.confidenceDelta) >= t
    );
  }
  
  /**
   * Get entries where symbolic was wrong but semantic was right
   */
  getSemanticWins(): AuditEntry[] {
    return this.entries.filter(e => 
      e.groundTruth && 
      !e.groundTruth.symbolicCorrect && 
      e.groundTruth.semanticCorrect
    );
  }
  
  /**
   * Get entries where semantic was wrong but symbolic was right
   */
  getSymbolicWins(): AuditEntry[] {
    return this.entries.filter(e => 
      e.groundTruth && 
      e.groundTruth.symbolicCorrect && 
      !e.groundTruth.semanticCorrect
    );
  }
  
  /**
   * Get entries where both systems were wrong
   */
  getBothWrong(): AuditEntry[] {
    return this.entries.filter(e => 
      e.groundTruth && 
      !e.groundTruth.symbolicCorrect && 
      !e.groundTruth.semanticCorrect
    );
  }
  
  /**
   * Get entries by intent
   */
  getByIntent(intent: IntentKind): AuditEntry[] {
    return this.entries.filter(e => 
      e.symbolic.intent === intent || 
      e.semantic.intent === intent || 
      e.final.intent === intent
    );
  }
  
  // --------------------------------------------------------------------------
  // REPORTING
  // --------------------------------------------------------------------------
  
  /**
   * Generate console report
   */
  generateReport(): string {
    const metrics = this.calculateMetrics();
    
    const lines: string[] = [];
    
    lines.push('');
    lines.push('╔══════════════════════════════════════════════════════════════╗');
    lines.push('║          ROUTING ACCURACY AUDIT REPORT                       ║');
    lines.push('╚══════════════════════════════════════════════════════════════╝');
    lines.push('');
    
    // Overview
    lines.push('OVERVIEW');
    lines.push('────────────────────────────────────────────────────────────────');
    lines.push(`Total Entries Analyzed: ${metrics.totalEntries}`);
    lines.push(`Entries with Ground Truth: ${metrics.entriesWithGroundTruth}`);
    lines.push(`Entries with Semantic (LLM): ${metrics.semanticAvailable}`);
    lines.push('');
    
    // Disagreement
    lines.push('DISAGREEMENT ANALYSIS');
    lines.push('────────────────────────────────────────────────────────────────');
    lines.push(`Disagreement Count: ${metrics.disagreement.count}`);
    lines.push(`Disagreement Rate: ${(metrics.disagreement.rate * 100).toFixed(1)}%`);
    
    if (Object.keys(metrics.disagreement.byIntent).length > 0) {
      lines.push('');
      lines.push('Disagreements by Intent:');
      for (const [intent, counts] of Object.entries(metrics.disagreement.byIntent)) {
        lines.push(`  ${intent}: Symbolic=${counts.symbolic}, Semantic=${counts.semantic}`);
      }
    }
    lines.push('');
    
    // Accuracy
    if (metrics.entriesWithGroundTruth > 0) {
      lines.push('ACCURACY (with ground truth)');
      lines.push('────────────────────────────────────────────────────────────────');
      lines.push(`Symbolic (Feature-Based): ${(metrics.accuracy.symbolic.rate * 100).toFixed(1)}% (${metrics.accuracy.symbolic.correct}/${metrics.accuracy.symbolic.total})`);
      lines.push(`Semantic (LLM): ${(metrics.accuracy.semantic.rate * 100).toFixed(1)}% (${metrics.accuracy.semantic.correct}/${metrics.accuracy.semantic.total})`);
      lines.push(`Final (Blended): ${(metrics.accuracy.final.rate * 100).toFixed(1)}% (${metrics.accuracy.final.correct}/${metrics.accuracy.final.total})`);
      
      const winner = metrics.accuracy.semantic.rate > metrics.accuracy.symbolic.rate ? 'Semantic' : 
                     metrics.accuracy.symbolic.rate > metrics.accuracy.semantic.rate ? 'Symbolic' : 'Tie';
      const diff = Math.abs(metrics.accuracy.semantic.rate - metrics.accuracy.symbolic.rate) * 100;
      lines.push('');
      lines.push(`🏆 Winner: ${winner} ${diff > 0 ? `(+${diff.toFixed(1)}%)` : ''}`);
      lines.push('');
    }
    
    // Confidence
    lines.push('CONFIDENCE METRICS');
    lines.push('────────────────────────────────────────────────────────────────');
    lines.push(`Symbolic Avg Confidence: ${(metrics.confidence.symbolicAvg * 100).toFixed(1)}%`);
    lines.push(`Semantic Avg Confidence: ${(metrics.confidence.semanticAvg * 100).toFixed(1)}%`);
    lines.push(`Avg Delta (Semantic - Symbolic): ${(metrics.confidence.deltaAvg * 100).toFixed(1)}%`);
    lines.push(`Semantic Higher: ${metrics.confidence.semanticHigherCount} times`);
    lines.push(`Symbolic Higher: ${metrics.confidence.symbolicHigherCount} times`);
    lines.push('');
    
    // By Intent
    lines.push('BY INTENT BREAKDOWN');
    lines.push('────────────────────────────────────────────────────────────────');
    lines.push('Intent'.padEnd(20) + 'Total'.padEnd(8) + 'Disagree'.padEnd(10) + 'Sym Acc'.padEnd(10) + 'Sem Acc'.padEnd(10) + 'Δ Conf');
    
    for (const [intent, data] of Object.entries(metrics.byIntent)) {
      if (data.total === 0) continue;
      lines.push(
        intent.padEnd(20) +
        String(data.total).padEnd(8) +
        String(data.disagreements).padEnd(10) +
        `${(data.symbolicAccuracy * 100).toFixed(0)}%`.padEnd(10) +
        `${(data.semanticAccuracy * 100).toFixed(0)}%`.padEnd(10) +
        `${(data.avgConfidenceDelta * 100).toFixed(1)}%`
      );
    }
    lines.push('');
    
    // Fallback
    lines.push('FALLBACK IMPACT');
    lines.push('────────────────────────────────────────────────────────────────');
    lines.push(`Fallback Usage Rate: ${(metrics.fallback.usageRate * 100).toFixed(1)}%`);
    lines.push(`Success Rate with Fallback: ${(metrics.fallback.successRate * 100).toFixed(1)}%`);
    lines.push(`Success Rate without Fallback: ${(metrics.fallback.successWithoutFallback * 100).toFixed(1)}%`);
    lines.push('');
    
    // Recommendations
    lines.push('RECOMMENDATIONS');
    lines.push('────────────────────────────────────────────────────────────────');
    
    if (metrics.disagreement.rate > 0.3) {
      lines.push('⚠️  High disagreement rate (>30%) - consider tuning blend strategy');
    }
    
    if (metrics.entriesWithGroundTruth > 10) {
      if (metrics.accuracy.semantic.rate > metrics.accuracy.symbolic.rate + 0.1) {
        lines.push('📈 Semantic significantly outperforms - consider increasing semantic weight');
      } else if (metrics.accuracy.symbolic.rate > metrics.accuracy.semantic.rate + 0.1) {
        lines.push('📈 Symbolic significantly outperforms - consider decreasing semantic weight');
      }
    }
    
    if (metrics.fallback.usageRate > 0.2) {
      lines.push('⚠️  High fallback usage (>20%) - handlers may need improvement');
    }
    
    if (metrics.entriesWithGroundTruth < metrics.totalEntries * 0.1) {
      lines.push('💡 Low ground truth coverage - consider adding more feedback');
    }
    
    lines.push('');
    
    return lines.join('\n');
  }
  
  /**
   * Export audit results
   */
  exportResults(): string {
    const outFile = path.join(
      this.config.storagePath,
      `audit_${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    );
    
    const results = {
      generatedAt: new Date().toISOString(),
      metrics: this.calculateMetrics(),
      disagreements: this.getDisagreements(50),
      semanticWins: this.getSemanticWins(),
      symbolicWins: this.getSymbolicWins(),
      bothWrong: this.getBothWrong()
    };
    
    fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
    
    return outFile;
  }
  
  /**
   * Export entries to JSONL for external analysis
   */
  exportEntries(): string {
    const outFile = path.join(
      this.config.storagePath,
      `audit_entries_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
    );
    
    const content = this.entries.map(e => JSON.stringify(e)).join('\n');
    fs.writeFileSync(outFile, content);
    
    return outFile;
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private ensureStorageDirectory(): void {
    if (!fs.existsSync(this.config.storagePath)) {
      fs.mkdirSync(this.config.storagePath, { recursive: true });
    }
  }
  
  /**
   * Get all entries
   */
  getEntries(): AuditEntry[] {
    return [...this.entries];
  }
  
  /**
   * Get entry count
   */
  getEntryCount(): number {
    return this.entries.length;
  }
  
  /**
   * Clear entries
   */
  clear(): void {
    this.entries = [];
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createRoutingAccuracyAuditor(
  config?: Partial<AuditConfig>
): RoutingAccuracyAuditor {
  return new RoutingAccuracyAuditor(config);
}
