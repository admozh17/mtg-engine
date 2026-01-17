/**
 * Phased Module Implementations
 * 
 * CD23: Implementations of core modules with phase support.
 * These modules split their work into parallelizable phases.
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ModuleRuling,
  EvaluatedGameState,
  MODULE_DEPENDENCIES,
  createEmptyGameState
} from './types';
import {
  PhasedReasoningModule,
  PhaseContext,
  createEmptyPhaseContext
} from './phased-modules';
import {
  TimestampConflictResolver,
  createTimestampConflictResolver,
  CARD_LAYER_EFFECTS,
  doesTimingMatter
} from './timestamp-conflict-resolver';

// ============================================================================
// BASE PHASED MODULE
// ============================================================================

export abstract class BasePhasedModule implements PhasedReasoningModule {
  abstract id: ModuleId;
  abstract name: string;
  
  abstract isRelevant(input: ModuleInput): boolean;
  
  // Default implementations that can be overridden
  
  async preload(input: ModuleInput): Promise<PhaseContext['preloadData']> {
    const text = input.analysis.normalizedText;
    
    // Extract P/T values
    const ptMatches = text.match(/(\d+)\/(\d+)/g) || [];
    const ptValues = ptMatches.map(match => {
      const [power, toughness] = match.split('/').map(Number);
      return { power, toughness };
    });
    
    return {
      cards: input.cards,
      keywords: input.keywords,
      ptValues,
      layerEffects: [],
      custom: {}
    };
  }
  
  async preprocess(
    input: ModuleInput,
    preloadData: PhaseContext['preloadData'],
    dependencyResults: Map<ModuleId, PhaseContext['resolveResults']>
  ): Promise<PhaseContext['preprocessedState']> {
    // Merge game states from dependencies
    let gameState = { ...input.gameState };
    let activeFlags = new Set(input.gameState.flags);
    
    for (const [depId, depResult] of Array.from(dependencyResults.entries())) {
      // Merge flags
      for (const flag of Array.from(depResult.gameState.flags)) {
        activeFlags.add(flag);
      }
      
      // Merge continuous effects
      gameState.continuousEffects = [
        ...gameState.continuousEffects,
        ...depResult.gameState.continuousEffects
      ];
      
      // Merge P/T modifications
      gameState.powerToughness = {
        ...gameState.powerToughness,
        ...depResult.gameState.powerToughness
      };
    }
    
    // Determine active keywords (may be removed by effects like Humility)
    let activeKeywords = [...preloadData.keywords];
    if (activeFlags.has('all-creatures-lose-abilities')) {
      activeKeywords = activeKeywords.filter(k => !this.isCreatureKeyword(k));
    }
    
    return {
      gameState: { ...gameState, flags: activeFlags },
      activeKeywords,
      activeFlags
    };
  }
  
  abstract resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']>;
  
  async summarize(
    input: ModuleInput,
    resolveResults: PhaseContext['resolveResults'],
    startTime: number
  ): Promise<ModuleOutput> {
    return {
      moduleId: this.id,
      gameState: resolveResults.gameState,
      rulings: resolveResults.rulings,
      explanation: resolveResults.explanationParts.join('\n\n'),
      citations: Array.from(new Set(resolveResults.citations)),
      wasRelevant: resolveResults.rulings.length > 0,
      executionTimeMs: performance.now() - startTime,
      warnings: []
    };
  }
  
  /**
   * Legacy execute method - runs all phases sequentially
   */
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = performance.now();
    
    const preloadData = await this.preload(input);
    const preprocessedState = await this.preprocess(input, preloadData, new Map());
    const resolveResults = await this.resolve(input, preprocessedState);
    
    return this.summarize(input, resolveResults, startTime);
  }
  
  protected isCreatureKeyword(keyword: string): boolean {
    const creatureKeywords = [
      'flying', 'first strike', 'double strike', 'deathtouch',
      'trample', 'lifelink', 'vigilance', 'haste', 'menace',
      'reach', 'hexproof', 'indestructible', 'defender'
    ];
    return creatureKeywords.includes(keyword.toLowerCase());
  }
}

// ============================================================================
// CONTINUOUS EFFECTS MODULE (PHASED)
// ============================================================================

export class PhasedContinuousEffectsModule extends BasePhasedModule {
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
    const layerCards = Object.keys(CARD_LAYER_EFFECTS);
    if (layerCards.some(c => text.includes(c))) return true;
    if (/\b(layer|continuous effect|timestamp|dependency)\b/i.test(text)) return true;
    if (/\b(power|toughness|p\/t|\d+\/\d+)\b/i.test(text) && input.cards.length > 0) return true;
    return false;
  }
  
  /**
   * PRELOAD: Extract layer-affecting cards (PARALLELIZABLE)
   */
  async preload(input: ModuleInput): Promise<PhaseContext['preloadData']> {
    const text = input.analysis.normalizedText;
    const baseData = await super.preload(input);
    
    // Detect layer cards
    const layerEffects: string[] = [];
    const layerCards = Object.keys(CARD_LAYER_EFFECTS);
    
    for (const card of layerCards) {
      if (text.includes(card)) {
        layerEffects.push(card);
      }
    }
    
    return {
      ...baseData,
      layerEffects,
      custom: {
        hasMultipleLayerCards: layerEffects.length >= 2,
        needsTimestampAnalysis: doesTimingMatter(layerEffects)
      }
    };
  }
  
  /**
   * PREPROCESS: No dependencies - can run immediately after preload
   */
  async preprocess(
    input: ModuleInput,
    preloadData: PhaseContext['preloadData'],
    dependencyResults: Map<ModuleId, PhaseContext['resolveResults']>
  ): Promise<PhaseContext['preprocessedState']> {
    // ContinuousEffects has no dependencies, just use base implementation
    return super.preprocess(input, preloadData, dependencyResults);
  }
  
  /**
   * RESOLVE: Apply layer effects and generate rulings
   */
  async resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']> {
    const text = input.analysis.normalizedText;
    const state = { ...preprocessedState.gameState };
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    // Check for timestamp conflicts
    const layerCards = this.extractLayerCards(text);
    if (layerCards.length >= 2) {
      this.timestampResolver.resetTimestamps();
      const timestampResult = this.timestampResolver.analyze(layerCards);
      
      if (timestampResult.hasTimestampConflicts) {
        explanationParts.push(...timestampResult.explanations);
        citations.push(...timestampResult.citations);
        
        rulings.push({
          type: 'timing',
          subject: 'Timestamp order',
          ruling: `Timestamp order matters for ${layerCards.join(' and ')}.`,
          citation: 'CR 613.7',
          confidence: 0.95
        });
      }
    }
    
    // Process individual effects
    this.processHumility(text, state, rulings, citations, explanationParts);
    this.processBloodMoon(text, state, rulings, citations, explanationParts);
    this.processDressDown(text, state, rulings, citations, explanationParts);
    this.processUrborg(text, state, rulings, citations, explanationParts);
    this.processOpalescence(text, state, rulings, citations, explanationParts);
    this.processDryad(text, state, rulings, citations, explanationParts);
    
    return {
      rulings,
      citations,
      explanationParts,
      gameState: state
    };
  }
  
  private extractLayerCards(text: string): string[] {
    const cards: string[] = [];
    const layerCards = Object.keys(CARD_LAYER_EFFECTS);
    for (const card of layerCards) {
      if (text.includes(card)) {
        cards.push(card);
      }
    }
    return cards;
  }
  
  private processHumility(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('humility')) return;
    
    state.flags.add('all-creatures-lose-abilities');
    state.flags.add('all-creatures-1-1');
    state.continuousEffects.push({
      source: 'Humility',
      layer: 6,
      effect: 'Creatures lose all abilities',
      appliesTo: ['all-creatures']
    });
    state.continuousEffects.push({
      source: 'Humility',
      layer: 7,
      effect: 'Creatures have base P/T 1/1',
      appliesTo: ['all-creatures']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All creatures',
      ruling: 'Humility removes all abilities from creatures and sets their base P/T to 1/1.',
      citation: 'CR 613.1, CR 613.7',
      confidence: 0.95
    });
    citations.push('CR 613.1', 'CR 613.7');
    explanationParts.push('Humility applies in layer 6 (removing abilities) and layer 7b (setting P/T to 1/1).');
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
      ruling: 'Blood Moon makes all nonbasic lands into Mountains, removing all other land types and abilities.',
      citation: 'CR 305.7',
      confidence: 0.95
    });
    citations.push('CR 305.7', 'CR 613.1');
    explanationParts.push('Blood Moon applies in layer 4, changing land subtypes. Nonbasic lands lose their abilities and can only produce red mana.');
  }
  
  private processDressDown(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('dress down')) return;
    
    state.flags.add('all-creatures-lose-abilities');
    state.continuousEffects.push({
      source: 'Dress Down',
      layer: 6,
      effect: 'Creatures lose all abilities',
      appliesTo: ['all-creatures']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All creatures',
      ruling: 'Dress Down removes all abilities from creatures.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Dress Down applies in layer 6, removing all abilities from creatures.');
  }
  
  private processUrborg(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('urborg')) return;
    
    state.flags.add('all-lands-are-swamps');
    state.continuousEffects.push({
      source: 'Urborg, Tomb of Yawgmoth',
      layer: 4,
      effect: 'All lands are Swamps in addition',
      appliesTo: ['all-lands']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All lands',
      ruling: 'Urborg makes all lands into Swamps in addition to their other types.',
      citation: 'CR 305.7',
      confidence: 0.95
    });
    citations.push('CR 305.7');
    explanationParts.push('Urborg applies in layer 4, adding the Swamp subtype to all lands. They retain their other types and abilities.');
  }
  
  private processOpalescence(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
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
      effect: 'P/T equal to mana value',
      appliesTo: ['non-aura-enchantments']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'Non-Aura enchantments',
      ruling: 'Opalescence makes non-Aura enchantments into creatures with P/T equal to their mana value.',
      citation: 'CR 613.1',
      confidence: 0.95
    });
    citations.push('CR 613.1');
    explanationParts.push('Opalescence applies in layer 4 (type) and layer 7b (setting P/T).');
  }
  
  private processDryad(
    text: string,
    state: EvaluatedGameState,
    rulings: ModuleRuling[],
    citations: string[],
    explanationParts: string[]
  ): void {
    if (!text.includes('dryad')) return;
    
    state.flags.add('lands-are-all-types');
    state.continuousEffects.push({
      source: 'Dryad of the Ilysian Grove',
      layer: 4,
      effect: 'Lands are every basic land type',
      appliesTo: ['all-lands']
    });
    
    rulings.push({
      type: 'state-change',
      subject: 'All lands',
      ruling: 'Dryad makes all your lands every basic land type in addition to their other types.',
      citation: 'CR 305.7',
      confidence: 0.95
    });
    citations.push('CR 305.7');
    explanationParts.push('Dryad applies in layer 4, adding all basic land types to your lands. They retain their other types and abilities.');
  }
}

// ============================================================================
// COMBAT RESOLUTION MODULE (PHASED)
// ============================================================================

export class PhasedCombatResolutionModule extends BasePhasedModule {
  id: ModuleId = 'CombatResolution';
  name = 'Combat Resolution';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    return /\b(block|attack|combat|damage|fight)\b/i.test(text);
  }
  
  /**
   * PRELOAD: Extract combat-relevant info (PARALLELIZABLE)
   */
  async preload(input: ModuleInput): Promise<PhaseContext['preloadData']> {
    const baseData = await super.preload(input);
    const text = input.analysis.normalizedText;
    
    // Detect combat-relevant keywords
    const combatKeywords = ['deathtouch', 'first strike', 'double strike', 
                           'trample', 'lifelink', 'indestructible', 'menace'];
    const detectedCombat = input.keywords.filter(k => 
      combatKeywords.includes(k.toLowerCase())
    );
    
    // Detect if there are multiple blockers
    const multipleBlockers = /blocked by (\d+|two|three|multiple)/i.test(text);
    
    return {
      ...baseData,
      custom: {
        combatKeywords: detectedCombat,
        multipleBlockers,
        mentionsLethal: /\blethal\b/i.test(text),
        mentionsDeath: /\b(die|dies|death|destroy)\b/i.test(text)
      }
    };
  }
  
  /**
   * PREPROCESS: Check if abilities are active (WAITS for ContinuousEffects)
   */
  async preprocess(
    input: ModuleInput,
    preloadData: PhaseContext['preloadData'],
    dependencyResults: Map<ModuleId, PhaseContext['resolveResults']>
  ): Promise<PhaseContext['preprocessedState']> {
    const baseState = await super.preprocess(input, preloadData, dependencyResults);
    
    // Check if Humility or Dress Down removed abilities
    const hasAbilityRemoval = baseState.activeFlags.has('all-creatures-lose-abilities');
    
    // Filter out creature keywords if abilities are removed
    let activeKeywords = hasAbilityRemoval 
      ? [] 
      : preloadData.custom.combatKeywords as string[];
    
    return {
      ...baseState,
      activeKeywords
    };
  }
  
  /**
   * RESOLVE: Calculate combat outcomes
   */
  async resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']> {
    const text = input.analysis.normalizedText;
    const state = { ...preprocessedState.gameState };
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const keywords = preprocessedState.activeKeywords.map(k => k.toLowerCase());
    const hasHumility = preprocessedState.activeFlags.has('all-creatures-lose-abilities');
    
    // Extract P/T values
    const ptMatches = text.match(/(\d+)\/(\d+)/g) || [];
    
    // Check active keywords (already filtered by preprocess)
    const hasDeathtouch = keywords.includes('deathtouch');
    const hasTrample = keywords.includes('trample');
    const hasFirstStrike = keywords.includes('first strike') || keywords.includes('double strike');
    const hasLifelink = keywords.includes('lifelink');
    const hasIndestructible = keywords.includes('indestructible');
    
    // Note if abilities were removed
    if (hasHumility) {
      rulings.push({
        type: 'ability',
        subject: 'All creatures',
        ruling: 'Due to continuous effects, all creatures lose their abilities. Keywords like deathtouch, trample, first strike are not active.',
        citation: 'CR 613.7',
        confidence: 0.95
      });
      explanationParts.push('With Humility/Dress Down on the battlefield, creatures have no abilities.');
    }
    
    // Generate combat rulings
    if (ptMatches.length >= 2 && /block/i.test(text)) {
      const [attackerPT, blockerPT] = ptMatches;
      let [aPower, aToughness] = attackerPT.split('/').map(Number);
      let [bPower, bToughness] = blockerPT.split('/').map(Number);
      
      // Apply Humility P/T if active
      if (hasHumility) {
        aPower = aToughness = bPower = bToughness = 1;
        explanationParts.push('With Humility, both creatures are 1/1.');
      }
      
      // Deathtouch + Trample
      if (hasDeathtouch && hasTrample) {
        const trampleDamage = aPower - 1;
        rulings.push({
          type: 'damage',
          subject: 'Trample with Deathtouch',
          ruling: `With deathtouch and trample, only 1 damage needs to be assigned to the blocker. ${trampleDamage} damage tramples through to the defending player.`,
          citation: 'CR 702.2, CR 702.19',
          confidence: 0.95
        });
        citations.push('CR 702.2', 'CR 702.19');
        explanationParts.push(`Deathtouch makes 1 damage lethal, so ${trampleDamage} tramples over.`);
      }
      
      // First Strike + Deathtouch
      if (hasFirstStrike && hasDeathtouch) {
        rulings.push({
          type: 'damage',
          subject: 'First Strike with Deathtouch',
          ruling: 'The creature with first strike deals damage first. Any amount of damage from deathtouch is lethal, so the blocker dies before dealing damage.',
          citation: 'CR 702.2, CR 702.7',
          confidence: 0.95
        });
        citations.push('CR 702.2', 'CR 702.7');
      }
      
      // Death calculations
      const blockerDies = hasDeathtouch || aPower >= bToughness;
      const attackerDies = bPower >= aToughness && !hasIndestructible;
      
      if (blockerDies && !hasIndestructible) {
        rulings.push({
          type: 'death',
          subject: 'Blocker',
          ruling: hasDeathtouch 
            ? 'The blocker dies from deathtouch damage.'
            : `The blocker takes ${aPower} damage and dies.`,
          citation: hasDeathtouch ? 'CR 702.2' : 'CR 704.5g',
          confidence: 0.9
        });
      }
      
      if (attackerDies) {
        rulings.push({
          type: 'death',
          subject: 'Attacker',
          ruling: `The attacker takes ${bPower} damage from the blocker and dies.`,
          citation: 'CR 704.5g',
          confidence: 0.9
        });
      }
    }
    
    return {
      rulings,
      citations,
      explanationParts,
      gameState: state
    };
  }
}

// ============================================================================
// STATE-BASED ACTIONS MODULE (PHASED)
// ============================================================================

export class PhasedStateBasedActionsModule extends BasePhasedModule {
  id: ModuleId = 'StateBasedActions';
  name = 'State-Based Actions';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    return /\b(die|dies|death|destroy|lethal|damage|legend|state-based)\b/i.test(text);
  }
  
  async resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']> {
    const text = input.analysis.normalizedText;
    const state = { ...preprocessedState.gameState };
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    // Legend rule
    if (/\b(legend|legendary)\b/i.test(text)) {
      rulings.push({
        type: 'sba',
        subject: 'Legend Rule',
        ruling: 'If a player controls two or more legendary permanents with the same name, they choose one and the rest are put into their owner\'s graveyard.',
        citation: 'CR 704.5j',
        confidence: 0.95
      });
      citations.push('CR 704.5j');
    }
    
    // Lethal damage
    if (/\b(lethal|die|dies|damage)\b/i.test(text)) {
      rulings.push({
        type: 'sba',
        subject: 'Lethal Damage',
        ruling: 'A creature with damage marked on it equal to or greater than its toughness is destroyed as a state-based action.',
        citation: 'CR 704.5g',
        confidence: 0.95
      });
      citations.push('CR 704.5g');
    }
    
    // Zero toughness
    if (/\b(0|zero).*toughness\b/i.test(text) || /toughness.*(0|zero)\b/i.test(text)) {
      rulings.push({
        type: 'sba',
        subject: 'Zero Toughness',
        ruling: 'A creature with 0 or less toughness is put into its owner\'s graveyard as a state-based action.',
        citation: 'CR 704.5f',
        confidence: 0.95
      });
      citations.push('CR 704.5f');
    }
    
    return {
      rulings,
      citations,
      explanationParts,
      gameState: state
    };
  }
}

// ============================================================================
// KEYWORD PROCESSOR MODULE (PHASED)
// ============================================================================

export class PhasedKeywordProcessorModule extends BasePhasedModule {
  id: ModuleId = 'KeywordProcessor';
  name = 'Keyword Processor';
  
  isRelevant(input: ModuleInput): boolean {
    return input.keywords.length > 0;
  }
  
  async resolve(
    input: ModuleInput,
    preprocessedState: PhaseContext['preprocessedState']
  ): Promise<PhaseContext['resolveResults']> {
    const state = { ...preprocessedState.gameState };
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const activeKeywords = preprocessedState.activeKeywords;
    const hasAbilityRemoval = preprocessedState.activeFlags.has('all-creatures-lose-abilities');
    
    if (hasAbilityRemoval && input.keywords.length > 0) {
      rulings.push({
        type: 'ability',
        subject: 'Keywords removed',
        ruling: `The following keywords are not active due to continuous effects: ${input.keywords.join(', ')}`,
        citation: 'CR 613.1',
        confidence: 0.95
      });
      explanationParts.push('Continuous effects have removed creature abilities.');
      return { rulings, citations, explanationParts, gameState: state };
    }
    
    // Process each active keyword
    for (const keyword of activeKeywords) {
      const k = keyword.toLowerCase();
      
      if (k === 'flying') {
        rulings.push({
          type: 'keyword',
          subject: 'Flying',
          ruling: 'Flying: Can only be blocked by creatures with flying or reach.',
          citation: 'CR 702.9',
          confidence: 0.95
        });
        citations.push('CR 702.9');
      }
      
      if (k === 'deathtouch') {
        rulings.push({
          type: 'keyword',
          subject: 'Deathtouch',
          ruling: 'Deathtouch: Any amount of damage this deals to a creature is lethal damage.',
          citation: 'CR 702.2',
          confidence: 0.95
        });
        citations.push('CR 702.2');
      }
      
      if (k === 'trample') {
        rulings.push({
          type: 'keyword',
          subject: 'Trample',
          ruling: 'Trample: Can assign excess damage to the defending player after assigning lethal damage to blockers.',
          citation: 'CR 702.19',
          confidence: 0.95
        });
        citations.push('CR 702.19');
      }
      
      if (k === 'first strike') {
        rulings.push({
          type: 'keyword',
          subject: 'First Strike',
          ruling: 'First Strike: Deals combat damage in the first strike damage step.',
          citation: 'CR 702.7',
          confidence: 0.95
        });
        citations.push('CR 702.7');
      }
      
      if (k === 'double strike') {
        rulings.push({
          type: 'keyword',
          subject: 'Double Strike',
          ruling: 'Double Strike: Deals combat damage in both the first strike and regular damage steps.',
          citation: 'CR 702.4',
          confidence: 0.95
        });
        citations.push('CR 702.4');
      }
      
      if (k === 'lifelink') {
        rulings.push({
          type: 'keyword',
          subject: 'Lifelink',
          ruling: 'Lifelink: Damage dealt causes the controller to gain that much life.',
          citation: 'CR 702.15',
          confidence: 0.95
        });
        citations.push('CR 702.15');
      }
      
      if (k === 'indestructible') {
        rulings.push({
          type: 'keyword',
          subject: 'Indestructible',
          ruling: 'Indestructible: Cannot be destroyed by damage or effects that say "destroy".',
          citation: 'CR 702.12',
          confidence: 0.95
        });
        citations.push('CR 702.12');
      }
    }
    
    return { rulings, citations, explanationParts, gameState: state };
  }
}

// ============================================================================
// FACTORY FUNCTIONS
// ============================================================================

/**
 * Create all default phased modules
 */
export function createPhasedModules(): PhasedReasoningModule[] {
  return [
    new PhasedContinuousEffectsModule(),
    new PhasedCombatResolutionModule(),
    new PhasedStateBasedActionsModule(),
    new PhasedKeywordProcessorModule()
  ];
}

/**
 * Get a specific phased module by ID
 */
export function getPhasedModule(id: ModuleId): PhasedReasoningModule | undefined {
  const modules = createPhasedModules();
  return modules.find(m => m.id === id);
}
