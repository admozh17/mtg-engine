/**
 * Optimized Card Lookup System
 * 
 * CD22: High-performance card name resolution using Maps.
 * Pre-computed lookup tables for O(1) access.
 * 
 * Features:
 * - Map-based lookups (O(1) instead of O(n))
 * - Pre-indexed by normalized name
 * - Alias resolution chains
 * - Domain/intent caching
 */

import { IntentKind } from '../core/types';
import { KNOWN_CARD_NAMES, COMMON_ALIASES } from '../semantic/smart-card-detector';
import { CARD_DOMAIN_DICTIONARY } from '../semantic/verb-based-detector';

// ============================================================================
// TYPES
// ============================================================================

export interface OptimizedCardEntry {
  /** Normalized card name */
  name: string;
  
  /** Original casing */
  displayName: string;
  
  /** Associated intent domains */
  domains: IntentKind[];
  
  /** Common aliases for this card */
  aliases: string[];
  
  /** Is this a known layer card? */
  isLayerCard: boolean;
  
  /** Priority for disambiguation (higher = more common) */
  priority: number;
}

export interface LookupResult {
  /** The card entry if found */
  entry: OptimizedCardEntry | null;
  
  /** How the card was found */
  source: 'known' | 'alias' | 'dictionary' | 'not-found';
  
  /** Time to lookup (for metrics) */
  lookupTimeNs: number;
}

// ============================================================================
// LAYER CARDS (For special handling)
// ============================================================================

const LAYER_CARDS = new Set([
  'humility',
  'opalescence',
  'blood moon',
  'urborg, tomb of yawgmoth',
  'urborg',
  'dryad of the ilysian grove',
  'dress down',
  'godhead of awe',
  "painter's servant",
  'enchanted evening',
  'mycosynth lattice',
  'living plane',
  'overwhelming splendor',
  'yixlid jailer'
]);

// ============================================================================
// OPTIMIZED CARD LOOKUP
// ============================================================================

export class OptimizedCardLookup {
  /** Primary lookup by normalized name */
  private byName: Map<string, OptimizedCardEntry> = new Map();
  
  /** Alias lookup (alias -> canonical name) */
  private byAlias: Map<string, string> = new Map();
  
  /** User aliases (configurable per user) */
  private userAliases: Map<string, string> = new Map();
  
  /** Lookup stats */
  private stats = {
    totalLookups: 0,
    byNameHits: 0,
    byAliasHits: 0,
    byDictionaryHits: 0,
    misses: 0
  };
  
  constructor() {
    this.buildIndexes();
  }
  
  /**
   * Build all lookup indexes
   */
  private buildIndexes(): void {
    const startTime = performance.now();
    
    // 1. Index KNOWN_CARD_NAMES
    for (const name of Array.from(KNOWN_CARD_NAMES)) {
      const normalized = name.toLowerCase();
      this.byName.set(normalized, {
        name: normalized,
        displayName: name,
        domains: [],
        aliases: [],
        isLayerCard: LAYER_CARDS.has(normalized),
        priority: 100 // High priority for known cards
      });
    }
    
    // 2. Index COMMON_ALIASES
    for (const [alias, canonical] of Object.entries(COMMON_ALIASES)) {
      const normalizedAlias = alias.toLowerCase();
      const normalizedCanonical = canonical.toLowerCase();
      
      this.byAlias.set(normalizedAlias, normalizedCanonical);
      
      // Add alias to the canonical card entry
      const entry = this.byName.get(normalizedCanonical);
      if (entry) {
        entry.aliases.push(normalizedAlias);
      } else {
        // Create entry if not exists
        this.byName.set(normalizedCanonical, {
          name: normalizedCanonical,
          displayName: canonical,
          domains: [],
          aliases: [normalizedAlias],
          isLayerCard: LAYER_CARDS.has(normalizedCanonical),
          priority: 50
        });
      }
    }
    
    // 3. Index CARD_DOMAIN_DICTIONARY
    for (const [name, domains] of Object.entries(CARD_DOMAIN_DICTIONARY)) {
      const normalized = name.toLowerCase();
      const existing = this.byName.get(normalized);
      
      if (existing) {
        existing.domains = domains as IntentKind[];
      } else {
        this.byName.set(normalized, {
          name: normalized,
          displayName: name,
          domains: domains as IntentKind[],
          aliases: [],
          isLayerCard: LAYER_CARDS.has(normalized),
          priority: 25
        });
      }
    }
    
    const buildTime = performance.now() - startTime;
    console.log(`[OptimizedCardLookup] Indexed ${this.byName.size} cards, ${this.byAlias.size} aliases in ${buildTime.toFixed(2)}ms`);
  }
  
  // --------------------------------------------------------------------------
  // LOOKUP OPERATIONS
  // --------------------------------------------------------------------------
  
  /**
   * Lookup a card by name or alias
   */
  lookup(name: string): LookupResult {
    const startTime = performance.now();
    this.stats.totalLookups++;
    
    const normalized = name.toLowerCase().trim();
    
    // 1. Check user aliases first (highest priority)
    const userResolved = this.userAliases.get(normalized);
    if (userResolved) {
      const entry = this.byName.get(userResolved);
      if (entry) {
        this.stats.byAliasHits++;
        return {
          entry,
          source: 'alias',
          lookupTimeNs: (performance.now() - startTime) * 1e6
        };
      }
    }
    
    // 2. Direct name lookup
    const directEntry = this.byName.get(normalized);
    if (directEntry) {
      this.stats.byNameHits++;
      return {
        entry: directEntry,
        source: 'known',
        lookupTimeNs: (performance.now() - startTime) * 1e6
      };
    }
    
    // 3. Common alias lookup
    const aliasResolved = this.byAlias.get(normalized);
    if (aliasResolved) {
      const entry = this.byName.get(aliasResolved);
      if (entry) {
        this.stats.byAliasHits++;
        return {
          entry,
          source: 'alias',
          lookupTimeNs: (performance.now() - startTime) * 1e6
        };
      }
    }
    
    // 4. Miss
    this.stats.misses++;
    return {
      entry: null,
      source: 'not-found',
      lookupTimeNs: (performance.now() - startTime) * 1e6
    };
  }
  
  /**
   * Batch lookup multiple cards
   */
  lookupMany(names: string[]): LookupResult[] {
    return names.map(name => this.lookup(name));
  }
  
  /**
   * Check if a name is a known card
   */
  isKnownCard(name: string): boolean {
    const normalized = name.toLowerCase().trim();
    return this.byName.has(normalized) || this.byAlias.has(normalized);
  }
  
  /**
   * Get domains for a card
   */
  getDomains(name: string): IntentKind[] {
    const result = this.lookup(name);
    return result.entry?.domains || [];
  }
  
  /**
   * Check if card is a layer card
   */
  isLayerCard(name: string): boolean {
    const result = this.lookup(name);
    return result.entry?.isLayerCard || false;
  }
  
  // --------------------------------------------------------------------------
  // USER ALIASES
  // --------------------------------------------------------------------------
  
  /**
   * Add a user alias
   */
  addUserAlias(alias: string, cardName: string): void {
    this.userAliases.set(alias.toLowerCase(), cardName.toLowerCase());
  }
  
  /**
   * Add multiple user aliases
   */
  addUserAliases(aliases: Record<string, string>): void {
    for (const [alias, cardName] of Object.entries(aliases)) {
      this.addUserAlias(alias, cardName);
    }
  }
  
  /**
   * Clear user aliases
   */
  clearUserAliases(): void {
    this.userAliases.clear();
  }
  
  // --------------------------------------------------------------------------
  // STATS & UTILITIES
  // --------------------------------------------------------------------------
  
  /**
   * Get lookup statistics
   */
  getStats() {
    const hitRate = this.stats.totalLookups > 0
      ? (this.stats.byNameHits + this.stats.byAliasHits) / this.stats.totalLookups
      : 0;
    
    return {
      ...this.stats,
      hitRate,
      indexSize: this.byName.size,
      aliasCount: this.byAlias.size,
      userAliasCount: this.userAliases.size
    };
  }
  
  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats = {
      totalLookups: 0,
      byNameHits: 0,
      byAliasHits: 0,
      byDictionaryHits: 0,
      misses: 0
    };
  }
  
  /**
   * Get all indexed card names
   */
  getAllCardNames(): string[] {
    return Array.from(this.byName.keys());
  }
  
  /**
   * Get all aliases
   */
  getAllAliases(): Map<string, string> {
    const combined = new Map<string, string>();
    for (const [k, v] of Array.from(this.byAlias.entries())) {
      combined.set(k, v);
    }
    for (const [k, v] of Array.from(this.userAliases.entries())) {
      combined.set(k, v);
    }
    return combined;
  }
}

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

let globalLookup: OptimizedCardLookup | null = null;

export function getCardLookup(): OptimizedCardLookup {
  if (!globalLookup) {
    globalLookup = new OptimizedCardLookup();
  }
  return globalLookup;
}

export function createCardLookup(): OptimizedCardLookup {
  return new OptimizedCardLookup();
}

// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================

/**
 * Quick lookup using global instance
 */
export function lookupCard(name: string): LookupResult {
  return getCardLookup().lookup(name);
}

/**
 * Quick check using global instance
 */
export function isKnownCard(name: string): boolean {
  return getCardLookup().isKnownCard(name);
}

/**
 * Quick domain lookup
 */
export function getCardDomains(name: string): IntentKind[] {
  return getCardLookup().getDomains(name);
}
