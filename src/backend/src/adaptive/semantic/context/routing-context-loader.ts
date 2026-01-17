/**
 * Routing Context Loader
 * 
 * CD19: Modular context injection system for LLM prompts.
 * Loads routing hints and injects them conditionally based on question features.
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// ============================================================================
// TYPES
// ============================================================================

export interface ContextInjectionConfig {
  /** Enable context injection */
  enabled: boolean;
  
  /** Path to routing hints file */
  routingHintsPath?: string;
  
  /** Custom abbreviations to inject */
  customAbbreviations?: Record<string, string>;
  
  /** Minimum signals to trigger injection */
  minSignalsForInjection: number;
  
  /** Maximum context tokens to inject */
  maxContextTokens: number;
  
  /** Include full routing hints or condensed version */
  useCondensedHints: boolean;
}

export interface DetectedSignals {
  hasPowerToughness: boolean;
  hasKeywords: string[];
  hasStackLanguage: boolean;
  hasReplacementLanguage: boolean;
  hasLayerCards: boolean;
  hasZoneLanguage: boolean;
  hasTriggerLanguage: boolean;
  signalCount: number;
}

export interface InjectedContext {
  content: string;
  signals: DetectedSignals;
  wasInjected: boolean;
  tokenEstimate: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: ContextInjectionConfig = {
  enabled: true,
  minSignalsForInjection: 1,
  maxContextTokens: 1500,
  useCondensedHints: false
};

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

let singletonInstance: RoutingContextLoader | null = null;

/**
 * Get or create singleton instance of RoutingContextLoader
 * This ensures the dictionary is loaded once and reused across all LLM modules
 */
export function getRoutingContextLoader(config?: Partial<ContextInjectionConfig>): RoutingContextLoader {
  if (!singletonInstance) {
    singletonInstance = createRoutingContextLoader(config);
  }
  return singletonInstance;
}

// ============================================================================
// SIGNAL DETECTION PATTERNS
// ============================================================================

const PATTERNS = {
  powerToughness: /\d+\/\d+/,
  
  keywords: [
    'trample', 'deathtouch', 'first strike', 'double strike', 'lifelink',
    'flying', 'reach', 'vigilance', 'menace', 'haste', 'hexproof', 'shroud',
    'protection', 'indestructible', 'ward', 'persist', 'undying', 'dredge',
    'cascade', 'annihilator', 'shadow', 'fear', 'intimidate', 'skulk'
  ],
  
  stackLanguage: [
    'the stack', 'respond', 'response', 'in response', 'resolves', 'resolution',
    'priority', 'fizzle', 'counter', 'split second', 'what happens first',
    'before it resolves', 'after it resolves', 'hold priority'
  ],
  
  replacementLanguage: [
    'instead', 'exile instead', 'would go to graveyard', 'if it would',
    'replacement effect', 'rest in peace', 'leyline of the void',
    'grafdigger', 'dies trigger', 'graveyard hate'
  ],
  
  layerCards: [
    'humility', 'opalescence', 'blood moon', 'urborg', 'dress down',
    'godhead of awe', 'painter\'s servant', 'enchanted evening',
    'mycosynth lattice', 'overwhelming splendor', 'yixlid jailer'
  ],
  
  zoneLanguage: [
    'enters the battlefield', 'etb', 'leaves the battlefield', 'ltb',
    'blink', 'flicker', 'exile and return', 'dies', 'goes to graveyard',
    'from graveyard', 'cast from', 'zone change'
  ],
  
  triggerLanguage: [
    'when', 'whenever', 'at the beginning', 'at end of', 'triggered',
    'trigger', 'intervening if', 'on cast', 'on attack', 'on death'
  ]
};

// ============================================================================
// CONDENSED ROUTING HINTS
// ============================================================================

const CONDENSED_HINTS = `
## Quick Routing Guide

**Combat (CombatResolution):** X/X values, blocking, attacking, combat damage
**Keywords (KeywordRules):** trample, deathtouch, flying, hexproof, etc.
**Layers (CardInteraction):** Humility, Blood Moon, Urborg, Opalescence
**Stack (StackTiming):** respond, resolve, priority, fizzle, counter
**Zones (ZoneReplacement):** ETB, dies, exile, blink, replacement effects
**General (GeneralRules):** SBAs, legend rule, turn structure, layers in general

**Compound Patterns:**
- Combat + Layer cards → CardInteraction first, then CombatResolution
- Keywords + Combat → KeywordRules first, then CombatResolution
- Dies + Replacement → ZoneReplacement handles replacement logic
- Stack + Triggers → StackTiming for ordering

Identify ALL relevant modules for compound questions.
`;

// ============================================================================
// ROUTING CONTEXT LOADER CLASS
// ============================================================================

export class RoutingContextLoader {
  private config: ContextInjectionConfig;
  private routingHints: string | null = null;
  private customAbbreviations: Map<string, string> = new Map();
  
  constructor(config: Partial<ContextInjectionConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.loadRoutingHints();
    this.loadCustomAbbreviations();
  }
  
  // --------------------------------------------------------------------------
  // INITIALIZATION
  // --------------------------------------------------------------------------
  
  /**
   * Load routing hints from file
   */
  private loadRoutingHints(): void {
    if (this.config.routingHintsPath) {
      try {
        if (existsSync(this.config.routingHintsPath)) {
          this.routingHints = readFileSync(this.config.routingHintsPath, 'utf-8');
          return;
        }
      } catch (e) {
        console.warn('Failed to load routing hints from custom path:', e);
      }
    }
    
    // Try default path relative to this file
    try {
      const __filename = fileURLToPath(import.meta.url);
      const __dirname = dirname(__filename);
      // Try both same directory and parent directory
      const pathsToTry = [
        join(__dirname, 'routing-hints.md'),
        join(__dirname, '..', 'context', 'routing-hints.md'),
        join(process.cwd(), 'src', 'adaptive', 'semantic', 'context', 'routing-hints.md')
      ];
      
      for (const defaultPath of pathsToTry) {
        if (existsSync(defaultPath)) {
          this.routingHints = readFileSync(defaultPath, 'utf-8');
          return;
        }
      }
    } catch (e) {
      // Fallback to condensed hints
    }
    
    // Use condensed hints as fallback
    this.routingHints = CONDENSED_HINTS;
  }
  
  /**
   * Load custom abbreviations
   */
  private loadCustomAbbreviations(): void {
    if (this.config.customAbbreviations) {
      for (const [abbr, full] of Object.entries(this.config.customAbbreviations)) {
        this.customAbbreviations.set(abbr.toLowerCase(), full);
      }
    }
    
    // Add default abbreviations
    const defaults: Record<string, string> = {
      'rip': 'Rest in Peace',
      'etb': 'Enters the Battlefield',
      'ltb': 'Leaves the Battlefield',
      'sba': 'State-Based Action',
      'p/t': 'Power/Toughness',
      'pt': 'Power/Toughness'
    };
    
    for (const [abbr, full] of Object.entries(defaults)) {
      if (!this.customAbbreviations.has(abbr)) {
        this.customAbbreviations.set(abbr, full);
      }
    }
  }
  
  // --------------------------------------------------------------------------
  // SIGNAL DETECTION
  // --------------------------------------------------------------------------
  
  /**
   * Detect routing signals in question
   */
  detectSignals(question: string): DetectedSignals {
    const lower = question.toLowerCase();
    
    const hasPowerToughness = PATTERNS.powerToughness.test(question);
    
    const hasKeywords = PATTERNS.keywords.filter(kw => lower.includes(kw));
    
    const hasStackLanguage = PATTERNS.stackLanguage.some(term => 
      lower.includes(term.toLowerCase())
    );
    
    const hasReplacementLanguage = PATTERNS.replacementLanguage.some(term =>
      lower.includes(term.toLowerCase())
    );
    
    const hasLayerCards = PATTERNS.layerCards.some(card =>
      lower.includes(card.toLowerCase())
    );
    
    const hasZoneLanguage = PATTERNS.zoneLanguage.some(term =>
      lower.includes(term.toLowerCase())
    );
    
    const hasTriggerLanguage = PATTERNS.triggerLanguage.some(term =>
      lower.includes(term.toLowerCase())
    );
    
    // Count signals
    let signalCount = 0;
    if (hasPowerToughness) signalCount++;
    if (hasKeywords.length > 0) signalCount++;
    if (hasKeywords.length > 1) signalCount++; // Bonus for multiple keywords
    if (hasStackLanguage) signalCount++;
    if (hasReplacementLanguage) signalCount++;
    if (hasLayerCards) signalCount++;
    if (hasZoneLanguage) signalCount++;
    if (hasTriggerLanguage) signalCount++;
    
    return {
      hasPowerToughness,
      hasKeywords,
      hasStackLanguage,
      hasReplacementLanguage,
      hasLayerCards,
      hasZoneLanguage,
      hasTriggerLanguage,
      signalCount
    };
  }
  
  /**
   * Check if context should be injected based on signals
   */
  shouldInject(signals: DetectedSignals): boolean {
    if (!this.config.enabled) return false;
    return signals.signalCount >= this.config.minSignalsForInjection;
  }
  
  // --------------------------------------------------------------------------
  // CONTEXT BUILDING
  // --------------------------------------------------------------------------
  
  /**
   * Get context to inject for a question
   */
  getContext(question: string): InjectedContext {
    const signals = this.detectSignals(question);
    
    if (!this.shouldInject(signals)) {
      return {
        content: '',
        signals,
        wasInjected: false,
        tokenEstimate: 0
      };
    }
    
    // Build context
    let content = '';
    
    // Add routing hints (condensed or full)
    if (this.config.useCondensedHints) {
      content += CONDENSED_HINTS;
    } else if (this.routingHints) {
      content += this.routingHints;
    }
    
    // Add signal-specific context
    content += this.buildSignalContext(signals);
    
    // Add abbreviation expansions if needed
    const expansions = this.expandAbbreviations(question);
    if (expansions) {
      content += `\n\n**Abbreviation Expansions:**\n${expansions}`;
    }
    
    // Estimate tokens (rough: 1 token ≈ 4 characters)
    const tokenEstimate = Math.ceil(content.length / 4);
    
    // Truncate if needed
    if (tokenEstimate > this.config.maxContextTokens) {
      const maxChars = this.config.maxContextTokens * 4;
      content = content.slice(0, maxChars) + '\n...(truncated)';
    }
    
    return {
      content,
      signals,
      wasInjected: true,
      tokenEstimate: Math.ceil(content.length / 4)
    };
  }
  
  /**
   * Build signal-specific context additions
   */
  private buildSignalContext(signals: DetectedSignals): string {
    const parts: string[] = [];
    
    if (signals.hasLayerCards) {
      parts.push(`
**Layer Cards Detected:** This question likely involves the layer system (CR 613).
- Apply continuous effects in layer order
- Consider timestamps and dependencies
- Layer cards often require CardInteraction module first`);
    }
    
    if (signals.hasKeywords.length > 1) {
      parts.push(`
**Multiple Keywords Detected:** ${signals.hasKeywords.join(', ')}
- Consider keyword interactions
- Some keywords modify combat (deathtouch, trample, first strike)
- Route to KeywordRules first, then CombatResolution if combat is involved`);
    }
    
    if (signals.hasReplacementLanguage) {
      parts.push(`
**Replacement Effect Language Detected:**
- Look for "instead" as the key replacement word
- Replacement effects modify events as they happen
- Route to ZoneReplacement module`);
    }
    
    if (signals.hasStackLanguage) {
      parts.push(`
**Stack/Timing Language Detected:**
- Consider spell/ability ordering
- Priority and response windows matter
- Route to StackTiming module`);
    }
    
    return parts.length > 0 ? '\n\n---\n' + parts.join('\n') : '';
  }
  
  /**
   * Expand abbreviations found in question
   */
  private expandAbbreviations(question: string): string | null {
    const expansions: string[] = [];
    const words = question.toLowerCase().split(/\s+/);
    
    for (const word of words) {
      const cleaned = word.replace(/[^a-z]/g, '');
      if (this.customAbbreviations.has(cleaned)) {
        expansions.push(`- ${cleaned.toUpperCase()} = ${this.customAbbreviations.get(cleaned)}`);
      }
    }
    
    return expansions.length > 0 ? expansions.join('\n') : null;
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  /**
   * Add custom abbreviation
   */
  addAbbreviation(abbreviation: string, fullName: string): void {
    this.customAbbreviations.set(abbreviation.toLowerCase(), fullName);
  }
  
  /**
   * Get all abbreviations
   */
  getAbbreviations(): Record<string, string> {
    return Object.fromEntries(this.customAbbreviations);
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<ContextInjectionConfig>): void {
    this.config = { ...this.config, ...config };
    if (config.customAbbreviations) {
      this.loadCustomAbbreviations();
    }
    if (config.routingHintsPath) {
      this.loadRoutingHints();
    }
  }
  
  /**
   * Get current configuration
   */
  getConfig(): ContextInjectionConfig {
    return { ...this.config };
  }
  
  /**
   * Get raw routing hints
   */
  getRawHints(): string | null {
    return this.routingHints;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createRoutingContextLoader(
  config?: Partial<ContextInjectionConfig>
): RoutingContextLoader {
  return new RoutingContextLoader(config);
}

// ============================================================================
// STANDALONE HELPERS
// ============================================================================

/**
 * Quick signal detection without full loader
 */
export function detectRoutingSignals(question: string): DetectedSignals {
  const loader = new RoutingContextLoader({ enabled: false });
  return loader.detectSignals(question);
}

/**
 * Check if question needs routing context
 */
export function needsRoutingContext(question: string, minSignals = 1): boolean {
  const signals = detectRoutingSignals(question);
  return signals.signalCount >= minSignals;
}

