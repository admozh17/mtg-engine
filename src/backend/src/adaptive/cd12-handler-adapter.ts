/**
 * CD12 Handler Adapter
 * 
 * Adapts existing handlers (CombatResolutionHandler, etc.) to work with
 * the CD12 Semantic Orchestrator by converting between:
 * - CD12 HandlerInput/HandlerResponse ↔ Existing RoutedIntent/HandlerResult
 * - CD12 AnalyzedQuestion ↔ Existing AnalyzerResult
 */

import { HandlerInput, HandlerResponse, IntentKind } from './core/types';
import { Handler } from './orchestrator/semantic-orchestrator';
import { RoutedIntent, HandlerResult, IntentKind as OldIntentKind, AnalyzerResult, CombatHint } from '../intent-router-types';
import { 
  CombatResolutionHandler,
  CardInteractionHandler,
  KeywordRulesHandler,
  CardRulesHandler,
  StackTimingHandler,
  ZoneReplacementHandler,
  GeneralRulesHandler,
  NonRulesHandler
} from '../handlers';
import { RulesKernel } from '../rules-kernel';

// ============================================================================
// TYPE MAPPING
// ============================================================================

function mapCD12IntentToOldIntent(cd12Intent: IntentKind): OldIntentKind {
  const mapping: Record<IntentKind, OldIntentKind> = {
    'CombatResolution': 'CombatResolution',
    'CardInteraction': 'CardInteraction',
    'KeywordRules': 'KeywordRules',
    'CardRules': 'CardRules',
    'StackTiming': 'StackTiming',
    'ZoneReplacement': 'ZoneReplacement',
    'GeneralRules': 'GeneralRules',
    'NonRules': 'NonRules',
    'Clarification': 'GeneralRules' // Fallback
  };
  return mapping[cd12Intent] || 'GeneralRules';
}

function convertCD12RoutedIntentToOldRoutedIntent(
  cd12Input: HandlerInput
): RoutedIntent {
  const cd12Routed = cd12Input.routedIntent;
  const oldKind = mapCD12IntentToOldIntent(cd12Routed.primary.kind);
  
  // Convert AnalyzedQuestion to AnalyzerResult
  const analysis = cd12Routed.analysis;
  const analyzerResult: AnalyzerResult = {
    normalized: {
      raw: cd12Input.questionText,
      cleaned: cd12Input.questionText.trim(),
      tokens: cd12Input.questionText.split(/\s+/),
      lower: cd12Input.questionText.toLowerCase()
    },
    detected: {
      keywords: analysis.keywords,
      abilities: [],
      zones: analysis.ruleTopics.filter(t => t.includes('zone')).map(t => t.replace('zone-', '')),
      timingWords: analysis.ruleTopics.filter(t => t.includes('timing') || t.includes('stack')),
      powerToughness: analysis.ptValues.map(pt => `${pt.power}/${pt.toughness}`),
      ruleTopics: analysis.ruleTopics,
      intentHints: []
    },
    cardMentions: analysis.cardNames.map(name => ({
      rawText: name,
      canonicalGuess: name,
      controllerHint: 'unspecified' as const,
      zoneHint: 'unspecified' as const
    })),
    nlIntent: undefined
  };
  
  // Build combat hint if combat-related
  let combatHint: CombatHint | undefined;
  if (analysis.ruleTopics.includes('combat') && analysis.ptValues.length >= 2) {
    const lowerText = cd12Input.questionText.toLowerCase();
    
    // Determine attacker vs blocker based on text patterns
    let attackerIndex = 0;
    let blockerIndex = 1;
    
    // Check for "X blocked by Y" pattern (first is attacker, second is blocker)
    if (/(\d+\s*\/\s*\d+).*blocked\s+by.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      attackerIndex = 0;
      blockerIndex = 1;
    }
    // Check for "X blocks Y" pattern (first is blocker, second is attacker)
    else if (/(\d+\s*\/\s*\d+).*blocks.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      attackerIndex = 1;
      blockerIndex = 0;
    }
    // Check for "can X block Y" pattern (first is blocker, second is attacker)
    else if (/can.*(\d+\s*\/\s*\d+).*block.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      attackerIndex = 1;
      blockerIndex = 0;
    }
    // Default: first is attacker, second is blocker
    
    // Attribute keywords to attacker vs blocker based on position
    const attackerPT = analysis.ptValues[attackerIndex];
    const blockerPT = analysis.ptValues[blockerIndex];
    
    // Find keywords near each P/T value
    const ptMatches = [...lowerText.matchAll(/(\d+)\s*\/\s*(\d+)/g)];
    const attackerPTIndex = ptMatches[attackerIndex]?.index ?? 0;
    const blockerPTIndex = ptMatches[blockerIndex]?.index ?? lowerText.length;
    
    const attackerKeywords: string[] = [];
    const blockerKeywords: string[] = [];
    
    for (const kw of analysis.keywords) {
      const kwIndex = lowerText.indexOf(kw);
      if (kwIndex === -1) continue;
      
      const distToAttacker = Math.abs(kwIndex - attackerPTIndex);
      const distToBlocker = Math.abs(kwIndex - blockerPTIndex);
      
      if (distToAttacker < distToBlocker && distToAttacker < 50) {
        attackerKeywords.push(kw);
      } else if (distToBlocker < 50) {
        blockerKeywords.push(kw);
      }
    }
    
    combatHint = {
      attackers: [{
        power: attackerPT.power,
        toughness: attackerPT.toughness,
        keywords: attackerKeywords.filter(k => ['flying', 'deathtouch', 'trample', 'first strike', 'double strike', 'lifelink', 'indestructible'].includes(k))
      }],
      blockers: [{
        attackerIndex: 0,
        creatures: [{
          power: blockerPT.power,
          toughness: blockerPT.toughness,
          keywords: blockerKeywords.filter(k => ['flying', 'deathtouch', 'trample', 'first strike', 'double strike', 'lifelink', 'indestructible', 'reach'].includes(k))
        }]
      }]
    };
  }
  
  return {
    kind: oldKind,
    confidence: cd12Routed.primary.confidence,
    cards: analyzerResult.cardMentions,
    combatHint,
    timingContext: analysis.ruleTopics.includes('stack') || analysis.ruleTopics.includes('timing')
      ? ['stack', 'timing']
      : undefined,
    zoneContext: analysis.ruleTopics.includes('zone-move') || analysis.ruleTopics.includes('replacement')
      ? ['zone-move', 'replacement']
      : undefined,
    analyzer: analyzerResult,
    routingReason: cd12Routed.primary.reasons.join('; ')
  };
}

function convertHandlerResultToCD12Response(
  result: HandlerResult,
  processingTimeMs: number
): HandlerResponse {
  return {
    success: result.success,
    answer: result.answer,
    explanation: result.explanation || [],
    citations: result.citations?.map(c => 
      typeof c === 'string' ? c : c.rule
    ) || [],
    confidence: result.success ? 0.9 : 0.1,
    source: 'symbolic',
    debug: {
      handlerName: 'LegacyHandler',
      processingTimeMs,
      stepsExecuted: result.trace || [],
      dataSourcesUsed: ['rules-kernel'],
      fallbackUsed: false
    }
  };
}

// ============================================================================
// HANDLER WRAPPERS
// ============================================================================

abstract class BaseLegacyHandlerWrapper implements Handler {
  abstract name: string;
  abstract canHandle(intent: IntentKind): boolean;
  abstract handle(input: HandlerInput): Promise<HandlerResponse>;
  
  protected async callLegacyHandler(
    input: HandlerInput,
    legacyHandler: { handle: (intent: RoutedIntent) => HandlerResult }
  ): Promise<HandlerResponse> {
    const startTime = Date.now();
    
    try {
      const oldRoutedIntent = convertCD12RoutedIntentToOldRoutedIntent(input);
      const result = legacyHandler.handle(oldRoutedIntent);
      return convertHandlerResultToCD12Response(result, Date.now() - startTime);
    } catch (error) {
      return {
        success: false,
        answer: `Error in ${this.name}: ${error instanceof Error ? error.message : String(error)}`,
        explanation: [],
        citations: [],
        confidence: 0,
        source: 'symbolic',
        debug: {
          handlerName: this.name,
          processingTimeMs: Date.now() - startTime,
          stepsExecuted: ['error'],
          dataSourcesUsed: [],
          fallbackUsed: false
        }
      };
    }
  }
}

export class CombatResolutionHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'CombatResolutionHandler';
  private handler: CombatResolutionHandler;
  
  constructor(kernel: RulesKernel) {
    super();
    this.handler = new CombatResolutionHandler(kernel);
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CombatResolution';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class CardInteractionHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'CardInteractionHandler';
  private handler: CardInteractionHandler;
  
  constructor() {
    super();
    this.handler = new CardInteractionHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CardInteraction';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class KeywordRulesHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'KeywordRulesHandler';
  private handler: KeywordRulesHandler;
  
  constructor() {
    super();
    this.handler = new KeywordRulesHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'KeywordRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class CardRulesHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'CardRulesHandler';
  private handler: CardRulesHandler;
  
  constructor() {
    super();
    this.handler = new CardRulesHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CardRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class StackTimingHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'StackTimingHandler';
  private handler: StackTimingHandler;
  
  constructor() {
    super();
    this.handler = new StackTimingHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'StackTiming';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class ZoneReplacementHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'ZoneReplacementHandler';
  private handler: ZoneReplacementHandler;
  
  constructor() {
    super();
    this.handler = new ZoneReplacementHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'ZoneReplacement';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class GeneralRulesHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'GeneralRulesHandler';
  private handler: GeneralRulesHandler;
  
  constructor() {
    super();
    this.handler = new GeneralRulesHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'GeneralRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

export class NonRulesHandlerWrapper extends BaseLegacyHandlerWrapper {
  name = 'NonRulesHandler';
  private handler: NonRulesHandler;
  
  constructor() {
    super();
    this.handler = new NonRulesHandler();
  }
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'NonRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    return this.callLegacyHandler(input, this.handler);
  }
}

/**
 * Create all wrapped handlers for CD12 orchestrator
 */
export function createCD12WrappedHandlers(kernel: RulesKernel): Array<{ intent: IntentKind; handler: Handler }> {
  return [
    { intent: 'CombatResolution', handler: new CombatResolutionHandlerWrapper(kernel) },
    { intent: 'CardInteraction', handler: new CardInteractionHandlerWrapper() },
    { intent: 'KeywordRules', handler: new KeywordRulesHandlerWrapper() },
    { intent: 'CardRules', handler: new CardRulesHandlerWrapper() },
    { intent: 'StackTiming', handler: new StackTimingHandlerWrapper() },
    { intent: 'ZoneReplacement', handler: new ZoneReplacementHandlerWrapper() },
    { intent: 'GeneralRules', handler: new GeneralRulesHandlerWrapper() },
    { intent: 'NonRules', handler: new NonRulesHandlerWrapper() }
  ];
}

