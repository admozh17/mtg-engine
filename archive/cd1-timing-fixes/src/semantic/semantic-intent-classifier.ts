/**
 * Semantic Intent Classifier
 * 
 * Uses LLM (Ollama) to semantically classify MTG rules questions
 * into the appropriate intent category. This replaces brittle
 * keyword-based heuristics with genuine language understanding.
 */

import { IntentKind, RuleTopic, AnalyzedQuestion } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

export interface SemanticClassification {
  /** Primary classified intent */
  intent: IntentKind;
  
  /** Confidence score 0-1 */
  confidence: number;
  
  /** Reasoning for the classification */
  reasons: string[];
  
  /** Alternative intents considered */
  alternatives: Array<{ intent: IntentKind; confidence: number }>;
  
  /** Relevant rule topics identified */
  topics: RuleTopic[];
  
  /** Raw LLM response for debugging */
  rawResponse?: string;
  
  /** Processing time in ms */
  processingTimeMs: number;
}

export interface ClassifierConfig {
  /** Ollama base URL */
  baseUrl: string;
  
  /** Model to use */
  model: string;
  
  /** Request timeout */
  timeout: number;
  
  /** Temperature for classification (lower = more deterministic) */
  temperature: number;
  
  /** Whether to include reasoning in response */
  includeReasoning: boolean;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CLASSIFIER_CONFIG: ClassifierConfig = {
  baseUrl: 'http://localhost:11434',
  model: 'llama3.2',
  timeout: 15000,
  temperature: 0.1, // Low temperature for consistent classification
  includeReasoning: true
};

// ============================================================================
// CLASSIFICATION PROMPT
// ============================================================================

const INTENT_DEFINITIONS = `
INTENT DEFINITIONS:
- CombatResolution: Questions about combat damage, blocking, attacking, P/T interactions, combat keywords (first strike, deathtouch, trample, lifelink)
- CardInteraction: Questions about how multiple specific cards interact, layer system, continuous effects, timestamps
- KeywordRules: Questions about how a single keyword ability works (flying, hexproof, protection, etc.)
- CardRules: Questions about how a single specific card works
- StackTiming: Questions about spell/ability timing, priority, responding, fizzle, split second, stack resolution
- ZoneReplacement: Questions about zone changes, blink/flicker, exile, replacement effects, persist, undying, dredge
- GeneralRules: Questions about general game rules, state-based actions, turn structure, legend rule
- NonRules: Questions about lore, strategy, card prices, deck building, not about rules
`;

const CLASSIFICATION_PROMPT = `You are an expert MTG rules classifier. Given a question, classify it into exactly ONE intent category.

${INTENT_DEFINITIONS}

CLASSIFICATION RULES:
1. If the question mentions P/T values (like 5/5, 3/3) and blocking/attacking → CombatResolution
2. If the question mentions 2+ specific card names interacting → CardInteraction
3. If asking "how does [keyword] work" with no specific combat scenario → KeywordRules
4. If asking about a single card's rules/mechanics → CardRules
5. If the question involves timing, responding, stack, or priority → StackTiming
6. If the question involves zone changes, blink, flicker, or replacement effects → ZoneReplacement
7. If asking about general rules like legend rule, SBAs, turn structure → GeneralRules
8. If about lore, strategy, prices, or non-rules content → NonRules

QUESTION: "{question}"

Respond in this EXACT format:
INTENT: [one of: CombatResolution, CardInteraction, KeywordRules, CardRules, StackTiming, ZoneReplacement, GeneralRules, NonRules]
CONFIDENCE: [0.0-1.0]
TOPICS: [comma-separated list from: combat, layers, stack, timing, triggers, replacement, zone-move, targeting, state-based, keywords, costs, mana, turn-structure, continuous]
REASONING: [brief explanation of why this intent was chosen]
ALTERNATIVES: [other possible intents with lower confidence, format: Intent1:0.X, Intent2:0.X]
`;

// ============================================================================
// SEMANTIC INTENT CLASSIFIER CLASS
// ============================================================================

export class SemanticIntentClassifier {
  private config: ClassifierConfig;
  private classificationCache: Map<string, SemanticClassification> = new Map();
  private cacheMaxSize = 1000;
  
  constructor(config: Partial<ClassifierConfig> = {}) {
    this.config = { ...DEFAULT_CLASSIFIER_CONFIG, ...config };
  }
  
  /**
   * Classify a question using the LLM
   */
  async classify(
    question: string,
    analysis?: AnalyzedQuestion
  ): Promise<SemanticClassification> {
    const startTime = Date.now();
    
    // Check cache first
    const cacheKey = question.toLowerCase().trim();
    if (this.classificationCache.has(cacheKey)) {
      const cached = this.classificationCache.get(cacheKey)!;
      return {
        ...cached,
        processingTimeMs: 0 // Indicate cache hit
      };
    }
    
    try {
      // Build the prompt
      const prompt = CLASSIFICATION_PROMPT.replace('{question}', question);
      
      // Call Ollama
      const response = await this.callOllama(prompt);
      
      // Parse the response
      const classification = this.parseClassificationResponse(response, startTime);
      
      // Cache the result
      this.cacheClassification(cacheKey, classification);
      
      return classification;
      
    } catch (error) {
      console.error('Semantic classification failed:', error);
      
      // Return a low-confidence fallback
      return {
        intent: 'GeneralRules',
        confidence: 0.3,
        reasons: ['LLM classification failed, using fallback'],
        alternatives: [],
        topics: [],
        rawResponse: error instanceof Error ? error.message : 'Unknown error',
        processingTimeMs: Date.now() - startTime
      };
    }
  }
  
  /**
   * Call Ollama API
   */
  private async callOllama(prompt: string): Promise<string> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);
    
    try {
      const response = await fetch(`${this.config.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.config.model,
          prompt,
          stream: false,
          options: {
            temperature: this.config.temperature,
            num_predict: 500
          }
        }),
        signal: controller.signal
      });
      
      if (!response.ok) {
        throw new Error(`Ollama returned ${response.status}`);
      }
      
      const data = await response.json();
      return data.response || '';
      
    } finally {
      clearTimeout(timeoutId);
    }
  }
  
  /**
   * Parse LLM classification response
   */
  private parseClassificationResponse(
    response: string,
    startTime: number
  ): SemanticClassification {
    const processingTimeMs = Date.now() - startTime;
    
    // Extract fields using regex
    const intentMatch = response.match(/INTENT:\s*(\w+)/i);
    const confidenceMatch = response.match(/CONFIDENCE:\s*([\d.]+)/i);
    const topicsMatch = response.match(/TOPICS:\s*([^\n]+)/i);
    const reasoningMatch = response.match(/REASONING:\s*([^\n]+)/i);
    const alternativesMatch = response.match(/ALTERNATIVES:\s*([^\n]+)/i);
    
    // Parse intent
    let intent: IntentKind = 'GeneralRules';
    if (intentMatch) {
      const parsed = intentMatch[1] as IntentKind;
      if (this.isValidIntent(parsed)) {
        intent = parsed;
      }
    }
    
    // Parse confidence
    let confidence = 0.5;
    if (confidenceMatch) {
      confidence = Math.min(1, Math.max(0, parseFloat(confidenceMatch[1])));
    }
    
    // Parse topics
    const topics: RuleTopic[] = [];
    if (topicsMatch) {
      const topicList = topicsMatch[1].split(',').map(t => t.trim().toLowerCase());
      for (const t of topicList) {
        if (this.isValidTopic(t)) {
          topics.push(t as RuleTopic);
        }
      }
    }
    
    // Parse reasoning
    const reasons: string[] = [];
    if (reasoningMatch) {
      reasons.push(reasoningMatch[1].trim());
    }
    
    // Parse alternatives
    const alternatives: Array<{ intent: IntentKind; confidence: number }> = [];
    if (alternativesMatch) {
      const altParts = alternativesMatch[1].split(',');
      for (const part of altParts) {
        const altMatch = part.trim().match(/(\w+):\s*([\d.]+)/);
        if (altMatch && this.isValidIntent(altMatch[1])) {
          alternatives.push({
            intent: altMatch[1] as IntentKind,
            confidence: parseFloat(altMatch[2])
          });
        }
      }
    }
    
    return {
      intent,
      confidence,
      reasons,
      alternatives,
      topics,
      rawResponse: response,
      processingTimeMs
    };
  }
  
  /**
   * Validate intent string
   */
  private isValidIntent(intent: string): boolean {
    const validIntents: IntentKind[] = [
      'CombatResolution', 'CardInteraction', 'KeywordRules', 'CardRules',
      'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules', 'Clarification'
    ];
    return validIntents.includes(intent as IntentKind);
  }
  
  /**
   * Validate topic string
   */
  private isValidTopic(topic: string): boolean {
    const validTopics: RuleTopic[] = [
      'combat', 'continuous', 'layers', 'stack', 'timing', 'triggers',
      'replacement', 'zone-move', 'targeting', 'state-based', 'keywords',
      'costs', 'mana', 'turn-structure'
    ];
    return validTopics.includes(topic as RuleTopic);
  }
  
  /**
   * Cache a classification result
   */
  private cacheClassification(key: string, classification: SemanticClassification): void {
    // Evict old entries if cache is full
    if (this.classificationCache.size >= this.cacheMaxSize) {
      const firstKey = this.classificationCache.keys().next().value;
      if (firstKey) {
        this.classificationCache.delete(firstKey);
      }
    }
    
    this.classificationCache.set(key, classification);
  }
  
  /**
   * Clear the classification cache
   */
  clearCache(): void {
    this.classificationCache.clear();
  }
  
  /**
   * Check if Ollama is available
   */
  async isAvailable(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      
      const response = await fetch(`${this.config.baseUrl}/api/tags`, {
        signal: controller.signal
      });
      
      clearTimeout(timeoutId);
      return response.ok;
      
    } catch {
      return false;
    }
  }
  
  /**
   * Update configuration
   */
  updateConfig(config: Partial<ClassifierConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  /**
   * Get current configuration
   */
  getConfig(): ClassifierConfig {
    return { ...this.config };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createSemanticClassifier(
  config?: Partial<ClassifierConfig>
): SemanticIntentClassifier {
  return new SemanticIntentClassifier(config);
}
