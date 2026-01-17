/**
 * Training Data Buffer
 * 
 * Separates routing logs into categorized training datasets:
 * - confirmed_correct_examples.jsonl
 * - misrouted_examples_with_feedback.jsonl  
 * - ambiguous_low_confidence_cases.jsonl
 * 
 * These can be used for:
 * - Fine-tuning LLMs
 * - Training rerankers / routing models
 * - Generating synthetic contrastive pairs
 */

import * as fs from 'fs';
import * as path from 'path';
import { IntentKind } from '../core/types';
import { RoutingLogEntry, TrainingDataLogger } from './training-data-logger';

// ============================================================================
// TYPES
// ============================================================================

export interface TrainingExample {
  /** Original question */
  question: string;
  
  /** Correct intent label */
  intent: IntentKind;
  
  /** Confidence score */
  confidence: number;
  
  /** Features for context */
  features: {
    cardNames: string[];
    keywords: string[];
    ptValues: Array<{ power: number; toughness: number }>;
    questionPattern: string;
  };
  
  /** Source log entry ID */
  sourceId: string;
  
  /** Timestamp */
  timestamp: string;
  
  /** Category */
  category: 'correct' | 'misrouted' | 'ambiguous';
  
  /** Original routed intent (if different from correct) */
  originalIntent?: IntentKind;
  
  /** Additional context */
  context?: {
    alternatives?: Array<{ intent: IntentKind; confidence: number }>;
    feedbackText?: string;
  };
}

export interface ContrastivePair {
  /** Question text */
  question: string;
  
  /** Correct intent */
  positiveIntent: IntentKind;
  
  /** Incorrect intent */
  negativeIntent: IntentKind;
  
  /** Explanation why positive is correct */
  explanation?: string;
  
  /** Source */
  sourceId: string;
}

export interface TrainingBufferConfig {
  /** Storage path */
  storagePath: string;
  
  /** Low confidence threshold for ambiguous */
  ambiguousThreshold: number;
  
  /** High confidence threshold for correct */
  correctThreshold: number;
  
  /** Auto-categorize on flush */
  autoCategorize: boolean;
}

export interface BufferStats {
  correct: number;
  misrouted: number;
  ambiguous: number;
  contrastivePairs: number;
  lastUpdated: string;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_BUFFER_CONFIG: TrainingBufferConfig = {
  storagePath: './data/training-buffer',
  ambiguousThreshold: 0.6,
  correctThreshold: 0.8,
  autoCategorize: true
};

// ============================================================================
// TRAINING BUFFER CLASS
// ============================================================================

export class TrainingBuffer {
  private config: TrainingBufferConfig;
  
  // File paths
  private correctFile: string;
  private misroutedFile: string;
  private ambiguousFile: string;
  private contrastiveFile: string;
  
  constructor(config: Partial<TrainingBufferConfig> = {}) {
    this.config = { ...DEFAULT_BUFFER_CONFIG, ...config };
    
    this.ensureStorageDirectory();
    
    this.correctFile = path.join(this.config.storagePath, 'confirmed_correct_examples.jsonl');
    this.misroutedFile = path.join(this.config.storagePath, 'misrouted_examples_with_feedback.jsonl');
    this.ambiguousFile = path.join(this.config.storagePath, 'ambiguous_low_confidence_cases.jsonl');
    this.contrastiveFile = path.join(this.config.storagePath, 'contrastive_pairs.jsonl');
  }
  
  // --------------------------------------------------------------------------
  // CATEGORIZATION
  // --------------------------------------------------------------------------
  
  /**
   * Categorize a routing log entry and add to appropriate buffer
   */
  categorize(entry: RoutingLogEntry): TrainingExample {
    let category: 'correct' | 'misrouted' | 'ambiguous';
    let correctIntent = entry.routing.intent;
    
    // Check feedback first
    if (entry.feedback) {
      if (entry.feedback.wasCorrect) {
        category = 'correct';
      } else {
        category = 'misrouted';
        correctIntent = entry.feedback.correctIntent || entry.routing.intent;
      }
    } else {
      // Categorize by confidence
      if (entry.routing.confidence < this.config.ambiguousThreshold) {
        category = 'ambiguous';
      } else if (entry.routing.confidence >= this.config.correctThreshold && entry.handler.success) {
        category = 'correct';
      } else {
        category = 'ambiguous';
      }
    }
    
    const example: TrainingExample = {
      question: entry.question,
      intent: correctIntent,
      confidence: entry.routing.confidence,
      features: {
        cardNames: entry.features.cardNames,
        keywords: entry.features.keywords,
        ptValues: entry.features.ptValues,
        questionPattern: entry.features.questionPattern || 'other'
      },
      sourceId: entry.id,
      timestamp: entry.timestamp,
      category,
      originalIntent: category === 'misrouted' ? entry.routing.intent : undefined,
      context: {
        alternatives: entry.routing.alternatives,
        feedbackText: entry.feedback?.feedbackText
      }
    };
    
    // Write to appropriate file
    this.writeExample(example);
    
    // Generate contrastive pair if misrouted
    if (category === 'misrouted' && entry.feedback?.correctIntent) {
      this.generateContrastivePair(entry, entry.feedback.correctIntent);
    }
    
    return example;
  }
  
  /**
   * Batch categorize from routing logs
   */
  categorizeFromLogs(logger: TrainingDataLogger, options: {
    startDate?: Date;
    endDate?: Date;
    recategorize?: boolean;
  } = {}): { correct: number; misrouted: number; ambiguous: number } {
    const entries = logger.readEntries({
      startDate: options.startDate,
      endDate: options.endDate
    });
    
    let correct = 0, misrouted = 0, ambiguous = 0;
    
    for (const entry of entries) {
      const example = this.categorize(entry);
      
      switch (example.category) {
        case 'correct': correct++; break;
        case 'misrouted': misrouted++; break;
        case 'ambiguous': ambiguous++; break;
      }
    }
    
    return { correct, misrouted, ambiguous };
  }
  
  // --------------------------------------------------------------------------
  // WRITING
  // --------------------------------------------------------------------------
  
  private writeExample(example: TrainingExample): void {
    let file: string;
    
    switch (example.category) {
      case 'correct':
        file = this.correctFile;
        break;
      case 'misrouted':
        file = this.misroutedFile;
        break;
      case 'ambiguous':
        file = this.ambiguousFile;
        break;
    }
    
    fs.appendFileSync(file, JSON.stringify(example) + '\n');
  }
  
  private generateContrastivePair(entry: RoutingLogEntry, correctIntent: IntentKind): void {
    const pair: ContrastivePair = {
      question: entry.question,
      positiveIntent: correctIntent,
      negativeIntent: entry.routing.intent,
      explanation: entry.feedback?.feedbackText,
      sourceId: entry.id
    };
    
    fs.appendFileSync(this.contrastiveFile, JSON.stringify(pair) + '\n');
  }
  
  // --------------------------------------------------------------------------
  // DIRECT ADDITION
  // --------------------------------------------------------------------------
  
  /**
   * Add a confirmed correct example directly
   */
  addCorrectExample(
    question: string,
    intent: IntentKind,
    confidence: number,
    features: TrainingExample['features']
  ): void {
    const example: TrainingExample = {
      question,
      intent,
      confidence,
      features,
      sourceId: `manual_${Date.now()}`,
      timestamp: new Date().toISOString(),
      category: 'correct'
    };
    
    this.writeExample(example);
  }
  
  /**
   * Add a misrouted example with correction
   */
  addMisroutedExample(
    question: string,
    originalIntent: IntentKind,
    correctIntent: IntentKind,
    confidence: number,
    features: TrainingExample['features'],
    feedbackText?: string
  ): void {
    const example: TrainingExample = {
      question,
      intent: correctIntent,
      confidence,
      features,
      sourceId: `manual_${Date.now()}`,
      timestamp: new Date().toISOString(),
      category: 'misrouted',
      originalIntent,
      context: { feedbackText }
    };
    
    this.writeExample(example);
    
    // Also generate contrastive pair
    const pair: ContrastivePair = {
      question,
      positiveIntent: correctIntent,
      negativeIntent: originalIntent,
      explanation: feedbackText,
      sourceId: example.sourceId
    };
    
    fs.appendFileSync(this.contrastiveFile, JSON.stringify(pair) + '\n');
  }
  
  /**
   * Add an ambiguous example for review
   */
  addAmbiguousExample(
    question: string,
    intent: IntentKind,
    confidence: number,
    features: TrainingExample['features'],
    alternatives?: Array<{ intent: IntentKind; confidence: number }>
  ): void {
    const example: TrainingExample = {
      question,
      intent,
      confidence,
      features,
      sourceId: `manual_${Date.now()}`,
      timestamp: new Date().toISOString(),
      category: 'ambiguous',
      context: { alternatives }
    };
    
    this.writeExample(example);
  }
  
  // --------------------------------------------------------------------------
  // READING
  // --------------------------------------------------------------------------
  
  /**
   * Read correct examples
   */
  readCorrectExamples(limit?: number): TrainingExample[] {
    return this.readFile(this.correctFile, limit);
  }
  
  /**
   * Read misrouted examples
   */
  readMisroutedExamples(limit?: number): TrainingExample[] {
    return this.readFile(this.misroutedFile, limit);
  }
  
  /**
   * Read ambiguous examples
   */
  readAmbiguousExamples(limit?: number): TrainingExample[] {
    return this.readFile(this.ambiguousFile, limit);
  }
  
  /**
   * Read contrastive pairs
   */
  readContrastivePairs(limit?: number): ContrastivePair[] {
    return this.readFile(this.contrastiveFile, limit);
  }
  
  private readFile<T>(file: string, limit?: number): T[] {
    if (!fs.existsSync(file)) return [];
    
    const content = fs.readFileSync(file, 'utf-8');
    const lines = content.trim().split('\n').filter(l => l);
    
    const items: T[] = [];
    for (const line of lines) {
      items.push(JSON.parse(line));
      if (limit && items.length >= limit) break;
    }
    
    return items;
  }
  
  // --------------------------------------------------------------------------
  // STATISTICS
  // --------------------------------------------------------------------------
  
  /**
   * Get buffer statistics
   */
  getStats(): BufferStats {
    return {
      correct: this.countLines(this.correctFile),
      misrouted: this.countLines(this.misroutedFile),
      ambiguous: this.countLines(this.ambiguousFile),
      contrastivePairs: this.countLines(this.contrastiveFile),
      lastUpdated: new Date().toISOString()
    };
  }
  
  private countLines(file: string): number {
    if (!fs.existsSync(file)) return 0;
    const content = fs.readFileSync(file, 'utf-8');
    return content.trim().split('\n').filter(l => l).length;
  }
  
  // --------------------------------------------------------------------------
  // EXPORT FOR TRAINING
  // --------------------------------------------------------------------------
  
  /**
   * Export training data in various formats
   */
  exportForTraining(format: 'jsonl' | 'csv' | 'pairs'): string {
    const outputDir = path.join(this.config.storagePath, 'exports');
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    
    switch (format) {
      case 'jsonl':
        return this.exportJsonl(outputDir, timestamp);
      case 'csv':
        return this.exportCsv(outputDir, timestamp);
      case 'pairs':
        return this.exportPairs(outputDir, timestamp);
      default:
        throw new Error(`Unknown format: ${format}`);
    }
  }
  
  private exportJsonl(outputDir: string, timestamp: string): string {
    const outFile = path.join(outputDir, `training_${timestamp}.jsonl`);
    
    // Combine correct and misrouted (with corrected labels)
    const correct = this.readCorrectExamples();
    const misrouted = this.readMisroutedExamples();
    
    const examples = [...correct, ...misrouted].map(e => ({
      text: e.question,
      label: e.intent,
      features: e.features
    }));
    
    const content = examples.map(e => JSON.stringify(e)).join('\n');
    fs.writeFileSync(outFile, content);
    
    return outFile;
  }
  
  private exportCsv(outputDir: string, timestamp: string): string {
    const outFile = path.join(outputDir, `training_${timestamp}.csv`);
    
    const correct = this.readCorrectExamples();
    const misrouted = this.readMisroutedExamples();
    
    const lines = ['question,intent,confidence,category'];
    
    for (const e of correct) {
      lines.push(`"${e.question.replace(/"/g, '""')}",${e.intent},${e.confidence},correct`);
    }
    for (const e of misrouted) {
      lines.push(`"${e.question.replace(/"/g, '""')}",${e.intent},${e.confidence},misrouted`);
    }
    
    fs.writeFileSync(outFile, lines.join('\n'));
    
    return outFile;
  }
  
  private exportPairs(outputDir: string, timestamp: string): string {
    const outFile = path.join(outputDir, `contrastive_${timestamp}.jsonl`);
    
    const pairs = this.readContrastivePairs();
    const content = pairs.map(p => JSON.stringify({
      text: p.question,
      positive: p.positiveIntent,
      negative: p.negativeIntent
    })).join('\n');
    
    fs.writeFileSync(outFile, content);
    
    return outFile;
  }
  
  // --------------------------------------------------------------------------
  // CLEANUP
  // --------------------------------------------------------------------------
  
  /**
   * Clear all buffer files
   */
  clear(): void {
    [this.correctFile, this.misroutedFile, this.ambiguousFile, this.contrastiveFile]
      .forEach(f => {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      });
  }
  
  /**
   * Promote ambiguous examples after review
   */
  promoteAmbiguous(sourceId: string, correctIntent: IntentKind): void {
    const ambiguous = this.readAmbiguousExamples();
    const example = ambiguous.find(e => e.sourceId === sourceId);
    
    if (example) {
      if (example.intent === correctIntent) {
        // Was correct, add to correct
        example.category = 'correct';
        fs.appendFileSync(this.correctFile, JSON.stringify(example) + '\n');
      } else {
        // Was wrong, add to misrouted
        example.originalIntent = example.intent;
        example.intent = correctIntent;
        example.category = 'misrouted';
        fs.appendFileSync(this.misroutedFile, JSON.stringify(example) + '\n');
        
        // Generate contrastive pair
        const pair: ContrastivePair = {
          question: example.question,
          positiveIntent: correctIntent,
          negativeIntent: example.originalIntent!,
          sourceId: example.sourceId
        };
        fs.appendFileSync(this.contrastiveFile, JSON.stringify(pair) + '\n');
      }
    }
  }
  
  private ensureStorageDirectory(): void {
    if (!fs.existsSync(this.config.storagePath)) {
      fs.mkdirSync(this.config.storagePath, { recursive: true });
    }
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createTrainingBuffer(
  config?: Partial<TrainingBufferConfig>
): TrainingBuffer {
  return new TrainingBuffer(config);
}
