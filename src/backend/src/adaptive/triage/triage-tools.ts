/**
 * Misrouting Triage Tools
 * 
 * CLI and programmatic tools for debugging routing issues:
 * - Browse low-confidence traces
 * - View disagreements between semantic and scored
 * - Test routing decisions
 * - Analyze feedback patterns
 */

import { RoutingTrace, RoutingTraceLogger } from '../logging/routing-trace-logger';
import { FeedbackCollector, FeedbackEntry } from '../feedback/feedback-collector';
import { TelemetryCollector } from '../telemetry/telemetry-collector';
import { IntentKind, AnalyzedQuestion } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface TriageIssue {
  id: string;
  type: 'low-confidence' | 'disagreement' | 'correction' | 'error' | 'timeout';
  severity: 'low' | 'medium' | 'high' | 'critical';
  question: string;
  timestamp: number;
  details: Record<string, any>;
  suggestedAction?: string;
}

export interface TriageReport {
  generatedAt: number;
  timeRange: { start: number; end: number };
  summary: {
    totalIssues: number;
    bySeverity: Record<string, number>;
    byType: Record<string, number>;
  };
  issues: TriageIssue[];
  topMisroutedPatterns: Array<{
    pattern: string;
    count: number;
    fromIntent: IntentKind;
    toIntent: IntentKind;
  }>;
  recommendations: string[];
}

export interface RoutingTestResult {
  question: string;
  analysis: {
    cardNames: string[];
    keywords: string[];
    ptValues: Array<{ power: number; toughness: number }>;
    features: Record<string, boolean | number>;
  };
  semanticClassification?: {
    intent: IntentKind;
    confidence: number;
    reasons: string[];
  };
  featureScoring: Array<{
    intent: IntentKind;
    score: number;
    reasons: string[];
  }>;
  finalDecision: {
    intent: IntentKind;
    confidence: number;
    source: string;
  };
  trace: Array<{ step: string; result: string; details?: any }>;
  processingTimeMs: number;
}

// ============================================================================
// TRIAGE TOOLS CLASS
// ============================================================================

export class TriageTools {
  private traceLogger: RoutingTraceLogger;
  private feedbackCollector: FeedbackCollector;
  private telemetry?: TelemetryCollector;
  
  constructor(
    traceLogger: RoutingTraceLogger,
    feedbackCollector: FeedbackCollector,
    telemetry?: TelemetryCollector
  ) {
    this.traceLogger = traceLogger;
    this.feedbackCollector = feedbackCollector;
    this.telemetry = telemetry;
  }
  
  // --------------------------------------------------------------------------
  // ISSUE DETECTION
  // --------------------------------------------------------------------------
  
  /**
   * Get all low-confidence routing decisions
   */
  getLowConfidenceTraces(threshold: number = 0.6, limit: number = 50): RoutingTrace[] {
    return this.traceLogger.getLowConfidenceTraces(threshold).slice(0, limit);
  }
  
  /**
   * Get routing disagreements (semantic vs scored)
   */
  getDisagreementTraces(limit: number = 50): RoutingTrace[] {
    return this.traceLogger.getDisagreementTraces().slice(0, limit);
  }
  
  /**
   * Get traces with errors
   */
  getErrorTraces(limit: number = 50): RoutingTrace[] {
    return this.traceLogger.getErrorTraces().slice(0, limit);
  }
  
  /**
   * Get traces that were corrected by feedback
   */
  getCorrectedTraces(limit: number = 50): RoutingTrace[] {
    return this.traceLogger.getCorrectedTraces().slice(0, limit);
  }
  
  // --------------------------------------------------------------------------
  // ISSUE ANALYSIS
  // --------------------------------------------------------------------------
  
  /**
   * Generate comprehensive triage report
   */
  generateTriageReport(hoursBack: number = 24): TriageReport {
    const now = Date.now();
    const start = now - hoursBack * 3600000;
    
    const issues: TriageIssue[] = [];
    
    // Collect low-confidence issues
    const lowConf = this.getLowConfidenceTraces(0.5, 100);
    for (const trace of lowConf) {
      if (trace.timestamp > start) {
        issues.push({
          id: trace.id,
          type: 'low-confidence',
          severity: trace.finalDecision.confidence < 0.3 ? 'high' : 'medium',
          question: trace.question,
          timestamp: trace.timestamp,
          details: {
            confidence: trace.finalDecision.confidence,
            intent: trace.finalDecision.intent,
            source: trace.finalDecision.source
          },
          suggestedAction: 'Review routing logic or add training example'
        });
      }
    }
    
    // Collect disagreement issues
    const disagreements = this.getDisagreementTraces(100);
    for (const trace of disagreements) {
      if (trace.timestamp > start) {
        issues.push({
          id: trace.id,
          type: 'disagreement',
          severity: 'medium',
          question: trace.question,
          timestamp: trace.timestamp,
          details: {
            semanticIntent: trace.semanticClassification?.intent,
            semanticConfidence: trace.semanticClassification?.confidence,
            scoredIntent: trace.featureScoring?.topIntent,
            scoredConfidence: trace.featureScoring?.topConfidence,
            finalIntent: trace.finalDecision.intent
          },
          suggestedAction: 'Verify which classification is correct and add feedback'
        });
      }
    }
    
    // Collect error issues
    const errors = this.getErrorTraces(100);
    for (const trace of errors) {
      if (trace.timestamp > start) {
        issues.push({
          id: trace.id,
          type: 'error',
          severity: 'high',
          question: trace.question,
          timestamp: trace.timestamp,
          details: {
            errors: trace.errors
          },
          suggestedAction: 'Investigate error cause and fix'
        });
      }
    }
    
    // Collect correction issues
    const corrections = this.getCorrectedTraces(100);
    for (const trace of corrections) {
      if (trace.timestamp > start) {
        issues.push({
          id: trace.id,
          type: 'correction',
          severity: 'low',
          question: trace.question,
          timestamp: trace.timestamp,
          details: {
            originalIntent: trace.finalDecision.intent,
            correctedIntent: trace.feedbackCorrection
          },
          suggestedAction: 'Pattern may need adjustment'
        });
      }
    }
    
    // Sort by severity and timestamp
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    issues.sort((a, b) => {
      const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
      if (sevDiff !== 0) return sevDiff;
      return b.timestamp - a.timestamp;
    });
    
    // Calculate summary
    const bySeverity: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    const byType: Record<string, number> = {};
    for (const issue of issues) {
      bySeverity[issue.severity] = (bySeverity[issue.severity] || 0) + 1;
      byType[issue.type] = (byType[issue.type] || 0) + 1;
    }
    
    // Get top misrouted patterns from feedback
    const feedbackStats = this.feedbackCollector.getStats();
    const topMisroutedPatterns = feedbackStats.mostMisroutedIntents.map(m => ({
      pattern: `${m.from} → ${m.to}`,
      count: m.count,
      fromIntent: m.from,
      toIntent: m.to
    }));
    
    // Generate recommendations
    const recommendations = this.generateRecommendations(issues, feedbackStats);
    
    return {
      generatedAt: now,
      timeRange: { start, end: now },
      summary: {
        totalIssues: issues.length,
        bySeverity,
        byType
      },
      issues,
      topMisroutedPatterns,
      recommendations
    };
  }
  
  private generateRecommendations(
    issues: TriageIssue[],
    feedbackStats: any
  ): string[] {
    const recommendations: string[] = [];
    
    const lowConfCount = issues.filter(i => i.type === 'low-confidence').length;
    const disagreementCount = issues.filter(i => i.type === 'disagreement').length;
    const errorCount = issues.filter(i => i.type === 'error').length;
    
    if (lowConfCount > 10) {
      recommendations.push(
        `🔧 ${lowConfCount} low-confidence decisions detected. Consider:`,
        `   - Lowering semantic confidence threshold`,
        `   - Adding more training examples for ambiguous patterns`,
        `   - Reviewing feature weights for borderline cases`
      );
    }
    
    if (disagreementCount > 5) {
      recommendations.push(
        `⚖️ ${disagreementCount} semantic vs scored disagreements. Consider:`,
        `   - Reviewing LLM classification prompt`,
        `   - Adjusting blend strategy or weights`,
        `   - Adding corrections for recurring disagreements`
      );
    }
    
    if (errorCount > 0) {
      recommendations.push(
        `🚨 ${errorCount} errors detected. Immediate attention needed:`,
        `   - Check LLM availability and timeouts`,
        `   - Review handler error handling`,
        `   - Check for malformed input patterns`
      );
    }
    
    if (feedbackStats.correctionRate > 0.1) {
      recommendations.push(
        `📝 High correction rate (${(feedbackStats.correctionRate * 100).toFixed(1)}%). Consider:`,
        `   - Reviewing top misrouted patterns`,
        `   - Adding explicit routing rules`,
        `   - Improving LLM classification prompt`
      );
    }
    
    if (recommendations.length === 0) {
      recommendations.push('✅ No critical issues detected. System is operating normally.');
    }
    
    return recommendations;
  }
  
  // --------------------------------------------------------------------------
  // PATTERN ANALYSIS
  // --------------------------------------------------------------------------
  
  /**
   * Identify misrouted patterns (alias for analyzeMisroutedPatterns)
   */
  identifyMisroutedPatterns(hoursBack?: number): Array<{
    pattern: string;
    examples: string[];
    fromIntent: IntentKind;
    toIntent: IntentKind;
    frequency: number;
  }> {
    return this.analyzeMisroutedPatterns();
  }
  
  /**
   * Analyze common patterns in misrouted questions
   */
  analyzeMisroutedPatterns(): Array<{
    pattern: string;
    examples: string[];
    fromIntent: IntentKind;
    toIntent: IntentKind;
    frequency: number;
  }> {
    const stats = this.feedbackCollector.getStats();
    const patterns: Array<{
      pattern: string;
      examples: string[];
      fromIntent: IntentKind;
      toIntent: IntentKind;
      frequency: number;
    }> = [];
    
    for (const misroute of stats.mostMisroutedIntents) {
      const entries = this.feedbackCollector.getEntriesForMisroute(misroute.from, misroute.to);
      
      // Extract common words/patterns
      const wordFrequency: Record<string, number> = {};
      for (const entry of entries) {
        const words = entry.normalizedQuestion.split(/\s+/);
        for (const word of words) {
          if (word.length > 3) {
            wordFrequency[word] = (wordFrequency[word] || 0) + 1;
          }
        }
      }
      
      // Find most common pattern
      const sortedWords = Object.entries(wordFrequency)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3);
      
      patterns.push({
        pattern: sortedWords.map(([w]) => w).join(' '),
        examples: entries.slice(0, 3).map(e => e.question),
        fromIntent: misroute.from,
        toIntent: misroute.to,
        frequency: misroute.count
      });
    }
    
    return patterns;
  }
  
  // --------------------------------------------------------------------------
  // TESTING
  // --------------------------------------------------------------------------
  
  /**
   * Test routing for a question without executing handler
   */
  async testRouting(
    question: string,
    router: any // HybridAdaptiveRouter
  ): Promise<RoutingTestResult> {
    const startTime = Date.now();
    
    // Route the question
    const routedIntent = await router.route(question);
    
    const processingTimeMs = Date.now() - startTime;
    
    return {
      question,
      analysis: {
        cardNames: routedIntent.analysis?.cardNames || [],
        keywords: routedIntent.analysis?.keywords || [],
        ptValues: routedIntent.analysis?.ptValues || [],
        features: routedIntent.analysis?.features || {}
      },
      semanticClassification: routedIntent.routingTrace?.find(
        (t: any) => t.step === 'semantic' && t.details?.confidence
      )?.details,
      featureScoring: routedIntent.alternatives?.map((a: any) => ({
        intent: a.kind,
        score: a.confidence,
        reasons: a.reasons || []
      })) || [],
      finalDecision: {
        intent: routedIntent.primary?.kind || 'GeneralRules',
        confidence: routedIntent.primary?.confidence || 0,
        source: routedIntent.routingTrace?.find(
          (t: any) => t.step === 'blend'
        )?.details?.strategy || 'unknown'
      },
      trace: routedIntent.routingTrace || [],
      processingTimeMs
    };
  }
  
  /**
   * Batch test multiple questions
   */
  async batchTestRouting(
    questions: string[],
    router: any
  ): Promise<RoutingTestResult[]> {
    const results: RoutingTestResult[] = [];
    
    for (const question of questions) {
      const result = await this.testRouting(question, router);
      results.push(result);
    }
    
    return results;
  }
  
  // --------------------------------------------------------------------------
  // FORMATTING
  // --------------------------------------------------------------------------
  
  /**
   * Format triage report for console output
   */
  formatReportForConsole(report: TriageReport): string {
    const lines: string[] = [];
    
    lines.push('═══════════════════════════════════════════════════════════════');
    lines.push('                    ROUTING TRIAGE REPORT                       ');
    lines.push('═══════════════════════════════════════════════════════════════');
    lines.push('');
    lines.push(`Generated: ${new Date(report.generatedAt).toISOString()}`);
    lines.push(`Time Range: ${new Date(report.timeRange.start).toISOString()} → ${new Date(report.timeRange.end).toISOString()}`);
    lines.push('');
    lines.push('SUMMARY');
    lines.push('───────────────────────────────────────────────────────────────');
    lines.push(`Total Issues: ${report.summary.totalIssues}`);
    lines.push(`  Critical: ${report.summary.bySeverity.critical || 0}`);
    lines.push(`  High: ${report.summary.bySeverity.high || 0}`);
    lines.push(`  Medium: ${report.summary.bySeverity.medium || 0}`);
    lines.push(`  Low: ${report.summary.bySeverity.low || 0}`);
    lines.push('');
    lines.push('By Type:');
    for (const [type, count] of Object.entries(report.summary.byType)) {
      lines.push(`  ${type}: ${count}`);
    }
    lines.push('');
    
    if (report.topMisroutedPatterns.length > 0) {
      lines.push('TOP MISROUTED PATTERNS');
      lines.push('───────────────────────────────────────────────────────────────');
      for (const pattern of report.topMisroutedPatterns) {
        lines.push(`  ${pattern.fromIntent} → ${pattern.toIntent}: ${pattern.count} occurrences`);
      }
      lines.push('');
    }
    
    lines.push('RECOMMENDATIONS');
    lines.push('───────────────────────────────────────────────────────────────');
    for (const rec of report.recommendations) {
      lines.push(rec);
    }
    lines.push('');
    
    if (report.issues.length > 0) {
      lines.push('RECENT ISSUES (Top 10)');
      lines.push('───────────────────────────────────────────────────────────────');
      for (const issue of report.issues.slice(0, 10)) {
        const time = new Date(issue.timestamp).toISOString();
        lines.push(`[${issue.severity.toUpperCase()}] ${issue.type}`);
        lines.push(`  Time: ${time}`);
        lines.push(`  Question: "${issue.question.substring(0, 60)}..."`);
        lines.push(`  Details: ${JSON.stringify(issue.details)}`);
        lines.push(`  Suggested: ${issue.suggestedAction}`);
        lines.push('');
      }
    }
    
    lines.push('═══════════════════════════════════════════════════════════════');
    
    return lines.join('\n');
  }
  
  /**
   * Format test result for console output
   */
  formatTestResultForConsole(result: RoutingTestResult): string {
    const lines: string[] = [];
    
    lines.push('───────────────────────────────────────────────────────────────');
    lines.push(`Question: "${result.question}"`);
    lines.push('───────────────────────────────────────────────────────────────');
    lines.push('');
    lines.push('ANALYSIS:');
    lines.push(`  Cards: ${result.analysis.cardNames.join(', ') || 'none'}`);
    lines.push(`  Keywords: ${result.analysis.keywords.join(', ') || 'none'}`);
    lines.push(`  P/T Values: ${result.analysis.ptValues.map(p => `${p.power}/${p.toughness}`).join(', ') || 'none'}`);
    lines.push('');
    
    if (result.semanticClassification) {
      lines.push('SEMANTIC CLASSIFICATION:');
      lines.push(`  Intent: ${result.semanticClassification.intent}`);
      lines.push(`  Confidence: ${(result.semanticClassification.confidence * 100).toFixed(1)}%`);
      lines.push(`  Reasons: ${result.semanticClassification.reasons.join('; ')}`);
      lines.push('');
    }
    
    lines.push('FEATURE SCORING:');
    for (const score of result.featureScoring.slice(0, 5)) {
      lines.push(`  ${score.intent}: ${(score.score * 100).toFixed(1)}%`);
    }
    lines.push('');
    
    lines.push('FINAL DECISION:');
    lines.push(`  Intent: ${result.finalDecision.intent}`);
    lines.push(`  Confidence: ${(result.finalDecision.confidence * 100).toFixed(1)}%`);
    lines.push(`  Source: ${result.finalDecision.source}`);
    lines.push('');
    
    lines.push('TRACE:');
    for (const step of result.trace) {
      lines.push(`  [${step.step}] ${step.result}`);
    }
    lines.push('');
    
    lines.push(`Processing Time: ${result.processingTimeMs}ms`);
    lines.push('───────────────────────────────────────────────────────────────');
    
    return lines.join('\n');
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createTriageTools(
  traceLogger: RoutingTraceLogger,
  feedbackCollector: FeedbackCollector,
  telemetry?: TelemetryCollector
): TriageTools {
  return new TriageTools(traceLogger, feedbackCollector, telemetry);
}
