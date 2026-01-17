/**
 * Multi-Intent Semantic Classifier
 * 
 * CD18: Enhanced LLM classifier that supports multiple intents for compound queries.
 * Uses few-shot examples and structured JSON output for better accuracy.
 * 
 * Key improvements over single-intent classifier:
 * - Returns multiple intents with individual confidence scores
 * - Includes execution order hints for modular composition
 * - Few-shot examples for compound query patterns
 * - Chain-of-thought prompting for complex questions
 */

import { IntentKind, RuleTopic, AnalyzedQuestion } from '../core/types.js';
import { ModuleId, COMPOUND_PATTERNS } from '../modular/types.js';
import { 
  RoutingContextLoader, 
  createRoutingContextLoader,
  getRoutingContextLoader,
  DetectedSignals,
  InjectedContext
} from './context/index.js';

// ============================================================================
// TYPES
// ============================================================================

/**
 * A single intent classification with confidence and reasoning
 */
export interface ClassifiedIntent {
  /** The intent category */
  intent: IntentKind;
  
  /** Confidence score 0-1 */
  confidence: number;
  
  /** Reasoning for this classification */
  reason: string;
}

/**
 * Multi-intent classification result
 */
export interface MultiIntentClassification {
  /** All classified intents (sorted by confidence) */
  intents: ClassifiedIntent[];
  
  /** The primary (highest confidence) intent */
  primary: ClassifiedIntent;
  
  /** Whether this is a compound query */
  isCompound: boolean;
  
  /** Suggested execution order for modules */
  executionHint: IntentKind[];
  
  /** Detected compound pattern name */
  compoundPattern?: string;
  
  /** All relevant rule topics */
  topics: RuleTopic[];
  
  /** Overall confidence in the classification */
  overallConfidence: number;
  
  /** Chain-of-thought reasoning (if enabled) */
  chainOfThought?: string;
  
  /** Raw LLM response for debugging */
  rawResponse?: string;
  
  /** Processing time in ms */
  processingTimeMs: number;
}

/**
 * Configuration for multi-intent classifier
 */
export interface MultiIntentClassifierConfig {
  /** Ollama base URL */
  baseUrl: string;
  
  /** Model to use */
  model: string;
  
  /** Request timeout */
  timeout: number;
  
  /** Temperature (lower = more deterministic) */
  temperature: number;
  
  /** Minimum confidence to include an intent */
  minIntentConfidence: number;
  
  /** Maximum number of intents to return */
  maxIntents: number;
  
  /** Enable chain-of-thought prompting */
  enableChainOfThought: boolean;
  
  /** Enable few-shot examples */
  enableFewShot: boolean;
  
  /** Enable routing context injection */
  enableContextInjection: boolean;
  
  /** Use condensed routing hints (fewer tokens) */
  useCondensedContext: boolean;
  
  /** Minimum signals to trigger context injection */
  minSignalsForContext: number;
  
  /** Cache max size */
  cacheMaxSize: number;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: MultiIntentClassifierConfig = {
  baseUrl: 'http://localhost:11434',
  model: 'llama3.2:latest',
  timeout: 20000,
  temperature: 0.1,
  minIntentConfidence: 0.3, // Lowered from 0.4 to capture secondary intents
  maxIntents: 4,
  enableChainOfThought: true,
  enableFewShot: true,
  enableContextInjection: true,
  useCondensedContext: false,
  minSignalsForContext: 2,
  cacheMaxSize: 500
};

// ============================================================================
// MULTI-INTENT CLASSIFICATION PROMPT
// ============================================================================

const INTENT_DEFINITIONS = `
INTENT DEFINITIONS:
- CombatResolution: Combat damage, blocking, attacking, P/T interactions, combat keywords (first strike, deathtouch, trample, lifelink, double strike, menace)
- CardInteraction: Multiple cards interacting, layer system, continuous effects, timestamps, dependency
- KeywordRules: How a single keyword ability works in isolation (flying, hexproof, protection)
- CardRules: How a single specific card works
- StackTiming: Spell/ability timing, priority, responding, fizzle, split second, stack resolution order
- ZoneReplacement: Zone changes, blink/flicker, exile, replacement effects, persist, undying, dredge, death triggers
- GeneralRules: General game rules, state-based actions, turn structure, legend rule, layers in general
- NonRules: Lore, strategy, card prices, deck building, non-rules content
`;

const MULTI_INTENT_PROMPT = `You are an expert MTG rules classifier. Your task is to identify ALL relevant rule domains needed to answer a question.

IMPORTANT: Many MTG questions require knowledge from MULTIPLE rule domains. For example:
- Combat + Layers: "What happens when a 5/5 with trample blocks while Humility is in play?"
- Triggers + Replacement: "Does Blood Artist trigger if Rest in Peace is on the field?"
- Keywords + Combat: "How does deathtouch interact with first strike?"

${INTENT_DEFINITIONS}

{routing_context}

COMPOUND PATTERN HINTS:
- Combat + global enchantments (Humility, Dress Down) → needs CombatResolution + CardInteraction
- Death triggers + graveyard hate (Rest in Peace, Leyline) → needs ZoneReplacement + CardInteraction  
- Multiple keywords in combat → needs KeywordRules + CombatResolution
- Stack questions with triggers → needs StackTiming + ZoneReplacement
- Layer cards interacting (Blood Moon + Urborg) → needs CardInteraction + GeneralRules

CLASSIFICATION RULES:
1. Identify ALL rule domains that are relevant, not just the most obvious one
2. Assign confidence 0.0-1.0 to each relevant domain
3. Include domains with confidence ≥ 0.3 (primary intents ≥ 0.4, secondary candidates ≥ 0.3)
4. Provide execution order (which domain should be evaluated first)
5. If combat involves P/T modification or ability removal, include CardInteraction

CRITICAL REMINDERS:
- Card names (like "Rest in Peace", "Humility", "Urborg") suggest CONTEXT, not intent. 
  Use the RULES they invoke (replacement effects, layer system, etc.) to determine intent.
- A question mentioning a card name does NOT automatically mean CardInteraction.
  Example: "If Rest in Peace is in play, and I try to dredge, what happens?" 
  → This is ZoneReplacement (replacement effect), NOT CardInteraction.
- Power/Toughness notation (5/5, 2/2) indicates CombatResolution or CardInteraction.
- Keywords (deathtouch, trample, flying, hexproof) indicate KeywordRules or CombatResolution.

{chain_of_thought_instruction}

QUESTION: "{question}"

{few_shot_examples}

Respond with ONLY a valid JSON object in this EXACT format:
{
  "intents": [
    { "intent": "IntentName", "confidence": 0.95, "reason": "Brief explanation" },
    { "intent": "SecondIntent", "confidence": 0.85, "reason": "Brief explanation" }
  ],
  "executionHint": ["FirstIntent", "SecondIntent"],
  "compoundPattern": "pattern-name-if-applicable",
  "topics": ["topic1", "topic2"],
  "chainOfThought": "Step-by-step analysis if enabled"
}
`;

const CHAIN_OF_THOUGHT_INSTRUCTION = `
ANALYSIS STEPS (think through each - THIS IS REQUIRED):
1. What cards or keywords are mentioned?
2. Is this about combat? If yes, are there any effects that modify combat?
3. Are there continuous effects (Humility, Blood Moon, etc.)?
4. Are there triggers or replacement effects?
5. Is timing/stack order important?
6. What rule domains are needed to fully answer this?

CRITICAL: Before returning your classification, you MUST explain how you derived each intent from the question. 
Show your reasoning step-by-step. This is REQUIRED, not optional.
`;

const NO_CHAIN_OF_THOUGHT = '';

// ============================================================================
// FEW-SHOT EXAMPLES
// ============================================================================

const FEW_SHOT_EXAMPLES = `
EXAMPLES:

Q: "What happens when a 5/5 with trample is blocked by a 2/2 with deathtouch?"
Thought: This question mentions:
- Power/Toughness (5/5, 2/2) → triggers CombatResolution per Power/Toughness routing
- Keywords (trample, deathtouch) → triggers KeywordRules per Keyword Abilities routing
- Blocking scenario → confirms CombatResolution needed
→ Routing to CombatResolution (primary) and KeywordRules (secondary) because keywords affect damage assignment in combat
{
  "intents": [
    { "intent": "CombatResolution", "confidence": 0.95, "reason": "Combat scenario with P/T and blocking" },
    { "intent": "KeywordRules", "confidence": 0.85, "reason": "Trample and deathtouch keyword interaction" }
  ],
  "executionHint": ["KeywordRules", "CombatResolution"],
  "compoundPattern": "keyword-conflict",
  "topics": ["combat", "keywords"],
  "chainOfThought": "Keywords affect damage assignment, so evaluate keyword rules first, then resolve combat"
}

Q: "A 5/5 creature with trample is blocked by a 2/2 with deathtouch. How is damage assigned?"
Thought: This question explicitly asks about damage assignment with:
- Power/Toughness values (5/5, 2/2) → CombatResolution
- Keywords (trample, deathtouch) → KeywordRules
- "How is damage assigned" → explicit combat damage question
→ Both domains required: KeywordRules to understand how trample and deathtouch work, CombatResolution to apply damage assignment rules
{
  "intents": [
    { "intent": "CombatResolution", "confidence": 0.98, "reason": "Explicit damage assignment question with P/T values" },
    { "intent": "KeywordRules", "confidence": 0.90, "reason": "Trample and deathtouch keywords affect damage assignment" }
  ],
  "executionHint": ["KeywordRules", "CombatResolution"],
  "compoundPattern": "combat-with-keywords",
  "topics": ["combat", "keywords", "damage-assignment"],
  "chainOfThought": "Deathtouch makes any damage lethal. Trample allows excess damage to player. Must understand keyword mechanics first, then apply combat damage assignment rules. Result: assign 1 damage to blocker (lethal due to deathtouch), 4 tramples over to player"
}

Q: "What happens when a 5/5 with trample is blocked by a 2/2 while Humility is on the battlefield?"
{
  "intents": [
    { "intent": "CardInteraction", "confidence": 0.95, "reason": "Humility affects P/T via layer system" },
    { "intent": "CombatResolution", "confidence": 0.90, "reason": "Combat scenario with blocking" }
  ],
  "executionHint": ["CardInteraction", "CombatResolution"],
  "compoundPattern": "combat-with-layers",
  "topics": ["combat", "layers", "continuous"],
  "chainOfThought": "Humility sets P/T to 1/1 and removes abilities. Must apply layers first, then resolve combat with modified stats"
}

Q: "Does Blood Artist trigger if Rest in Peace is on the battlefield?"
{
  "intents": [
    { "intent": "ZoneReplacement", "confidence": 0.95, "reason": "Rest in Peace creates replacement effect for graveyard" },
    { "intent": "CardInteraction", "confidence": 0.85, "reason": "Two cards interacting" }
  ],
  "executionHint": ["ZoneReplacement", "CardInteraction"],
  "compoundPattern": "trigger-with-replacement",
  "topics": ["replacement", "triggers", "zone-move"],
  "chainOfThought": "RIP replaces going to graveyard with exile. Blood Artist triggers on 'dies' which means going to graveyard. If creature never goes to graveyard, it doesn't die for trigger purposes"
}

Q: "How do Blood Moon and Urborg, Tomb of Yawgmoth interact?"
{
  "intents": [
    { "intent": "CardInteraction", "confidence": 0.95, "reason": "Two layer-affecting cards interacting" },
    { "intent": "GeneralRules", "confidence": 0.70, "reason": "Requires understanding of layer system and timestamps" }
  ],
  "executionHint": ["GeneralRules", "CardInteraction"],
  "compoundPattern": "layers-interaction",
  "topics": ["layers", "continuous", "mana"],
  "chainOfThought": "Both apply in layer 4. Blood Moon makes nonbasics Mountains. Urborg makes all lands Swamps. Timestamp and dependency determine final result"
}

Q: "How does flying work?"
{
  "intents": [
    { "intent": "KeywordRules", "confidence": 0.98, "reason": "Simple single-keyword question" }
  ],
  "executionHint": ["KeywordRules"],
  "topics": ["keywords"],
  "chainOfThought": "Simple keyword rules question, no interaction or combat scenario"
}

Q: "Can I respond to a triggered ability before it resolves?"
Thought: This question mentions:
- Stack/timing language ("respond", "resolves") → triggers StackTiming per Stack/Timing routing
- Triggered ability context → confirms StackTiming needed
→ Routing to StackTiming (single intent) because this is purely about stack mechanics and priority
{
  "intents": [
    { "intent": "StackTiming", "confidence": 0.95, "reason": "Question about responding to abilities on stack" }
  ],
  "executionHint": ["StackTiming"],
  "topics": ["stack", "timing", "triggers"],
  "chainOfThought": "Stack and priority question - triggered abilities use the stack and can be responded to"
}

Q: "What happens if I flicker a creature with persist that has a -1/-1 counter?"
{
  "intents": [
    { "intent": "ZoneReplacement", "confidence": 0.95, "reason": "Flickering involves zone transitions" },
    { "intent": "CardInteraction", "confidence": 0.75, "reason": "Persist interacts with counters and zone changes" }
  ],
  "executionHint": ["ZoneReplacement", "CardInteraction"],
  "compoundPattern": "etb-with-blink",
  "topics": ["zone-move", "triggers", "replacement"],
  "chainOfThought": "Flickering exiles then returns. Creature returns as new object without counters. Persist only cares about counters when it dies, not when it enters"
}

Q: "How does a creature with deathtouch and first strike work in combat?"
Thought: This question mentions:
- Two combat keywords (deathtouch, first strike) → triggers KeywordRules per Keyword Abilities routing
- Combat context ("work in combat") → triggers CombatResolution per combat routing
→ Routing to KeywordRules (first, to understand keyword mechanics) and CombatResolution (second, to apply in combat)
{
  "intents": [
    { "intent": "CombatResolution", "confidence": 0.90, "reason": "Combat scenario" },
    { "intent": "KeywordRules", "confidence": 0.90, "reason": "Multiple keyword interaction" }
  ],
  "executionHint": ["KeywordRules", "CombatResolution"],
  "compoundPattern": "keyword-conflict",
  "topics": ["combat", "keywords"],
  "chainOfThought": "First strike creates separate damage step. Deathtouch makes any damage lethal. Combined: creature deals lethal damage before normal damage step"
}

NEGATIVE EXAMPLES (what NOT to do):

Q: "If Rest in Peace is in play, and I try to dredge, what happens?"
WRONG: { "intents": [{ "intent": "CardInteraction", "confidence": 0.95 }] }
CORRECT: {
  "intents": [
    { "intent": "ZoneReplacement", "confidence": 0.95, "reason": "Rest in Peace creates replacement effect that prevents cards from going to graveyard" },
    { "intent": "ZoneReplacement", "confidence": 0.85, "reason": "Dredge is a replacement effect for drawing" }
  ],
  "executionHint": ["ZoneReplacement"],
  "compoundPattern": "replacement-interaction",
  "topics": ["replacement", "zone-move"],
  "chainOfThought": "Rest in Peace replaces 'goes to graveyard' with 'exiled instead'. Dredge replaces 'draw a card' with 'put card from graveyard into hand'. These are replacement effects, not card interactions. The question is about replacement effect interaction, not card-to-card interaction."
}
NOTE: Card names suggest context, not intent. Use the RULES they invoke.

Q: "What happens if a card would go to the graveyard while Rest in Peace is on the battlefield?"
WRONG: { "intents": [{ "intent": "CardInteraction", "confidence": 0.90 }] }
CORRECT: {
  "intents": [
    { "intent": "ZoneReplacement", "confidence": 0.95, "reason": "Question about replacement effect (would go to graveyard → exiled instead)" }
  ],
  "executionHint": ["ZoneReplacement"],
  "topics": ["replacement", "zone-move"],
  "chainOfThought": "Rest in Peace creates a replacement effect. The question is about what happens when a card would go to graveyard. This is ZoneReplacement, not CardInteraction, because we're asking about the replacement effect mechanism, not how two cards interact."
}

NOW CLASSIFY THIS QUESTION:
`;

const NO_FEW_SHOT = '';

// ============================================================================
// MULTI-INTENT CLASSIFIER CLASS
// ============================================================================

export class MultiIntentClassifier {
  private config: MultiIntentClassifierConfig;
  private cache: Map<string, MultiIntentClassification> = new Map();
  private contextLoader: RoutingContextLoader;
  
  constructor(config: Partial<MultiIntentClassifierConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    // Use singleton loader to ensure dictionary is loaded once and reused
    this.contextLoader = getRoutingContextLoader({
      enabled: this.config.enableContextInjection,
      useCondensedHints: this.config.useCondensedContext,
      minSignalsForInjection: this.config.minSignalsForContext
    });
  }
  
  // --------------------------------------------------------------------------
  // MAIN CLASSIFICATION METHOD
  // --------------------------------------------------------------------------
  
  /**
   * Classify a question into multiple intents
   */
  async classify(
    question: string,
    analysis?: AnalyzedQuestion
  ): Promise<MultiIntentClassification> {
    const startTime = Date.now();
    
    // Check cache
    const cacheKey = question.toLowerCase().trim();
    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey)!;
      return { ...cached, processingTimeMs: 0 };
    }
    
    try {
      // Build the prompt
      const prompt = this.buildPrompt(question);
      
      // Call Ollama
      const response = await this.callOllama(prompt);
      
      // Parse the response
      const classification = this.parseResponse(response, startTime);
      
      // Validate and enhance
      const enhanced = this.enhanceClassification(classification, analysis);
      
      // Cache result
      this.cacheResult(cacheKey, enhanced);
      
      return enhanced;
      
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      console.error('[MultiIntentClassifier] Classification failed:', errorMsg);
      console.error('[MultiIntentClassifier] Question was:', question);
      console.error('[MultiIntentClassifier] Stack trace:', error instanceof Error ? error.stack : 'N/A');
      return this.createFallbackClassification(question, startTime, error);
    }
  }
  
  /**
   * Quick classification without chain-of-thought (faster)
   */
  async classifyFast(question: string): Promise<MultiIntentClassification> {
    const originalCoT = this.config.enableChainOfThought;
    const originalFewShot = this.config.enableFewShot;
    
    this.config.enableChainOfThought = false;
    this.config.enableFewShot = false;
    
    try {
      return await this.classify(question);
    } finally {
      this.config.enableChainOfThought = originalCoT;
      this.config.enableFewShot = originalFewShot;
    }
  }
  
  // --------------------------------------------------------------------------
  // PROMPT BUILDING
  // --------------------------------------------------------------------------
  
  /**
   * Pre-parse signals from question to extract potential intent domains
   * This optimization pre-labels potential intent domains before sending to LLM
   */
  private preParseSignals(question: string): {
    detectedSignals: string[];
    potentialIntents: IntentKind[];
    signalHints: string;
  } {
    const signals = this.contextLoader.detectSignals(question);
    const detectedSignals: string[] = [];
    const potentialIntents: IntentKind[] = [];
    
    if (signals.hasPowerToughness) {
      detectedSignals.push('Power/Toughness (X/X)');
      potentialIntents.push('CombatResolution');
    }
    
    if (signals.hasKeywords.length > 0) {
      detectedSignals.push(`Keywords: ${signals.hasKeywords.join(', ')}`);
      potentialIntents.push('KeywordRules');
      if (signals.hasPowerToughness) {
        potentialIntents.push('CombatResolution');
      }
    }
    
    if (signals.hasStackLanguage) {
      detectedSignals.push('Stack/timing language');
      potentialIntents.push('StackTiming');
    }
    
    if (signals.hasReplacementLanguage) {
      detectedSignals.push('Replacement effect language');
      potentialIntents.push('ZoneReplacement');
    }
    
    if (signals.hasLayerCards) {
      detectedSignals.push('Layer-affecting cards detected');
      potentialIntents.push('CardInteraction');
    }
    
    if (signals.hasZoneLanguage) {
      detectedSignals.push('Zone transition language');
      potentialIntents.push('ZoneReplacement');
    }
    
    if (signals.hasTriggerLanguage) {
      detectedSignals.push('Trigger language');
      potentialIntents.push('StackTiming');
      if (signals.hasReplacementLanguage || signals.hasZoneLanguage) {
        potentialIntents.push('ZoneReplacement');
      }
    }
    
    // Remove duplicates
    const uniqueIntents = Array.from(new Set(potentialIntents));
    
    const signalHints = detectedSignals.length > 0
      ? `\n\n## PRE-PARSED SIGNALS\nDetected signals: ${detectedSignals.join('; ')}\nPotential intent domains: ${uniqueIntents.join(', ')}\nNote: These are hints from signal detection. Use your judgment to confirm or refine these classifications.\n`
      : '';
    
    return {
      detectedSignals,
      potentialIntents: uniqueIntents,
      signalHints
    };
  }
  
  /**
   * Build the classification prompt
   */
  private buildPrompt(question: string): string {
    const cotInstruction = this.config.enableChainOfThought 
      ? CHAIN_OF_THOUGHT_INSTRUCTION 
      : NO_CHAIN_OF_THOUGHT;
    
    const fewShotExamples = this.config.enableFewShot 
      ? FEW_SHOT_EXAMPLES 
      : NO_FEW_SHOT;
    
    // Pre-parse signals for optimization
    const preParsed = this.preParseSignals(question);
    
    // Get routing context if enabled and signals detected
    let routingContext = '';
    if (this.config.enableContextInjection) {
      const injected = this.contextLoader.getContext(question);
      if (injected.wasInjected) {
        routingContext = `\n\n---\n## ROUTING CONTEXT\n${injected.content}\n---\n`;
      }
    }
    
    // Combine pre-parsed signals with routing context
    const combinedContext = preParsed.signalHints + routingContext;
    
    const prompt = MULTI_INTENT_PROMPT
      .replace('{chain_of_thought_instruction}', cotInstruction)
      .replace('{few_shot_examples}', fewShotExamples)
      .replace('{question}', question)
      .replace('{routing_context}', combinedContext);
    
    // Log the actual prompt sent to LLM for debugging
    if (process.env.DEBUG_LLM_PROMPTS === 'true') {
      console.log('[MultiIntentClassifier] Full prompt sent to LLM:');
      console.log('='.repeat(80));
      console.log(prompt);
      console.log('='.repeat(80));
      console.log(`Prompt length: ${prompt.length} characters`);
      console.log(`INTENT_DEFINITIONS included: ${prompt.includes('INTENT DEFINITIONS')}`);
      console.log(`Pre-parsed signals: ${preParsed.detectedSignals.length} signals detected`);
      console.log(`Potential intents from signals: ${preParsed.potentialIntents.join(', ')}`);
      console.log(`Routing context included: ${routingContext.length > 0}`);
      console.log(`Few-shot examples included: ${fewShotExamples.length > 0}`);
      console.log(`Chain-of-thought included: ${cotInstruction.length > 0}`);
    }
    
    return prompt;
  }
  
  // --------------------------------------------------------------------------
  // OLLAMA INTERACTION
  // --------------------------------------------------------------------------
  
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
            num_predict: 1000
          }
        }),
        signal: controller.signal
      });
      
      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Unknown error');
        console.error(`[MultiIntentClassifier] Ollama API error ${response.status}:`, errorText);
        throw new Error(`Ollama returned ${response.status}: ${errorText}`);
      }
      
      const data = await response.json();
      const llmResponse = data.response || '';
      
      // Log raw LLM response for debugging
      if (process.env.DEBUG_LLM_RESPONSES === 'true') {
        console.log('[MultiIntentClassifier] Raw LLM response:');
        console.log('='.repeat(80));
        console.log(llmResponse);
        console.log('='.repeat(80));
        console.log(`Response length: ${llmResponse.length} characters`);
        console.log(`Contains JSON: ${/\{[\s\S]*\}/.test(llmResponse)}`);
      }
      
      return llmResponse;
      
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        console.error('[MultiIntentClassifier] LLM call timed out after', this.config.timeout, 'ms');
        throw new Error(`LLM classification timed out after ${this.config.timeout}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  
  // --------------------------------------------------------------------------
  // RESPONSE PARSING
  // --------------------------------------------------------------------------
  
  /**
   * Parse LLM response into structured classification
   */
  private parseResponse(
    response: string,
    startTime: number
  ): MultiIntentClassification {
    const processingTimeMs = Date.now() - startTime;
    
    // Try to extract JSON from response
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.error('[MultiIntentClassifier] No JSON found in response. Full response:');
      console.error(response.substring(0, 500));
      throw new Error('No JSON found in LLM response. Response may be malformed or truncated.');
    }
    
    let parsed: any;
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch (e) {
      // Try to fix common JSON issues
      const fixed = this.fixJson(jsonMatch[0]);
      try {
        parsed = JSON.parse(fixed);
      } catch (e2) {
        console.error('[MultiIntentClassifier] Failed to parse JSON even after fixing. Original:', jsonMatch[0].substring(0, 200));
        throw new Error(`Failed to parse LLM JSON response: ${e instanceof Error ? e.message : 'Unknown error'}`);
      }
    }
    
    // Validate structure
    if (!parsed || typeof parsed !== 'object') {
      console.error('[MultiIntentClassifier] Parsed response is not an object:', parsed);
      throw new Error('LLM response is not a valid JSON object');
    }
    
    // Validate and transform
    const intents: ClassifiedIntent[] = [];
    
    if (Array.isArray(parsed.intents)) {
      for (const item of parsed.intents) {
        if (this.isValidIntent(item.intent) && typeof item.confidence === 'number') {
          // Use lower threshold: primary intents ≥ 0.4, secondary candidates ≥ 0.3
          const threshold = intents.length === 0 ? 0.4 : this.config.minIntentConfidence;
          if (item.confidence >= threshold) {
            intents.push({
              intent: item.intent as IntentKind,
              confidence: Math.min(1, Math.max(0, item.confidence)),
              reason: item.reason || ''
            });
          }
        } else {
          // Log invalid intent entries for debugging
          if (process.env.DEBUG_LLM_RESPONSES === 'true') {
            console.warn('[MultiIntentClassifier] Skipping invalid intent entry:', item);
          }
        }
      }
    } else {
      console.warn('[MultiIntentClassifier] Response missing "intents" array. Response:', JSON.stringify(parsed).substring(0, 200));
    }
    
    // Validate we have at least one intent
    if (intents.length === 0) {
      console.error('[MultiIntentClassifier] No valid intents found after parsing. Parsed:', JSON.stringify(parsed).substring(0, 300));
      throw new Error('LLM response contains no valid intents');
    }
    
    // Sort by confidence
    intents.sort((a, b) => b.confidence - a.confidence);
    
    // Limit to max intents
    const limitedIntents = intents.slice(0, this.config.maxIntents);
    
    // Determine if compound
    const isCompound = limitedIntents.length > 1;
    
    // Parse execution hint
    let executionHint: IntentKind[] = [];
    if (Array.isArray(parsed.executionHint)) {
      executionHint = parsed.executionHint
        .filter((i: string) => this.isValidIntent(i)) as IntentKind[];
    }
    
    // If no execution hint, use confidence order
    if (executionHint.length === 0) {
      executionHint = limitedIntents.map(i => i.intent);
    }
    
    // Parse topics
    const topics: RuleTopic[] = [];
    if (Array.isArray(parsed.topics)) {
      for (const t of parsed.topics) {
        if (this.isValidTopic(t)) {
          topics.push(t as RuleTopic);
        }
      }
    }
    
    // Calculate overall confidence
    const overallConfidence = limitedIntents.length > 0
      ? limitedIntents.reduce((sum, i) => sum + i.confidence, 0) / limitedIntents.length
      : 0.5;
    
    // Log validation results for debugging
    if (process.env.DEBUG_LLM_RESPONSES === 'true') {
      console.log('[MultiIntentClassifier] Parsed classification:');
      console.log(`  Intents: ${limitedIntents.length} (${limitedIntents.map(i => `${i.intent}:${i.confidence.toFixed(2)}`).join(', ')})`);
      console.log(`  Is Compound: ${isCompound}`);
      console.log(`  Execution Hint: ${executionHint.join(' → ')}`);
      console.log(`  Overall Confidence: ${overallConfidence.toFixed(2)}`);
      console.log(`  Chain of Thought Present: ${!!parsed.chainOfThought}`);
    }
    
    return {
      intents: limitedIntents,
      primary: limitedIntents[0] || { intent: 'GeneralRules', confidence: 0.5, reason: 'Fallback' },
      isCompound,
      executionHint,
      compoundPattern: parsed.compoundPattern,
      topics,
      overallConfidence,
      chainOfThought: parsed.chainOfThought,
      rawResponse: response,
      processingTimeMs
    };
  }
  
  /**
   * Fix common JSON formatting issues from LLM
   */
  private fixJson(json: string): string {
    return json
      // Remove trailing commas
      .replace(/,\s*}/g, '}')
      .replace(/,\s*]/g, ']')
      // Fix unquoted keys
      .replace(/(\w+):/g, '"$1":')
      // Remove duplicate quotes
      .replace(/""+/g, '"');
  }
  
  // --------------------------------------------------------------------------
  // ENHANCEMENT
  // --------------------------------------------------------------------------
  
  /**
   * Enhance classification with additional signals
   */
  private enhanceClassification(
    classification: MultiIntentClassification,
    analysis?: AnalyzedQuestion
  ): MultiIntentClassification {
    const enhanced = { ...classification };
    
    // Detect compound pattern if not already set
    if (!enhanced.compoundPattern && analysis) {
      for (const pattern of COMPOUND_PATTERNS) {
        if (pattern.detect(analysis)) {
          enhanced.compoundPattern = pattern.id;
          enhanced.isCompound = true;
          
          // Add any missing intents from the pattern
          const patternIntents = this.getIntentsForPattern(pattern.id);
          for (const intent of patternIntents) {
            if (!enhanced.intents.some(i => i.intent === intent)) {
              enhanced.intents.push({
                intent,
                confidence: 0.6,
                reason: `Added from compound pattern: ${pattern.id}`
              });
            }
          }
          break;
        }
      }
    }
    
    // Re-sort after enhancement
    enhanced.intents.sort((a, b) => b.confidence - a.confidence);
    enhanced.primary = enhanced.intents[0] || enhanced.primary;
    
    return enhanced;
  }
  
  /**
   * Get intents associated with a compound pattern
   */
  private getIntentsForPattern(patternId: string): IntentKind[] {
    const patternIntentMap: Record<string, IntentKind[]> = {
      'combat-with-layers': ['CombatResolution', 'CardInteraction'],
      'trigger-with-replacement': ['ZoneReplacement', 'CardInteraction'],
      'keyword-conflict': ['KeywordRules', 'CombatResolution'],
      'stack-with-triggers': ['StackTiming', 'ZoneReplacement'],
      'etb-with-blink': ['ZoneReplacement', 'CardInteraction'],
      'layers-interaction': ['CardInteraction', 'GeneralRules']
    };
    
    return patternIntentMap[patternId] || [];
  }
  
  // --------------------------------------------------------------------------
  // FALLBACK
  // --------------------------------------------------------------------------
  
  /**
   * Create fallback classification on error
   */
  private createFallbackClassification(
    question: string,
    startTime: number,
    error: unknown
  ): MultiIntentClassification {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.warn('[MultiIntentClassifier] Using fallback classification due to error:', errorMsg);
    console.warn('[MultiIntentClassifier] Fallback reason: LLM failed - empty/invalid/missing JSON or timeout');
    
    // Basic heuristic fallback
    const lowerQ = question.toLowerCase();
    
    let primaryIntent: IntentKind = 'GeneralRules';
    let confidence = 0.4;
    
    if (/block|attack|combat|damage|\/\d+/.test(lowerQ)) {
      primaryIntent = 'CombatResolution';
      confidence = 0.6;
    } else if (/stack|respond|priority|resolve/.test(lowerQ)) {
      primaryIntent = 'StackTiming';
      confidence = 0.6;
    } else if (/interact|together|and.*and/.test(lowerQ)) {
      primaryIntent = 'CardInteraction';
      confidence = 0.5;
    }
    
    return {
      intents: [{ intent: primaryIntent, confidence, reason: `Fallback classification (LLM error: ${errorMsg})` }],
      primary: { intent: primaryIntent, confidence, reason: `Fallback classification (LLM error: ${errorMsg})` },
      isCompound: false,
      executionHint: [primaryIntent],
      topics: [],
      overallConfidence: confidence,
      rawResponse: error instanceof Error ? error.message : 'Unknown error',
      processingTimeMs: Date.now() - startTime
    };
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
  
  private isValidTopic(topic: string): boolean {
    const valid: RuleTopic[] = [
      'combat', 'continuous', 'layers', 'stack', 'timing', 'triggers',
      'replacement', 'zone-move', 'targeting', 'state-based', 'keywords',
      'costs', 'mana', 'turn-structure'
    ];
    return valid.includes(topic as RuleTopic);
  }
  
  // --------------------------------------------------------------------------
  // CACHE
  // --------------------------------------------------------------------------
  
  private cacheResult(key: string, classification: MultiIntentClassification): void {
    if (this.cache.size >= this.config.cacheMaxSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, classification);
  }
  
  clearCache(): void {
    this.cache.clear();
  }
  
  // --------------------------------------------------------------------------
  // AVAILABILITY CHECK
  // --------------------------------------------------------------------------
  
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
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  updateConfig(config: Partial<MultiIntentClassifierConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  getConfig(): MultiIntentClassifierConfig {
    return { ...this.config };
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createMultiIntentClassifier(
  config?: Partial<MultiIntentClassifierConfig>
): MultiIntentClassifier {
  return new MultiIntentClassifier(config);
}

// ============================================================================
// ADAPTER: Convert MultiIntentClassification to MultiIntentResult
// ============================================================================

import { MultiIntentResult, ScoredModuleIntent, MultiIntentTraceEntry } from '../modular/types.js';

/**
 * Convert LLM classification to modular system format
 */
export function toMultiIntentResult(
  classification: MultiIntentClassification,
  analysis: AnalyzedQuestion
): MultiIntentResult {
  const intents: ScoredModuleIntent[] = classification.intents.map((ci, index) => ({
    intent: ci.intent,
    confidence: ci.confidence,
    reasons: [ci.reason],
    priority: index + 1
  }));
  
  const trace: MultiIntentTraceEntry[] = [
    {
      step: 'semantic-classification',
      result: `Classified ${classification.intents.length} intent(s)`,
      details: {
        isCompound: classification.isCompound,
        compoundPattern: classification.compoundPattern,
        chainOfThought: classification.chainOfThought
      },
      timestamp: Date.now()
    }
  ];
  
  return {
    intents,
    primary: intents[0] || {
      intent: 'GeneralRules',
      confidence: 0.5,
      reasons: ['Fallback'],
      priority: 1
    },
    isCompound: classification.isCompound,
    compoundPattern: classification.compoundPattern,
    executionOrder: classification.executionHint,
    analysis,
    trace
  };
}
