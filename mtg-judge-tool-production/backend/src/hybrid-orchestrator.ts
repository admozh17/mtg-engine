/**
 * Hybrid Orchestrator
 * 
 * Coordinates the full pipeline:
 * 1. Ollama semantic parsing (NLIntent)
 * 2. Intent Router (deterministic refinement)
 * 3. Route to appropriate handler by IntentKind
 * 4. Keyword Brain for keyword interactions
 * 5. Rules kernel for simulations
 * 
 * Flow:
 * question → semanticParser (LLM) → NLIntent → IntentRouter → RoutedIntent → Handler → EngineResponse
 */

import {
  EngineResponse,
  NLIntent,
  CombatScenario,
  SemanticParseResult,
  ValidationResult
} from './types.js';
import { 
  OllamaSemanticParser, 
  semanticParser, 
  fallbackParse 
} from './ollama-semantic-parser.js';
import { IntentValidator, intentValidator } from './intent-validator.js';
import { RulesKernel, rulesKernel } from './rules-kernel.js';
import { IntentRouter, intentRouter } from './intent-router.js';
import { KeywordInteractionBrain, keywordBrain } from './keyword-interactions.js';
import { IntentKind, RoutedIntent } from './intent-types.js';
import {
  convertNLIntentToEngineRequest,
  convertCombatScenarioToEngineRequest,
  convertQAResultToEngineResponse,
  buildErrorResponse,
  parseKeywordsFromString
} from './conversion-utils.js';

// ============================================================================
// ORCHESTRATOR CLASS
// ============================================================================

export class MTGHybridOrchestrator {
  private semanticParser: OllamaSemanticParser;
  private validator: IntentValidator;
  private kernel: RulesKernel;
  private router: IntentRouter;
  private keywordBrain: KeywordInteractionBrain;
  private trace: string[] = [];
  private useOllama: boolean;
  
  constructor(config?: { useOllama?: boolean }) {
    this.semanticParser = semanticParser;
    this.validator = intentValidator;
    this.kernel = rulesKernel;
    this.router = intentRouter;
    this.keywordBrain = keywordBrain;
    this.useOllama = config?.useOllama ?? true;
  }
  
  /**
   * Process a question through the full pipeline
   */
  async processQuestion(question: string): Promise<EngineResponse> {
    this.trace = [`Processing question: "${question}"`];
    const debugInfo: Record<string, any> = {
      rawQuestion: question,
      method: 'orchestrator'
    };
    
    try {
      // Step 1: Get LLM intent (or fallback)
      let nlIntent: NLIntent | null = null;
      
      if (this.useOllama) {
        const semanticResult = await this.semanticParser.parse(question);
        debugInfo.semanticParseResult = {
          success: semanticResult.success,
          parseTime: semanticResult.parseTime
        };
        debugInfo.ollamaRawResponse = semanticResult.rawResponse;
        
        if (semanticResult.success && semanticResult.nlIntent) {
          nlIntent = semanticResult.nlIntent;
          debugInfo.method = 'ollama';
        } else {
          this.trace.push('Ollama parse failed, using fallback');
          nlIntent = fallbackParse(question);
          debugInfo.method = 'fallback';
        }
      } else {
        this.trace.push('Ollama disabled, using fallback parser');
        nlIntent = fallbackParse(question);
        debugInfo.method = 'fallback';
      }
      
      debugInfo.nlIntent = nlIntent;
      
      // Step 2: Route through IntentRouter (deterministic refinement)
      const routed = this.router.route(question, nlIntent);
      this.trace.push(`IntentRouter: ${routed.kind} (${routed.routingReason})`);
      debugInfo.routedIntent = routed;
      
      // Step 3: Route to appropriate handler
      const response = await this.handleRoutedIntent(routed, debugInfo);
      response.trace = this.trace;
      
      return response;
      
    } catch (error) {
      this.trace.push(`Error: ${error instanceof Error ? error.message : String(error)}`);
      
      return {
        success: false,
        answer: 'I encountered an error processing your question.',
        explanation: [error instanceof Error ? error.message : String(error)],
        citations: [],
        trace: this.trace,
        debug: debugInfo
      };
    }
  }
  
  /**
   * Handle a routed intent by dispatching to the appropriate handler
   */
  private async handleRoutedIntent(
    routed: RoutedIntent, 
    debugInfo: Record<string, any>
  ): Promise<EngineResponse> {
    
    switch (routed.kind) {
      case 'CombatResolution':
        return this.handleCombat(routed, debugInfo);
      
      case 'KeywordRules':
        return this.handleKeywordRules(routed, debugInfo);
      
      case 'CardRules':
        return this.handleCardRules(routed, debugInfo);
      
      case 'CardInteraction':
        return this.handleCardInteraction(routed, debugInfo);
      
      case 'StackTiming':
        return this.handleStackTiming(routed, debugInfo);
      
      case 'ZoneReplacement':
        return this.handleZoneReplacement(routed, debugInfo);
      
      case 'GeneralRules':
        return this.handleGeneralRules(routed, debugInfo);
      
      case 'NonRules':
        return this.handleNonRules(routed, debugInfo);
      
      default:
        return this.handleGeneralRules(routed, debugInfo);
    }
  }
  
  // ============================================================================
  // INTENT HANDLERS
  // ============================================================================
  
  /**
   * Handle combat resolution questions
   */
  private handleCombat(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as CombatResolution');
    
    // Try to build a combat scenario
    const scenario = this.buildCombatScenario(routed);
    
    if (!scenario || !this.hasEnoughCreatures(scenario)) {
      // Fallback: if we have combat-related keywords, treat as KeywordRules
      if (routed.foundKeywords.length > 0) {
        this.trace.push('Combat scenario incomplete, falling back to KeywordRules');
        return this.handleKeywordRules(routed, debugInfo);
      }
      
      // Otherwise, ask for more details
      return {
        success: false,
        answer: 'I need more information to simulate this combat.',
        explanation: [
          'To resolve combat, I need at least an attacking creature and a blocking creature.',
          'Please include power/toughness (like 3/3) and any relevant abilities.'
        ],
        citations: [],
        suggestions: [
          'Example: "A 5/5 with trample attacks and is blocked by a 2/2 with deathtouch"',
          'Include power/toughness for each creature',
          'Mention keywords like deathtouch, trample, first strike'
        ],
        debug: debugInfo
      };
    }
    
    // Process with combat engine
    debugInfo.combatScenario = scenario;
    const engineRequest = convertCombatScenarioToEngineRequest(scenario);
    debugInfo.engineRequest = engineRequest;
    
    const qaResult = this.kernel.handle(engineRequest);
    return convertQAResultToEngineResponse(qaResult, debugInfo);
  }
  
  /**
   * Handle keyword rules questions
   */
  private handleKeywordRules(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as KeywordRules');
    
    // Step 1: Try keyword interaction brain first
    const brainResponse = this.keywordBrain.tryAnswer(routed);
    if (brainResponse) {
      this.trace.push('KeywordBrain answered');
      brainResponse.debug = debugInfo;
      return brainResponse;
    }
    
    // Step 2: Fall back to single-keyword definitions
    if (routed.foundKeywords.length === 0) {
      return {
        success: false,
        answer: 'I couldn\'t identify which mechanic you\'re asking about.',
        explanation: [
          'Try including the name of a keyword ability like flying, deathtouch, or indestructible.'
        ],
        citations: [],
        suggestions: [
          'Example: "What does deathtouch do?"',
          'Example: "Does flying prevent blocking?"',
          'Example: "How does trample work with deathtouch?"'
        ],
        debug: debugInfo
      };
    }
    
    // Use kernel for keyword lookup
    const engineRequest = {
      kind: 'Static' as const,
      question: {
        type: 'keywordRules' as const,
        keywords: routed.foundKeywords
      }
    };
    
    debugInfo.engineRequest = engineRequest;
    const qaResult = this.kernel.handle(engineRequest);
    return convertQAResultToEngineResponse(qaResult, debugInfo);
  }
  
  /**
   * Handle card rules questions
   */
  private handleCardRules(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as CardRules');
    
    if (routed.foundCardNames.length === 0) {
      return {
        success: false,
        answer: 'I couldn\'t identify a specific card name.',
        explanation: [
          'Try including the full card name, like "Blood Moon" or "Humility".'
        ],
        citations: [],
        suggestions: [
          'Example: "How does Blood Moon work?"',
          'Example: "What does Humility do to creatures?"'
        ],
        debug: debugInfo
      };
    }
    
    const engineRequest = {
      kind: 'Static' as const,
      question: {
        type: 'cardRules' as const,
        cardIds: routed.foundCardNames
      }
    };
    
    debugInfo.engineRequest = engineRequest;
    const qaResult = this.kernel.handle(engineRequest);
    return convertQAResultToEngineResponse(qaResult, debugInfo);
  }
  
  /**
   * Handle card interaction questions
   */
  private handleCardInteraction(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as CardInteraction');
    
    if (routed.foundCardNames.length < 2) {
      // Downgrade to CardRules
      return this.handleCardRules(routed, debugInfo);
    }
    
    // Build a scenario with the cards
    const scenario = {
      players: [
        { id: 'P1', life: 20, isActive: true },
        { id: 'P2', life: 20, isActive: false }
      ],
      battlefield: routed.foundCardNames.map((name, idx) => ({
        id: `card-${idx + 1}`,
        name,
        controllerId: 'P1',
        zone: 'battlefield' as const,
        keywords: routed.foundKeywords
      }))
    };
    
    const engineRequest = {
      kind: 'Simulation' as const,
      scenario,
      question: {
        type: 'explainInteraction' as const,
        focusObjects: scenario.battlefield.map(p => p.id)
      }
    };
    
    debugInfo.engineRequest = engineRequest;
    const qaResult = this.kernel.handle(engineRequest);
    return convertQAResultToEngineResponse(qaResult, debugInfo);
  }
  
  /**
   * Handle stack timing questions
   */
  private handleStackTiming(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as StackTiming');
    
    // For now, provide general stack rules
    return {
      success: true,
      answer: 'The stack uses Last-In-First-Out (LIFO) order. The most recent spell or ability resolves first.',
      explanation: [
        'When you cast a spell or activate an ability, it goes on top of the stack.',
        'All players receive priority to respond before anything resolves.',
        'Spells and abilities resolve one at a time, from top to bottom.',
        'Triggered abilities go on the stack when a player would receive priority.',
        'Mana abilities don\'t use the stack and resolve immediately.'
      ],
      citations: [
        { rule: 'CR 117.1', text: 'Unless a spell or ability is countered, it resolves.', relevance: 'primary' },
        { rule: 'CR 405.1', text: 'The stack is a zone.', relevance: 'primary' },
        { rule: 'CR 405.2', text: 'The stack keeps track of order.', relevance: 'supporting' }
      ],
      debug: debugInfo
    };
  }
  
  /**
   * Handle zone replacement questions
   */
  private handleZoneReplacement(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as ZoneReplacement');
    
    // Check for known replacement effects
    const text = routed.text.toLowerCase();
    
    if (text.includes('rest in peace')) {
      return {
        success: true,
        answer: 'Rest in Peace replaces cards going to the graveyard with exile instead.',
        explanation: [
          'This is a replacement effect (CR 614).',
          'Cards that would go to any graveyard are exiled instead.',
          'This applies to creatures dying, spells resolving, discarding, milling, etc.',
          'Cards already in graveyards when Rest in Peace enters are also exiled.'
        ],
        citations: [
          { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' }
        ],
        debug: debugInfo
      };
    }
    
    // Generic replacement effect answer
    return {
      success: true,
      answer: 'Replacement effects change what happens as an event occurs.',
      explanation: [
        'Replacement effects use the word "instead" (e.g., "exile instead of graveyard").',
        'They apply before the original event happens.',
        'If multiple replacement effects could apply, the affected object\'s controller chooses.',
        'Each replacement effect can only apply once per event.'
      ],
      citations: [
        { rule: 'CR 614.1', text: 'Effects that use "instead" are replacement effects.', relevance: 'primary' },
        { rule: 'CR 614.5', text: 'A replacement effect can only apply once.', relevance: 'supporting' }
      ],
      debug: debugInfo
    };
  }
  
  /**
   * Handle general rules questions
   */
  private handleGeneralRules(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as GeneralRules');
    
    const text = routed.text.toLowerCase();
    
    // Check for specific topics
    if (text.includes('layer')) {
      const engineRequest = {
        kind: 'Simulation' as const,
        scenario: {
          players: [{ id: 'P1', life: 20, isActive: true }],
          battlefield: []
        },
        question: {
          type: 'explainLayers' as const,
          objectId: 'general'
        }
      };
      
      debugInfo.engineRequest = engineRequest;
      const qaResult = this.kernel.handle(engineRequest);
      return convertQAResultToEngineResponse(qaResult, debugInfo);
    }
    
    // Generic response
    return {
      success: true,
      answer: 'I\'ll try to help with your rules question.',
      explanation: [
        'For more specific help, try including:',
        '- Card names involved',
        '- Power/toughness for creatures',
        '- Specific keywords or abilities',
        '- The game situation or phase'
      ],
      citations: [],
      suggestions: [
        'Ask about specific card interactions',
        'Ask about keyword abilities',
        'Ask about combat scenarios with P/T'
      ],
      debug: debugInfo
    };
  }
  
  /**
   * Handle non-rules questions
   */
  private handleNonRules(routed: RoutedIntent, debugInfo: Record<string, any>): EngineResponse {
    this.trace.push('Handling as NonRules');
    
    return {
      success: false,
      answer: 'I\'m focused on MTG rules questions.',
      explanation: [
        'I can help with combat resolution, keyword interactions, card rules, and timing questions.',
        'For deck building advice, strategy, or metagame questions, you might want to check MTG community resources.'
      ],
      citations: [],
      suggestions: [
        'Ask about how a card works',
        'Ask about keyword interactions',
        'Ask about combat scenarios'
      ],
      debug: debugInfo
    };
  }
  
  // ============================================================================
  // HELPER METHODS
  // ============================================================================
  
  /**
   * Build a combat scenario from routed intent
   */
  private buildCombatScenario(routed: RoutedIntent): CombatScenario | null {
    // Try direct regex parse first
    const directScenario = this.tryDirectCombatParse(routed.text);
    if (directScenario) {
      return directScenario;
    }
    
    // Try to build from P/T hints and keywords
    const ptMatches = routed.text.match(/(\d+)\/(\d+)/g);
    if (!ptMatches || ptMatches.length < 2) {
      return null;
    }
    
    // First P/T is attacker, second is blocker (simple assumption)
    const attackerPT = ptMatches[0].split('/').map(n => parseInt(n));
    const blockerPT = ptMatches[1].split('/').map(n => parseInt(n));
    
    return {
      attackers: [{
        power: attackerPT[0],
        toughness: attackerPT[1],
        keywords: routed.foundKeywords.slice(0, Math.ceil(routed.foundKeywords.length / 2)),
        controller: 'active',
        damage: 0,
        tapped: true
      }],
      blockers: [{
        attackerIndex: 0,
        blockedBy: [{
          power: blockerPT[0],
          toughness: blockerPT[1],
          keywords: routed.foundKeywords.slice(Math.ceil(routed.foundKeywords.length / 2)),
          controller: 'opponent',
          damage: 0,
          tapped: false
        }]
      }],
      question: 'what_happens',
      phase: 'damage'
    };
  }
  
  /**
   * Check if scenario has enough creatures
   */
  private hasEnoughCreatures(scenario: CombatScenario): boolean {
    return scenario.attackers.length >= 1 && 
           scenario.blockers.length >= 1 && 
           scenario.blockers[0].blockedBy.length >= 1;
  }
  
  /**
   * Process a pre-parsed combat scenario (fast path from server.ts)
   */
  processDirectCombat(scenario: CombatScenario): EngineResponse {
    this.trace = ['Processing direct combat scenario'];
    
    const debugInfo: Record<string, any> = {
      directParse: true,
      method: 'direct',
      combatScenario: scenario
    };
    
    const engineRequest = convertCombatScenarioToEngineRequest(scenario);
    debugInfo.engineRequest = engineRequest;
    
    const qaResult = this.kernel.handle(engineRequest);
    
    const response = convertQAResultToEngineResponse(qaResult, debugInfo);
    response.trace = this.trace;
    
    return response;
  }
  
  // ============================================================================
  // DIRECT REGEX PARSING (Fast Path)
  // ============================================================================
  
  /**
   * Try to parse common combat patterns directly with regex
   * Returns CombatScenario if successful, null otherwise
   */
  private tryDirectCombatParse(question: string): CombatScenario | null {
    const cleanQuestion = question.toLowerCase().trim();
    
    // Pattern 1: "X/Y blocks A/B" or "X/Y creature blocks A/B"
    // e.g., "2/2 with deathtouch blocks 5/5 with trample"
    const blocksPattern = /(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?([\w\s,and]+?))?\s+blocks\s+(?:a\s+)?(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?(.+?))?(?:\.|$)/i;
    
    let match = cleanQuestion.match(blocksPattern);
    if (match) {
      return {
        attackers: [{
          power: parseInt(match[4]),
          toughness: parseInt(match[5]),
          keywords: parseKeywordsFromString(match[6] || ''),
          controller: 'active',
          damage: 0,
          tapped: true
        }],
        blockers: [{
          attackerIndex: 0,
          blockedBy: [{
            power: parseInt(match[1]),
            toughness: parseInt(match[2]),
            keywords: parseKeywordsFromString(match[3] || ''),
            controller: 'opponent',
            damage: 0,
            tapped: false
          }]
        }],
        question: 'what_happens',
        phase: 'damage'
      };
    }
    
    // Pattern 2: "A/B attacks and is blocked by X/Y"
    const attacksBlockedPattern = /(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?([\w\s,and]+?))?\s+attacks\s+(?:and\s+)?(?:is\s+)?blocked\s+by\s+(?:a\s+)?(\d+)\/(\d+)(?:\s+(?:creature\s+)?(?:with\s+)?(.+?))?(?:\.|$)/i;
    
    match = cleanQuestion.match(attacksBlockedPattern);
    if (match) {
      return {
        attackers: [{
          power: parseInt(match[1]),
          toughness: parseInt(match[2]),
          keywords: parseKeywordsFromString(match[3] || ''),
          controller: 'active',
          damage: 0,
          tapped: true
        }],
        blockers: [{
          attackerIndex: 0,
          blockedBy: [{
            power: parseInt(match[4]),
            toughness: parseInt(match[5]),
            keywords: parseKeywordsFromString(match[6] || ''),
            controller: 'opponent',
            damage: 0,
            tapped: false
          }]
        }],
        question: 'what_happens',
        phase: 'damage'
      };
    }
    
    // Pattern 3: Simple "what happens when X/Y fights Y/Z" or similar
    const fightPattern = /(\d+)\/(\d+).+?(?:fights?|vs\.?)\s+(?:a\s+)?(\d+)\/(\d+)/i;
    
    match = cleanQuestion.match(fightPattern);
    if (match) {
      // Extract keywords from the full question
      const keywords1 = parseKeywordsFromString(cleanQuestion.substring(0, cleanQuestion.indexOf(match[3])));
      const keywords2 = parseKeywordsFromString(cleanQuestion.substring(cleanQuestion.indexOf(match[3])));
      
      return {
        attackers: [{
          power: parseInt(match[1]),
          toughness: parseInt(match[2]),
          keywords: keywords1,
          controller: 'active',
          damage: 0,
          tapped: true
        }],
        blockers: [{
          attackerIndex: 0,
          blockedBy: [{
            power: parseInt(match[3]),
            toughness: parseInt(match[4]),
            keywords: keywords2,
            controller: 'opponent',
            damage: 0,
            tapped: false
          }]
        }],
        question: 'what_happens',
        phase: 'damage'
      };
    }
    
    return null;
  }
  
  // ============================================================================
  // ERROR HANDLING
  // ============================================================================
  
  /**
   * Handle validation errors
   */
  private handleValidationError(
    validation: ValidationResult,
    debugInfo: Record<string, any>
  ): EngineResponse {
    return {
      success: false,
      answer: 'I couldn\'t understand your question well enough to give a ruling.',
      explanation: validation.errors,
      citations: [],
      suggestions: [
        'Try rephrasing with specific details.',
        'Include power/toughness for creatures (e.g., "3/3 creature").',
        'Mention relevant keywords (e.g., "with deathtouch").',
        'Specify who controls what (e.g., "my creature blocks their attacker").'
      ],
      trace: this.trace,
      debug: debugInfo
    };
  }
  
  // ============================================================================
  // CONFIGURATION
  // ============================================================================
  
  /**
   * Enable/disable Ollama
   */
  setUseOllama(use: boolean): void {
    this.useOllama = use;
  }
  
  /**
   * Get current Ollama setting
   */
  isOllamaEnabled(): boolean {
    return this.useOllama;
  }
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const orchestrator = new MTGHybridOrchestrator();
