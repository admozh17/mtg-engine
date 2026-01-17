/**
 * LLM Response Cache Manager
 * 
 * CD22: Performance optimization for LLM calls.
 * Caches LLM responses to avoid repeated expensive API calls.
 * 
 * Features:
 * - SHA-256 hashing for cache keys
 * - File-based persistence (survives restarts)
 * - Optional memory cache (faster lookups)
 * - TTL (time-to-live) support for cache expiration
 * - Cache statistics and hit rate tracking
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

// ============================================================================
// TYPES
// ============================================================================

export interface CacheEntry {
  /** The prompt that was sent */
  prompt: string;
  
  /** System prompt used (for additional cache key differentiation) */
  systemPrompt?: string;
  
  /** The LLM response */
  response: string;
  
  /** Timestamp when cached */
  cachedAt: number;
  
  /** Model used for this response */
  model?: string;
  
  /** Original processing time (for metrics) */
  originalProcessingTimeMs?: number;
}

export interface CacheStats {
  /** Total cache lookups */
  totalLookups: number;
  
  /** Cache hits */
  hits: number;
  
  /** Cache misses */
  misses: number;
  
  /** Hit rate (0-1) */
  hitRate: number;
  
  /** Total entries in cache */
  totalEntries: number;
  
  /** Total time saved (ms) */
  timeSavedMs: number;
  
  /** Average original processing time */
  avgOriginalTimeMs: number;
}

export interface LLMCacheConfig {
  /** Directory for cache files */
  cacheDir: string;
  
  /** Enable in-memory cache for faster lookups */
  enableMemoryCache: boolean;
  
  /** Maximum entries in memory cache */
  maxMemoryCacheSize: number;
  
  /** Time-to-live in milliseconds (0 = never expire) */
  ttlMs: number;
  
  /** Include system prompt in cache key */
  includeSystemPromptInKey: boolean;
  
  /** Enable debug logging */
  debug: boolean;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: LLMCacheConfig = {
  cacheDir: './cache/llm',
  enableMemoryCache: true,
  maxMemoryCacheSize: 1000,
  ttlMs: 0, // Never expire by default
  includeSystemPromptInKey: true,
  debug: false
};

// ============================================================================
// LLM CACHE MANAGER
// ============================================================================

export class LLMCacheManager {
  private config: LLMCacheConfig;
  private memoryCache: Map<string, CacheEntry>;
  private stats: CacheStats;
  
  constructor(config: Partial<LLMCacheConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.memoryCache = new Map();
    this.stats = {
      totalLookups: 0,
      hits: 0,
      misses: 0,
      hitRate: 0,
      totalEntries: 0,
      timeSavedMs: 0,
      avgOriginalTimeMs: 0
    };
    
    // Ensure cache directory exists
    this.ensureCacheDir();
  }
  
  // --------------------------------------------------------------------------
  // CACHE OPERATIONS
  // --------------------------------------------------------------------------
  
  /**
   * Generate a cache key from prompt and optional system prompt
   */
  private generateKey(prompt: string, systemPrompt?: string): string {
    const input = this.config.includeSystemPromptInKey && systemPrompt
      ? `${systemPrompt}|||${prompt}`
      : prompt;
    
    return crypto.createHash('sha256').update(input).digest('hex');
  }
  
  /**
   * Get file path for a cache key
   */
  private getCachePath(key: string): string {
    return path.join(this.config.cacheDir, `${key}.json`);
  }
  
  /**
   * Ensure cache directory exists
   */
  private ensureCacheDir(): void {
    try {
      if (!fs.existsSync(this.config.cacheDir)) {
        fs.mkdirSync(this.config.cacheDir, { recursive: true });
      }
    } catch (error) {
      if (this.config.debug) {
        console.error('[LLMCache] Failed to create cache directory:', error);
      }
    }
  }
  
  /**
   * Check if entry has expired
   */
  private isExpired(entry: CacheEntry): boolean {
    if (this.config.ttlMs === 0) return false;
    return Date.now() - entry.cachedAt > this.config.ttlMs;
  }
  
  /**
   * Get cached response
   */
  async get(prompt: string, systemPrompt?: string): Promise<CacheEntry | null> {
    const key = this.generateKey(prompt, systemPrompt);
    this.stats.totalLookups++;
    
    // Check memory cache first
    if (this.config.enableMemoryCache && this.memoryCache.has(key)) {
      const entry = this.memoryCache.get(key)!;
      
      if (this.isExpired(entry)) {
        this.memoryCache.delete(key);
        this.stats.misses++;
        if (this.config.debug) {
          console.log(`[LLMCache] Memory cache expired for key: ${key.slice(0, 16)}...`);
        }
        return null;
      }
      
      this.stats.hits++;
      this.stats.hitRate = this.stats.hits / this.stats.totalLookups;
      if (entry.originalProcessingTimeMs) {
        this.stats.timeSavedMs += entry.originalProcessingTimeMs;
      }
      
      if (this.config.debug) {
        console.log(`[LLMCache] Memory cache hit for key: ${key.slice(0, 16)}...`);
      }
      
      return entry;
    }
    
    // Check file cache
    const cachePath = this.getCachePath(key);
    try {
      if (fs.existsSync(cachePath)) {
        const data = fs.readFileSync(cachePath, 'utf-8');
        const entry: CacheEntry = JSON.parse(data);
        
        if (this.isExpired(entry)) {
          fs.unlinkSync(cachePath);
          this.stats.misses++;
          if (this.config.debug) {
            console.log(`[LLMCache] File cache expired for key: ${key.slice(0, 16)}...`);
          }
          return null;
        }
        
        // Add to memory cache for faster future lookups
        if (this.config.enableMemoryCache) {
          this.addToMemoryCache(key, entry);
        }
        
        this.stats.hits++;
        this.stats.hitRate = this.stats.hits / this.stats.totalLookups;
        if (entry.originalProcessingTimeMs) {
          this.stats.timeSavedMs += entry.originalProcessingTimeMs;
        }
        
        if (this.config.debug) {
          console.log(`[LLMCache] File cache hit for key: ${key.slice(0, 16)}...`);
        }
        
        return entry;
      }
    } catch (error) {
      if (this.config.debug) {
        console.error('[LLMCache] Error reading cache file:', error);
      }
    }
    
    this.stats.misses++;
    this.stats.hitRate = this.stats.hits / this.stats.totalLookups;
    
    if (this.config.debug) {
      console.log(`[LLMCache] Cache miss for key: ${key.slice(0, 16)}...`);
    }
    
    return null;
  }
  
  /**
   * Store response in cache
   */
  async set(
    prompt: string,
    response: string,
    options: {
      systemPrompt?: string;
      model?: string;
      processingTimeMs?: number;
    } = {}
  ): Promise<void> {
    const key = this.generateKey(prompt, options.systemPrompt);
    
    const entry: CacheEntry = {
      prompt,
      systemPrompt: options.systemPrompt,
      response,
      cachedAt: Date.now(),
      model: options.model,
      originalProcessingTimeMs: options.processingTimeMs
    };
    
    // Update average processing time
    if (options.processingTimeMs) {
      const totalTime = this.stats.avgOriginalTimeMs * this.stats.totalEntries + options.processingTimeMs;
      this.stats.totalEntries++;
      this.stats.avgOriginalTimeMs = totalTime / this.stats.totalEntries;
    } else {
      this.stats.totalEntries++;
    }
    
    // Add to memory cache
    if (this.config.enableMemoryCache) {
      this.addToMemoryCache(key, entry);
    }
    
    // Write to file cache
    try {
      const cachePath = this.getCachePath(key);
      fs.writeFileSync(cachePath, JSON.stringify(entry, null, 2), 'utf-8');
      
      if (this.config.debug) {
        console.log(`[LLMCache] Cached response for key: ${key.slice(0, 16)}...`);
      }
    } catch (error) {
      if (this.config.debug) {
        console.error('[LLMCache] Error writing cache file:', error);
      }
    }
  }
  
  /**
   * Add entry to memory cache with LRU eviction
   */
  private addToMemoryCache(key: string, entry: CacheEntry): void {
    // Evict oldest entries if at capacity
    if (this.memoryCache.size >= this.config.maxMemoryCacheSize) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) {
        this.memoryCache.delete(oldestKey);
      }
    }
    
    this.memoryCache.set(key, entry);
  }
  
  /**
   * Clear all caches
   */
  async clear(): Promise<void> {
    // Clear memory cache
    this.memoryCache.clear();
    
    // Clear file cache
    try {
      const files = fs.readdirSync(this.config.cacheDir);
      for (const file of files) {
        if (file.endsWith('.json')) {
          fs.unlinkSync(path.join(this.config.cacheDir, file));
        }
      }
    } catch (error) {
      if (this.config.debug) {
        console.error('[LLMCache] Error clearing file cache:', error);
      }
    }
    
    // Reset stats
    this.stats = {
      totalLookups: 0,
      hits: 0,
      misses: 0,
      hitRate: 0,
      totalEntries: 0,
      timeSavedMs: 0,
      avgOriginalTimeMs: 0
    };
    
    if (this.config.debug) {
      console.log('[LLMCache] Cache cleared');
    }
  }
  
  /**
   * Get cache statistics
   */
  getStats(): CacheStats {
    return { ...this.stats };
  }
  
  /**
   * Get formatted stats string
   */
  getStatsString(): string {
    return `LLM Cache Stats:
  Lookups: ${this.stats.totalLookups}
  Hits: ${this.stats.hits} (${(this.stats.hitRate * 100).toFixed(1)}%)
  Misses: ${this.stats.misses}
  Entries: ${this.stats.totalEntries}
  Time Saved: ${(this.stats.timeSavedMs / 1000).toFixed(2)}s
  Avg Original Time: ${this.stats.avgOriginalTimeMs.toFixed(0)}ms`;
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<LLMCacheConfig>): void {
    this.config = { ...this.config, ...config };
  }
}

// ============================================================================
// SINGLETON INSTANCE
// ============================================================================

let globalCacheInstance: LLMCacheManager | null = null;

export function getLLMCache(config?: Partial<LLMCacheConfig>): LLMCacheManager {
  if (!globalCacheInstance) {
    globalCacheInstance = new LLMCacheManager(config);
  }
  return globalCacheInstance;
}

export function createLLMCache(config?: Partial<LLMCacheConfig>): LLMCacheManager {
  return new LLMCacheManager(config);
}

// ============================================================================
// CACHED LLM CALL WRAPPER
// ============================================================================

/**
 * Wrapper for cached LLM calls.
 * Use this to wrap your actual LLM call function.
 */
export async function cachedLLMCall(
  prompt: string,
  systemPrompt: string | undefined,
  actualLLMCall: () => Promise<string>,
  cache: LLMCacheManager = getLLMCache()
): Promise<{ response: string; fromCache: boolean; timeMs: number }> {
  const startTime = Date.now();
  
  // Check cache first
  const cached = await cache.get(prompt, systemPrompt);
  if (cached) {
    return {
      response: cached.response,
      fromCache: true,
      timeMs: Date.now() - startTime
    };
  }
  
  // Make actual LLM call
  const response = await actualLLMCall();
  const processingTime = Date.now() - startTime;
  
  // Cache the response
  await cache.set(prompt, response, {
    systemPrompt,
    processingTimeMs: processingTime
  });
  
  return {
    response,
    fromCache: false,
    timeMs: processingTime
  };
}
