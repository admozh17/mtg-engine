/**
 * Training Data Logger
 * 
 * Saves each routed prompt in a unified, training-ready format.
 * Outputs to JSONL for easy processing and future fine-tuning.
 */

import * as fs from 'fs';
import * as path from 'path';
import { IntentKind, RuleTopic, AnalyzedQuestion } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface RoutingLogEntry {
  /** Unique entry ID */
  id: string;
  
  /** ISO timestamp */
  timestamp: string;
  
  /** Original question text */
  question: string;
  
  /** Normalized question (lowercase, cleaned) */
  normalizedQuestion: string;
  
  /** Extracted features */
  features: {
    cardNames: string[];
    keywords: string[];
    ptValues: Array<{ power: number; toughness: number }>;
    ruleTopics: RuleTopic[];
    hasZoneKeywords: boolean;
    hasStackKeywords: boolean;
    hasCombatKeywords: boolean;
    hasLayerCards: boolean;
    questionPattern: string;
    mentionsInteraction: boolean;
    looksLikeNonRules: boolean;
  };
  
  /** Routing decision */
  routing: {
    intent: IntentKind;
    confidence: number;
    source: 'semantic' | 'scored' | 'override' | 'fallback' | 'learned';
    semanticIntent?: IntentKind;
    semanticConfidence?: number;
    scoredIntent?: IntentKind;
    scoredConfidence?: number;
    alternatives: Array<{ intent: IntentKind; confidence: number }>;
    reasons: string[];
  };
  
  /** Handler execution */
  handler: {
    name: string;
    success: boolean;
    fallbackUsed: boolean;
    responseTimeMs: number;
  };
  
  /** Source context */
  source: {
    file?: string;        // e.g., "batch.txt"
    tag?: string;         // e.g., "combat-tests"
    userId?: string;      // e.g., "anon_1832"
    sessionId?: string;
  };
  
  /** Feedback (may be added later) */
  feedback?: {
    wasCorrect: boolean;
    correctIntent?: IntentKind;
    feedbackText?: string;
    feedbackTimestamp?: string;
  };
  
  /** Additional metadata */
  metadata?: Record<string, any>;
}

export interface TrainingLoggerConfig {
  /** Base storage path */
  storagePath: string;
  
  /** Enable JSONL logging */
  enabled: boolean;
  
  /** Log file name pattern */
  filePattern: 'daily' | 'weekly' | 'single';
  
  /** Max file size before rotation (bytes) */
  maxFileSize: number;
  
  /** Include raw trace in logs */
  includeRawTrace: boolean;
  
  /** Buffer size before flush */
  bufferSize: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_LOGGER_CONFIG: TrainingLoggerConfig = {
  storagePath: './data/training-logs',
  enabled: true,
  filePattern: 'daily',
  maxFileSize: 50 * 1024 * 1024, // 50MB
  includeRawTrace: false,
  bufferSize: 10
};

// ============================================================================
// TRAINING DATA LOGGER CLASS
// ============================================================================

export class TrainingDataLogger {
  private config: TrainingLoggerConfig;
  private buffer: RoutingLogEntry[] = [];
  private currentFile: string = '';
  private currentFileSize: number = 0;
  
  constructor(config: Partial<TrainingLoggerConfig> = {}) {
    this.config = { ...DEFAULT_LOGGER_CONFIG, ...config };
    
    if (this.config.enabled) {
      this.ensureStorageDirectory();
      this.currentFile = this.getLogFileName();
    }
  }
  
  // --------------------------------------------------------------------------
  // LOGGING
  // --------------------------------------------------------------------------
  
  /**
   * Log a routing interaction
   */
  log(entry: Omit<RoutingLogEntry, 'id' | 'timestamp'>): RoutingLogEntry {
    if (!this.config.enabled) {
      return { ...entry, id: '', timestamp: '' } as RoutingLogEntry;
    }
    
    const fullEntry: RoutingLogEntry = {
      ...entry,
      id: this.generateId(),
      timestamp: new Date().toISOString()
    };
    
    this.buffer.push(fullEntry);
    
    // Flush if buffer is full
    if (this.buffer.length >= this.config.bufferSize) {
      this.flush();
    }
    
    return fullEntry;
  }
  
  /**
   * Create entry from orchestrator response
   */
  logFromResponse(
    question: string,
    analysis: AnalyzedQuestion,
    routedIntent: any,
    response: any,
    source?: { file?: string; tag?: string; userId?: string; sessionId?: string }
  ): RoutingLogEntry {
    const semanticTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'semantic' && t.details?.confidence
    );
    const scoredTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'scoring'
    );
    const blendTrace = routedIntent.routingTrace?.find(
      (t: any) => t.step === 'blend'
    );
    
    return this.log({
      question,
      normalizedQuestion: analysis.normalizedText,
      features: {
        cardNames: analysis.cardNames,
        keywords: analysis.keywords,
        ptValues: analysis.ptValues,
        ruleTopics: analysis.ruleTopics,
        hasZoneKeywords: analysis.features.hasZoneMoveCards || false,
        hasStackKeywords: analysis.features.hasStackWords || false,
        hasCombatKeywords: analysis.features.hasCombatKeywords || false,
        hasLayerCards: analysis.features.hasLayerCards || false,
        questionPattern: analysis.features.isHowDoesWork ? 'how-does-work' : 
                         analysis.features.isWhatHappens ? 'what-happens' :
                         analysis.features.isWhyQuestion ? 'why' :
                         analysis.features.isCanQuestion ? 'can' : 'other',
        mentionsInteraction: analysis.mentionsInteraction,
        looksLikeNonRules: analysis.looksLikeNonRules
      },
      routing: {
        intent: routedIntent.primary?.kind || 'GeneralRules',
        confidence: routedIntent.primary?.confidence || 0,
        source: blendTrace?.details?.strategy || 'unknown',
        semanticIntent: semanticTrace?.details?.intent,
        semanticConfidence: semanticTrace?.details?.confidence,
        scoredIntent: scoredTrace?.details?.topIntent,
        scoredConfidence: scoredTrace?.details?.confidence,
        alternatives: (routedIntent.alternatives || []).map((a: any) => ({
          intent: a.kind,
          confidence: a.confidence
        })),
        reasons: routedIntent.primary?.reasons || []
      },
      handler: {
        name: response.debug?.handlerUsed || 'unknown',
        success: response.success,
        fallbackUsed: response.debug?.llmFallbackUsed || false,
        responseTimeMs: response.debug?.totalTimeMs || 0
      },
      source: source || {}
    });
  }
  
  /**
   * Add feedback to an existing entry
   */
  addFeedback(
    entryId: string,
    wasCorrect: boolean,
    correctIntent?: IntentKind,
    feedbackText?: string
  ): void {
    // Check buffer first
    const bufferedEntry = this.buffer.find(e => e.id === entryId);
    if (bufferedEntry) {
      bufferedEntry.feedback = {
        wasCorrect,
        correctIntent,
        feedbackText,
        feedbackTimestamp: new Date().toISOString()
      };
      return;
    }
    
    // For already-flushed entries, append feedback as separate line
    this.appendFeedback(entryId, wasCorrect, correctIntent, feedbackText);
  }
  
  // --------------------------------------------------------------------------
  // FILE OPERATIONS
  // --------------------------------------------------------------------------
  
  /**
   * Flush buffer to disk
   */
  flush(): void {
    if (!this.config.enabled || this.buffer.length === 0) return;
    
    try {
      // Check if we need to rotate
      this.checkRotation();
      
      // Write each entry as a JSON line
      const lines = this.buffer.map(entry => JSON.stringify(entry)).join('\n') + '\n';
      fs.appendFileSync(this.currentFile, lines);
      this.currentFileSize += lines.length;
      
      this.buffer = [];
    } catch (error) {
      console.error('Failed to flush training logs:', error);
    }
  }
  
  private checkRotation(): void {
    const newFileName = this.getLogFileName();
    
    // Rotate on date change or size limit
    if (newFileName !== this.currentFile || this.currentFileSize > this.config.maxFileSize) {
      this.currentFile = newFileName;
      this.currentFileSize = fs.existsSync(this.currentFile) 
        ? fs.statSync(this.currentFile).size 
        : 0;
    }
  }
  
  private getLogFileName(): string {
    const now = new Date();
    let suffix: string;
    
    switch (this.config.filePattern) {
      case 'daily':
        suffix = now.toISOString().split('T')[0];
        break;
      case 'weekly':
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - now.getDay());
        suffix = `week-${weekStart.toISOString().split('T')[0]}`;
        break;
      case 'single':
      default:
        suffix = 'all';
    }
    
    return path.join(this.config.storagePath, `routing_logs_${suffix}.jsonl`);
  }
  
  private appendFeedback(
    entryId: string,
    wasCorrect: boolean,
    correctIntent?: IntentKind,
    feedbackText?: string
  ): void {
    const feedbackEntry = {
      type: 'feedback',
      entryId,
      timestamp: new Date().toISOString(),
      wasCorrect,
      correctIntent,
      feedbackText
    };
    
    const feedbackFile = path.join(this.config.storagePath, 'feedback_updates.jsonl');
    fs.appendFileSync(feedbackFile, JSON.stringify(feedbackEntry) + '\n');
  }
  
  private ensureStorageDirectory(): void {
    if (!fs.existsSync(this.config.storagePath)) {
      fs.mkdirSync(this.config.storagePath, { recursive: true });
    }
  }
  
  private generateId(): string {
    return `log_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }
  
  // --------------------------------------------------------------------------
  // QUERY
  // --------------------------------------------------------------------------
  
  /**
   * Read entries from log file
   */
  readEntries(options: {
    file?: string;
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  } = {}): RoutingLogEntry[] {
    const entries: RoutingLogEntry[] = [];
    const files = this.getLogFiles();
    
    for (const file of files) {
      if (options.file && !file.includes(options.file)) continue;
      
      try {
        const content = fs.readFileSync(file, 'utf-8');
        const lines = content.trim().split('\n');
        
        for (const line of lines) {
          if (!line) continue;
          
          const entry = JSON.parse(line) as RoutingLogEntry;
          
          // Filter by date
          if (options.startDate && new Date(entry.timestamp) < options.startDate) continue;
          if (options.endDate && new Date(entry.timestamp) > options.endDate) continue;
          
          entries.push(entry);
          
          if (options.limit && entries.length >= options.limit) break;
        }
      } catch (error) {
        console.error(`Failed to read ${file}:`, error);
      }
      
      if (options.limit && entries.length >= options.limit) break;
    }
    
    return entries;
  }
  
  /**
   * Get all log files
   */
  getLogFiles(): string[] {
    if (!fs.existsSync(this.config.storagePath)) return [];
    
    return fs.readdirSync(this.config.storagePath)
      .filter(f => f.startsWith('routing_logs_') && f.endsWith('.jsonl'))
      .map(f => path.join(this.config.storagePath, f))
      .sort();
  }
  
  /**
   * Get statistics from logs
   */
  getStats(): {
    totalEntries: number;
    byIntent: Record<IntentKind, number>;
    bySource: Record<string, number>;
    avgConfidence: number;
    feedbackCount: number;
    correctionCount: number;
  } {
    const entries = this.readEntries();
    
    const byIntent: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    let totalConfidence = 0;
    let feedbackCount = 0;
    let correctionCount = 0;
    
    for (const entry of entries) {
      byIntent[entry.routing.intent] = (byIntent[entry.routing.intent] || 0) + 1;
      bySource[entry.routing.source] = (bySource[entry.routing.source] || 0) + 1;
      totalConfidence += entry.routing.confidence;
      
      if (entry.feedback) {
        feedbackCount++;
        if (!entry.feedback.wasCorrect) correctionCount++;
      }
    }
    
    return {
      totalEntries: entries.length,
      byIntent: byIntent as Record<IntentKind, number>,
      bySource,
      avgConfidence: entries.length > 0 ? totalConfidence / entries.length : 0,
      feedbackCount,
      correctionCount
    };
  }
  
  /**
   * Stop and flush
   */
  close(): void {
    this.flush();
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createTrainingDataLogger(
  config?: Partial<TrainingLoggerConfig>
): TrainingDataLogger {
  return new TrainingDataLogger(config);
}
