/**
 * Rules Kernel
 * 
 * Adapter that connects to the mtg-integration RulesEngineOrchestrator.
 * Takes EngineRequest and returns QAResult using the deterministic rules engine.
 * 
 * This is where all the actual rules calculations happen.
 */

import {
  EngineRequest,
  SimulationEngineRequest,
  StaticEngineRequest,
  ScenarioDefinition,
  PermanentDefinition,
  QAResult,
  RuleCitationLite,
  COMBAT_KEYWORDS
} from './types.js';

// ============================================================================
// RULES DATABASE (embedded for now)
// ============================================================================

const KEYWORD_RULES: Record<string, { rule: string; text: string }> = {
  'deathtouch': {
    rule: 'CR 702.2',
    text: 'Any amount of damage dealt by a source with deathtouch to a creature is considered lethal damage. A creature dealt damage by a source with deathtouch is destroyed as a state-based action.'
  },
  'first strike': {
    rule: 'CR 702.7',
    text: 'A creature with first strike deals combat damage during the first combat damage step. Creatures without first strike or double strike do not deal combat damage during this step.'
  },
  'double strike': {
    rule: 'CR 702.4',
    text: 'A creature with double strike deals both first-strike and regular combat damage. It deals damage in both combat damage steps.'
  },
  'trample': {
    rule: 'CR 702.19',
    text: 'If an attacking creature with trample is blocked, the attacking creature first assigns lethal damage to each creature blocking it, then may assign remaining damage to the defending player or planeswalker.'
  },
  'flying': {
    rule: 'CR 702.9',
    text: 'A creature with flying can only be blocked by creatures with flying or reach.'
  },
  'reach': {
    rule: 'CR 702.17',
    text: 'A creature with reach can block creatures with flying.'
  },
  'lifelink': {
    rule: 'CR 702.15',
    text: 'Damage dealt by a source with lifelink causes that source\'s controller to gain that much life.'
  },
  'vigilance': {
    rule: 'CR 702.20',
    text: 'Attacking doesn\'t cause a creature with vigilance to tap.'
  },
  'haste': {
    rule: 'CR 702.10',
    text: 'A creature with haste can attack and use activated abilities with the tap symbol even if it hasn\'t been continuously controlled since the beginning of its controller\'s most recent turn.'
  },
  'hexproof': {
    rule: 'CR 702.11',
    text: 'A permanent with hexproof can\'t be the target of spells or abilities your opponents control.'
  },
  'indestructible': {
    rule: 'CR 702.12',
    text: 'A permanent with indestructible can\'t be destroyed. Effects that say "destroy" don\'t work on it, and lethal damage doesn\'t destroy it.'
  },
  'menace': {
    rule: 'CR 702.110',
    text: 'A creature with menace can\'t be blocked except by two or more creatures.'
  },
  'defender': {
    rule: 'CR 702.3',
    text: 'A creature with defender can\'t attack.'
  },
  'flash': {
    rule: 'CR 702.8',
    text: 'A spell with flash can be cast any time you could cast an instant.'
  },
  'infect': {
    rule: 'CR 702.89',
    text: 'Damage dealt by a source with infect to a creature is dealt in the form of -1/-1 counters. Damage dealt to a player is dealt in the form of poison counters.'
  },
  'wither': {
    rule: 'CR 702.79',
    text: 'Damage dealt by a source with wither to a creature is dealt in the form of -1/-1 counters.'
  }
};

// ============================================================================
// RULES KERNEL CLASS
// ============================================================================

export class RulesKernel {
  private trace: string[] = [];
  private citations: RuleCitationLite[] = [];
  
  /**
   * Handle an EngineRequest and return QAResult
   */
  handle(request: EngineRequest): QAResult {
    this.trace = [];
    this.citations = [];
    
    try {
      if (request.kind === 'Simulation') {
        return this.handleSimulation(request);
      } else {
        return this.handleStatic(request);
      }
    } catch (error) {
      return {
        success: false,
        answer: 'An error occurred while processing the rules question.',
        details: [error instanceof Error ? error.message : String(error)],
        citations: [],
        trace: this.trace
      };
    }
  }
  
  // ============================================================================
  // SIMULATION HANDLING
  // ============================================================================
  
  private handleSimulation(request: SimulationEngineRequest): QAResult {
    this.trace.push(`Handling simulation: ${request.question.type}`);
    
    switch (request.question.type) {
      case 'explainCombatOutcome':
        return this.handleCombatOutcome(request);
      
      case 'whatDiesAfterSBAs':
        return this.handleWhatDies(request);
      
      case 'finalCharacteristics':
        return this.handleFinalCharacteristics(request);
      
      case 'explainLayers':
        return this.handleExplainLayers(request);
      
      case 'explainInteraction':
        return this.handleExplainInteraction(request);
      
      default:
        return {
          success: false,
          answer: `Unknown simulation question type: ${(request.question as any).type}`,
          details: [],
          citations: [],
          trace: this.trace
        };
    }
  }
  
  // ============================================================================
  // COMBAT RESOLUTION
  // ============================================================================
  
  private handleCombatOutcome(request: SimulationEngineRequest): QAResult {
    const question = request.question as { type: 'explainCombatOutcome'; attackers: string[]; blockers: Record<string, string[]> };
    const scenario = request.scenario;
    
    this.trace.push('Resolving combat damage');
    this.addCitation('CR 510.1', 'Combat damage step');
    
    const details: string[] = [];
    const survivors: string[] = [];
    const deaths: string[] = [];
    let playerDamage = 0;
    
    // Get all permanents
    const permanents = new Map<string, PermanentDefinition>();
    for (const perm of scenario.battlefield) {
      permanents.set(perm.id, perm);
    }
    
    // Process each attacker
    for (const attackerId of question.attackers) {
      const attacker = permanents.get(attackerId);
      if (!attacker) continue;
      
      const blockerIds = question.blockers[attackerId] || [];
      
      if (blockerIds.length === 0) {
        // Unblocked - damage to player
        const damage = attacker.power || 0;
        playerDamage += damage;
        details.push(`${attacker.name} is unblocked and deals ${damage} damage to the defending player.`);
        survivors.push(attackerId);
        
        if (attacker.keywords?.includes('lifelink')) {
          details.push(`  → Controller gains ${damage} life from lifelink.`);
          this.addCitation('CR 702.15', 'Lifelink');
        }
      } else {
        // Blocked
        const blockers = blockerIds.map(id => permanents.get(id)).filter(Boolean) as PermanentDefinition[];
        
        details.push(`${attacker.name} is blocked by ${blockers.map(b => b.name).join(', ')}.`);
        
        // Calculate combat
        const combatResult = this.calculateCombatDamage(attacker, blockers);
        
        // Apply results
        for (const result of combatResult.results) {
          details.push(`  → ${result}`);
        }
        
        // Track deaths
        if (combatResult.attackerDies) {
          deaths.push(attackerId);
        } else {
          survivors.push(attackerId);
        }
        
        for (let i = 0; i < blockers.length; i++) {
          if (combatResult.blockersDie[i]) {
            deaths.push(blockerIds[i]);
          } else {
            survivors.push(blockerIds[i]);
          }
        }
        
        // Trample damage
        if (combatResult.trampleDamage > 0) {
          playerDamage += combatResult.trampleDamage;
          details.push(`  → ${combatResult.trampleDamage} trample damage to defending player.`);
          this.addCitation('CR 702.19', 'Trample');
        }
        
        // Add citations for keywords used
        for (const citation of combatResult.citations) {
          this.addCitation(citation.rule, citation.note);
        }
      }
    }
    
    // Build answer
    let answer: string;
    if (deaths.length === 0) {
      answer = 'No creatures die in this combat.';
    } else {
      const deadNames = deaths.map(id => permanents.get(id)?.name || id);
      answer = `${deadNames.join(' and ')} ${deaths.length === 1 ? 'dies' : 'die'} in this combat.`;
    }
    
    if (playerDamage > 0) {
      answer += ` The defending player takes ${playerDamage} damage.`;
    }
    
    return {
      success: true,
      answer,
      details,
      citations: this.citations,
      trace: this.trace,
      data: {
        deaths,
        survivors,
        playerDamage
      }
    };
  }
  
  /**
   * Calculate combat damage between attacker and blockers
   */
  private calculateCombatDamage(
    attacker: PermanentDefinition,
    blockers: PermanentDefinition[]
  ): {
    results: string[];
    attackerDies: boolean;
    blockersDie: boolean[];
    trampleDamage: number;
    citations: RuleCitationLite[];
  } {
    const results: string[] = [];
    const citations: RuleCitationLite[] = [];
    
    const attackerPower = attacker.power || 0;
    const attackerToughness = attacker.toughness || 0;
    const attackerKeywords = attacker.keywords || [];
    
    const hasDeathtouch = attackerKeywords.includes('deathtouch');
    const hasTrample = attackerKeywords.includes('trample');
    const hasFirstStrike = attackerKeywords.includes('first strike');
    const hasDoubleStrike = attackerKeywords.includes('double strike');
    const hasLifelink = attackerKeywords.includes('lifelink');
    const isIndestructible = attackerKeywords.includes('indestructible');
    
    // Calculate total blocker damage to attacker
    let damageToAttacker = 0;
    const blockersDie: boolean[] = [];
    let damageAssigned = 0;
    
    for (const blocker of blockers) {
      const blockerPower = blocker.power || 0;
      const blockerToughness = blocker.toughness || 0;
      const blockerKeywords = blocker.keywords || [];
      
      const blockerHasDeathtouch = blockerKeywords.includes('deathtouch');
      const blockerIsIndestructible = blockerKeywords.includes('indestructible');
      
      // Blocker deals damage to attacker
      if (!hasFirstStrike || blockerKeywords.includes('first strike') || blockerKeywords.includes('double strike')) {
        damageToAttacker += blockerPower;
      }
      
      // Calculate lethal damage to this blocker
      let lethalDamage = blockerToughness;
      if (hasDeathtouch) {
        lethalDamage = 1;
        citations.push({ rule: 'CR 702.2', note: 'Deathtouch makes 1 damage lethal' });
      }
      
      // Assign damage to blocker
      const damageToBlocker = Math.min(lethalDamage, attackerPower - damageAssigned);
      damageAssigned += damageToBlocker;
      
      // Does blocker die?
      if (blockerIsIndestructible) {
        blockersDie.push(false);
        results.push(`${blocker.name} takes ${damageToBlocker} damage but is indestructible.`);
        citations.push({ rule: 'CR 702.12', note: 'Indestructible' });
      } else if (damageToBlocker >= lethalDamage) {
        blockersDie.push(true);
        results.push(`${blocker.name} takes ${damageToBlocker} damage (lethal) and dies.`);
      } else {
        blockersDie.push(false);
        results.push(`${blocker.name} takes ${damageToBlocker} damage and survives.`);
      }
      
      // Does blocker's deathtouch kill attacker?
      if (blockerHasDeathtouch && blockerPower > 0) {
        results.push(`${blocker.name} has deathtouch.`);
        citations.push({ rule: 'CR 702.2', note: 'Deathtouch' });
      }
    }
    
    // Calculate trample damage
    let trampleDamage = 0;
    if (hasTrample) {
      const totalBlockerToughness = blockers.reduce((sum, b) => sum + (b.toughness || 0), 0);
      const lethalToBlockers = hasDeathtouch ? blockers.length : totalBlockerToughness;
      trampleDamage = Math.max(0, attackerPower - lethalToBlockers);
    }
    
    // Does attacker die?
    let attackerDies = false;
    const lethalToAttacker = blockers.some(b => b.keywords?.includes('deathtouch')) ? 1 : attackerToughness;
    
    if (isIndestructible) {
      results.push(`${attacker.name} is indestructible and survives.`);
      citations.push({ rule: 'CR 702.12', note: 'Indestructible' });
    } else if (damageToAttacker >= lethalToAttacker) {
      attackerDies = true;
      results.push(`${attacker.name} takes ${damageToAttacker} damage (lethal) and dies.`);
    } else {
      results.push(`${attacker.name} takes ${damageToAttacker} damage and survives.`);
    }
    
    return {
      results,
      attackerDies,
      blockersDie,
      trampleDamage,
      citations
    };
  }
  
  // ============================================================================
  // WHAT DIES AFTER SBAS
  // ============================================================================
  
  private handleWhatDies(request: SimulationEngineRequest): QAResult {
    this.trace.push('Checking state-based actions');
    this.addCitation('CR 704.5', 'State-based actions');
    
    const details: string[] = [];
    const deaths: string[] = [];
    
    for (const perm of request.scenario.battlefield) {
      const damage = perm.damage || 0;
      const toughness = perm.toughness || 0;
      
      // Check lethal damage
      if (damage >= toughness && toughness > 0) {
        if (!perm.keywords?.includes('indestructible')) {
          deaths.push(perm.id);
          details.push(`${perm.name} has ${damage} damage marked, which is >= its toughness (${toughness}). It dies.`);
          this.addCitation('CR 704.5g', 'Lethal damage');
        } else {
          details.push(`${perm.name} has lethal damage but is indestructible.`);
          this.addCitation('CR 702.12', 'Indestructible');
        }
      }
      
      // Check 0 toughness
      if (toughness <= 0) {
        deaths.push(perm.id);
        details.push(`${perm.name} has ${toughness} toughness and dies.`);
        this.addCitation('CR 704.5f', 'Zero toughness');
      }
    }
    
    const answer = deaths.length === 0 
      ? 'No creatures would die from state-based actions.'
      : `${deaths.length} creature(s) would die from state-based actions.`;
    
    return {
      success: true,
      answer,
      details,
      citations: this.citations,
      trace: this.trace,
      data: { deaths }
    };
  }
  
  // ============================================================================
  // FINAL CHARACTERISTICS
  // ============================================================================
  
  private handleFinalCharacteristics(request: SimulationEngineRequest): QAResult {
    const question = request.question as { type: 'finalCharacteristics'; objectId: string };
    
    const perm = request.scenario.battlefield.find(p => p.id === question.objectId);
    
    if (!perm) {
      return {
        success: false,
        answer: `Object ${question.objectId} not found`,
        details: [],
        citations: [],
        trace: this.trace
      };
    }
    
    this.trace.push(`Getting characteristics for ${perm.name}`);
    this.addCitation('CR 613.1', 'Layer system');
    
    const details: string[] = [
      `Name: ${perm.name}`,
      `Power/Toughness: ${perm.power}/${perm.toughness}`,
      `Keywords: ${perm.keywords?.join(', ') || 'none'}`,
      `Controller: ${perm.controllerId}`,
      `Damage marked: ${perm.damage || 0}`
    ];
    
    return {
      success: true,
      answer: `${perm.name} is a ${perm.power}/${perm.toughness} with ${perm.keywords?.join(', ') || 'no keywords'}.`,
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  // ============================================================================
  // EXPLAIN LAYERS
  // ============================================================================
  
  private handleExplainLayers(request: SimulationEngineRequest): QAResult {
    const question = request.question as { type: 'explainLayers'; objectId: string };
    
    this.trace.push('Explaining layer system');
    this.addCitation('CR 613.1', 'Continuous effects are applied in a series of layers');
    
    const details: string[] = [
      'Layer 1: Copy effects',
      'Layer 2: Control-changing effects',
      'Layer 3: Text-changing effects',
      'Layer 4: Type-changing effects',
      'Layer 5: Color-changing effects',
      'Layer 6: Ability-adding/removing effects',
      'Layer 7: Power/toughness changing effects (7a-7e sublayers)'
    ];
    
    this.addCitation('CR 613.7', 'Timestamp order within layers');
    details.push('Within each layer, effects are applied in timestamp order.');
    
    return {
      success: true,
      answer: 'The layer system determines how continuous effects are applied.',
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  // ============================================================================
  // EXPLAIN INTERACTION
  // ============================================================================
  
  private handleExplainInteraction(request: SimulationEngineRequest): QAResult {
    const question = request.question as { type: 'explainInteraction'; focusObjects: string[] };
    const scenario = request.scenario;
    
    this.trace.push('Analyzing card interaction');
    
    // Get the cards
    const cards = question.focusObjects
      .map(id => scenario.battlefield.find(p => p.id === id))
      .filter(Boolean) as PermanentDefinition[];
    
    if (cards.length === 0) {
      return {
        success: false,
        answer: 'No cards found to analyze',
        details: [],
        citations: [],
        trace: this.trace
      };
    }
    
    const cardNames = cards.map(c => c.name.toLowerCase());
    const details: string[] = [];
    
    // Check for known interactions
    if (cardNames.includes('humility') && cardNames.includes('opalescence')) {
      return this.explainHumilityOpalescence();
    }
    
    if (cardNames.includes('blood moon') && 
        (cardNames.includes('urborg') || cardNames.some(n => n.includes('urborg')))) {
      return this.explainBloodMoonUrborg();
    }
    
    // Generic interaction explanation
    this.addCitation('CR 613.1', 'Layer system');
    details.push(`Analyzing interaction between: ${cards.map(c => c.name).join(', ')}`);
    details.push('Static abilities are applied in layer order.');
    details.push('Timestamp determines order within the same layer.');
    
    return {
      success: true,
      answer: `The interaction between ${cards.map(c => c.name).join(' and ')} depends on their effects and timestamps.`,
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  /**
   * Explain Humility + Opalescence interaction
   */
  private explainHumilityOpalescence(): QAResult {
    this.addCitation('CR 613.1', 'Layer system');
    this.addCitation('CR 613.6', 'Layer 6 - ability adding/removing');
    this.addCitation('CR 613.4', 'Layer 7 - P/T effects');
    this.addCitation('CR 613.7', 'Timestamp order');
    
    const details = [
      'Both Humility and Opalescence have effects in layers 6 and 7.',
      'Opalescence makes all enchantments into creatures (layer 4), then sets P/T based on mana value (layer 7b).',
      'Humility removes all abilities from creatures (layer 6) and sets P/T to 1/1 (layer 7b).',
      'Within each layer, effects apply in timestamp order.',
      '',
      'If Humility entered the battlefield LAST:',
      '  1. Opalescence makes enchantments creatures',
      '  2. Humility removes abilities (including Opalescence\'s P/T-setting)',
      '  3. Humility sets all creatures to 1/1',
      '  Result: All creatures are 1/1 with no abilities',
      '',
      'If Opalescence entered the battlefield LAST:',
      '  1. Opalescence makes enchantments creatures',
      '  2. Humility removes abilities',
      '  3. Humility sets P/T to 1/1',
      '  4. Opalescence sets enchantment P/T to mana value',
      '  Result: Non-enchantment creatures are 1/1, enchantment-creatures are X/X where X is mana value'
    ];
    
    return {
      success: true,
      answer: 'The interaction between Humility and Opalescence depends on which entered the battlefield most recently (timestamp order).',
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  /**
   * Explain Blood Moon + Urborg interaction
   */
  private explainBloodMoonUrborg(): QAResult {
    this.addCitation('CR 613.1', 'Layer system');
    this.addCitation('CR 613.1d', 'Layer 4 - type-changing effects');
    this.addCitation('CR 613.7', 'Timestamp order');
    this.addCitation('CR 305.7', 'Basic land types grant mana abilities');
    
    const details = [
      'Blood Moon and Urborg both apply in Layer 4 (type-changing).',
      'Blood Moon: Nonbasic lands become Mountains (lose all abilities, gain "T: Add R").',
      'Urborg: All lands become Swamps in addition to their other types.',
      '',
      'If Blood Moon entered LAST:',
      '  All nonbasic lands are Mountains that tap for R only.',
      '  Urborg itself is a Mountain (not a Swamp).',
      '',
      'If Urborg entered LAST:',
      '  Blood Moon makes nonbasics into Mountains first.',
      '  Urborg then adds Swamp type to all lands.',
      '  Nonbasics are "Mountain Swamp" and can tap for R or B.'
    ];
    
    return {
      success: true,
      answer: 'Blood Moon and Urborg interaction depends on timestamp. The one that entered last has its effect applied last.',
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  // ============================================================================
  // STATIC HANDLING
  // ============================================================================
  
  private handleStatic(request: StaticEngineRequest): QAResult {
    this.trace.push(`Handling static request: ${request.question.type}`);
    
    switch (request.question.type) {
      case 'keywordRules':
        return this.handleKeywordRules(request);
      
      case 'cardRules':
        return this.handleCardRules(request);
      
      case 'rulesSection':
        return this.handleRulesSection(request);
      
      default:
        return {
          success: false,
          answer: `Unknown static question type: ${(request.question as any).type}`,
          details: [],
          citations: [],
          trace: this.trace
        };
    }
  }
  
  /**
   * Handle keyword rules lookup
   */
  private handleKeywordRules(request: StaticEngineRequest): QAResult {
    const question = request.question as { type: 'keywordRules'; keywords: string[] };
    
    const details: string[] = [];
    
    for (const keyword of question.keywords) {
      const lower = keyword.toLowerCase();
      const rules = KEYWORD_RULES[lower];
      
      if (rules) {
        details.push(`${keyword}: ${rules.text}`);
        this.addCitation(rules.rule, keyword);
      } else {
        details.push(`${keyword}: No specific rules found.`);
      }
    }
    
    const firstKeyword = question.keywords[0]?.toLowerCase();
    const firstRules = firstKeyword ? KEYWORD_RULES[firstKeyword] : null;
    
    return {
      success: true,
      answer: firstRules?.text || `Information about: ${question.keywords.join(', ')}`,
      details,
      citations: this.citations,
      trace: this.trace
    };
  }
  
  /**
   * Handle card rules lookup
   */
  private handleCardRules(request: StaticEngineRequest): QAResult {
    const question = request.question as { type: 'cardRules'; cardIds: string[] };
    
    // For now, return generic response
    // In full implementation, would look up card oracle text
    
    return {
      success: true,
      answer: `Looking up rules for: ${question.cardIds.join(', ')}`,
      details: ['Card lookup not fully implemented yet.'],
      citations: [],
      trace: this.trace
    };
  }
  
  /**
   * Handle CR section lookup
   */
  private handleRulesSection(request: StaticEngineRequest): QAResult {
    const question = request.question as { type: 'rulesSection'; crRefs: string[] };
    
    // For now, return the citations
    for (const ref of question.crRefs) {
      this.addCitation(`CR ${ref}`, 'Requested rule section');
    }
    
    return {
      success: true,
      answer: `Rules sections: ${question.crRefs.map(r => `CR ${r}`).join(', ')}`,
      details: ['Full rule text lookup not implemented yet.'],
      citations: this.citations,
      trace: this.trace
    };
  }
  
  // ============================================================================
  // HELPERS
  // ============================================================================
  
  private addCitation(rule: string, note?: string): void {
    // Avoid duplicates
    if (!this.citations.some(c => c.rule === rule)) {
      this.citations.push({ rule, note });
    }
  }
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const rulesKernel = new RulesKernel();
