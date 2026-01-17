/**
 * Verb-Based LLM Classification Prompt
 * 
 * CD20: LLM prompt designed to classify based on VERBS and PATTERNS,
 * not card knowledge. The LLM doesn't need to know what cards do.
 * 
 * Key principles:
 * 1. Focus on ACTION VERBS (block, respond, trigger, exile)
 * 2. Focus on STRUCTURAL PATTERNS (X/X, "when X", "instead")
 * 3. Card names are just signals → domain mapping handled separately
 * 4. LLM should NOT reason about card effects
 */

import { IntentKind } from '../core/types.js';
import { 
  VerbBasedIntentDetector, 
  VerbBasedClassification,
  createVerbBasedDetector 
} from './verb-based-detector.js';

// ============================================================================
// TYPES
// ============================================================================

export interface VerbBasedLLMResult {
  /** Intents identified by LLM */
  llmIntents: Array<{ intent: IntentKind; confidence: number; reason: string }>;
  
  /** Intents from verb detector */
  detectorIntents: Array<{ intent: IntentKind; score: number; sources: string[] }>;
  
  /** Combined final intents */
  finalIntents: Array<{ intent: IntentKind; confidence: number; sources: string[] }>;
  
  /** Is this a compound query */
  isCompound: boolean;
  
  /** Execution order */
  executionOrder: IntentKind[];
  
  /** Verb detector analysis */
  verbAnalysis: VerbBasedClassification;
  
  /** Raw LLM response */
  rawResponse?: string;
  
  /** Processing time */
  processingTimeMs: number;
}

export interface VerbBasedLLMConfig {
  baseUrl: string;
  model: string;
  timeout: number;
  temperature: number;
  /** Use LLM at all, or just verb detection */
  useLLM: boolean;
  /** Weight for LLM results vs detector results */
  llmWeight: number;
  /** Minimum score to include intent */
  minIntentScore: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: VerbBasedLLMConfig = {
  baseUrl: 'http://localhost:11434',
  model: 'llama3.2:latest',
  timeout: 15000,
  temperature: 0.1,
  useLLM: true,
  llmWeight: 0.4,  // 40% LLM, 60% verb detector
  minIntentScore: 0.4
};

// ============================================================================
// VERB-BASED LLM PROMPT
// ============================================================================

/**
 * This prompt is designed to:
 * 1. NOT require card knowledge
 * 2. Focus on verbs and sentence structure
 * 3. Identify rule domains from action words
 */
const VERB_BASED_PROMPT = `You are a Magic: The Gathering question classifier. Your job is to identify which RULE DOMAINS are needed based on the VERBS and STRUCTURE of the question.

IMPORTANT: You do NOT need to know what specific cards do. Only identify patterns.

## RULE DOMAINS

- **CombatResolution**: Combat, blocking, attacking, damage assignment, P/T comparisons
- **StackTiming**: Stack, responding, priority, resolving, countering, timing
- **ZoneReplacement**: Zone changes, triggers, replacement effects, dying, exiling, blinking
- **CardInteraction**: Multiple cards interacting, continuous effects, layers
- **KeywordRules**: How a single keyword ability works
- **GeneralRules**: State-based actions, legend rule, turn structure

## VERB SIGNALS (What action words indicate)

**Combat verbs** → CombatResolution
- "blocks", "attacks", "deals damage", "fights", "assign damage"

**Stack verbs** → StackTiming  
- "respond", "resolve", "counter", "fizzle", "cast", "activate", "priority"

**Zone verbs** → ZoneReplacement
- "dies", "exile", "return", "blink", "flicker", "enter", "leave", "trigger", "sacrifice"

**Replacement signals** → ZoneReplacement
- "instead", "would", "if it would", "replacement"

**Interaction signals** → CardInteraction
- "interact", "affect", "together", "in play", "layer", "timestamp"

## STRUCTURAL PATTERNS

- **X/X** (like 5/5, 2/2) → CombatResolution (P/T values)
- **"when X"** or **"whenever"** → ZoneReplacement (triggers)
- **"instead"** → ZoneReplacement (replacement effect)
- **"in response"** → StackTiming
- **"how does X work"** → KeywordRules (usually)
- **CardA and CardB** (two card names) → CardInteraction

## CLASSIFICATION RULES

1. Look at the VERBS first - they tell you what domain
2. Look at STRUCTURAL PATTERNS second
3. If you see a card name, you DON'T need to know what it does
4. Multiple verbs from different domains = compound question
5. Only include domains with confidence ≥ 0.5

## EXAMPLES

Q: "What happens when a 5/5 blocks a 2/2?"
→ Verbs: "blocks" → CombatResolution
→ Pattern: "5/5", "2/2" → CombatResolution  
→ Result: [{ "intent": "CombatResolution", "confidence": 0.95 }]

Q: "Can I respond to the trigger before it resolves?"
→ Verbs: "respond", "resolves" → StackTiming
→ Verbs: "trigger" → ZoneReplacement
→ Result: [{ "intent": "StackTiming", "confidence": 0.9 }, { "intent": "ZoneReplacement", "confidence": 0.6 }]

Q: "Does the creature die if Humility is in play?"
→ Verbs: "die" → ZoneReplacement
→ Pattern: "in play" → CardInteraction (card mentioned)
→ Result: [{ "intent": "ZoneReplacement", "confidence": 0.8 }, { "intent": "CardInteraction", "confidence": 0.7 }]

Q: "What happens when Rest in Peace is out and a creature dies?"
→ Verbs: "dies" → ZoneReplacement
→ Pattern: "Rest in Peace" (card name) + zone verb → CardInteraction
→ Result: [{ "intent": "ZoneReplacement", "confidence": 0.95 }, { "intent": "CardInteraction", "confidence": 0.7 }]

Q: "How does flying work?"
→ Pattern: "how does X work" → KeywordRules
→ Result: [{ "intent": "KeywordRules", "confidence": 0.95 }]

## YOUR TASK

Analyze ONLY the verbs and structure. Do NOT reason about what cards do.

QUESTION: "{question}"

Respond with ONLY valid JSON:
{
  "intents": [
    { "intent": "DomainName", "confidence": 0.9, "reason": "verb/pattern explanation" }
  ],
  "verbs_detected": ["list", "of", "verbs"],
  "patterns_detected": ["list", "of", "patterns"]
}
`;

// ============================================================================
// VERB-BASED LLM CLASSIFIER
// ============================================================================

export class VerbBasedLLMClassifier {
  private config: VerbBasedLLMConfig;
  private detector: VerbBasedIntentDetector;
  private cache: Map<string, VerbBasedLLMResult> = new Map();
  
  constructor(config: Partial<VerbBasedLLMConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.detector = createVerbBasedDetector();
  }
  
  // --------------------------------------------------------------------------
  // MAIN CLASSIFICATION
  // --------------------------------------------------------------------------
  
  /**
   * Classify a question using verb-based detection + optional LLM
   */
  async classify(question: string): Promise<VerbBasedLLMResult> {
    const startTime = Date.now();
    
    // Check cache
    const cacheKey = question.toLowerCase().trim();
    if (this.cache.has(cacheKey)) {
      return { ...this.cache.get(cacheKey)!, processingTimeMs: 0 };
    }
    
    // Step 1: Run verb-based detector (fast, deterministic)
    const verbAnalysis = this.detector.detect(question);
    
    // Step 2: Optionally run LLM
    let llmIntents: Array<{ intent: IntentKind; confidence: number; reason: string }> = [];
    let rawResponse: string | undefined;
    
    if (this.config.useLLM) {
      try {
        const llmResult = await this.callLLM(question);
        llmIntents = llmResult.intents;
        rawResponse = llmResult.raw;
      } catch (error) {
        console.warn('LLM classification failed, using detector only:', error);
      }
    }
    
    // Step 3: Combine results
    const finalIntents = this.combineResults(verbAnalysis, llmIntents);
    
    // Step 4: Determine if compound
    const isCompound = finalIntents.filter(i => i.confidence >= 0.5).length > 1;
    
    // Step 5: Determine execution order
    const executionOrder = verbAnalysis.executionOrder;
    
    const result: VerbBasedLLMResult = {
      llmIntents,
      detectorIntents: verbAnalysis.recommendedIntents,
      finalIntents,
      isCompound,
      executionOrder,
      verbAnalysis,
      rawResponse,
      processingTimeMs: Date.now() - startTime
    };
    
    // Cache result
    this.cache.set(cacheKey, result);
    
    return result;
  }
  
  /**
   * Fast classification without LLM (verb detector only)
   */
  classifyFast(question: string): VerbBasedLLMResult {
    const startTime = Date.now();
    
    const verbAnalysis = this.detector.detect(question);
    
    return {
      llmIntents: [],
      detectorIntents: verbAnalysis.recommendedIntents,
      finalIntents: verbAnalysis.recommendedIntents.map(r => ({
        intent: r.intent,
        confidence: r.score,
        sources: r.sources
      })),
      isCompound: verbAnalysis.isCompound,
      executionOrder: verbAnalysis.executionOrder,
      verbAnalysis,
      processingTimeMs: Date.now() - startTime
    };
  }
  
  // --------------------------------------------------------------------------
  // LLM INTERACTION
  // --------------------------------------------------------------------------
  
  private async callLLM(question: string): Promise<{
    intents: Array<{ intent: IntentKind; confidence: number; reason: string }>;
    raw: string;
  }> {
    const prompt = VERB_BASED_PROMPT.replace('{question}', question);
    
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
      const raw = data.response || '';
      
      // Parse JSON response
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return { intents: [], raw };
      }
      
      const parsed = JSON.parse(jsonMatch[0]);
      const intents = (parsed.intents || [])
        .filter((i: any) => this.isValidIntent(i.intent) && i.confidence >= this.config.minIntentScore)
        .map((i: any) => ({
          intent: i.intent as IntentKind,
          confidence: Math.min(1, Math.max(0, i.confidence)),
          reason: i.reason || ''
        }));
      
      return { intents, raw };
      
    } finally {
      clearTimeout(timeoutId);
    }
  }
  
  // --------------------------------------------------------------------------
  // RESULT COMBINATION
  // --------------------------------------------------------------------------
  
  private combineResults(
    verbAnalysis: VerbBasedClassification,
    llmIntents: Array<{ intent: IntentKind; confidence: number; reason: string }>
  ): Array<{ intent: IntentKind; confidence: number; sources: string[] }> {
    const combined = new Map<IntentKind, { confidence: number; sources: string[] }>();
    
    // Add detector results (weighted by 1 - llmWeight)
    const detectorWeight = 1 - this.config.llmWeight;
    for (const rec of verbAnalysis.recommendedIntents) {
      combined.set(rec.intent, {
        confidence: rec.score * detectorWeight,
        sources: rec.sources
      });
    }
    
    // Add LLM results (weighted by llmWeight)
    for (const intent of llmIntents) {
      const existing = combined.get(intent.intent);
      if (existing) {
        existing.confidence += intent.confidence * this.config.llmWeight;
        existing.sources.push(`llm:${intent.reason}`);
      } else {
        combined.set(intent.intent, {
          confidence: intent.confidence * this.config.llmWeight,
          sources: [`llm:${intent.reason}`]
        });
      }
    }
    
    // Convert to array and sort
    return Array.from(combined.entries())
      .map(([intent, data]) => ({
        intent,
        confidence: Math.min(1, data.confidence),
        sources: data.sources
      }))
      .filter(i => i.confidence >= this.config.minIntentScore)
      .sort((a, b) => b.confidence - a.confidence);
  }
  
  // --------------------------------------------------------------------------
  // VALIDATION
  // --------------------------------------------------------------------------
  
  private isValidIntent(intent: string): boolean {
    const valid: IntentKind[] = [
      'CombatResolution', 'CardInteraction', 'KeywordRules', 'CardRules',
      'StackTiming', 'ZoneReplacement', 'GeneralRules', 'NonRules', 'Clarification'
    ];
    return valid.includes(intent as IntentKind);
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  updateConfig(config: Partial<VerbBasedLLMConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  getConfig(): VerbBasedLLMConfig {
    return { ...this.config };
  }
  
  getDetector(): VerbBasedIntentDetector {
    return this.detector;
  }
  
  clearCache(): void {
    this.cache.clear();
  }
  
  async isAvailable(): Promise<boolean> {
    if (!this.config.useLLM) return true;
    
    try {
      const response = await fetch(`${this.config.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(5000)
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createVerbBasedLLMClassifier(
  config?: Partial<VerbBasedLLMConfig>
): VerbBasedLLMClassifier {
  return new VerbBasedLLMClassifier(config);
}


