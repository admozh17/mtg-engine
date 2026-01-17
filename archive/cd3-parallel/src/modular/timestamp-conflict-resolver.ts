/**
 * Timestamp Conflict Resolution System
 * 
 * CD21: Comprehensive system for detecting and resolving timestamp-based
 * conflicts in continuous effects per CR 613.7 and CR 613.8.
 * 
 * Key Principles:
 * 1. Timestamp ordering only matters in specific scenarios
 * 2. Dependency overrides timestamp (CR 613.8)
 * 3. Same layer + same property = conflict
 * 4. Different layers = no conflict (apply in layer order)
 * 5. Additive effects may not conflict even in same layer
 * 
 * When Timestamp Matters:
 * - Multiple effects in same layer AND same sublayer
 * - Effects modify the same property (P/T, abilities, types)
 * - No dependency exists between effects
 * - Effects are "setting" effects (not additive)
 * 
 * When Timestamp Does NOT Matter:
 * - Effects in different layers (layer order determines)
 * - Effects don't interact (different targets)
 * - One effect depends on another (dependency order)
 * - Additive effects (+1/+1 with +2/+2)
 */

import { IntentKind } from '../core/types';

// ============================================================================
// TYPES
// ============================================================================

/**
 * Layer sublayer enumeration per CR 613.
 * Lower numbers apply first within a layer.
 */
export enum LayerSublayer {
  // Layer 1: Copy effects
  COPY = 100,
  
  // Layer 2: Control-changing effects
  CONTROL = 200,
  
  // Layer 3: Text-changing effects  
  TEXT = 300,
  
  // Layer 4: Type-changing effects
  TYPE = 400,
  
  // Layer 5: Color-changing effects
  COLOR = 500,
  
  // Layer 6: Ability-adding/removing effects
  ABILITY_ADD = 600,
  ABILITY_REMOVE = 601,
  
  // Layer 7: P/T effects (7a-7e sublayers)
  PT_CDA = 700,        // 7a: Characteristic-defining abilities
  PT_SET = 701,        // 7b: Effects that set P/T to specific values
  PT_MODIFY = 702,     // 7c: Effects that modify P/T (+X/+X)
  PT_COUNTERS = 703,   // 7d: +1/+1 and -1/-1 counters
  PT_SWITCH = 704      // 7e: Effects that switch P/T
}

/**
 * Effect types that determine if conflicts can occur
 */
export type EffectType = 
  | 'set'       // Sets a value (conflicts with other sets)
  | 'add'       // Adds to existing (usually doesn't conflict)
  | 'remove'    // Removes (conflicts with other removes/adds)
  | 'replace'   // Replaces (always conflicts with same property)
  | 'grant'     // Grants ability (can stack)
  | 'take'      // Takes away ability (conflicts with grants)
  | 'override'; // Completely overrides (always wins last)

/**
 * A continuous effect with full timestamp metadata
 */
export interface ContinuousEffect {
  /** Unique identifier for this effect */
  id: string;
  
  /** Card name that creates this effect */
  sourceCard: string;
  
  /** Description of the effect */
  effectDescription: string;
  
  /** Layer this effect applies in */
  layer: number;
  
  /** Sublayer within the layer (for ordering) */
  sublayer: LayerSublayer;
  
  /** Timestamp when effect entered (lower = earlier) */
  timestamp: number;
  
  /** What the effect modifies */
  affectedProperty: 
    | 'power-toughness'
    | 'abilities' 
    | 'types'
    | 'subtypes'
    | 'colors'
    | 'control'
    | 'text';
  
  /** Type of modification */
  effectType: EffectType;
  
  /** What objects this applies to */
  appliesTo: string[];
  
  /** Effect IDs this depends on (for CR 613.8) */
  dependsOn?: string[];
  
  /** Whether this effect is currently active */
  isActive: boolean;
  
  /** Duration of the effect */
  duration: 'permanent' | 'until-eot' | 'until-cleanup' | 'while-source-exists';
  
  /** CR citation for this effect */
  citation?: string;
}

/**
 * A detected timestamp conflict
 */
export interface TimestampConflict {
  /** Unique identifier for this conflict */
  id: string;
  
  /** The layer where conflict occurs */
  layer: number;
  
  /** The sublayer where conflict occurs */
  sublayer: LayerSublayer;
  
  /** The property being contested */
  property: string;
  
  /** Effects involved in the conflict */
  effects: ContinuousEffect[];
  
  /** Why this is a conflict */
  conflictReason: string;
  
  /** Whether dependency overrides timestamp */
  hasDependency: boolean;
  
  /** If dependency exists, the order */
  dependencyOrder?: string[];
  
  /** The winning effect based on timestamp (most recent) */
  timestampWinner: ContinuousEffect;
  
  /** All possible outcome scenarios */
  scenarios: ConflictScenario[];
}

/**
 * A single scenario for how a conflict resolves
 */
export interface ConflictScenario {
  /** Description of this scenario */
  description: string;
  
  /** Condition that leads to this scenario */
  condition: string;
  
  /** The effect that applies last (wins) */
  winner: ContinuousEffect;
  
  /** The final outcome */
  outcome: string;
  
  /** CR citations */
  citations: string[];
}

/**
 * Result of timestamp conflict analysis
 */
export interface TimestampAnalysisResult {
  /** All detected continuous effects */
  effects: ContinuousEffect[];
  
  /** Detected conflicts */
  conflicts: TimestampConflict[];
  
  /** Whether any timestamp-dependent conflicts exist */
  hasTimestampConflicts: boolean;
  
  /** Explanation text for each conflict */
  explanations: string[];
  
  /** All relevant CR citations */
  citations: string[];
  
  /** Effects grouped by layer for reference */
  effectsByLayer: Map<number, ContinuousEffect[]>;
  
  /** Resolution order (accounting for dependencies) */
  resolutionOrder: ContinuousEffect[];
}

/**
 * Configuration for the resolver
 */
export interface TimestampResolverConfig {
  /** Generate explanations for all scenarios (not just winner) */
  generateAllScenarios: boolean;
  
  /** Include detailed layer-by-layer breakdown */
  includeLayerBreakdown: boolean;
  
  /** Treat unknown timestamps as "entered first" (timestamp 0) */
  unknownTimestampFirst: boolean;
  
  /** Debug mode - extra logging */
  debug: boolean;
}

// ============================================================================
// CARD EFFECT DEFINITIONS
// ============================================================================

/**
 * Database of known layer effects for common cards.
 * This is used to automatically generate ContinuousEffect objects.
 */
export const CARD_LAYER_EFFECTS: Record<string, Partial<ContinuousEffect>[]> = {
  'humility': [
    {
      sourceCard: 'Humility',
      effectDescription: 'Creatures lose all abilities',
      layer: 6,
      sublayer: LayerSublayer.ABILITY_REMOVE,
      affectedProperty: 'abilities',
      effectType: 'remove',
      appliesTo: ['all-creatures'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    },
    {
      sourceCard: 'Humility',
      effectDescription: 'Creatures have base power and toughness 1/1',
      layer: 7,
      sublayer: LayerSublayer.PT_SET,
      affectedProperty: 'power-toughness',
      effectType: 'set',
      appliesTo: ['all-creatures'],
      duration: 'while-source-exists',
      citation: 'CR 613.4'
    }
  ],
  
  'opalescence': [
    {
      sourceCard: 'Opalescence',
      effectDescription: 'Each non-Aura enchantment is a creature with P/T equal to its mana value',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'types',
      effectType: 'add',
      appliesTo: ['non-aura-enchantments'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    },
    {
      sourceCard: 'Opalescence',
      effectDescription: 'Each non-Aura enchantment has base P/T equal to mana value',
      layer: 7,
      sublayer: LayerSublayer.PT_SET,
      affectedProperty: 'power-toughness',
      effectType: 'set',
      appliesTo: ['non-aura-enchantments'],
      duration: 'while-source-exists',
      citation: 'CR 613.4'
    }
  ],
  
  'blood moon': [
    {
      sourceCard: 'Blood Moon',
      effectDescription: 'Nonbasic lands are Mountains',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'subtypes',
      effectType: 'replace',
      appliesTo: ['nonbasic-lands'],
      duration: 'while-source-exists',
      citation: 'CR 305.7, CR 613.1'
    }
  ],
  
  'urborg, tomb of yawgmoth': [
    {
      sourceCard: 'Urborg, Tomb of Yawgmoth',
      effectDescription: 'Each land is a Swamp in addition to its other types',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'subtypes',
      effectType: 'add',
      appliesTo: ['all-lands'],
      duration: 'while-source-exists',
      citation: 'CR 305.7'
    }
  ],
  
  'dryad of the ilysian grove': [
    {
      sourceCard: 'Dryad of the Ilysian Grove',
      effectDescription: 'Lands you control are every basic land type in addition to their other types',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'subtypes',
      effectType: 'add',
      appliesTo: ['lands-you-control'],
      duration: 'while-source-exists',
      citation: 'CR 305.7'
    }
  ],
  
  'dress down': [
    {
      sourceCard: 'Dress Down',
      effectDescription: 'Creatures lose all abilities',
      layer: 6,
      sublayer: LayerSublayer.ABILITY_REMOVE,
      affectedProperty: 'abilities',
      effectType: 'remove',
      appliesTo: ['all-creatures'],
      duration: 'until-eot',
      citation: 'CR 613.1'
    }
  ],
  
  'godhead of awe': [
    {
      sourceCard: 'Godhead of Awe',
      effectDescription: 'Other creatures have base power and toughness 1/1',
      layer: 7,
      sublayer: LayerSublayer.PT_SET,
      affectedProperty: 'power-toughness',
      effectType: 'set',
      appliesTo: ['other-creatures'],
      duration: 'while-source-exists',
      citation: 'CR 613.4'
    }
  ],
  
  "painter's servant": [
    {
      sourceCard: "Painter's Servant",
      effectDescription: 'All cards everywhere are the chosen color in addition to their other colors',
      layer: 5,
      sublayer: LayerSublayer.COLOR,
      affectedProperty: 'colors',
      effectType: 'add',
      appliesTo: ['all-cards-everywhere'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    }
  ],
  
  'enchanted evening': [
    {
      sourceCard: 'Enchanted Evening',
      effectDescription: 'All permanents are enchantments in addition to their other types',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'types',
      effectType: 'add',
      appliesTo: ['all-permanents'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    }
  ],
  
  'mycosynth lattice': [
    {
      sourceCard: 'Mycosynth Lattice',
      effectDescription: 'All permanents are artifacts in addition to their other types',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'types',
      effectType: 'add',
      appliesTo: ['all-permanents'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    }
  ],
  
  'overwhelming splendor': [
    {
      sourceCard: 'Overwhelming Splendor',
      effectDescription: 'Enchanted player\'s creatures lose all abilities and have base P/T 1/1',
      layer: 6,
      sublayer: LayerSublayer.ABILITY_REMOVE,
      affectedProperty: 'abilities',
      effectType: 'remove',
      appliesTo: ['enchanted-players-creatures'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    },
    {
      sourceCard: 'Overwhelming Splendor',
      effectDescription: 'Enchanted player\'s creatures have base P/T 1/1',
      layer: 7,
      sublayer: LayerSublayer.PT_SET,
      affectedProperty: 'power-toughness',
      effectType: 'set',
      appliesTo: ['enchanted-players-creatures'],
      duration: 'while-source-exists',
      citation: 'CR 613.4'
    }
  ],
  
  'yixlid jailer': [
    {
      sourceCard: 'Yixlid Jailer',
      effectDescription: 'Cards in graveyards lose all abilities',
      layer: 6,
      sublayer: LayerSublayer.ABILITY_REMOVE,
      affectedProperty: 'abilities',
      effectType: 'remove',
      appliesTo: ['cards-in-graveyards'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    }
  ],
  
  'living plane': [
    {
      sourceCard: 'Living Plane',
      effectDescription: 'All lands are 1/1 creatures that are still lands',
      layer: 4,
      sublayer: LayerSublayer.TYPE,
      affectedProperty: 'types',
      effectType: 'add',
      appliesTo: ['all-lands'],
      duration: 'while-source-exists',
      citation: 'CR 613.1'
    },
    {
      sourceCard: 'Living Plane',
      effectDescription: 'All lands have base P/T 1/1',
      layer: 7,
      sublayer: LayerSublayer.PT_SET,
      affectedProperty: 'power-toughness',
      effectType: 'set',
      appliesTo: ['all-lands'],
      duration: 'while-source-exists',
      citation: 'CR 613.4'
    }
  ]
};

/**
 * Known dependency relationships between cards.
 * Key is the card that depends on the value cards.
 * 
 * IMPORTANT: Dependency per CR 613.8 means:
 * - Effect A depends on Effect B if what Effect A applies to is determined by Effect B
 * - Example: Effect A grants flying to red creatures, Effect B changes color
 *   → A depends on B because B determines what A applies to
 * 
 * NOT dependency (use timestamp instead):
 * - Two effects that both SET the same property (like P/T) - no dependency, use timestamp
 * - Two effects in different layers - no conflict at all, apply in layer order
 */
export const KNOWN_DEPENDENCIES: Record<string, string[]> = {
  // Humility's P/T setting does NOT depend on Opalescence
  // They both independently set P/T in layer 7b - timestamp determines winner
  'humility': [],
  
  // Blood Moon operates independently in layer 4
  'blood moon': [],
  
  // Opalescence's P/T setting does NOT depend on anything here
  // It sets P/T based on mana value, not on other effects
  'opalescence': [],
  
  // Example of ACTUAL dependency (if we had it):
  // 'effect-that-grants-flying-to-red-creatures': ['painters servant'],
  // (because painter's servant determines what is red)
};

// ============================================================================
// TIMESTAMP CONFLICT RESOLVER
// ============================================================================

export class TimestampConflictResolver {
  private config: TimestampResolverConfig;
  private timestampCounter = 0;
  
  constructor(config: Partial<TimestampResolverConfig> = {}) {
    this.config = {
      generateAllScenarios: true,
      includeLayerBreakdown: true,
      unknownTimestampFirst: true,
      debug: false,
      ...config
    };
  }
  
  // --------------------------------------------------------------------------
  // MAIN ANALYSIS
  // --------------------------------------------------------------------------
  
  /**
   * Analyze cards for timestamp conflicts
   */
  analyze(cardNames: string[], customTimestamps?: Record<string, number>): TimestampAnalysisResult {
    // Generate effects from card names
    const effects = this.generateEffectsFromCards(cardNames, customTimestamps);
    
    // Group effects by layer
    const effectsByLayer = this.groupByLayer(effects);
    
    // Detect conflicts
    const conflicts = this.detectConflicts(effects, effectsByLayer);
    
    // Generate resolution order
    const resolutionOrder = this.calculateResolutionOrder(effects, conflicts);
    
    // Generate explanations
    const explanations = this.generateExplanations(conflicts);
    
    // Collect all citations
    const citations = this.collectCitations(effects, conflicts);
    
    return {
      effects,
      conflicts,
      hasTimestampConflicts: conflicts.some(c => !c.hasDependency),
      explanations,
      citations,
      effectsByLayer,
      resolutionOrder
    };
  }
  
  /**
   * Quick check if timing matters for a set of cards
   */
  doesTimingMatter(cardNames: string[]): {
    matters: boolean;
    reason: string;
    cards: string[];
  } {
    const normalizedCards = cardNames.map(c => c.toLowerCase());
    const result = this.analyze(normalizedCards);
    
    if (!result.hasTimestampConflicts) {
      return {
        matters: false,
        reason: 'No timestamp-dependent conflicts detected',
        cards: normalizedCards
      };
    }
    
    const conflictingCards = new Set<string>();
    for (const conflict of result.conflicts) {
      for (const effect of conflict.effects) {
        conflictingCards.add(effect.sourceCard);
      }
    }
    
    return {
      matters: true,
      reason: `Timestamp order matters in layer ${result.conflicts[0].layer}`,
      cards: Array.from(conflictingCards)
    };
  }
  
  // --------------------------------------------------------------------------
  // EFFECT GENERATION
  // --------------------------------------------------------------------------
  
  private generateEffectsFromCards(
    cardNames: string[],
    customTimestamps?: Record<string, number>
  ): ContinuousEffect[] {
    const effects: ContinuousEffect[] = [];
    
    for (const cardName of cardNames) {
      const normalizedName = cardName.toLowerCase();
      const cardEffects = CARD_LAYER_EFFECTS[normalizedName];
      
      if (!cardEffects) {
        if (this.config.debug) {
          console.log(`[TimestampResolver] No effects defined for: ${cardName}`);
        }
        continue;
      }
      
      // Get timestamp for this card
      const timestamp = customTimestamps?.[normalizedName] 
        ?? this.getNextTimestamp();
      
      for (const partialEffect of cardEffects) {
        const effect: ContinuousEffect = {
          id: `${normalizedName}-${partialEffect.layer}-${partialEffect.sublayer}`,
          sourceCard: partialEffect.sourceCard || cardName,
          effectDescription: partialEffect.effectDescription || '',
          layer: partialEffect.layer || 1,
          sublayer: partialEffect.sublayer || LayerSublayer.COPY,
          timestamp,
          affectedProperty: partialEffect.affectedProperty || 'abilities',
          effectType: partialEffect.effectType || 'set',
          appliesTo: partialEffect.appliesTo || [],
          dependsOn: this.getDependencies(normalizedName, cardNames),
          isActive: true,
          duration: partialEffect.duration || 'while-source-exists',
          citation: partialEffect.citation
        };
        
        effects.push(effect);
      }
    }
    
    return effects;
  }
  
  private getDependencies(cardName: string, allCards: string[]): string[] {
    const deps = KNOWN_DEPENDENCIES[cardName] || [];
    // Only return dependencies that are actually present
    return deps.filter(dep => allCards.some(c => c.toLowerCase() === dep));
  }
  
  private getNextTimestamp(): number {
    return this.timestampCounter++;
  }
  
  // --------------------------------------------------------------------------
  // GROUPING
  // --------------------------------------------------------------------------
  
  private groupByLayer(effects: ContinuousEffect[]): Map<number, ContinuousEffect[]> {
    const groups = new Map<number, ContinuousEffect[]>();
    
    for (const effect of effects) {
      const existing = groups.get(effect.layer) || [];
      existing.push(effect);
      groups.set(effect.layer, existing);
    }
    
    return groups;
  }
  
  // --------------------------------------------------------------------------
  // CONFLICT DETECTION
  // --------------------------------------------------------------------------
  
  private detectConflicts(
    effects: ContinuousEffect[],
    effectsByLayer: Map<number, ContinuousEffect[]>
  ): TimestampConflict[] {
    const conflicts: TimestampConflict[] = [];
    
    // Check each layer for conflicts
    for (const [layer, layerEffects] of Array.from(effectsByLayer.entries())) {
      // Skip layers with only one effect
      if (layerEffects.length < 2) continue;
      
      // Group by sublayer
      const bySublayer = new Map<LayerSublayer, ContinuousEffect[]>();
      for (const effect of layerEffects) {
        const existing = bySublayer.get(effect.sublayer) || [];
        existing.push(effect);
        bySublayer.set(effect.sublayer, existing);
      }
      
      // Check each sublayer for conflicts
      for (const [sublayer, sublayerEffects] of Array.from(bySublayer.entries())) {
        if (sublayerEffects.length < 2) continue;
        
        // Check for property conflicts
        const propertyConflicts = this.detectPropertyConflicts(sublayerEffects);
        
        for (const conflict of propertyConflicts) {
          conflicts.push({
            id: `conflict-${layer}-${sublayer}-${conflict.property}`,
            layer,
            sublayer,
            property: conflict.property,
            effects: conflict.effects,
            conflictReason: conflict.reason,
            hasDependency: this.hasDependencyBetween(conflict.effects),
            dependencyOrder: this.getDependencyOrder(conflict.effects),
            timestampWinner: this.getTimestampWinner(conflict.effects),
            scenarios: this.generateScenarios(conflict.effects, conflict.property)
          });
        }
      }
    }
    
    return conflicts;
  }
  
  private detectPropertyConflicts(effects: ContinuousEffect[]): Array<{
    property: string;
    effects: ContinuousEffect[];
    reason: string;
  }> {
    const conflicts: Array<{ property: string; effects: ContinuousEffect[]; reason: string }> = [];
    
    // Group by affected property
    const byProperty = new Map<string, ContinuousEffect[]>();
    for (const effect of effects) {
      const existing = byProperty.get(effect.affectedProperty) || [];
      existing.push(effect);
      byProperty.set(effect.affectedProperty, existing);
    }
    
    for (const [property, propertyEffects] of Array.from(byProperty.entries())) {
      if (propertyEffects.length < 2) continue;
      
      // Check if these effects actually conflict
      if (this.effectsConflict(propertyEffects)) {
        conflicts.push({
          property,
          effects: propertyEffects,
          reason: this.getConflictReason(propertyEffects, property)
        });
      }
    }
    
    return conflicts;
  }
  
  /**
   * Determine if a set of effects actually conflict.
   * Some effects can coexist even in the same layer/sublayer.
   */
  private effectsConflict(effects: ContinuousEffect[]): boolean {
    // If all effects are additive, they don't necessarily conflict
    const allAdditive = effects.every(e => 
      e.effectType === 'add' || e.effectType === 'grant'
    );
    
    if (allAdditive) {
      // Check if they modify the same exact thing
      const targets = effects.map(e => e.appliesTo.sort().join(','));
      const uniqueTargets = new Set(targets);
      // Different targets = no conflict
      if (uniqueTargets.size === targets.length) return false;
    }
    
    // If any effect is 'set', 'replace', or 'override', there's a conflict
    const hasSettingEffect = effects.some(e =>
      e.effectType === 'set' || e.effectType === 'replace' || e.effectType === 'override'
    );
    
    // 'remove' + 'grant' on same property = conflict
    const hasRemove = effects.some(e => e.effectType === 'remove' || e.effectType === 'take');
    const hasGrant = effects.some(e => e.effectType === 'add' || e.effectType === 'grant');
    
    if (hasRemove && hasGrant) return true;
    if (hasSettingEffect && effects.length > 1) return true;
    
    return false;
  }
  
  private getConflictReason(effects: ContinuousEffect[], property: string): string {
    const sources = effects.map(e => e.sourceCard).join(' and ');
    const types = effects.map(e => e.effectType).join(', ');
    
    return `${sources} both modify ${property} (effect types: ${types})`;
  }
  
  private hasDependencyBetween(effects: ContinuousEffect[]): boolean {
    for (const effect of effects) {
      if (!effect.dependsOn) continue;
      for (const otherEffect of effects) {
        if (effect === otherEffect) continue;
        if (effect.dependsOn.some(dep => 
          otherEffect.sourceCard.toLowerCase().includes(dep.toLowerCase())
        )) {
          return true;
        }
      }
    }
    return false;
  }
  
  private getDependencyOrder(effects: ContinuousEffect[]): string[] | undefined {
    if (!this.hasDependencyBetween(effects)) return undefined;
    
    // Build dependency graph and topological sort
    const sorted: ContinuousEffect[] = [];
    const visited = new Set<string>();
    const inProgress = new Set<string>();
    
    const visit = (effect: ContinuousEffect): boolean => {
      if (inProgress.has(effect.id)) return false; // Cycle detected
      if (visited.has(effect.id)) return true;
      
      inProgress.add(effect.id);
      
      for (const depName of (effect.dependsOn || [])) {
        const dep = effects.find(e => 
          e.sourceCard.toLowerCase().includes(depName.toLowerCase())
        );
        if (dep && !visit(dep)) return false;
      }
      
      inProgress.delete(effect.id);
      visited.add(effect.id);
      sorted.push(effect);
      return true;
    };
    
    for (const effect of effects) {
      if (!visit(effect)) {
        // Cycle - fall back to timestamp
        return undefined;
      }
    }
    
    return sorted.map(e => e.sourceCard);
  }
  
  private getTimestampWinner(effects: ContinuousEffect[]): ContinuousEffect {
    // Most recent timestamp wins (applies last)
    return effects.reduce((winner, effect) => 
      effect.timestamp > winner.timestamp ? effect : winner
    );
  }
  
  // --------------------------------------------------------------------------
  // SCENARIO GENERATION
  // --------------------------------------------------------------------------
  
  private generateScenarios(
    effects: ContinuousEffect[],
    property: string
  ): ConflictScenario[] {
    const scenarios: ConflictScenario[] = [];
    
    // Sort by timestamp (most recent last)
    const sorted = [...effects].sort((a, b) => a.timestamp - b.timestamp);
    
    // Generate scenario for each possible timestamp ordering
    for (let i = 0; i < effects.length; i++) {
      const winner = effects[i];
      const otherEffects = effects.filter(e => e !== winner);
      
      scenarios.push({
        description: `${winner.sourceCard} entered the battlefield last`,
        condition: `If ${winner.sourceCard} has the most recent timestamp`,
        winner,
        outcome: this.getOutcome(winner, otherEffects, property),
        citations: ['CR 613.7']
      });
    }
    
    return scenarios;
  }
  
  private getOutcome(
    winner: ContinuousEffect,
    losers: ContinuousEffect[],
    property: string
  ): string {
    const loserNames = losers.map(l => l.sourceCard).join(', ');
    
    // Special handling for known interactions
    if (winner.sourceCard === 'Humility' && property === 'power-toughness') {
      return `All creatures are 1/1. ${winner.sourceCard}'s effect applies after ${loserNames}.`;
    }
    
    if (winner.sourceCard === 'Opalescence' && property === 'power-toughness') {
      return `Non-Aura enchantments (including Humility) have P/T equal to their mana value. Since Humility is a 4-mana enchantment, it becomes a 4/4 creature.`;
    }
    
    if (winner.sourceCard.toLowerCase().includes('blood moon')) {
      return `Nonbasic lands are Mountains and lose all other land types and abilities. Blood Moon's effect applies last.`;
    }
    
    // Generic outcome
    return `${winner.effectDescription}. This effect applies after ${loserNames} in timestamp order.`;
  }
  
  // --------------------------------------------------------------------------
  // RESOLUTION ORDER
  // --------------------------------------------------------------------------
  
  private calculateResolutionOrder(
    effects: ContinuousEffect[],
    conflicts: TimestampConflict[]
  ): ContinuousEffect[] {
    // Group by layer
    const byLayer = this.groupByLayer(effects);
    const ordered: ContinuousEffect[] = [];
    
    // Sort layers
    const layers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    
    for (const layer of layers) {
      const layerEffects = byLayer.get(layer) || [];
      
      // Within layer, sort by sublayer then timestamp
      const sorted = layerEffects.sort((a, b) => {
        if (a.sublayer !== b.sublayer) return a.sublayer - b.sublayer;
        return a.timestamp - b.timestamp;
      });
      
      ordered.push(...sorted);
    }
    
    return ordered;
  }
  
  // --------------------------------------------------------------------------
  // EXPLANATION GENERATION
  // --------------------------------------------------------------------------
  
  private generateExplanations(conflicts: TimestampConflict[]): string[] {
    const explanations: string[] = [];
    
    for (const conflict of conflicts) {
      if (conflict.hasDependency && conflict.dependencyOrder) {
        explanations.push(this.generateDependencyExplanation(conflict));
      } else {
        explanations.push(this.generateTimestampExplanation(conflict));
      }
    }
    
    return explanations;
  }
  
  private generateDependencyExplanation(conflict: TimestampConflict): string {
    const order = conflict.dependencyOrder!.join(' → ');
    return `**Dependency Order (CR 613.8)**

${conflict.effects.map(e => e.sourceCard).join(' and ')} have a dependency relationship.

The dependency order is: ${order}

This means the effects must be applied in this order regardless of timestamps. Per CR 613.8, when one continuous effect's applicability depends on another, the independent effect is applied first.`;
  }
  
  private generateTimestampExplanation(conflict: TimestampConflict): string {
    const cards = conflict.effects.map(e => e.sourceCard);
    const layerName = this.getLayerName(conflict.layer, conflict.sublayer);
    
    let explanation = `**Timestamp Order (CR 613.7)**

${cards.join(' and ')} both apply in ${layerName}. Since neither effect is dependent on the other, timestamp order determines which effect "wins."

`;
    
    if (this.config.generateAllScenarios) {
      explanation += '**Possible Scenarios:**\n\n';
      for (const scenario of conflict.scenarios) {
        explanation += `• **${scenario.condition}:** ${scenario.outcome}\n\n`;
      }
    }
    
    explanation += `The effect that entered the battlefield most recently applies last and takes precedence.`;
    
    return explanation;
  }
  
  private getLayerName(layer: number, sublayer: LayerSublayer): string {
    const layerNames: Record<number, string> = {
      1: 'Layer 1 (Copy effects)',
      2: 'Layer 2 (Control-changing)',
      3: 'Layer 3 (Text-changing)',
      4: 'Layer 4 (Type-changing)',
      5: 'Layer 5 (Color-changing)',
      6: 'Layer 6 (Ability-adding/removing)',
      7: 'Layer 7 (P/T effects)'
    };
    
    const sublayerNames: Partial<Record<LayerSublayer, string>> = {
      [LayerSublayer.PT_CDA]: '7a (CDAs)',
      [LayerSublayer.PT_SET]: '7b (Setting effects)',
      [LayerSublayer.PT_MODIFY]: '7c (Modifying effects)',
      [LayerSublayer.PT_COUNTERS]: '7d (Counters)',
      [LayerSublayer.PT_SWITCH]: '7e (Switching effects)'
    };
    
    const layerName = layerNames[layer] || `Layer ${layer}`;
    const sublayerName = sublayerNames[sublayer];
    
    return sublayerName ? `${layerName}, sublayer ${sublayerName}` : layerName;
  }
  
  // --------------------------------------------------------------------------
  // CITATION COLLECTION
  // --------------------------------------------------------------------------
  
  private collectCitations(
    effects: ContinuousEffect[],
    conflicts: TimestampConflict[]
  ): string[] {
    const citations = new Set<string>();
    
    // Base citations
    citations.add('CR 613.1');  // Layer system overview
    
    for (const effect of effects) {
      if (effect.citation) {
        effect.citation.split(',').map(c => c.trim()).forEach(c => citations.add(c));
      }
    }
    
    for (const conflict of conflicts) {
      if (conflict.hasDependency) {
        citations.add('CR 613.8');  // Dependency rule
      } else {
        citations.add('CR 613.7');  // Timestamp rule
      }
      
      for (const scenario of conflict.scenarios) {
        scenario.citations.forEach(c => citations.add(c));
      }
    }
    
    return Array.from(citations).sort();
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  updateConfig(config: Partial<TimestampResolverConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  getConfig(): TimestampResolverConfig {
    return { ...this.config };
  }
  
  /**
   * Reset timestamp counter (useful for testing)
   */
  resetTimestamps(): void {
    this.timestampCounter = 0;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createTimestampConflictResolver(
  config?: Partial<TimestampResolverConfig>
): TimestampConflictResolver {
  return new TimestampConflictResolver(config);
}

// ============================================================================
// QUICK HELPERS
// ============================================================================

/**
 * Quick check if timing matters for given cards
 */
export function doesTimingMatter(cardNames: string[]): boolean {
  const resolver = new TimestampConflictResolver();
  return resolver.doesTimingMatter(cardNames).matters;
}

/**
 * Get timestamp explanation for cards
 */
export function getTimestampExplanation(cardNames: string[]): string {
  const resolver = new TimestampConflictResolver();
  const result = resolver.analyze(cardNames);
  
  if (!result.hasTimestampConflicts) {
    return 'No timestamp-dependent interactions found. Effects apply in layer order.';
  }
  
  return result.explanations.join('\n\n');
}
