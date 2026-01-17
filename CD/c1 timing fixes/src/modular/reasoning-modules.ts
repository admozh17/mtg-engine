/**
 * MTG Adaptive Router - Reasoning Modules
 * 
 * CD17: Example implementations of reasoning modules.
 * CD21: Enhanced with timestamp conflict resolution.
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ModuleRuling,
  ReasoningModule,
  EvaluatedGameState,
  CreatureStats
} from './types';
import {
  TimestampConflictResolver,
  createTimestampConflictResolver,
  TimestampAnalysisResult,
  CARD_LAYER_EFFECTS,
  doesTimingMatter
} from './timestamp-conflict-resolver';

// ============================================================================
// BASE MODULE CLASS
// ============================================================================

abstract class BaseReasoningModule implements ReasoningModule {
  abstract id: ModuleId;
  abstract name: string;
  
  abstract isRelevant(input: ModuleInput): boolean;
  abstract execute(input: ModuleInput): Promise<ModuleOutput>;
  
  protected createOutput(
    input: ModuleInput,
    rulings: ModuleRuling[],
    explanation: string,
    citations: string[],
    wasRelevant: boolean,
    startTime: number,
    warnings: string[] = []
  ): ModuleOutput {
    return {
      moduleId: this.id,
      gameState: input.gameState,
      rulings,
      explanation,
      citations,
      wasRelevant,
      executionTimeMs: Date.now() - startTime,
      warnings
    };
  }
}

// ============================================================================
// CONTINUOUS EFFECTS MODULE (Enhanced with Timestamp Resolution)
// ============================================================================

export class ContinuousEffectsModule extends BaseReasoningModule {
  id: ModuleId = 'ContinuousEffects';
  name = 'Continuous Effects (Layer System)';
  
  private timestampResolver: TimestampConflictResolver;
  
  constructor() {
    super();
    this.timestampResolver = createTimestampConflictResolver({
      generateAllScenarios: true,
      includeLayerBreakdown: true
    });
  }
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    
    // Check for layer-affecting cards
    const layerCards = Object.keys(CARD_LAYER_EFFECTS);
    if (layerCards.some(c => text.includes(c))) return true;
    
    // Check for layer-related questions
    if (/\b(layer|continuous effect|timestamp|dependency)\b/i.test(text)) return true;
    
    // Check for P/T modification
    if (/\b(power|toughness|p\/t|\d+\/\d+)\b/i.test(text) && 
        input.cards.length > 0) return true;
    
    return false;
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const text = input.analysis.normalizedText;
    const state = { ...input.gameState };
    
    // Extract card names for timestamp analysis
    const detectedCards = this.extractLayerCards(text);
    
    // Check if we need timestamp conflict resolution
    let timestampResult: TimestampAnalysisResult | null = null;
    if (detectedCards.length >= 2) {
      this.timestampResolver.resetTimestamps();
      timestampResult = this.timestampResolver.analyze(detectedCards);
      
      if (timestampResult.hasTimestampConflicts) {
        // Add timestamp explanations FIRST
        explanationParts.push(...timestampResult.explanations);
        citations.push(...timestampResult.citations);
        
        rulings.push({
          type: 'timing',
          subject: 'Timestamp order',
          ruling: `Timestamp order matters for ${detectedCards.join(' and ')}. See explanation for both scenarios.`,
          citation: 'CR 613.7',
          confidence: 0.95
        });
      }
    }
    
    // Process individual card effects
    this.processHumility(text, state, rulings, citations, explanationParts, timestampResult);
    this.processBloodMoon(text, state, rulings, citations, explanationParts);
    this.processDressDown(text, state, rulings, citations, explanationParts);
    this.processUrborg(text, state, rulings, citations, explanationParts);
    this.processOpalescence(text, state, rulings, citations, explanationParts, timestampResult);
    this.processDryad(text, state, rulings, citations, explanationParts);
    this.processPaintersServant(text, state, rulings, citations, explanationParts);
    this.processGodheadOfAwe(text, state, rulings, citations, explanationParts, timestampResult);
    this.processEnchantedEvening(text, state, rulings, citations, explanationParts);
    this.processMycosynth(text, state, rulings, citations, explanationParts);
    this.processLivingPlane(text, state, rulings, citations, explanationParts);
    
    const explanation = explanationParts.length > 0 
      ? explanationParts.join('\n\n')
      : 'Continuous effects were evaluated but no specific rulings were generated.';
    
    return {
      moduleId: this.id,
      gameState: state,
      rulings,
      explanation,
      citations: [...new Set(citations)],
      wasRelevant: rulings.length > 0,
      executionTimeMs: Date.now() - startTime,
      warnings: []
    };
  }
  
  // --------------------------------------------------------------------------
  // CARD EXTRACTION
  // --------------------------------------------------------------------------
  
  private extractLayerCards(text: string): string[] {
    const cards: string[] = [];
    
    for (const cardName of Object.keys(CARD_LAYER_EFFECTS)) {
      if (text.includes(cardName)) {
        cards.push(cardName);
      }
    }
    
    return cards;
  }
  
  // --------------------------------------------------------------------------
  // INDIVIDUAL CARD PROCESSORS
  // --------------------------------------------------------------------------
  
  private processHumility(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[],
    timestampResult: TimestampAnalysisResult | null
  ): void {
    if (!text.includes('humility')) return;
    
    state.flags.add('all-creatures-lose-abilities');
    state.continuousEffects.push({
      source: 'Humility',
      layer: 6,
      effect: 'Creatures lose all abilities',
      appliesTo: ['all-creatures']
    });
    state.continuousEffects.push({
      source: 'Humility',
      layer: 7,
      effect: 'Creatures are 1/1',
      appliesTo: ['all-creatures']
    });
    
    // Set all creatures to 1/1 (unless timestamp conflict shows otherwise)
    const shouldSet = !timestampResult?.hasTimestampConflicts ||
      timestampResult.conflicts.every(c => 
        !c.effects.some(e => e.sourceCard === 'Humility')
      );
    
    if (shouldSet) {
      for (const [name, stats] of Object.entries(state.powerToughness)) {
        state.powerToughness[name] = {
          ...stats,
          power: 1,
          toughness: 1,
          modifiers: [...(stats.modifiers || []), {
            source: 'Humility',
            layer: 7,
            powerMod: 0,
            toughnessMod: 0
          }]
        };
      }
    }
    
    // Only add basic ruling if no timestamp conflict (timestamp explanation covers it)
    if (!timestampResult?.hasTimestampConflicts) {
      rulings.push({
        type: 'ability',
        subject: 'All creatures',
        ruling: 'All creatures lose all abilities and become 1/1 due to Humility.',
        citation: 'CR 613.1, CR 613.6, CR 613.7',
        confidence: 0.95
      });
      citations.push('CR 613.1', 'CR 613.6', 'CR 613.7');
      explanationParts.push('Humility applies in layer 6 (abilities) and layer 7b (P/T setting). All creatures lose their abilities and have base power and toughness 1/1.');
    }
  }
  
  private processBloodMoon(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('blood moon')) return;
    
    state.flags.add('nonbasic-lands-are-mountains');
    state.continuousEffects.push({
      source: 'Blood Moon',
      layer: 4,
      effect: 'Nonbasic lands are Mountains',
      appliesTo: ['nonbasic-lands']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'Nonbasic lands',
      ruling: 'All nonbasic lands are Mountains and lose all other land types and abilities.',
      citation: 'CR 305.7, CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 305.7', 'CR 613.1');
    explanationParts.push('Blood Moon applies in layer 4 (type-changing). Nonbasic lands become Mountains and lose all other land types and abilities.');
  }
  
  private processDressDown(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('dress down')) return;
    
    state.flags.add('creatures-lose-abilities-until-eot');
    state.continuousEffects.push({
      source: 'Dress Down',
      layer: 6,
      effect: 'Creatures lose all abilities until end of turn',
      appliesTo: ['all-creatures']
    });
    
    rulings.push({
      type: 'ability',
      subject: 'All creatures',
      ruling: 'Creatures lose all abilities until end of turn due to Dress Down.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Dress Down removes all abilities from creatures in layer 6 until end of turn.');
  }
  
  private processUrborg(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('urborg')) return;
    
    state.continuousEffects.push({
      source: 'Urborg, Tomb of Yawgmoth',
      layer: 4,
      effect: 'All lands are Swamps in addition to their other types',
      appliesTo: ['all-lands']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All lands',
      ruling: 'All lands are Swamps in addition to their other types.',
      citation: 'CR 305.7',
      confidence: 0.95
    });
    citations.push('CR 305.7');
    explanationParts.push('Urborg applies in layer 4. All lands gain the Swamp subtype in addition to their other types.');
  }
  
  private processOpalescence(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[],
    timestampResult: TimestampAnalysisResult | null
  ): void {
    if (!text.includes('opalescence')) return;
    
    state.flags.add('enchantments-are-creatures');
    state.continuousEffects.push({
      source: 'Opalescence',
      layer: 4,
      effect: 'Non-Aura enchantments are creatures',
      appliesTo: ['non-aura-enchantments']
    });
    state.continuousEffects.push({
      source: 'Opalescence',
      layer: 7,
      effect: 'Non-Aura enchantments have P/T equal to mana value',
      appliesTo: ['non-aura-enchantments']
    });
    
    // Only add basic ruling if no timestamp conflict
    if (!timestampResult?.hasTimestampConflicts) {
      rulings.push({
        type: 'state-change',
        subject: 'Non-Aura enchantments',
        ruling: 'Each non-Aura enchantment is a creature with P/T equal to its mana value.',
        citation: 'CR 613.1, CR 613.4',
        confidence: 0.95
      });
      citations.push('CR 613.1', 'CR 613.4');
      explanationParts.push('Opalescence applies in layer 4 (type) and layer 7b (P/T setting). Non-Aura enchantments become creatures with power and toughness equal to their mana value.');
    }
  }
  
  private processDryad(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('dryad')) return;
    
    state.continuousEffects.push({
      source: 'Dryad of the Ilysian Grove',
      layer: 4,
      effect: 'Lands you control are every basic land type',
      appliesTo: ['lands-you-control']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'Your lands',
      ruling: 'Lands you control are every basic land type in addition to their other types.',
      citation: 'CR 305.7',
      confidence: 0.95
    });
    citations.push('CR 305.7');
    explanationParts.push('Dryad of the Ilysian Grove applies in layer 4. Your lands gain all basic land types (Plains, Island, Swamp, Mountain, Forest) in addition to their other types.');
  }
  
  private processPaintersServant(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes("painter's servant") && !text.includes('painter')) return;
    
    state.continuousEffects.push({
      source: "Painter's Servant",
      layer: 5,
      effect: 'All cards are the chosen color',
      appliesTo: ['all-cards-everywhere']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All cards',
      ruling: "All cards everywhere are the chosen color in addition to their other colors.",
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push("Painter's Servant applies in layer 5 (color-changing). All cards, spells, and permanents everywhere are the chosen color in addition to their other colors.");
  }
  
  private processGodheadOfAwe(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[],
    timestampResult: TimestampAnalysisResult | null
  ): void {
    if (!text.includes('godhead of awe')) return;
    
    state.continuousEffects.push({
      source: 'Godhead of Awe',
      layer: 7,
      effect: 'Other creatures are 1/1',
      appliesTo: ['other-creatures']
    });
    
    // Only add basic ruling if no timestamp conflict
    if (!timestampResult?.hasTimestampConflicts) {
      rulings.push({
        type: 'ability',
        subject: 'Other creatures',
        ruling: 'Other creatures have base power and toughness 1/1.',
        citation: 'CR 613.4',
        confidence: 0.95
      });
      citations.push('CR 613.4');
      explanationParts.push('Godhead of Awe applies in layer 7b (P/T setting). Other creatures have base power and toughness 1/1.');
    }
  }
  
  private processEnchantedEvening(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('enchanted evening')) return;
    
    state.flags.add('all-permanents-are-enchantments');
    state.continuousEffects.push({
      source: 'Enchanted Evening',
      layer: 4,
      effect: 'All permanents are enchantments',
      appliesTo: ['all-permanents']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All permanents',
      ruling: 'All permanents are enchantments in addition to their other types.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Enchanted Evening applies in layer 4 (type-changing). All permanents gain the enchantment type.');
  }
  
  private processMycosynth(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('mycosynth lattice')) return;
    
    state.flags.add('all-permanents-are-artifacts');
    state.continuousEffects.push({
      source: 'Mycosynth Lattice',
      layer: 4,
      effect: 'All permanents are artifacts',
      appliesTo: ['all-permanents']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All permanents',
      ruling: 'All permanents are artifacts in addition to their other types.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Mycosynth Lattice applies in layer 4 (type-changing). All permanents gain the artifact type.');
  }
  
  private processLivingPlane(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('living plane')) return;
    
    state.flags.add('lands-are-creatures');
    state.continuousEffects.push({
      source: 'Living Plane',
      layer: 4,
      effect: 'All lands are creatures',
      appliesTo: ['all-lands']
    });
    state.continuousEffects.push({
      source: 'Living Plane',
      layer: 7,
      effect: 'All lands are 1/1',
      appliesTo: ['all-lands']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All lands',
      ruling: 'All lands are 1/1 creatures that are still lands.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Living Plane applies in layer 4 (type) and layer 7b (P/T setting). All lands are 1/1 creatures while still being lands.');
  }
}

// ============================================================================
// COMBAT RESOLUTION MODULE
// ============================================================================

export class CombatResolutionModule extends BaseReasoningModule {
  id: ModuleId = 'CombatResolution';
  name = 'Combat Resolution';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    return /\b(block|attack|combat|damage|fight)\b/i.test(text);
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const text = input.analysis.normalizedText;
    const state = { ...input.gameState };
    const keywords = input.keywords.map(k => k.toLowerCase());
    
    // Extract P/T values from the question
    const ptMatches = text.match(/(\d+)\/(\d+)/g) || [];
    
    // Check for Humility effect on combat
    const hasHumility = state.flags.has('all-creatures-lose-abilities');
    
    // Check for deathtouch
    const hasDeathtouch = keywords.includes('deathtouch') && !hasHumility;
    
    // Check for trample
    const hasTrample = keywords.includes('trample') && !hasHumility;
    
    // Check for first strike / double strike
    const hasFirstStrike = (keywords.includes('first strike') || keywords.includes('double strike')) && !hasHumility;
    
    // Check for lifelink
    const hasLifelink = keywords.includes('lifelink') && !hasHumility;
    
    // Check for indestructible
    const hasIndestructible = keywords.includes('indestructible') && !hasHumility;
    
    // Generate rulings based on combat scenario
    if (ptMatches.length >= 2 && /block/i.test(text)) {
      const [attackerPT, blockerPT] = ptMatches;
      let [aPower, aToughness] = attackerPT.split('/').map(Number);
      let [bPower, bToughness] = blockerPT.split('/').map(Number);
      
      // Apply Humility if active
      if (hasHumility) {
        aPower = 1;
        aToughness = 1;
        bPower = 1;
        bToughness = 1;
        
        rulings.push({
          type: 'ability',
          subject: 'Both creatures',
          ruling: 'Due to Humility, both creatures are 1/1 and lose all abilities including deathtouch, trample, first strike, etc.',
          citation: 'CR 613.7',
          confidence: 0.95
        });
        explanationParts.push('With Humility on the battlefield, all creatures are 1/1 and have no abilities.');
      }
      
      // Deathtouch + First Strike interaction
      if (hasDeathtouch && hasFirstStrike) {
        rulings.push({
          type: 'damage',
          subject: 'First strike damage',
          ruling: 'The creature with first strike and deathtouch deals damage first. Any amount of damage from a source with deathtouch is lethal.',
          citation: 'CR 702.2, CR 702.7',
          confidence: 0.95
        });
        citations.push('CR 702.2', 'CR 702.7');
        explanationParts.push('First strike damage happens before regular damage. Deathtouch makes any damage lethal.');
      }
      
      // Deathtouch + Trample interaction
      if (hasDeathtouch && hasTrample) {
        rulings.push({
          type: 'damage',
          subject: 'Trample damage assignment',
          ruling: 'With deathtouch and trample, the attacker only needs to assign 1 damage to the blocker (which is lethal due to deathtouch), and the rest tramples over.',
          citation: 'CR 702.2, CR 702.19',
          confidence: 0.95
        });
        citations.push('CR 702.2', 'CR 702.19');
        explanationParts.push('Deathtouch + trample: only 1 damage needs to be assigned to the blocker, the rest tramples through.');
      }
      
      // Calculate damage outcomes
      const attackerSurvives = hasIndestructible || bPower < aToughness;
      const blockerSurvives = (hasIndestructible && keywords.includes('indestructible')) || 
                              (!hasDeathtouch && aPower < bToughness) ||
                              (hasDeathtouch && bToughness > 0 && false); // Deathtouch is lethal
      
      // Death ruling
      if (!hasHumility) {
        if (hasDeathtouch && !hasIndestructible) {
          rulings.push({
            type: 'death',
            subject: 'Blocker',
            ruling: 'The blocker dies from deathtouch damage.',
            citation: 'CR 702.2',
            confidence: 0.9
          });
        }
        
        if (bPower >= aToughness && !hasIndestructible) {
          rulings.push({
            type: 'death',
            subject: 'Attacker',
            ruling: `The ${attackerPT} attacker takes ${bPower} damage from the blocker and dies.`,
            citation: 'CR 704.5g',
            confidence: 0.9
          });
        }
      }
      
      // Lifelink ruling
      if (hasLifelink) {
        rulings.push({
          type: 'state-change',
          subject: 'Controller',
          ruling: `The creature with lifelink causes its controller to gain life equal to the damage it deals.`,
          citation: 'CR 702.15',
          confidence: 0.95
        });
        citations.push('CR 702.15');
      }
    }
    
    const explanation = explanationParts.length > 0
      ? explanationParts.join('\n\n')
      : 'Combat was analyzed but no specific interactions were found.';
    
    return {
      moduleId: this.id,
      gameState: state,
      rulings,
      explanation,
      citations: [...new Set(citations)],
      wasRelevant: rulings.length > 0,
      executionTimeMs: Date.now() - startTime,
      warnings: []
    };
  }
}

// ============================================================================
// STATE-BASED ACTIONS MODULE
// ============================================================================

export class StateBasedActionsModule extends BaseReasoningModule {
  id: ModuleId = 'StateBasedActions';
  name = 'State-Based Actions';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    
    // Explicit SBA questions
    if (/\b(state.based|sba|legend rule|704)\b/i.test(text)) return true;
    
    // Death-related questions
    if (/\b(dies?|death|destroy|lethal|kill)\b/i.test(text)) return true;
    
    // 0 toughness
    if (/\b(0 toughness|0\/0)\b/i.test(text)) return true;
    
    // After combat (check for deaths)
    if (/\b(damage|combat)\b/i.test(text)) return true;
    
    return false;
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const text = input.analysis.normalizedText;
    const state = { ...input.gameState };
    
    // Check for legend rule question
    if (/legend rule/i.test(text)) {
      rulings.push({
        type: 'state-change',
        subject: 'Legendary permanents',
        ruling: 'If a player controls two or more legendary permanents with the same name, that player chooses one and puts the rest into their graveyard.',
        citation: 'CR 704.5j',
        confidence: 0.95
      });
      citations.push('CR 704.5j');
      explanationParts.push('The legend rule is a state-based action that is checked any time a player would receive priority.');
    }
    
    // Check for 0 toughness
    if (/0 toughness|0\/0/i.test(text)) {
      rulings.push({
        type: 'death',
        subject: 'Creature with 0 toughness',
        ruling: 'A creature with 0 or less toughness is put into its owner\'s graveyard as a state-based action.',
        citation: 'CR 704.5f',
        confidence: 0.95
      });
      citations.push('CR 704.5f');
      explanationParts.push('Creatures with 0 or less toughness die as a state-based action. This is not destruction and cannot be prevented by indestructible.');
    }
    
    // Check for lethal damage
    if (/lethal damage/i.test(text)) {
      rulings.push({
        type: 'death',
        subject: 'Creature with lethal damage',
        ruling: 'A creature with damage marked on it equal to or greater than its toughness is destroyed as a state-based action.',
        citation: 'CR 704.5g',
        confidence: 0.95
      });
      citations.push('CR 704.5g');
      explanationParts.push('Lethal damage causes creatures to be destroyed (not just "die"), so indestructible can prevent this.');
    }
    
    // Process pending SBAs from game state
    if (state.pendingSBAs.length > 0) {
      for (const sba of state.pendingSBAs) {
        rulings.push({
          type: 'death',
          subject: sba.affected.join(', '),
          ruling: `${sba.type}: ${sba.affected.join(', ')} are affected.`,
          citation: 'CR 704',
          confidence: 0.8
        });
      }
      state.pendingSBAs = []; // Clear after processing
    }
    
    const explanation = explanationParts.length > 0
      ? explanationParts.join('\n\n')
      : 'State-based actions were checked.';
    
    return {
      moduleId: this.id,
      gameState: state,
      rulings,
      explanation,
      citations: [...new Set(citations)],
      wasRelevant: rulings.length > 0,
      executionTimeMs: Date.now() - startTime,
      warnings: []
    };
  }
}

// ============================================================================
// ZONE TRANSITIONS MODULE
// ============================================================================

export class ZoneTransitionsModule extends BaseReasoningModule {
  id: ModuleId = 'ZoneTransitions';
  name = 'Zone Transitions & Replacement Effects';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    return /\b(exile|graveyard|flicker|blink|dies|enters|leaves|rest in peace|leyline|replacement)\b/i.test(text);
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const text = input.analysis.normalizedText;
    const state = { ...input.gameState };
    
    // Rest in Peace
    if (/rest in peace|rip/i.test(text)) {
      state.flags.add('graveyard-exiled');
      
      rulings.push({
        type: 'replacement',
        subject: 'Cards going to graveyard',
        ruling: 'If a card or token would be put into a graveyard from anywhere, exile it instead.',
        citation: 'CR 614.1',
        confidence: 0.95
      });
      citations.push('CR 614.1');
      explanationParts.push('Rest in Peace creates a replacement effect. Cards never actually enter the graveyard, so "dies" triggers do not occur.');
      
      // Check for death triggers
      if (/dies|death trigger/i.test(text)) {
        rulings.push({
          type: 'trigger',
          subject: 'Death triggers',
          ruling: 'Death triggers (cards that trigger "when [this] dies") will not trigger because the creature is exiled instead of going to the graveyard.',
          citation: 'CR 614.1, CR 700.4',
          confidence: 0.95
        });
        citations.push('CR 700.4');
      }
    }
    
    // Leyline of the Void
    if (/leyline of the void/i.test(text)) {
      rulings.push({
        type: 'replacement',
        subject: 'Opponent\'s cards going to graveyard',
        ruling: 'If a card would be put into an opponent\'s graveyard from anywhere, exile it instead.',
        citation: 'CR 614.1',
        confidence: 0.95
      });
      citations.push('CR 614.1');
    }
    
    // Flicker/Blink effects
    if (/flicker|blink|ephemerate|cloudshift/i.test(text)) {
      rulings.push({
        type: 'state-change',
        subject: 'Flickered permanent',
        ruling: 'The permanent is exiled and immediately returned to the battlefield. It returns as a new object with no memory of its previous existence.',
        citation: 'CR 400.7',
        confidence: 0.95
      });
      citations.push('CR 400.7');
      explanationParts.push('When a permanent is flickered, it becomes a new object. Any auras, equipment, or counters are removed (unless the effect says otherwise).');
      
      // Token check
      if (/token/i.test(text)) {
        rulings.push({
          type: 'state-change',
          subject: 'Flickered token',
          ruling: 'If a token is exiled, it ceases to exist and cannot return. The "return" part of the flicker effect does nothing.',
          citation: 'CR 111.7',
          confidence: 0.95
        });
        citations.push('CR 111.7');
      }
    }
    
    // Persist/Undying
    if (/persist/i.test(text)) {
      rulings.push({
        type: 'trigger',
        subject: 'Persist creature',
        ruling: 'When a creature with persist dies, if it had no -1/-1 counters, it returns to the battlefield with a -1/-1 counter.',
        citation: 'CR 702.78',
        confidence: 0.95
      });
      citations.push('CR 702.78');
    }
    
    if (/undying/i.test(text)) {
      rulings.push({
        type: 'trigger',
        subject: 'Undying creature',
        ruling: 'When a creature with undying dies, if it had no +1/+1 counters, it returns to the battlefield with a +1/+1 counter.',
        citation: 'CR 702.92',
        confidence: 0.95
      });
      citations.push('CR 702.92');
    }
    
    const explanation = explanationParts.length > 0
      ? explanationParts.join('\n\n')
      : 'Zone transitions were analyzed.';
    
    return {
      moduleId: this.id,
      gameState: state,
      rulings,
      explanation,
      citations: [...new Set(citations)],
      wasRelevant: rulings.length > 0,
      executionTimeMs: Date.now() - startTime,
      warnings: []
    };
  }
}

// ============================================================================
// KEYWORD PROCESSOR MODULE
// ============================================================================

export class KeywordProcessorModule extends BaseReasoningModule {
  id: ModuleId = 'KeywordProcessor';
  name = 'Keyword Ability Processor';
  
  isRelevant(input: ModuleInput): boolean {
    return input.keywords.length > 0;
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const keywords = input.keywords.map(k => k.toLowerCase());
    const state = { ...input.gameState };
    
    // Check if abilities are removed by Humility/Dress Down
    const abilitiesRemoved = state.flags.has('all-creatures-lose-abilities') ||
                             state.flags.has('creatures-lose-abilities-until-eot');
    
    if (abilitiesRemoved) {
      rulings.push({
        type: 'ability',
        subject: 'Keyword abilities',
        ruling: 'Creatures have lost their abilities, so keyword abilities like deathtouch, trample, flying, etc. have no effect.',
        citation: 'CR 613.6',
        confidence: 0.95
      });
      citations.push('CR 613.6');
      explanationParts.push('With abilities removed, keywords have no effect on combat or other interactions.');
      
      return {
        moduleId: this.id,
        gameState: state,
        rulings,
        explanation: explanationParts.join('\n\n'),
        citations,
        wasRelevant: true,
        executionTimeMs: Date.now() - startTime,
        warnings: []
      };
    }
    
    // Process individual keywords
    for (const keyword of keywords) {
      switch (keyword) {
        case 'flying':
          rulings.push({
            type: 'ability',
            subject: 'Flying',
            ruling: 'A creature with flying can only be blocked by creatures with flying or reach.',
            citation: 'CR 702.9',
            confidence: 0.95
          });
          citations.push('CR 702.9');
          break;
          
        case 'reach':
          rulings.push({
            type: 'ability',
            subject: 'Reach',
            ruling: 'A creature with reach can block creatures with flying.',
            citation: 'CR 702.17',
            confidence: 0.95
          });
          citations.push('CR 702.17');
          break;
          
        case 'deathtouch':
          rulings.push({
            type: 'ability',
            subject: 'Deathtouch',
            ruling: 'Any amount of damage dealt by a source with deathtouch is considered lethal damage.',
            citation: 'CR 702.2',
            confidence: 0.95
          });
          citations.push('CR 702.2');
          break;
          
        case 'first strike':
          rulings.push({
            type: 'ability',
            subject: 'First Strike',
            ruling: 'A creature with first strike deals combat damage in the first combat damage step, before creatures without first strike.',
            citation: 'CR 702.7',
            confidence: 0.95
          });
          citations.push('CR 702.7');
          break;
          
        case 'double strike':
          rulings.push({
            type: 'ability',
            subject: 'Double Strike',
            ruling: 'A creature with double strike deals combat damage in both the first strike damage step and the regular damage step.',
            citation: 'CR 702.4',
            confidence: 0.95
          });
          citations.push('CR 702.4');
          break;
          
        case 'trample':
          rulings.push({
            type: 'ability',
            subject: 'Trample',
            ruling: 'If a creature with trample would assign enough damage to its blockers to destroy them, it can assign the rest to the defending player or planeswalker.',
            citation: 'CR 702.19',
            confidence: 0.95
          });
          citations.push('CR 702.19');
          break;
          
        case 'lifelink':
          rulings.push({
            type: 'ability',
            subject: 'Lifelink',
            ruling: 'Damage dealt by a source with lifelink causes its controller to gain that much life.',
            citation: 'CR 702.15',
            confidence: 0.95
          });
          citations.push('CR 702.15');
          break;
          
        case 'indestructible':
          rulings.push({
            type: 'ability',
            subject: 'Indestructible',
            ruling: 'A permanent with indestructible cannot be destroyed. It can still be exiled, sacrificed, or have its toughness reduced to 0.',
            citation: 'CR 702.12',
            confidence: 0.95
          });
          citations.push('CR 702.12');
          break;
          
        case 'hexproof':
          rulings.push({
            type: 'ability',
            subject: 'Hexproof',
            ruling: 'A permanent with hexproof cannot be the target of spells or abilities opponents control.',
            citation: 'CR 702.11',
            confidence: 0.95
          });
          citations.push('CR 702.11');
          break;
      }
    }
    
    const explanation = rulings.length > 0
      ? `Keyword abilities processed: ${keywords.join(', ')}`
      : 'No relevant keyword abilities found.';
    
    return {
      moduleId: this.id,
      gameState: state,
      rulings,
      explanation,
      citations: [...new Set(citations)],
      wasRelevant: rulings.length > 0,
      executionTimeMs: Date.now() - startTime,
      warnings: []
    };
  }
}

// ============================================================================
// MODULE REGISTRY
// ============================================================================

/**
 * Create all default reasoning modules
 */
export function createDefaultModules(): ReasoningModule[] {
  return [
    new ContinuousEffectsModule(),
    new StateBasedActionsModule(),
    new CombatResolutionModule(),
    new ZoneTransitionsModule(),
    new KeywordProcessorModule()
  ];
}

/**
 * Get a module by ID from the default set
 */
export function getDefaultModule(id: ModuleId): ReasoningModule | undefined {
  return createDefaultModules().find(m => m.id === id);
}
