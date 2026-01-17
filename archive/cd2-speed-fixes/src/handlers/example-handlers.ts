/**
 * MTG Adaptive Router - Example Handlers
 * 
 * Reference implementations of handlers that demonstrate:
 * - Symbolic reasoning with databases
 * - Hybrid LLM fallback
 * - Proper citation generation
 * - Integration with the orchestrator
 */

import {
  HandlerInput,
  HandlerResponse,
  HandlerDebugInfo,
  IntentKind,
  DatabaseLookupResult
} from '../core/types';
import { Handler } from '../core/modular-orchestrator';

// ============================================================================
// BASE HANDLER CLASS
// ============================================================================

export abstract class BaseHandler implements Handler {
  abstract name: string;
  abstract canHandle(intent: IntentKind): boolean;
  abstract handle(input: HandlerInput): Promise<HandlerResponse>;
  
  protected createDebug(
    steps: string[],
    sources: string[],
    processingTime: number,
    fallbackUsed: boolean = false
  ): HandlerDebugInfo {
    return {
      handlerName: this.name,
      processingTimeMs: processingTime,
      stepsExecuted: steps,
      dataSourcesUsed: sources,
      fallbackUsed
    };
  }
  
  protected createSuccessResponse(
    answer: string,
    explanation: string[],
    citations: string[],
    confidence: number,
    debug: HandlerDebugInfo
  ): HandlerResponse {
    return {
      success: true,
      answer,
      explanation,
      citations,
      confidence,
      source: 'symbolic',
      debug
    };
  }
  
  protected createFailureResponse(
    message: string,
    debug: HandlerDebugInfo
  ): HandlerResponse {
    return {
      success: false,
      answer: message,
      explanation: [],
      citations: [],
      confidence: 0,
      source: 'symbolic',
      debug
    };
  }
}

// ============================================================================
// COMBAT RESOLUTION HANDLER
// ============================================================================

interface CombatScenario {
  attacker: {
    power: number;
    toughness: number;
    keywords: string[];
  };
  blocker?: {
    power: number;
    toughness: number;
    keywords: string[];
  };
}

export class CombatResolutionHandler extends BaseHandler {
  name = 'CombatResolutionHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CombatResolution';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['parse_scenario'];
    
    // Extract combat scenario from analysis
    const scenario = this.extractCombatScenario(input);
    
    if (!scenario) {
      return this.createFailureResponse(
        'Could not understand the combat scenario.',
        this.createDebug(steps, [], Date.now() - startTime)
      );
    }
    
    steps.push('calculate_damage');
    
    // Calculate combat outcome
    const result = this.calculateCombat(scenario);
    steps.push('generate_explanation');
    
    const debug = this.createDebug(
      steps,
      ['combat_engine'],
      Date.now() - startTime
    );
    
    return this.createSuccessResponse(
      result.answer,
      result.explanation,
      result.citations,
      0.95,
      debug
    );
  }
  
  private extractCombatScenario(input: HandlerInput): CombatScenario | null {
    const analysis = input.routedIntent.analysis;
    
    if (analysis.ptValues.length < 1) return null;
    
    const keywords = analysis.keywords;
    
    // Simple scenario: single attacker
    if (analysis.ptValues.length === 1) {
      return {
        attacker: {
          power: analysis.ptValues[0].power,
          toughness: analysis.ptValues[0].toughness,
          keywords
        }
      };
    }
    
    // Two creatures: attacker and blocker
    return {
      attacker: {
        power: analysis.ptValues[0].power,
        toughness: analysis.ptValues[0].toughness,
        keywords: keywords.filter(k => 
          ['first strike', 'double strike', 'trample', 'deathtouch', 'lifelink'].includes(k)
        )
      },
      blocker: {
        power: analysis.ptValues[1].power,
        toughness: analysis.ptValues[1].toughness,
        keywords: keywords.filter(k => 
          ['first strike', 'double strike', 'deathtouch', 'indestructible'].includes(k)
        )
      }
    };
  }
  
  private calculateCombat(scenario: CombatScenario): {
    answer: string;
    explanation: string[];
    citations: string[];
  } {
    const { attacker, blocker } = scenario;
    const explanation: string[] = [];
    const citations: string[] = ['CR 510.1 (combat damage)'];
    
    if (!blocker) {
      // Unblocked attacker
      const answer = `The ${attacker.power}/${attacker.toughness} creature deals ${attacker.power} damage to the defending player.`;
      explanation.push('The creature is unblocked and deals its power as combat damage.');
      
      if (attacker.keywords.includes('lifelink')) {
        explanation.push(`The attacking player gains ${attacker.power} life from lifelink.`);
        citations.push('CR 702.15 (lifelink)');
      }
      
      return { answer, explanation, citations };
    }
    
    // Calculate damage
    const attackerDiesTo = attacker.keywords.includes('indestructible') 
      ? Infinity 
      : (blocker.keywords.includes('deathtouch') ? 1 : attacker.toughness);
    
    const blockerDiesTo = blocker.keywords.includes('indestructible')
      ? Infinity
      : (attacker.keywords.includes('deathtouch') ? 1 : blocker.toughness);
    
    const attackerDies = blocker.power >= attackerDiesTo;
    const blockerDies = attacker.power >= blockerDiesTo;
    
    // Handle first strike
    const attackerHasFS = attacker.keywords.includes('first strike') || 
                          attacker.keywords.includes('double strike');
    const blockerHasFS = blocker.keywords.includes('first strike') || 
                         blocker.keywords.includes('double strike');
    
    let answer: string;
    
    if (attackerHasFS && !blockerHasFS) {
      // Attacker has first strike advantage
      if (blockerDies) {
        answer = `The ${attacker.power}/${attacker.toughness} kills the ${blocker.power}/${blocker.toughness} in first strike damage. The attacker survives.`;
        explanation.push('The attacker deals first strike damage before the blocker can deal damage.');
        citations.push('CR 510.4 (first strike damage step)');
      } else {
        answer = attackerDies 
          ? `Both creatures die - the blocker survives first strike but kills the attacker.`
          : `Both creatures survive the combat.`;
        explanation.push('First strike damage is dealt, then regular combat damage.');
      }
    } else if (blockerHasFS && !attackerHasFS) {
      // Blocker has first strike advantage
      if (attackerDies) {
        answer = `The ${blocker.power}/${blocker.toughness} blocker kills the ${attacker.power}/${attacker.toughness} attacker in first strike. The blocker survives.`;
        explanation.push('The blocker deals first strike damage before the attacker.');
        citations.push('CR 510.4 (first strike damage step)');
      } else {
        answer = blockerDies
          ? `Both creatures die - the attacker survives first strike but the blocker then dies.`
          : `Both creatures survive the combat.`;
      }
    } else {
      // Simultaneous damage (both or neither have first strike)
      if (attackerDies && blockerDies) {
        answer = `Both creatures die. The ${attacker.power}/${attacker.toughness} and ${blocker.power}/${blocker.toughness} trade.`;
        explanation.push('Both creatures deal lethal damage to each other simultaneously.');
      } else if (attackerDies) {
        answer = `The ${attacker.power}/${attacker.toughness} attacker dies. The ${blocker.power}/${blocker.toughness} blocker survives.`;
      } else if (blockerDies) {
        answer = `The ${blocker.power}/${blocker.toughness} blocker dies. The ${attacker.power}/${attacker.toughness} attacker survives.`;
      } else {
        answer = `Both creatures survive. Neither deals lethal damage.`;
      }
    }
    
    // Add keyword citations
    if (attacker.keywords.includes('deathtouch') || blocker.keywords.includes('deathtouch')) {
      citations.push('CR 702.2 (deathtouch)');
      explanation.push('Deathtouch means any amount of damage is considered lethal.');
    }
    
    if (attacker.keywords.includes('indestructible') || blocker.keywords.includes('indestructible')) {
      citations.push('CR 702.12 (indestructible)');
      explanation.push('Indestructible creatures are not destroyed by lethal damage.');
    }
    
    if (attacker.keywords.includes('lifelink')) {
      explanation.push(`The attacker\'s controller gains ${attacker.power} life from lifelink.`);
      citations.push('CR 702.15 (lifelink)');
    }
    
    return { answer, explanation, citations };
  }
}

// ============================================================================
// CARD INTERACTION HANDLER
// ============================================================================

interface CardInteraction {
  cards: string[];
  answer: string;
  explanation: string[];
  citations: string[];
}

const CARD_INTERACTIONS: CardInteraction[] = [
  {
    cards: ['humility', 'opalescence'],
    answer: 'All enchantments become 1/1 creatures with no abilities. Humility applies in layer 6 (removes abilities) and layer 7b (sets P/T to 1/1).',
    explanation: [
      'Opalescence makes all non-Aura enchantments into creatures (Layer 4).',
      'Humility then removes all abilities from creatures (Layer 6).',
      'Humility also sets all creatures to 1/1 (Layer 7b).',
      'The order depends on timestamps, but both effects apply in their respective layers.'
    ],
    citations: ['CR 613.1d (Layer 4)', 'CR 613.1f (Layer 6)', 'CR 613.3b (Layer 7b)', 'CR 613.7 (timestamps)']
  },
  {
    cards: ['blood moon', 'urborg'],
    answer: 'Nonbasic lands are Mountains with no other abilities. Blood Moon removes Urborg\'s ability.',
    explanation: [
      'Both cards operate in Layer 4 (type-changing effects).',
      'Blood Moon makes nonbasic lands Mountains (removing other land types).',
      'Urborg\'s ability is removed because Blood Moon makes it a Mountain.',
      'The final result: all nonbasic lands are just Mountains.'
    ],
    citations: ['CR 613.1d (Layer 4)', 'CR 613.4 (timestamp order)', 'CR 305.7 (land subtypes)']
  },
  {
    cards: ['blood artist', 'zulaport cutthroat'],
    answer: 'Both trigger when a creature dies. Use APNAP order to put triggers on the stack.',
    explanation: [
      'When a creature dies, both Blood Artist and Zulaport Cutthroat trigger.',
      'Active Player (AP) puts their triggers on the stack first, then Non-Active Player (NAP).',
      'Triggers resolve in LIFO order, so NAP\'s triggers resolve first.',
      'Each trigger causes loss of 1 life and gain of 1 life independently.'
    ],
    citations: ['CR 603.3b (APNAP order)', 'CR 405.3 (stack LIFO)', 'CR 603.2 (triggered abilities)']
  }
];

export class CardInteractionHandler extends BaseHandler {
  name = 'CardInteractionHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'CardInteraction';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['extract_cards'];
    
    const cardNames = input.routedIntent.analysis.cardNames;
    
    if (cardNames.length < 2) {
      return this.createFailureResponse(
        'Need at least two cards to analyze an interaction.',
        this.createDebug(steps, [], Date.now() - startTime)
      );
    }
    
    steps.push('lookup_interaction');
    
    // Look up known interaction
    const interaction = this.findInteraction(cardNames);
    
    if (interaction) {
      steps.push('format_response');
      return this.createSuccessResponse(
        interaction.answer,
        interaction.explanation,
        interaction.citations,
        0.95,
        this.createDebug(steps, ['interaction_database'], Date.now() - startTime)
      );
    }
    
    // No known interaction
    return this.createFailureResponse(
      `I don't have a specific ruling for the interaction between ${cardNames.join(' and ')}.`,
      this.createDebug(steps, ['interaction_database'], Date.now() - startTime)
    );
  }
  
  private findInteraction(cardNames: string[]): CardInteraction | null {
    const normalizedNames = cardNames.map(n => n.toLowerCase());
    
    for (const interaction of CARD_INTERACTIONS) {
      const matches = interaction.cards.every(c => 
        normalizedNames.some(n => n.includes(c) || c.includes(n))
      );
      
      if (matches) {
        return interaction;
      }
    }
    
    return null;
  }
}

// ============================================================================
// KEYWORD RULES HANDLER
// ============================================================================

interface KeywordRule {
  keyword: string;
  answer: string;
  explanation: string[];
  citations: string[];
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    keyword: 'deathtouch',
    answer: 'Deathtouch means any amount of damage dealt by this creature is enough to destroy another creature.',
    explanation: [
      'A creature with deathtouch that deals any damage to another creature destroys it.',
      'This applies to both combat damage and non-combat damage (like fighting).',
      'Deathtouch does not affect planeswalkers or players.',
      'One point of damage from a deathtouch creature is considered "lethal damage" for damage assignment.'
    ],
    citations: ['CR 702.2 (deathtouch)', 'CR 702.2b (lethal damage)', 'CR 510.1c (damage assignment)']
  },
  {
    keyword: 'first strike',
    answer: 'First strike means this creature deals combat damage before creatures without first strike.',
    explanation: [
      'During combat, if any creature has first strike or double strike, there\'s a first strike damage step.',
      'Creatures with first strike deal damage in this step.',
      'Creatures without first strike deal damage in the regular combat damage step.',
      'If a creature dies from first strike damage, it doesn\'t deal combat damage.'
    ],
    citations: ['CR 702.7 (first strike)', 'CR 510.4 (first strike damage step)']
  },
  {
    keyword: 'trample',
    answer: 'Trample means excess combat damage is dealt to the defending player or planeswalker.',
    explanation: [
      'When assigning combat damage, you must assign lethal damage to each blocker first.',
      'After assigning lethal damage, remaining damage can be dealt to the player/planeswalker.',
      'Deathtouch + Trample: only 1 damage is "lethal" to each blocker, rest tramples over.',
      'If blockers have indestructible, you still only need to assign lethal damage worth.'
    ],
    citations: ['CR 702.19 (trample)', 'CR 702.19c (damage assignment)', 'CR 702.2c (deathtouch + trample)']
  },
  {
    keyword: 'protection',
    answer: 'Protection from [quality] means: can\'t be damaged, enchanted/equipped, blocked, or targeted by sources with that quality (D.E.B.T.).',
    explanation: [
      'D - Damage from sources with the quality is prevented.',
      'E - Can\'t be Enchanted or Equipped by permanents with the quality.',
      'B - Can\'t be Blocked by creatures with the quality.',
      'T - Can\'t be Targeted by spells or abilities from sources with the quality.',
      'Protection does NOT prevent: board wipes, sacrifice effects, or non-targeting effects.'
    ],
    citations: ['CR 702.16 (protection)', 'CR 702.16a (DEBT)', 'CR 702.16b (doesn\'t prevent)']
  },
  {
    keyword: 'indestructible',
    answer: 'Indestructible means the permanent cannot be destroyed by damage or effects that say "destroy".',
    explanation: [
      'Indestructible permanents ignore lethal damage - they don\'t die from it.',
      'Effects that say "destroy" don\'t work on indestructible permanents.',
      'Indestructible does NOT prevent: sacrifice, exile, -X/-X effects that reduce toughness to 0, or being put into graveyard as a state-based action for other reasons.',
      'Deathtouch damage is dealt but doesn\'t destroy an indestructible creature.'
    ],
    citations: ['CR 702.12 (indestructible)', 'CR 702.12b (damage and destroy effects)', 'CR 704.5 (state-based actions)']
  }
];

export class KeywordRulesHandler extends BaseHandler {
  name = 'KeywordRulesHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'KeywordRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['extract_keywords'];
    
    const keywords = input.routedIntent.analysis.keywords;
    
    if (keywords.length === 0) {
      return this.createFailureResponse(
        'No keyword ability detected in your question.',
        this.createDebug(steps, [], Date.now() - startTime)
      );
    }
    
    steps.push('lookup_keyword');
    
    // Find matching keyword rule
    for (const keyword of keywords) {
      const rule = KEYWORD_RULES.find(r => 
        r.keyword.toLowerCase() === keyword.toLowerCase()
      );
      
      if (rule) {
        steps.push('format_response');
        return this.createSuccessResponse(
          rule.answer,
          rule.explanation,
          rule.citations,
          0.95,
          this.createDebug(steps, ['keyword_database'], Date.now() - startTime)
        );
      }
    }
    
    return this.createFailureResponse(
      `I don't have a specific ruling for the keyword "${keywords[0]}".`,
      this.createDebug(steps, ['keyword_database'], Date.now() - startTime)
    );
  }
}

// ============================================================================
// ZONE REPLACEMENT HANDLER
// ============================================================================

export class ZoneReplacementHandler extends BaseHandler {
  name = 'ZoneReplacementHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'ZoneReplacement';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['analyze_zone_question'];
    
    const text = input.questionText.toLowerCase();
    const analysis = input.routedIntent.analysis;
    
    // Check for specific patterns
    if (text.includes('rest in peace') && text.includes('dredge')) {
      steps.push('handle_rip_dredge');
      return this.handleRIPDredge(steps, startTime);
    }
    
    if (text.includes('blink') || text.includes('flicker') || text.includes('exile and return')) {
      steps.push('handle_blink');
      return this.handleBlink(steps, startTime);
    }
    
    if (text.includes('persist') || text.includes('undying')) {
      steps.push('handle_persist_undying');
      return this.handlePersistUndying(text, steps, startTime);
    }
    
    return this.createFailureResponse(
      'Could not identify the zone replacement question.',
      this.createDebug(steps, [], Date.now() - startTime)
    );
  }
  
  private handleRIPDredge(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'Rest in Peace prevents dredge from working. The card goes to exile instead of the graveyard, so there is nothing to dredge.',
      [
        'Rest in Peace replaces all cards going to the graveyard with exile instead.',
        'Dredge requires replacing a draw with returning a card from your graveyard.',
        'Since the card with dredge is exiled (not in graveyard), dredge cannot be activated.',
        'You draw 2 cards again instead of using dredge.'
      ],
      ['CR 614.1 (replacement effects)', 'CR 702.52 (dredge)', 'CR 614.6 (replacement effect order)'],
      0.95,
      this.createDebug(steps, ['replacement_rules'], Date.now() - startTime)
    );
  }
  
  private handleBlink(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'When a permanent is exiled and returns to the battlefield, it is a new object with no memory of its previous existence.',
      [
        'The permanent becomes a new object when it returns (CR 400.7).',
        'All counters, equipment, auras, and modifications are removed.',
        'Any "enters the battlefield" triggers will trigger again.',
        '"Leaves the battlefield" triggers will trigger when the permanent is exiled.',
        'If the blink effect says "under your control", you control it regardless of who owned it before.'
      ],
      ['CR 400.7 (new object)', 'CR 603.6 (ETB triggers)', 'CR 603.10 (LTB triggers)'],
      0.95,
      this.createDebug(steps, ['zone_rules'], Date.now() - startTime)
    );
  }
  
  private handlePersistUndying(text: string, steps: string[], startTime: number): HandlerResponse {
    const isPersist = text.includes('persist');
    const keyword = isPersist ? 'Persist' : 'Undying';
    const counterType = isPersist ? '-1/-1' : '+1/+1';
    const oppositeCounter = isPersist ? '+1/+1' : '-1/-1';
    
    return this.createSuccessResponse(
      `${keyword} triggers when the creature dies without a ${counterType} counter. It returns with a ${counterType} counter.`,
      [
        `${keyword} is a triggered ability that triggers when the creature dies (state-based action, CR 704.5q).`,
        `It only triggers if the creature had no ${counterType} counter on it when it died.`,
        `The creature returns to the battlefield with a ${counterType} counter.`,
        `If the creature had a ${oppositeCounter} counter, the counters would annihilate each other (CR 704.5q).`,
        `Because of this counter removal, ${keyword} can trigger multiple times if you add ${oppositeCounter} counters.`
      ],
      [`CR 702.78 (${keyword.toLowerCase()})`, 'CR 704.5q (counter annihilation)', 'CR 603.2 (triggered abilities)'],
      0.95,
      this.createDebug(steps, ['keyword_rules'], Date.now() - startTime)
    );
  }
}

// ============================================================================
// STACK TIMING HANDLER
// ============================================================================

export class StackTimingHandler extends BaseHandler {
  name = 'StackTimingHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'StackTiming';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['analyze_timing_question'];
    
    const text = input.questionText.toLowerCase();
    
    // Check for fizzle question
    if (text.includes('fizzle') || 
        (text.includes('target') && (text.includes('dies') || text.includes('illegal')))) {
      steps.push('handle_fizzle');
      return this.handleFizzle(steps, startTime);
    }
    
    // Check for split second
    if (text.includes('split second')) {
      steps.push('handle_split_second');
      return this.handleSplitSecond(steps, startTime);
    }
    
    // Check for response timing
    if (text.includes('in response') || text.includes('respond')) {
      steps.push('handle_response');
      return this.handleResponse(text, steps, startTime);
    }
    
    return this.createFailureResponse(
      'Could not identify the stack/timing question.',
      this.createDebug(steps, [], Date.now() - startTime)
    );
  }
  
  private handleFizzle(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'A spell "fizzles" (is countered by the rules) when all its targets become illegal before it resolves.',
      [
        'When a spell tries to resolve, the game checks if its targets are still legal.',
        'If ALL targets are now illegal, the spell is countered by the rules (CR 608.2b).',
        'The spell goes to the graveyard without any effect.',
        'Example: Shock targeting a 2/2, opponent responds with Giant Growth. Shock still deals 2 damage to the 2/5.',
        'Example: Shock targeting a 2/2, opponent sacrifices it. Shock fizzles because its only target is gone.'
      ],
      ['CR 608.2b (illegal targets)', 'CR 701.5 (counter)', 'CR 115.7 (target legality)'],
      0.95,
      this.createDebug(steps, ['stack_rules'], Date.now() - startTime)
    );
  }
  
  private handleSplitSecond(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'While a spell with split second is on the stack, players cannot cast spells or activate non-mana abilities.',
      [
        'Split second prevents casting spells and activating abilities (except mana abilities).',
        'Triggered abilities still trigger and go on the stack normally.',
        'Mana abilities can still be activated.',
        'Special actions like morphing can still be taken.',
        'Once the split second spell resolves or leaves the stack, normal play resumes.'
      ],
      ['CR 702.60 (split second)', 'CR 702.60a (restrictions)', 'CR 605.1 (mana abilities)'],
      0.95,
      this.createDebug(steps, ['keyword_rules'], Date.now() - startTime)
    );
  }
  
  private handleResponse(text: string, steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'You can respond to spells and abilities on the stack with instants and abilities at instant speed.',
      [
        'When a spell or ability is on the stack, each player gets priority.',
        'The player with priority can cast instants or activate abilities.',
        'Responses go on top of the stack and resolve first (LIFO order).',
        'Both players must pass priority in succession for the top item to resolve.',
        'After an item resolves, the active player gets priority again.'
      ],
      ['CR 117.1 (priority)', 'CR 117.4 (passing priority)', 'CR 405.3 (stack LIFO)'],
      0.90,
      this.createDebug(steps, ['stack_rules'], Date.now() - startTime)
    );
  }
}

// ============================================================================
// GENERAL RULES HANDLER
// ============================================================================

export class GeneralRulesHandler extends BaseHandler {
  name = 'GeneralRulesHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'GeneralRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    const steps: string[] = ['analyze_rules_question'];
    
    const text = input.questionText.toLowerCase();
    
    // State-based actions
    if (text.includes('state-based') || text.includes('sba')) {
      steps.push('handle_sba');
      return this.handleSBA(steps, startTime);
    }
    
    // Legend rule
    if (text.includes('legend') && text.includes('rule')) {
      steps.push('handle_legend_rule');
      return this.handleLegendRule(steps, startTime);
    }
    
    // Layer system
    if (text.includes('layer')) {
      steps.push('handle_layers');
      return this.handleLayers(steps, startTime);
    }
    
    return this.createFailureResponse(
      'Could not identify the specific rules question.',
      this.createDebug(steps, [], Date.now() - startTime)
    );
  }
  
  private handleSBA(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'State-based actions are checked whenever a player would receive priority. They don\'t use the stack.',
      [
        'Common SBAs: creature with 0 or less toughness dies, creature with lethal damage dies.',
        'Legend rule: if you control 2+ legendary permanents with same name, choose one to keep.',
        'Aura/Equipment attached to illegal permanent falls off.',
        '+1/+1 and -1/-1 counters on same permanent annihilate.',
        'SBAs are checked simultaneously and repeatedly until none apply.'
      ],
      ['CR 704 (state-based actions)', 'CR 704.5a-t (specific SBAs)', 'CR 704.3 (SBA timing)'],
      0.90,
      this.createDebug(steps, ['sba_rules'], Date.now() - startTime)
    );
  }
  
  private handleLegendRule(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'The legend rule: if you control two or more legendary permanents with the same name, you choose one to keep and put the rest into the graveyard.',
      [
        'This is a state-based action (CR 704.5j).',
        'It only affects permanents YOU control - opponents can have their own copy.',
        'The permanents don\'t "destroy" each other - they\'re put into graveyard as a state-based action.',
        'This means indestructible doesn\'t save them.',
        'You choose which one to keep.'
      ],
      ['CR 704.5j (legend rule)', 'CR 205.4d (legendary supertype)'],
      0.95,
      this.createDebug(steps, ['sba_rules'], Date.now() - startTime)
    );
  }
  
  private handleLayers(steps: string[], startTime: number): HandlerResponse {
    return this.createSuccessResponse(
      'The layer system determines the order in which continuous effects are applied.',
      [
        'Layer 1: Copy effects',
        'Layer 2: Control-changing effects',
        'Layer 3: Text-changing effects',
        'Layer 4: Type-changing effects',
        'Layer 5: Color-changing effects',
        'Layer 6: Ability-adding/removing effects',
        'Layer 7: Power/toughness effects (with sublayers 7a-7d)',
        'Within a layer, effects are applied in timestamp order unless there\'s a dependency.'
      ],
      ['CR 613 (layer system)', 'CR 613.1 (layer list)', 'CR 613.7 (timestamp order)', 'CR 613.8 (dependencies)'],
      0.90,
      this.createDebug(steps, ['layer_rules'], Date.now() - startTime)
    );
  }
}

// ============================================================================
// NON-RULES HANDLER
// ============================================================================

export class NonRulesHandler extends BaseHandler {
  name = 'NonRulesHandler';
  
  canHandle(intent: IntentKind): boolean {
    return intent === 'NonRules';
  }
  
  async handle(input: HandlerInput): Promise<HandlerResponse> {
    const startTime = Date.now();
    
    return this.createSuccessResponse(
      'This appears to be a non-rules question. I\'m specialized in MTG rules - for gameplay strategy, lore, or card evaluation, you might want to check other resources.',
      [
        'I\'m designed to answer questions about Magic: The Gathering rules.',
        'For strategy and deck building, try MTGGoldfish or ChannelFireball.',
        'For lore and story, the Magic Story articles on the official site are great.',
        'For card prices and trading, check TCGPlayer or CardKingdom.'
      ],
      [],
      0.80,
      this.createDebug(['identify_non_rules'], [], Date.now() - startTime)
    );
  }
}

// ============================================================================
// FACTORY FUNCTIONS
// ============================================================================

export function createAllHandlers(): Array<{ intent: IntentKind; handler: Handler }> {
  return [
    { intent: 'CombatResolution', handler: new CombatResolutionHandler() },
    { intent: 'CardInteraction', handler: new CardInteractionHandler() },
    { intent: 'KeywordRules', handler: new KeywordRulesHandler() },
    { intent: 'ZoneReplacement', handler: new ZoneReplacementHandler() },
    { intent: 'StackTiming', handler: new StackTimingHandler() },
    { intent: 'GeneralRules', handler: new GeneralRulesHandler() },
    { intent: 'NonRules', handler: new NonRulesHandler() }
  ];
}
