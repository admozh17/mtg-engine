/**
 * Fast Local Router
 * 
 * CD23: Fast local model routing with confidence-based fallback.
 * 
 * Uses a lightweight local model for fast intent detection,
 * with automatic fallback to more capable models when confidence is low.
 */

import { IntentKind, AnalyzedQuestion } from '../core/types';
import {
  ModuleId,
  MultiIntentResult,
  ScoredModuleIntent,
  INTENT_TO_MODULE
} from './types';
import { getProfiler } from '../performance/profiler';
import { getLLMCache } from '../performance/llm-cache';

// ============================================================================
// CONFIGURATION
// ============================================================================

export interface LocalRouterConfig {
  /** Local model endpoint (e.g., Ollama) */
  localModelUrl: string;
  
  /** Model name for local routing */
  localModelName: string;
  
  /** Confidence threshold for using local result */
  confidenceThreshold: number;
  
  /** Fallback model URL (e.g., OpenAI, Claude) */
  fallbackModelUrl?: string;
  
  /** Fallback model name */
  fallbackModelName?: string;
  
  /** Enable caching of routing decisions */
  enableCache: boolean;
  
  /** Timeout for local model (ms) */
  localTimeoutMs: number;
  
  /** Enable profiling */
  enableProfiling: boolean;
  
  /** Debug mode */
  debug: boolean;
}

const DEFAULT_CONFIG: LocalRouterConfig = {
  localModelUrl: 'http://localhost:11434',
  localModelName: 'phi',  // Fast, lightweight model
  confidenceThreshold: 0.65,
  enableCache: true,
  localTimeoutMs: 3000,
  enableProfiling: true,
  debug: false
};

// ============================================================================
// ROUTING PROMPT TEMPLATES
// ============================================================================

const ROUTING_SYSTEM_PROMPT = `You are an expert Magic: The Gathering rules classifier. 
Your job is to identify which rule modules are needed to answer a question.

Available modules:
- CombatResolution: Combat damage, blocking, attacking
- ContinuousEffects: Layer system, P/T modifications, type changes (Humility, Blood Moon)
- KeywordProcessor: Keyword abilities (flying, deathtouch, trample, etc.)
- StateBasedActions: Death, legend rule, +1/+1 counter interactions
- StackTiming: Stack mechanics, priority, responses
- ZoneTransitions: Zone changes, replacement effects (Rest in Peace, graveyard)
- ManaSystem: Mana production, costs

Respond with ONLY a JSON object containing:
- modules: array of module names needed
- confidence: number 0-1 indicating certainty
- primary: the most important module

Example response:
{"modules":["CombatResolution","KeywordProcessor"],"confidence":0.9,"primary":"CombatResolution"}`;

const ROUTING_PROMPT_TEMPLATE = `Classify this MTG rules question:
"{question}"

Cards mentioned: {cards}
Keywords detected: {keywords}

Respond with JSON only.`;

// ============================================================================
// LOCAL ROUTER
// ============================================================================

export class LocalRouter {
  private config: LocalRouterConfig;
  
  constructor(config: Partial<LocalRouterConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }
  
  /**
   * Route a question using the local model
   */
  async route(
    question: string,
    analysis: AnalyzedQuestion
  ): Promise<{
    modules: ModuleId[];
    confidence: number;
    primary: ModuleId;
    usedFallback: boolean;
    timeMs: number;
  }> {
    const startTime = performance.now();
    const profiler = this.config.enableProfiling ? getProfiler() : null;
    const timerId = profiler?.startTimer('LocalRouter.route');
    
    // Check cache first
    if (this.config.enableCache) {
      const cached = await this.checkCache(question);
      if (cached) {
        if (timerId) profiler?.endTimer(timerId);
        return {
          ...cached,
          usedFallback: false,
          timeMs: performance.now() - startTime
        };
      }
    }
    
    // Try fast symbolic routing first (no LLM needed)
    const symbolicResult = this.trySymbolicRouting(question, analysis);
    if (symbolicResult.confidence >= this.config.confidenceThreshold) {
      if (timerId) profiler?.endTimer(timerId);
      
      if (this.config.enableCache) {
        await this.cacheResult(question, symbolicResult);
      }
      
      return {
        ...symbolicResult,
        usedFallback: false,
        timeMs: performance.now() - startTime
      };
    }
    
    // Try local model
    try {
      const localResult = await this.routeWithLocalModel(question, analysis);
      
      if (localResult.confidence >= this.config.confidenceThreshold) {
        if (timerId) profiler?.endTimer(timerId);
        
        if (this.config.enableCache) {
          await this.cacheResult(question, localResult);
        }
        
        return {
          ...localResult,
          usedFallback: false,
          timeMs: performance.now() - startTime
        };
      }
      
      // Confidence too low, use fallback if available
      if (this.config.fallbackModelUrl) {
        const fallbackResult = await this.routeWithFallback(question, analysis);
        if (timerId) profiler?.endTimer(timerId);
        
        return {
          ...fallbackResult,
          usedFallback: true,
          timeMs: performance.now() - startTime
        };
      }
      
      // No fallback, use local result anyway
      if (timerId) profiler?.endTimer(timerId);
      return {
        ...localResult,
        usedFallback: false,
        timeMs: performance.now() - startTime
      };
      
    } catch (error) {
      if (this.config.debug) {
        console.error('[LocalRouter] Error:', error);
      }
      
      // Fall back to symbolic result
      if (timerId) profiler?.endTimer(timerId);
      return {
        ...symbolicResult,
        usedFallback: false,
        timeMs: performance.now() - startTime
      };
    }
  }
  
  /**
   * Fast symbolic routing without LLM
   */
  private trySymbolicRouting(
    question: string,
    analysis: AnalyzedQuestion
  ): { modules: ModuleId[]; confidence: number; primary: ModuleId } {
    const text = analysis.normalizedText;
    const modules: ModuleId[] = [];
    let confidence = 0;
    
    // Combat detection (high confidence)
    if (/\b(block(s|ed|ing)?|attack(s|ed|ing)?|combat|fight(s|ing)?|damage.*creature)\b/i.test(text)) {
      modules.push('CombatResolution');
      confidence = Math.max(confidence, 0.85);
    }
    
    // Layer/continuous effects detection
    const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 
                       'dress down', 'dryad', 'godhead', "painter's servant"];
    if (layerCards.some(c => text.includes(c))) {
      modules.push('ContinuousEffects');
      confidence = Math.max(confidence, 0.9);
    }
    
    // Keyword detection
    const combatKeywords = ['deathtouch', 'trample', 'first strike', 'double strike',
                           'flying', 'reach', 'lifelink', 'vigilance', 'menace'];
    if (analysis.keywords.some(k => combatKeywords.includes(k.toLowerCase()))) {
      modules.push('KeywordProcessor');
      confidence = Math.max(confidence, 0.8);
    }
    
    // State-based actions
    if (/\b(die|dies|death|destroy|lethal|legend rule)\b/i.test(text)) {
      modules.push('StateBasedActions');
      confidence = Math.max(confidence, 0.75);
    }
    
    // Stack/timing
    if (/\b(stack|response|priority|counter|resolve)\b/i.test(text)) {
      modules.push('StackTiming');
      confidence = Math.max(confidence, 0.8);
    }
    
    // Zone transitions
    if (/\b(graveyard|exile|hand|library|dies|discard)\b/i.test(text)) {
      modules.push('ZoneTransitions');
      confidence = Math.max(confidence, 0.7);
    }
    
    // Mana
    if (/\b(mana|tap.*add|produce|cost)\b/i.test(text)) {
      modules.push('ManaSystem');
      confidence = Math.max(confidence, 0.75);
    }
    
    // Default if nothing detected
    if (modules.length === 0) {
      modules.push('KeywordProcessor');
      confidence = 0.3;
    }
    
    // Remove duplicates and determine primary
    const uniqueModules = Array.from(new Set(modules)) as ModuleId[];
    const primary = this.determinePrimary(uniqueModules, text);
    
    return { modules: uniqueModules, confidence, primary };
  }
  
  /**
   * Route using local model (Ollama/Phi)
   */
  private async routeWithLocalModel(
    question: string,
    analysis: AnalyzedQuestion
  ): Promise<{ modules: ModuleId[]; confidence: number; primary: ModuleId }> {
    const prompt = ROUTING_PROMPT_TEMPLATE
      .replace('{question}', question)
      .replace('{cards}', analysis.cardNames.join(', ') || 'none')
      .replace('{keywords}', analysis.keywords.join(', ') || 'none');
    
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.localTimeoutMs);
    
    try {
      const response = await fetch(`${this.config.localModelUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.localModelName,
          prompt,
          system: ROUTING_SYSTEM_PROMPT,
          stream: false,
          options: {
            temperature: 0.1,
            num_predict: 200
          }
        })
      });
      
      clearTimeout(timeout);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      
      const data = await response.json();
      const text = data.response || '';
      
      // Parse JSON response
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          modules: this.validateModules(parsed.modules || []),
          confidence: Math.min(1, Math.max(0, parsed.confidence || 0.5)),
          primary: this.validateModule(parsed.primary) || 'KeywordProcessor'
        };
      }
      
      throw new Error('Could not parse response');
      
    } catch (error) {
      clearTimeout(timeout);
      throw error;
    }
  }
  
  /**
   * Route using fallback model (OpenAI, Claude, etc.)
   */
  private async routeWithFallback(
    question: string,
    analysis: AnalyzedQuestion
  ): Promise<{ modules: ModuleId[]; confidence: number; primary: ModuleId }> {
    // For now, just use symbolic routing with boosted confidence
    const result = this.trySymbolicRouting(question, analysis);
    return {
      ...result,
      confidence: Math.min(0.9, result.confidence + 0.15)
    };
  }
  
  /**
   * Determine primary module based on question content
   */
  private determinePrimary(modules: ModuleId[], text: string): ModuleId {
    // Priority order for different question types
    if (modules.includes('ContinuousEffects') && 
        /\b(humility|opalescence|blood moon|layer)\b/i.test(text)) {
      return 'ContinuousEffects';
    }
    
    if (modules.includes('CombatResolution') && 
        /\b(block|attack|damage)\b/i.test(text)) {
      return 'CombatResolution';
    }
    
    if (modules.includes('StackTiming') && 
        /\b(respond|stack|counter)\b/i.test(text)) {
      return 'StackTiming';
    }
    
    return modules[0] || 'KeywordProcessor';
  }
  
  /**
   * Validate module names
   */
  private validateModules(modules: string[]): ModuleId[] {
    const validModules: ModuleId[] = [
      'ContinuousEffects', 'StateBasedActions', 'TriggeredAbilities',
      'CombatResolution', 'StackTiming', 'ZoneTransitions',
      'KeywordProcessor', 'ManaSystem'
    ];
    
    return modules
      .filter(m => validModules.includes(m as ModuleId))
      .map(m => m as ModuleId);
  }
  
  private validateModule(module: string): ModuleId | null {
    const validated = this.validateModules([module]);
    return validated.length > 0 ? validated[0] : null;
  }
  
  /**
   * Check cache for routing result
   */
  private async checkCache(question: string): Promise<{
    modules: ModuleId[];
    confidence: number;
    primary: ModuleId;
  } | null> {
    try {
      const cache = getLLMCache();
      const cached = await cache.get(`route:${question}`);
      if (cached) {
        return JSON.parse(cached.response);
      }
    } catch {}
    return null;
  }
  
  /**
   * Cache routing result
   */
  private async cacheResult(question: string, result: {
    modules: ModuleId[];
    confidence: number;
    primary: ModuleId;
  }): Promise<void> {
    try {
      const cache = getLLMCache();
      await cache.set(`route:${question}`, JSON.stringify(result));
    } catch {}
  }
  
  /**
   * Convert to MultiIntentResult for compatibility
   */
  toMultiIntentResult(
    result: { modules: ModuleId[]; confidence: number; primary: ModuleId },
    analysis: AnalyzedQuestion
  ): MultiIntentResult {
    // Map modules to intents
    const moduleToIntent: Record<ModuleId, IntentKind> = {
      'CombatResolution': 'CombatResolution',
      'ContinuousEffects': 'CardInteraction',
      'KeywordProcessor': 'KeywordRules',
      'StateBasedActions': 'CardRules',
      'StackTiming': 'StackTiming',
      'ZoneTransitions': 'ZoneReplacement',
      'TriggeredAbilities': 'CardRules',
      'ManaSystem': 'CardRules'
    };
    
    const intents: ScoredModuleIntent[] = result.modules.map((module, i) => ({
      intent: moduleToIntent[module] || 'GeneralRules' as IntentKind,
      confidence: result.confidence * (1 - i * 0.05), // Slightly decrease for secondary
      reasons: [`Detected module: ${module}`],
      priority: i
    }));
    
    const primaryIntent = moduleToIntent[result.primary] || 'GeneralRules' as IntentKind;
    
    return {
      intents,
      primary: {
        intent: primaryIntent,
        confidence: result.confidence,
        reasons: [`Primary module: ${result.primary}`],
        priority: 0
      },
      isCompound: result.modules.length > 1,
      executionOrder: intents.map(i => i.intent),
      analysis,
      trace: [{
        step: 'LocalRouter',
        result: `Detected ${result.modules.length} module(s)`,
        details: { modules: result.modules, confidence: result.confidence },
        timestamp: Date.now()
      }]
    };
  }
}

// ============================================================================
// FACTORY & SINGLETON
// ============================================================================

let globalLocalRouter: LocalRouter | null = null;

export function getLocalRouter(config?: Partial<LocalRouterConfig>): LocalRouter {
  if (!globalLocalRouter) {
    globalLocalRouter = new LocalRouter(config);
  }
  return globalLocalRouter;
}

export function createLocalRouter(config?: Partial<LocalRouterConfig>): LocalRouter {
  return new LocalRouter(config);
}

/**
 * Quick route function using global router
 */
export async function quickRoute(
  question: string,
  analysis: AnalyzedQuestion
): Promise<ModuleId[]> {
  const router = getLocalRouter();
  const result = await router.route(question, analysis);
  return result.modules;
}
