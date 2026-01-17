/**
 * Feedback Collector
 * 
 * Collects and stores user feedback on routing decisions to enable
 * learning and improvement over time. Supports both in-memory and
 * file-based persistence.
 */

import * as fs from 'fs';
import * as path from 'path';
import { IntentKind, RuleTopic } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface FeedbackEntry {
  /** Unique ID */
  id: string;
  
  /** Original question */
  question: string;
  
  /** Normalized question for matching */
  normalizedQuestion: string;
  
  /** What the router chose */
  routedIntent: IntentKind;
  
  /** What the correct intent was */
  correctIntent: IntentKind;
  
  /** Confidence the router had */
  routerConfidence: number;
  
  /** Whether LLM was used for routing */
  usedSemanticRouting: boolean;
  
  /** User-provided feedback text */
  feedbackText?: string;
  
  /** User ID if available */
  userId?: string;
  
  /** Timestamp */
  timestamp: number;
  
  /** Keywords/cards mentioned */
  extractedKeywords: string[];
  
  /** Topics detected */
  topics: RuleTopic[];
}

export interface RoutingCorrection {
  /** Pattern to match (normalized question prefix or keywords) */
  pattern: string;
  
  /** Correct intent for this pattern */
  correctIntent: IntentKind;
  
  /** How many times this correction was applied */
  hitCount: number;
  
  /** Source feedback entries */
  sourceEntryIds: string[];
  
  /** Confidence in this correction (based on consistency) */
  confidence: number;
  
  /** Last updated timestamp */
  updatedAt: number;
}

export interface FeedbackStats {
  totalEntries: number;
  entriesByIntent: Record<IntentKind, number>;
  correctionRate: number;
  mostMisroutedIntents: Array<{ from: IntentKind; to: IntentKind; count: number }>;
  recentEntries: number;
}

export interface FeedbackCollectorConfig {
  /** Storage path for feedback data */
  storagePath: string;
  
  /** Enable persistence to disk */
  persistToDisk: boolean;
  
  /** Maximum entries to keep in memory */
  maxMemoryEntries: number;
  
  /** Minimum entries needed to create a correction */
  minEntriesForCorrection: number;
  
  /** Confidence threshold for corrections */
  correctionConfidenceThreshold: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_FEEDBACK_CONFIG: FeedbackCollectorConfig = {
  storagePath: './data/feedback',
  persistToDisk: true,
  maxMemoryEntries: 10000,
  minEntriesForCorrection: 3,
  correctionConfidenceThreshold: 0.8
};

// ============================================================================
// FEEDBACK COLLECTOR CLASS
// ============================================================================

export class FeedbackCollector {
  private config: FeedbackCollectorConfig;
  private entries: Map<string, FeedbackEntry> = new Map();
  private corrections: Map<string, RoutingCorrection> = new Map();
  private learnedOverrides: Map<string, IntentKind> = new Map();
  
  constructor(config: Partial<FeedbackCollectorConfig> = {}) {
    this.config = { ...DEFAULT_FEEDBACK_CONFIG, ...config };
    
    if (this.config.persistToDisk) {
      this.ensureStorageDirectory();
      this.loadFromDisk();
    }
  }
  
  // --------------------------------------------------------------------------
  // FEEDBACK RECORDING
  // --------------------------------------------------------------------------
  
  /**
   * Record a routing feedback entry
   */
  recordFeedback(entry: Omit<FeedbackEntry, 'id' | 'timestamp' | 'normalizedQuestion'>): FeedbackEntry {
    const fullEntry: FeedbackEntry = {
      ...entry,
      id: this.generateId(),
      timestamp: Date.now(),
      normalizedQuestion: this.normalizeQuestion(entry.question)
    };
    
    // Store entry
    this.entries.set(fullEntry.id, fullEntry);
    
    // Update learned overrides
    this.updateLearnedOverrides(fullEntry);
    
    // Prune if needed
    this.pruneEntriesIfNeeded();
    
    // Persist
    if (this.config.persistToDisk) {
      this.saveToDisk();
    }
    
    console.log(`📝 Feedback recorded: ${entry.routedIntent} → ${entry.correctIntent}`);
    
    return fullEntry;
  }
  
  /**
   * Quick feedback recording
   */
  recordCorrection(
    question: string,
    routedIntent: IntentKind,
    correctIntent: IntentKind,
    confidence: number,
    userId?: string
  ): FeedbackEntry {
    return this.recordFeedback({
      question,
      routedIntent,
      correctIntent,
      routerConfidence: confidence,
      usedSemanticRouting: true,
      userId,
      extractedKeywords: this.extractKeywords(question),
      topics: []
    });
  }
  
  // --------------------------------------------------------------------------
  // LEARNED OVERRIDES
  // --------------------------------------------------------------------------
  
  /**
   * Check if there's a learned override for a question
   */
  getLearnedOverride(question: string): IntentKind | undefined {
    const normalized = this.normalizeQuestion(question);
    
    // Check exact match first
    if (this.learnedOverrides.has(normalized)) {
      return this.learnedOverrides.get(normalized);
    }
    
    // Check pattern matches in corrections
    for (const [pattern, correction] of this.corrections) {
      if (normalized.includes(pattern) && correction.confidence >= this.config.correctionConfidenceThreshold) {
        return correction.correctIntent;
      }
    }
    
    return undefined;
  }
  
  /**
   * Update learned overrides based on new feedback
   */
  private updateLearnedOverrides(entry: FeedbackEntry): void {
    const normalized = entry.normalizedQuestion;
    
    // Direct override for exact question
    this.learnedOverrides.set(normalized, entry.correctIntent);
    
    // Extract patterns for correction learning
    this.updateCorrections(entry);
  }
  
  /**
   * Update correction patterns from feedback
   */
  private updateCorrections(entry: FeedbackEntry): void {
    // Extract key patterns from the question
    const patterns = this.extractPatterns(entry);
    
    for (const pattern of patterns) {
      if (this.corrections.has(pattern)) {
        // Update existing correction
        const correction = this.corrections.get(pattern)!;
        
        if (correction.correctIntent === entry.correctIntent) {
          // Same correction, increase confidence
          correction.hitCount++;
          correction.sourceEntryIds.push(entry.id);
          correction.confidence = Math.min(1, correction.confidence + 0.1);
          correction.updatedAt = Date.now();
        } else {
          // Conflicting correction, decrease confidence
          correction.confidence = Math.max(0, correction.confidence - 0.2);
          correction.updatedAt = Date.now();
        }
      } else {
        // Create new correction
        this.corrections.set(pattern, {
          pattern,
          correctIntent: entry.correctIntent,
          hitCount: 1,
          sourceEntryIds: [entry.id],
          confidence: 0.5, // Start at moderate confidence
          updatedAt: Date.now()
        });
      }
    }
  }
  
  // --------------------------------------------------------------------------
  // PATTERN EXTRACTION
  // --------------------------------------------------------------------------
  
  /**
   * Extract learnable patterns from a feedback entry
   */
  private extractPatterns(entry: FeedbackEntry): string[] {
    const patterns: string[] = [];
    const normalized = entry.normalizedQuestion;
    
    // Add keywords as patterns
    for (const keyword of entry.extractedKeywords) {
      if (keyword.length >= 4) { // Skip very short keywords
        patterns.push(keyword.toLowerCase());
      }
    }
    
    // Add question prefixes (first N words)
    const words = normalized.split(/\s+/);
    if (words.length >= 3) {
      patterns.push(words.slice(0, 3).join(' '));
    }
    if (words.length >= 5) {
      patterns.push(words.slice(0, 5).join(' '));
    }
    
    // Add common phrase patterns
    const phrasePatterns = [
      /does (\w+) work/i,
      /how does (\w+)/i,
      /what happens when/i,
      /can i (\w+)/i,
      /if (.+) then/i
    ];
    
    for (const regex of phrasePatterns) {
      const match = normalized.match(regex);
      if (match) {
        patterns.push(match[0].toLowerCase());
      }
    }
    
    return [...new Set(patterns)]; // Dedupe
  }
  
  /**
   * Extract keywords from a question
   */
  private extractKeywords(question: string): string[] {
    const normalized = question.toLowerCase();
    const keywords: string[] = [];
    
    // Common MTG keywords
    const mtgKeywords = [
      'flying', 'first strike', 'double strike', 'deathtouch', 'trample',
      'lifelink', 'vigilance', 'haste', 'flash', 'hexproof', 'indestructible',
      'protection', 'menace', 'reach', 'persist', 'undying', 'dredge',
      'cascade', 'storm', 'flashback', 'kicker', 'split second'
    ];
    
    for (const kw of mtgKeywords) {
      if (normalized.includes(kw)) {
        keywords.push(kw);
      }
    }
    
    // Common card names
    const cardNames = [
      'blood moon', 'urborg', 'humility', 'opalescence', 'rest in peace',
      'lightning bolt', 'blood artist', 'snapcaster', 'tarmogoyf'
    ];
    
    for (const card of cardNames) {
      if (normalized.includes(card)) {
        keywords.push(card);
      }
    }
    
    return keywords;
  }
  
  // --------------------------------------------------------------------------
  // STATISTICS
  // --------------------------------------------------------------------------
  
  /**
   * Get feedback statistics
   */
  getStats(): FeedbackStats {
    const entries = Array.from(this.entries.values());
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    
    // Count by intent
    const entriesByIntent: Record<string, number> = {};
    for (const entry of entries) {
      entriesByIntent[entry.routedIntent] = (entriesByIntent[entry.routedIntent] || 0) + 1;
    }
    
    // Find most misrouted patterns
    const misrouteMap: Map<string, number> = new Map();
    for (const entry of entries) {
      const key = `${entry.routedIntent}→${entry.correctIntent}`;
      misrouteMap.set(key, (misrouteMap.get(key) || 0) + 1);
    }
    
    const mostMisrouted = Array.from(misrouteMap.entries())
      .map(([key, count]) => {
        const [from, to] = key.split('→') as [IntentKind, IntentKind];
        return { from, to, count };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    
    return {
      totalEntries: entries.length,
      entriesByIntent: entriesByIntent as Record<IntentKind, number>,
      correctionRate: entries.length > 0 
        ? entries.filter(e => e.routedIntent !== e.correctIntent).length / entries.length 
        : 0,
      mostMisroutedIntents: mostMisrouted,
      recentEntries: entries.filter(e => e.timestamp > dayAgo).length
    };
  }
  
  /**
   * Get all corrections above confidence threshold
   */
  getActiveCorrections(): RoutingCorrection[] {
    return Array.from(this.corrections.values())
      .filter(c => c.confidence >= this.config.correctionConfidenceThreshold)
      .sort((a, b) => b.confidence - a.confidence);
  }
  
  /**
   * Get entries for a specific misroute pattern
   */
  getEntriesForMisroute(from: IntentKind, to: IntentKind): FeedbackEntry[] {
    return Array.from(this.entries.values())
      .filter(e => e.routedIntent === from && e.correctIntent === to);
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
      console.error('Failed to create feedback storage directory:', error);
    }
  }
  
  private saveToDisk(): void {
    if (!this.config.persistToDisk) return;
    
    try {
      // Save entries
      const entriesPath = path.join(this.config.storagePath, 'feedback-entries.json');
      const entriesData = Array.from(this.entries.values());
      fs.writeFileSync(entriesPath, JSON.stringify(entriesData, null, 2));
      
      // Save corrections
      const correctionsPath = path.join(this.config.storagePath, 'corrections.json');
      const correctionsData = Array.from(this.corrections.entries());
      fs.writeFileSync(correctionsPath, JSON.stringify(correctionsData, null, 2));
      
      // Save learned overrides
      const overridesPath = path.join(this.config.storagePath, 'learned-overrides.json');
      const overridesData = Array.from(this.learnedOverrides.entries());
      fs.writeFileSync(overridesPath, JSON.stringify(overridesData, null, 2));
      
    } catch (error) {
      console.error('Failed to save feedback to disk:', error);
    }
  }
  
  private loadFromDisk(): void {
    if (!this.config.persistToDisk) return;
    
    try {
      // Load entries
      const entriesPath = path.join(this.config.storagePath, 'feedback-entries.json');
      if (fs.existsSync(entriesPath)) {
        const data = JSON.parse(fs.readFileSync(entriesPath, 'utf-8'));
        for (const entry of data) {
          this.entries.set(entry.id, entry);
        }
        console.log(`📂 Loaded ${data.length} feedback entries`);
      }
      
      // Load corrections
      const correctionsPath = path.join(this.config.storagePath, 'corrections.json');
      if (fs.existsSync(correctionsPath)) {
        const data = JSON.parse(fs.readFileSync(correctionsPath, 'utf-8'));
        for (const [key, value] of data) {
          this.corrections.set(key, value);
        }
      }
      
      // Load learned overrides
      const overridesPath = path.join(this.config.storagePath, 'learned-overrides.json');
      if (fs.existsSync(overridesPath)) {
        const data = JSON.parse(fs.readFileSync(overridesPath, 'utf-8'));
        for (const [key, value] of data) {
          this.learnedOverrides.set(key, value);
        }
        console.log(`📂 Loaded ${data.length} learned overrides`);
      }
      
    } catch (error) {
      console.error('Failed to load feedback from disk:', error);
    }
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private normalizeQuestion(question: string): string {
    return question
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  private generateId(): string {
    return `fb_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }
  
  private pruneEntriesIfNeeded(): void {
    if (this.entries.size > this.config.maxMemoryEntries) {
      // Remove oldest entries
      const entries = Array.from(this.entries.entries())
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
      
      const toRemove = entries.slice(0, entries.length - this.config.maxMemoryEntries);
      for (const [id] of toRemove) {
        this.entries.delete(id);
      }
    }
  }
  
  /**
   * Clear all feedback data
   */
  clear(): void {
    this.entries.clear();
    this.corrections.clear();
    this.learnedOverrides.clear();
    
    if (this.config.persistToDisk) {
      this.saveToDisk();
    }
  }
  
  /**
   * Export all data for analysis
   */
  export(): {
    entries: FeedbackEntry[];
    corrections: RoutingCorrection[];
    overrides: Array<[string, IntentKind]>;
  } {
    return {
      entries: Array.from(this.entries.values()),
      corrections: Array.from(this.corrections.values()),
      overrides: Array.from(this.learnedOverrides.entries())
    };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createFeedbackCollector(
  config?: Partial<FeedbackCollectorConfig>
): FeedbackCollector {
  return new FeedbackCollector(config);
}

export function createInMemoryFeedbackCollector(): FeedbackCollector {
  return new FeedbackCollector({ persistToDisk: false });
}
