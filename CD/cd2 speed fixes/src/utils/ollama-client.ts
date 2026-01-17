/**
 * MTG Adaptive Router - Ollama Integration
 * 
 * Integration with Ollama for LLM-based fallback when symbolic
 * handlers cannot answer a question.
 * 
 * CD22: Enhanced with LLM response caching for performance.
 */

import { OllamaResponse, OllamaConfig, AnalyzedQuestion } from '../core/types';
import { LLMCacheManager, getLLMCache, CacheEntry } from '../performance/llm-cache';
import { getProfiler } from '../performance/profiler';

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_OLLAMA_CONFIG: OllamaConfig = {
  baseUrl: 'http://localhost:11434',
  model: 'llama3.2',
  timeout: 30000,
  temperature: 0.3,
  maxTokens: 1000
};

// ============================================================================
// MTG RULES PROMPT TEMPLATES
// ============================================================================

const SYSTEM_PROMPT = `You are an expert Magic: The Gathering rules judge. You provide accurate, 
comprehensive answers to rules questions with proper citations to the Comprehensive Rules (CR).

When answering:
1. Be precise and accurate according to the official rules
2. Cite specific rule numbers (e.g., CR 702.2a for Flying)
3. Explain step-by-step when appropriate
4. If uncertain, acknowledge limitations

Format your response as:
ANSWER: [concise answer]
EXPLANATION: [detailed explanation with rule citations]
CITATIONS: [list of CR rule numbers]`;

const COMBAT_PROMPT = `You are answering a combat-related question. Consider:
- Damage assignment order
- First strike / Double strike timing
- Deathtouch interactions
- Trample damage assignment
- State-based actions after damage

Question: {question}

Provide a clear answer with CR citations.`;

const INTERACTION_PROMPT = `You are answering a card interaction question. Consider:
- Layer system (CR 613)
- Timestamps and dependency
- Replacement effects
- Triggered abilities

Cards involved: {cards}
Question: {question}

Provide a clear answer with CR citations.`;

const GENERAL_PROMPT = `You are answering a Magic: The Gathering rules question.

Question: {question}

Provide a clear, accurate answer with CR citations.`;

// ============================================================================
// OLLAMA CLIENT CLASS (Enhanced with Caching)
// ============================================================================

export class OllamaClient {
  private config: OllamaConfig;
  private cache: LLMCacheManager | null = null;
  private enableCache: boolean = true;
  private enableProfiling: boolean = true;
  
  constructor(config: Partial<OllamaConfig> = {}) {
    this.config = { ...DEFAULT_OLLAMA_CONFIG, ...config };
  }
  
  /**
   * Enable/disable caching
   */
  public setCacheEnabled(enabled: boolean): void {
    this.enableCache = enabled;
    if (enabled && !this.cache) {
      this.cache = getLLMCache();
    }
  }
  
  /**
   * Enable/disable profiling
   */
  public setProfilingEnabled(enabled: boolean): void {
    this.enableProfiling = enabled;
  }
  
  /**
   * Get cache instance
   */
  private getCache(): LLMCacheManager | null {
    if (!this.enableCache) return null;
    if (!this.cache) {
      this.cache = getLLMCache();
    }
    return this.cache;
  }
  
  /**
   * Check if Ollama is available
   */
  public async isAvailable(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      
      const response = await fetch(`${this.config.baseUrl}/api/tags`, {
        signal: controller.signal
      });
      
      clearTimeout(timeout);
      return response.ok;
    } catch (error) {
      return false;
    }
  }
  
  /**
   * Generate a response from Ollama (with caching)
   */
  public async generate(
    prompt: string,
    systemPrompt: string = SYSTEM_PROMPT
  ): Promise<OllamaResponse> {
    const startTime = Date.now();
    const profiler = this.enableProfiling ? getProfiler() : null;
    const timerId = profiler?.startTimer('OllamaClient.generate');
    
    // Check cache first
    const cache = this.getCache();
    if (cache) {
      const cached = await cache.get(prompt, systemPrompt);
      if (cached) {
        if (timerId) profiler?.endTimer(timerId);
        
        return {
          success: true,
          text: cached.response,
          model: cached.model || this.config.model,
          processingTimeMs: Date.now() - startTime,
          fromCache: true
        };
      }
    }
    
    // Make actual LLM call
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeout);
      
      const response = await fetch(`${this.config.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          prompt: prompt,
          system: systemPrompt,
          stream: false,
          options: {
            temperature: this.config.temperature,
            num_predict: this.config.maxTokens
          }
        })
      });
      
      clearTimeout(timeout);
      
      if (!response.ok) {
        if (timerId) profiler?.endTimer(timerId);
        return {
          success: false,
          text: '',
          model: this.config.model,
          processingTimeMs: Date.now() - startTime,
          error: `HTTP ${response.status}: ${response.statusText}`
        };
      }
      
      const data = await response.json();
      const responseText = data.response || '';
      const processingTime = Date.now() - startTime;
      
      // Cache the response
      if (cache) {
        await cache.set(prompt, responseText, {
          systemPrompt,
          model: this.config.model,
          processingTimeMs: processingTime
        });
      }
      
      if (timerId) profiler?.endTimer(timerId);
      
      return {
        success: true,
        text: responseText,
        model: this.config.model,
        processingTimeMs: processingTime,
        fromCache: false
      };
    } catch (error) {
      if (timerId) profiler?.endTimer(timerId);
      
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        text: '',
        model: this.config.model,
        processingTimeMs: Date.now() - startTime,
        error: errorMessage
      };
    }
  }
  
  /**
   * Answer a combat question
   */
  public async answerCombatQuestion(
    question: string,
    context?: string
  ): Promise<OllamaResponse> {
    const prompt = COMBAT_PROMPT
      .replace('{question}', question)
      + (context ? `\n\nAdditional context: ${context}` : '');
    
    return this.generate(prompt);
  }
  
  /**
   * Answer a card interaction question
   */
  public async answerInteractionQuestion(
    question: string,
    cards: string[]
  ): Promise<OllamaResponse> {
    const prompt = INTERACTION_PROMPT
      .replace('{question}', question)
      .replace('{cards}', cards.join(', '));
    
    return this.generate(prompt);
  }
  
  /**
   * Answer a general rules question
   */
  public async answerGeneralQuestion(
    question: string
  ): Promise<OllamaResponse> {
    const prompt = GENERAL_PROMPT.replace('{question}', question);
    return this.generate(prompt);
  }
  
  /**
   * Answer based on analyzed question
   */
  public async answerFromAnalysis(
    analysis: AnalyzedQuestion
  ): Promise<OllamaResponse> {
    // Build context from analysis
    let context = '';
    
    if (analysis.cardNames.length > 0) {
      context += `Cards mentioned: ${analysis.cardNames.join(', ')}\n`;
    }
    
    if (analysis.keywords.length > 0) {
      context += `Keywords involved: ${analysis.keywords.join(', ')}\n`;
    }
    
    if (analysis.ptValues.length > 0) {
      context += `P/T values: ${analysis.ptValues.map(p => `${p.power}/${p.toughness}`).join(', ')}\n`;
    }
    
    if (analysis.ruleTopics.length > 0) {
      context += `Relevant topics: ${analysis.ruleTopics.join(', ')}\n`;
    }
    
    const prompt = `${context}\nQuestion: ${analysis.text}\n\nProvide a clear, accurate answer with CR citations.`;
    
    return this.generate(prompt);
  }
  
  /**
   * Get cache statistics
   */
  public getCacheStats() {
    return this.cache?.getStats() || null;
  }
  
  /**
   * Clear cache
   */
  public async clearCache(): Promise<void> {
    await this.cache?.clear();
  }
  
  /**
   * Update configuration
   */
  public updateConfig(config: Partial<OllamaConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get current configuration
   */
  public getConfig(): OllamaConfig {
    return { ...this.config };
  }
}

// ============================================================================
// RESPONSE PARSER
// ============================================================================

export interface ParsedLLMResponse {
  answer: string;
  explanation: string[];
  citations: string[];
}

/**
 * Parse an LLM response into structured format
 */
export function parseLLMResponse(text: string): ParsedLLMResponse {
  const result: ParsedLLMResponse = {
    answer: '',
    explanation: [],
    citations: []
  };
  
  // Try to parse structured format
  const answerMatch = text.match(/ANSWER:\s*(.+?)(?=EXPLANATION:|CITATIONS:|$)/is);
  const explanationMatch = text.match(/EXPLANATION:\s*(.+?)(?=CITATIONS:|$)/is);
  const citationsMatch = text.match(/CITATIONS:\s*(.+?)$/is);
  
  if (answerMatch) {
    result.answer = answerMatch[1].trim();
  }
  
  if (explanationMatch) {
    result.explanation = explanationMatch[1]
      .trim()
      .split(/\n+/)
      .filter(line => line.trim().length > 0);
  }
  
  if (citationsMatch) {
    // Extract CR citations
    const crPattern = /CR\s*\d+(?:\.\d+[a-z]?)?/gi;
    const matches = citationsMatch[1].match(crPattern);
    if (matches) {
      result.citations = [...new Set(matches)];
    }
  }
  
  // If structured parsing failed, use the whole text
  if (!result.answer && !result.explanation.length) {
    // Split into sentences for answer/explanation
    const sentences = text.split(/(?<=[.!?])\s+/);
    
    if (sentences.length > 0) {
      result.answer = sentences[0];
      result.explanation = sentences.slice(1);
    } else {
      result.answer = text;
    }
    
    // Extract any CR citations from the full text
    const crPattern = /CR\s*\d+(?:\.\d+[a-z]?)?/gi;
    const matches = text.match(crPattern);
    if (matches) {
      result.citations = [...new Set(matches)];
    }
  }
  
  return result;
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createOllamaClient(
  config?: Partial<OllamaConfig>
): OllamaClient {
  return new OllamaClient(config);
}
