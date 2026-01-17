/**
 * CD20+ Smart Intent Blender
 * 
 * Intelligently blends results from multiple classifiers:
 * - Fast verb-based classifier
 * - Full LLM classifier
 * - Feature-based classifier
 * 
 * Implements smart merging logic with confidence-based decisions.
 */

import { IntentKind } from '../core/types.js';

// ============================================================================
// TYPES
// ============================================================================

export interface ClassifierResult {
  intents: Array<{ intent: IntentKind; confidence: number }>;
  overallConfidence?: number;
  source: 'fast' | 'llm' | 'feature';
  trace?: any;
}

export interface BlendedResult {
  intents: Array<{ intent: IntentKind; confidence: number; sources: string[] }>;
  primary: { intent: IntentKind; confidence: number };
  isCompound: boolean;
  trace: BlendingTrace;
}

export interface BlendingTrace {
  query: string;
  fast?: ClassifierResult;
  llm?: ClassifierResult;
  feature?: ClassifierResult;
  decision: 'fast-only' | 'llm-only' | 'merged' | 'feature-fallback';
  confidenceDelta?: number;
  mergedIntents?: string[];
}

// ============================================================================
// SMART INTENT BLENDER
// ============================================================================

export class SmartIntentBlender {
  private minIntentConfidence: number = 0.35;
  private maxIntents: number = 3;
  private confidenceDeltaThreshold: number = 0.15;
  
  constructor(config?: {
    minIntentConfidence?: number;
    maxIntents?: number;
    confidenceDeltaThreshold?: number;
  }) {
    if (config?.minIntentConfidence) {
      this.minIntentConfidence = config.minIntentConfidence;
    }
    if (config?.maxIntents) {
      this.maxIntents = config.maxIntents;
    }
    if (config?.confidenceDeltaThreshold) {
      this.confidenceDeltaThreshold = config.confidenceDeltaThreshold;
    }
  }
  
  /**
   * Blend results from multiple classifiers
   */
  blend(
    query: string,
    fastResult?: ClassifierResult,
    llmResult?: ClassifierResult,
    featureResult?: ClassifierResult
  ): BlendedResult {
    const trace: BlendingTrace = {
      query,
      fast: fastResult,
      llm: llmResult,
      feature: featureResult,
      decision: 'feature-fallback'
    };
    
    // Step 1: Determine which classifiers are available
    const available = {
      fast: fastResult && fastResult.intents.length > 0,
      llm: llmResult && llmResult.intents.length > 0,
      feature: featureResult && featureResult.intents.length > 0
    };
    
    // Step 2: Smart blending logic
    let blendedIntents: Array<{ intent: IntentKind; confidence: number; sources: string[] }>;
    let decision: BlendingTrace['decision'];
    
    if (available.fast && available.llm) {
      // Both available - check agreement
      const agreement = this.checkAgreement(fastResult!, llmResult!);
      
      if (agreement.agrees) {
        // Fast and LLM agree - use LLM (more nuanced)
        decision = 'llm-only';
        blendedIntents = this.normalizeIntents(llmResult!.intents, ['llm']);
        trace.decision = decision;
      } else {
        // Disagree - merge intelligently
        decision = 'merged';
        blendedIntents = this.mergeIntents(fastResult!, llmResult!);
        trace.decision = decision;
        trace.confidenceDelta = agreement.confidenceDelta;
        trace.mergedIntents = blendedIntents.map(i => i.intent);
      }
    } else if (available.llm) {
      // Only LLM available
      decision = 'llm-only';
      blendedIntents = this.normalizeIntents(llmResult!.intents, ['llm']);
      trace.decision = decision;
    } else if (available.fast) {
      // Only fast available
      decision = 'fast-only';
      blendedIntents = this.normalizeIntents(fastResult!.intents, ['fast']);
      trace.decision = decision;
    } else if (available.feature) {
      // Fallback to feature-based
      decision = 'feature-fallback';
      blendedIntents = this.normalizeIntents(featureResult!.intents, ['feature']);
      trace.decision = decision;
    } else {
      // No classifiers available - default fallback
      blendedIntents = [{
        intent: 'GeneralRules' as IntentKind,
        confidence: 0.5,
        sources: ['fallback']
      }];
      trace.decision = 'feature-fallback';
    }
    
    // Step 3: Filter and cap intents
    blendedIntents = this.filterIntents(blendedIntents);
    
    // Step 4: Determine primary intent
    const primary = blendedIntents[0] || {
      intent: 'GeneralRules' as IntentKind,
      confidence: 0.5
    };
    
    // Step 5: Determine if compound
    const isCompound = blendedIntents.length > 1;
    
    return {
      intents: blendedIntents,
      primary: {
        intent: primary.intent,
        confidence: primary.confidence
      },
      isCompound,
      trace: {
        ...trace,
        decision,
        confidenceDelta: trace.confidenceDelta,
        mergedIntents: trace.mergedIntents
      }
    };
  }
  
  /**
   * Check if two classifier results agree
   */
  private checkAgreement(
    fast: ClassifierResult,
    llm: ClassifierResult
  ): { agrees: boolean; confidenceDelta: number } {
    const fastPrimary = fast.intents[0];
    const llmPrimary = llm.intents[0];
    
    if (!fastPrimary || !llmPrimary) {
      return { agrees: false, confidenceDelta: 1.0 };
    }
    
    // Check if primary intents match
    const primaryMatch = fastPrimary.intent === llmPrimary.intent;
    
    // Calculate confidence delta
    const confidenceDelta = Math.abs(
      (fast.overallConfidence || fastPrimary.confidence) -
      (llm.overallConfidence || llmPrimary.confidence)
    );
    
    // Agree if primary matches and confidence delta is small
    const agrees = primaryMatch && confidenceDelta < this.confidenceDeltaThreshold;
    
    return { agrees, confidenceDelta };
  }
  
  /**
   * Merge intents from two classifiers
   */
  private mergeIntents(
    fast: ClassifierResult,
    llm: ClassifierResult
  ): Array<{ intent: IntentKind; confidence: number; sources: string[] }> {
    const merged = new Map<IntentKind, { confidence: number; sources: string[] }>();
    
    // Add fast intents
    for (const intent of fast.intents) {
      if (intent.confidence >= this.minIntentConfidence) {
        merged.set(intent.intent, {
          confidence: intent.confidence,
          sources: ['fast']
        });
      }
    }
    
    // Merge LLM intents (average confidence if exists)
    for (const intent of llm.intents) {
      if (intent.confidence >= this.minIntentConfidence) {
        const existing = merged.get(intent.intent);
        if (existing) {
          // Average confidence and add source
          merged.set(intent.intent, {
            confidence: (existing.confidence + intent.confidence) / 2,
            sources: [...existing.sources, 'llm']
          });
        } else {
          merged.set(intent.intent, {
            confidence: intent.confidence,
            sources: ['llm']
          });
        }
      }
    }
    
    // Convert to array and sort by confidence
    return Array.from(merged.entries())
      .map(([intent, data]) => ({
        intent,
        confidence: data.confidence,
        sources: data.sources
      }))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, this.maxIntents);
  }
  
  /**
   * Normalize intents to standard format
   */
  private normalizeIntents(
    intents: Array<{ intent: IntentKind; confidence: number }>,
    sources: string[]
  ): Array<{ intent: IntentKind; confidence: number; sources: string[] }> {
    return intents.map(intent => ({
      intent: intent.intent,
      confidence: intent.confidence,
      sources: [...sources]
    }));
  }
  
  /**
   * Filter intents by confidence and cap count
   */
  private filterIntents(
    intents: Array<{ intent: IntentKind; confidence: number; sources: string[] }>
  ): Array<{ intent: IntentKind; confidence: number; sources: string[] }> {
    // Filter by minimum confidence
    const filtered = intents.filter(i => i.confidence >= this.minIntentConfidence);
    
    // Cap at max intents
    return filtered.slice(0, this.maxIntents);
  }
  
  /**
   * Log blending trace for analysis
   */
  logTrace(trace: BlendingTrace): void {
    if (process.env.DEBUG_BLENDING === 'true') {
      console.log('[Smart Intent Blending]', JSON.stringify(trace, null, 2));
    }
    
    // Also log to file if enabled
    if (process.env.LOG_BLENDING === 'true') {
      try {
        const fs = require('fs');
        const path = require('path');
        const logDir = path.join(process.cwd(), 'logs');
        if (!fs.existsSync(logDir)) {
          fs.mkdirSync(logDir, { recursive: true });
        }
        const logFile = path.join(logDir, 'blending-trace.log');
        fs.appendFileSync(logFile, JSON.stringify(trace) + '\n');
      } catch (error) {
        // File logging failed, continue without it
      }
    }
  }
}

export function createSmartIntentBlender(config?: {
  minIntentConfidence?: number;
  maxIntents?: number;
  confidenceDeltaThreshold?: number;
}): SmartIntentBlender {
  return new SmartIntentBlender(config);
}


