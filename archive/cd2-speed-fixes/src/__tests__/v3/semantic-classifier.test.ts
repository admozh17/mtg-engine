/**
 * Semantic Intent Classifier - Unit Tests
 * 
 * Tests LLM-based semantic classification with mocking
 */

import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import { 
  SemanticIntentClassifier,
  createSemanticClassifier,
  SemanticClassification
} from '../../semantic/semantic-intent-classifier';

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch as any;

describe('SemanticIntentClassifier', () => {
  let classifier: SemanticIntentClassifier;
  
  beforeEach(() => {
    vi.clearAllMocks();
    classifier = createSemanticClassifier({
      baseUrl: 'http://localhost:11434',
      model: 'llama3.2',
      timeout: 5000
    });
    classifier.clearCache();
  });
  
  // ==========================================================================
  // CLASSIFICATION RESPONSE PARSING
  // ==========================================================================
  
  describe('Response Parsing', () => {
    it('parses well-formed LLM response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: CombatResolution
CONFIDENCE: 0.85
TOPICS: combat, keywords
REASONING: Question involves P/T values and blocking
ALTERNATIVES: KeywordRules:0.6, CardInteraction:0.3`
        })
      });
      
      const result = await classifier.classify('A 5/5 blocks a 3/3 with deathtouch');
      
      expect(result.intent).toBe('CombatResolution');
      expect(result.confidence).toBeCloseTo(0.85, 2);
      expect(result.topics).toContain('combat');
      expect(result.reasons.length).toBeGreaterThan(0);
      expect(result.alternatives.length).toBeGreaterThan(0);
    });
    
    it('parses response with minimal fields', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: KeywordRules
CONFIDENCE: 0.9`
        })
      });
      
      const result = await classifier.classify('How does flying work?');
      
      expect(result.intent).toBe('KeywordRules');
      expect(result.confidence).toBeCloseTo(0.9, 2);
    });
    
    it('handles malformed response gracefully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: 'Some random text without proper format'
        })
      });
      
      const result = await classifier.classify('Test question');
      
      // Should return defaults
      expect(result.intent).toBeDefined();
      expect(result.confidence).toBeDefined();
    });
    
    it('extracts multiple topics', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: CardInteraction
CONFIDENCE: 0.8
TOPICS: layers, continuous, state-based, timing
REASONING: Complex interaction`
        })
      });
      
      const result = await classifier.classify('Humility and Opalescence');
      
      expect(result.topics).toContain('layers');
      expect(result.topics).toContain('continuous');
      expect(result.topics.length).toBeGreaterThanOrEqual(2);
    });
    
    it('parses alternatives correctly', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: CombatResolution
CONFIDENCE: 0.75
TOPICS: combat
REASONING: Combat scenario
ALTERNATIVES: KeywordRules:0.6, CardInteraction:0.4, GeneralRules:0.2`
        })
      });
      
      const result = await classifier.classify('Trample damage');
      
      expect(result.alternatives.length).toBe(3);
      expect(result.alternatives[0].intent).toBe('KeywordRules');
      expect(result.alternatives[0].confidence).toBeCloseTo(0.6, 1);
    });
  });
  
  // ==========================================================================
  // CACHING
  // ==========================================================================
  
  describe('Caching', () => {
    it('caches classification results', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: CombatResolution
CONFIDENCE: 0.8`
        })
      });
      
      // First call
      const result1 = await classifier.classify('A 5/5 blocks a 3/3');
      expect(mockFetch).toHaveBeenCalledTimes(1);
      
      // Second call - should use cache
      const result2 = await classifier.classify('A 5/5 blocks a 3/3');
      expect(mockFetch).toHaveBeenCalledTimes(1); // No additional call
      
      expect(result1.intent).toBe(result2.intent);
      expect(result2.processingTimeMs).toBe(0); // Cache hit indicator
    });
    
    it('normalizes questions for cache key', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          response: `INTENT: KeywordRules
CONFIDENCE: 0.9`
        })
      });
      
      await classifier.classify('How Does Flying Work?');
      await classifier.classify('how does flying work?'); // Different case
      
      // Should only call once due to normalization
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
    
    it('clearCache removes all cached entries', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          response: `INTENT: GeneralRules
CONFIDENCE: 0.7`
        })
      });
      
      await classifier.classify('Test question');
      classifier.clearCache();
      await classifier.classify('Test question');
      
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });
  
  // ==========================================================================
  // ERROR HANDLING
  // ==========================================================================
  
  describe('Error Handling', () => {
    it('handles network timeout', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Timeout'));
      
      const result = await classifier.classify('Test question');
      
      expect(result.confidence).toBeLessThan(0.5);
      expect(result.rawResponse).toContain('Timeout');
    });
    
    it('handles server error response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500
      });
      
      const result = await classifier.classify('Test question');
      
      expect(result.confidence).toBe(0.3);
    });
    
    it('handles invalid JSON response', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => { throw new Error('Invalid JSON'); }
      });
      
      const result = await classifier.classify('Test question');
      
      expect(result.confidence).toBeLessThan(0.5);
    });
  });
  
  // ==========================================================================
  // AVAILABILITY CHECK
  // ==========================================================================
  
  describe('Availability Check', () => {
    it('returns true when Ollama is available', async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });
      
      const available = await classifier.isAvailable();
      
      expect(available).toBe(true);
    });
    
    it('returns false when Ollama is unavailable', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection refused'));
      
      const available = await classifier.isAvailable();
      
      expect(available).toBe(false);
    });
    
    it('returns false on server error', async () => {
      mockFetch.mockResolvedValueOnce({ ok: false, status: 503 });
      
      const available = await classifier.isAvailable();
      
      expect(available).toBe(false);
    });
  });
  
  // ==========================================================================
  // CONFIGURATION
  // ==========================================================================
  
  describe('Configuration', () => {
    it('uses provided configuration', () => {
      const customClassifier = createSemanticClassifier({
        baseUrl: 'http://custom:8080',
        model: 'custom-model',
        temperature: 0.5
      });
      
      const config = customClassifier.getConfig();
      
      expect(config.baseUrl).toBe('http://custom:8080');
      expect(config.model).toBe('custom-model');
      expect(config.temperature).toBe(0.5);
    });
    
    it('can update configuration', () => {
      classifier.updateConfig({ temperature: 0.8 });
      
      const config = classifier.getConfig();
      expect(config.temperature).toBe(0.8);
    });
  });
  
  // ==========================================================================
  // PROCESSING TIME
  // ==========================================================================
  
  describe('Processing Time', () => {
    it('tracks processing time', async () => {
      mockFetch.mockImplementation(async () => {
        await new Promise(resolve => setTimeout(resolve, 50));
        return {
          ok: true,
          json: async () => ({
            response: `INTENT: GeneralRules\nCONFIDENCE: 0.7`
          })
        };
      });
      
      const result = await classifier.classify('Test timing');
      
      expect(result.processingTimeMs).toBeGreaterThanOrEqual(50);
    });
  });
});
