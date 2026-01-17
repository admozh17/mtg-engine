/**
 * MTG Adaptive Router - Reasoning Modules
 * 
 * CD17: Example implementations of reasoning modules.
 * These demonstrate the modular architecture pattern.
 */

import {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ModuleRuling,
  ReasoningModule,
  EvaluatedGameState,
  CreatureStats
} from './types.js';
import { CombatEngine } from '../../core/combat-engine.js';
import { convertModuleInputToCombatScenario, convertEngineResponseToModuleOutput } from './combat-engine-adapter.js';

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
// CONTINUOUS EFFECTS MODULE
// ============================================================================

export class ContinuousEffectsModule extends BaseReasoningModule {
  id: ModuleId = 'ContinuousEffects';
  name = 'Continuous Effects (Layer System)';
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    
    // Check for layer-affecting cards
    const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 
                        'dress down', 'painter\'s servant', 'godhead of awe'];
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
    
    // Process Humility
    if (text.includes('humility')) {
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
      
      // Set all creatures to 1/1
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
      
      rulings.push({
        type: 'ability',
        subject: 'All creatures',
        ruling: 'All creatures lose all abilities and become 1/1 due to Humility.',
        citation: 'CR 613.1, CR 613.6, CR 613.7',
        confidence: 0.95
      });
      citations.push('CR 613.1', 'CR 613.6', 'CR 613.7');
      explanationParts.push('Humility applies in layer 6 (abilities) and layer 7c (P/T setting). All creatures lose their abilities and have base power and toughness 1/1.');
    }
    
    // Process Blood Moon
    if (text.includes('blood moon')) {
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
    
    // Process Dress Down
    if (text.includes('dress down')) {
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
    
    // Process Urborg
    if (text.includes('urborg')) {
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
    }
    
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
}

// ============================================================================
// COMBAT RESOLUTION MODULE
// ============================================================================

export class CombatResolutionModule extends BaseReasoningModule {
  id: ModuleId = 'CombatResolution';
  name = 'Combat Resolution';
  private engine: CombatEngine;
  
  constructor() {
    super();
    this.engine = new CombatEngine();
  }
  
  isRelevant(input: ModuleInput): boolean {
    const text = input.analysis.normalizedText;
    return /\b(block|attack|combat|damage|fight)\b/i.test(text);
  }
  
  async execute(input: ModuleInput): Promise<ModuleOutput> {
    const startTime = Date.now();
    
    // Convert ModuleInput to CombatScenario
    const scenario = convertModuleInputToCombatScenario(input);
    
    if (!scenario) {
      // Fallback to simple pattern matching if we can't build a scenario
      return this.executeFallback(input, startTime);
    }

    // Use the full CombatEngine
    const response = this.engine.resolve(scenario);
    
    // Convert EngineResponse to ModuleOutput
    const output = convertEngineResponseToModuleOutput(response, input);
    output.executionTimeMs = Date.now() - startTime;
    
    return output;
  }
  
  /**
   * Fallback method for when we can't build a proper scenario
   * This keeps backward compatibility
   */
  private executeFallback(input: ModuleInput, startTime: number): ModuleOutput {
    const rulings: ModuleRuling[] = [];
    const citations: string[] = [];
    const explanationParts: string[] = [];
    
    const text = input.analysis.normalizedText;
    const state = { ...input.gameState };
    const keywords = input.keywords.map(k => k.toLowerCase());
    
    // Extract P/T values from the question
    const ptMatches = text.match(/(\d+)\/(\d+)/g) || [];
    
    // Check for Humility or Dress Down effect on combat
    const hasHumility = state.flags.has('all-creatures-lose-abilities');
    const hasDressDown = state.flags.has('creatures-lose-abilities-until-eot');
    const abilitiesRemoved = hasHumility || hasDressDown;
    
    // Determine which creature has which keywords
    // Pattern: "X/X with KEYWORD blocked by Y/Y with KEYWORD"
    // Or: "X/X blocked by Y/Y with KEYWORD"
    const attackerKeywords: string[] = [];
    const blockerKeywords: string[] = [];
    
    if (ptMatches.length >= 2 && /block/i.test(text)) {
      const attackerPT = ptMatches[0];
      const blockerPT = ptMatches[1];
      const attackerPTIndex = text.indexOf(attackerPT);
      const blockerPTIndex = text.indexOf(blockerPT);
      
      // Normalize keywords (handle "doublestrike" vs "double strike", "firststrike" vs "first strike")
      const normalizedKeywords = keywords.map(k => {
        const normalized = k.toLowerCase().trim();
        // Handle variations without spaces
        if (normalized === 'doublestrike' || normalized === 'double-strike') return 'double strike';
        if (normalized === 'firststrike' || normalized === 'first-strike') return 'first strike';
        return normalized;
      });
      
      // Assign keywords based on proximity to P/T values
      for (let i = 0; i < keywords.length; i++) {
        const kw = normalizedKeywords[i];
        const originalKw = keywords[i].toLowerCase();
        // Search for both normalized and original keyword forms in text
        const kwVariations = [kw, originalKw, originalKw.replace(/\s+/g, ''), originalKw.replace(/\s+/g, '-')];
        let kwIndex = -1;
        for (const variation of kwVariations) {
          const idx = text.toLowerCase().indexOf(variation);
          if (idx !== -1) {
            kwIndex = idx;
            break;
          }
        }
        if (kwIndex === -1) continue;
        
        // Determine if keyword is closer to attacker or blocker
        const distToAttacker = kwIndex > attackerPTIndex ? kwIndex - attackerPTIndex : Infinity;
        const distToBlocker = kwIndex > blockerPTIndex ? kwIndex - blockerPTIndex : Infinity;
        
        // Check for explicit patterns like "attacker with X blocked by blocker with Y"
        if (/with\s+\w+.*block/i.test(text.substring(Math.max(0, attackerPTIndex), kwIndex + 50))) {
          // Keyword appears before "block" - likely attacker's keyword
          if (distToAttacker < distToBlocker || distToAttacker < 50) {
            attackerKeywords.push(kw);
          } else if (distToBlocker < 50) {
            blockerKeywords.push(kw);
          }
        } else {
          // Default: assign based on proximity
          if (distToAttacker < distToBlocker && distToAttacker < 50) {
            attackerKeywords.push(kw);
          } else if (distToBlocker < distToAttacker && distToBlocker < 50) {
            blockerKeywords.push(kw);
          } else {
            // Ambiguous - check if it appears after "blocked by"
            const blockedByIndex = text.toLowerCase().indexOf('blocked by');
            if (blockedByIndex !== -1 && blockedByIndex < kwIndex) {
              blockerKeywords.push(kw);
            } else {
              attackerKeywords.push(kw);
            }
          }
        }
      }
    }
    
    // Check for deathtouch (only if abilities are NOT removed)
    const attackerHasDeathtouch = attackerKeywords.includes('deathtouch') && !abilitiesRemoved;
    const blockerHasDeathtouch = blockerKeywords.includes('deathtouch') && !abilitiesRemoved;
    const hasDeathtouch = attackerHasDeathtouch || blockerHasDeathtouch;
    
    // Check for trample (only if abilities are NOT removed)
    const hasTrample = attackerKeywords.includes('trample') && !abilitiesRemoved;
    
    // Check for first strike / double strike (only if abilities are NOT removed)
    const attackerHasFirstStrike = (attackerKeywords.includes('first strike') || attackerKeywords.includes('double strike')) && !abilitiesRemoved;
    const blockerHasFirstStrike = (blockerKeywords.includes('first strike') || blockerKeywords.includes('double strike')) && !abilitiesRemoved;
    const hasFirstStrike = attackerHasFirstStrike || blockerHasFirstStrike;
    
    // Check for lifelink (only if abilities are NOT removed)
    const attackerHasLifelink = attackerKeywords.includes('lifelink') && !abilitiesRemoved;
    const blockerHasLifelink = blockerKeywords.includes('lifelink') && !abilitiesRemoved;
    const hasLifelink = attackerHasLifelink || blockerHasLifelink;
    
    // Check for indestructible (only if abilities are NOT removed)
    const hasIndestructible = keywords.includes('indestructible') && !abilitiesRemoved;
    
    // Generate rulings based on combat scenario
    if (ptMatches.length >= 2 && /block/i.test(text)) {
      const [attackerPT, blockerPT] = ptMatches;
      let [aPower, aToughness] = attackerPT.split('/').map(Number);
      let [bPower, bToughness] = blockerPT.split('/').map(Number);
      
      // Store original P/T values for Dress Down scenarios
      const originalAPower = aPower;
      const originalAToughness = aToughness;
      const originalBPower = bPower;
      const originalBToughness = bToughness;
      
      // Apply Humility or Dress Down if active
      if (abilitiesRemoved) {
        if (hasHumility && state.flags.has('all-creatures-1-1')) {
          // Humility: P/T becomes 1/1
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
        } else if (hasDressDown) {
          // Dress Down: Only removes abilities, doesn't change P/T
          rulings.push({
            type: 'ability',
            subject: 'Both creatures',
            ruling: 'Due to Dress Down, both creatures lose all abilities including deathtouch, trample, first strike, etc.',
            citation: 'CR 613.1',
            confidence: 0.95
          });
          explanationParts.push('With Dress Down on the battlefield, all creatures lose all abilities.');
        }
        
        // Still calculate damage assignment (with modified P/T if Humility, original P/T if Dress Down)
        if (hasHumility && state.flags.has('all-creatures-1-1')) {
          // Humility: 1/1 vs 1/1
          rulings.push({
            type: 'damage',
            subject: 'Damage assignment',
            ruling: 'Both creatures are 1/1. The attacker deals 1 damage to the blocker, and the blocker deals 1 damage to the attacker. Both creatures die.',
            citation: 'CR 510.1',
            confidence: 0.95
          });
          citations.push('CR 510.1');
          explanationParts.push('In combat, both 1/1 creatures deal 1 damage to each other. Both are destroyed.');
        } else if (hasDressDown) {
          // Dress Down: Original P/T, but no abilities
          // Calculate damage without abilities
          rulings.push({
            type: 'damage',
            subject: 'Damage assignment',
            ruling: `The ${attackerPT} attacker deals ${originalAPower} damage to the ${blockerPT} blocker, and the blocker deals ${originalBPower} damage to the attacker.`,
            citation: 'CR 510.1',
            confidence: 0.95
          });
          citations.push('CR 510.1');
          explanationParts.push(`Combat damage is dealt: ${attackerPT} deals ${originalAPower} to ${blockerPT}, ${blockerPT} deals ${originalBPower} to ${attackerPT}.`);
          
          // Determine death outcomes
          if (originalAPower >= originalBToughness) {
            rulings.push({
              type: 'death',
              subject: 'Blocker',
              ruling: `The ${blockerPT} blocker dies from ${originalAPower} damage.`,
              citation: 'CR 704.5g',
              confidence: 0.9
            });
            citations.push('CR 704.5g');
          }
          if (originalBPower >= originalAToughness) {
            rulings.push({
              type: 'death',
              subject: 'Attacker',
              ruling: `The ${attackerPT} attacker dies from ${originalBPower} damage.`,
              citation: 'CR 704.5g',
              confidence: 0.9
            });
            citations.push('CR 704.5g');
          }
        }
      } else {
        // Abilities are NOT removed - calculate damage with abilities
        // FIRST STRIKE PHASE: Both creatures with first strike/double strike deal damage simultaneously
        let attackerDiesInFirstStrike = false;
        let blockerDiesInFirstStrike = false;
        
        if (hasFirstStrike) {
          // Both attacker (if double strike) and blocker (if first strike) deal damage in first strike step
          
          // Attacker with double strike deals first strike damage
          if (attackerKeywords.includes('double strike')) {
            rulings.push({
              type: 'damage',
              subject: 'First strike damage',
              ruling: `The ${attackerPT} attacker with double strike deals ${aPower} damage to the ${blockerPT} blocker during the first strike damage step.`,
              citation: 'CR 702.4',
              confidence: 0.95
            });
            citations.push('CR 702.4');
            explanationParts.push(`The ${attackerPT} attacker with double strike deals ${aPower} damage during the first strike damage step.`);
            
            // Check if blocker dies from first strike damage
            if (attackerHasDeathtouch || aPower >= bToughness) {
              blockerDiesInFirstStrike = !hasIndestructible;
              if (blockerDiesInFirstStrike) {
                rulings.push({
                  type: 'death',
                  subject: 'Blocker',
                  ruling: `The ${blockerPT} blocker dies from the first strike damage.`,
                  citation: 'CR 704.5g',
                  confidence: 0.9
                });
                citations.push('CR 704.5g');
              }
            }
            
            // Lifelink on attacker's first strike damage
            if (attackerHasLifelink) {
              rulings.push({
                type: 'state-change',
                subject: 'Attacker controller',
                ruling: `The attacker's controller gains ${aPower} life from lifelink damage dealt during the first strike step.`,
                citation: 'CR 702.15',
                confidence: 0.95
              });
              citations.push('CR 702.15');
              explanationParts.push(`The attacker's controller gains ${aPower} life from the attacker's lifelink.`);
            }
          }
          
          // Blocker with first strike deals first strike damage (only if still alive)
          if (blockerHasFirstStrike && !blockerDiesInFirstStrike) {
            if (blockerHasDeathtouch) {
              // Any deathtouch damage is lethal
              rulings.push({
                type: 'damage',
                subject: 'First strike damage',
                ruling: `The ${blockerPT} blocker with first strike and deathtouch deals ${bPower} damage to the ${attackerPT} attacker during the first strike damage step. Any amount of damage from a source with deathtouch is lethal.`,
                citation: 'CR 702.2, CR 702.7',
                confidence: 0.95
              });
              citations.push('CR 702.2', 'CR 702.7');
              explanationParts.push(`The ${blockerPT} blocker with first strike and deathtouch deals ${bPower} damage during the first strike damage step. Any amount of damage from a source with deathtouch is lethal.`);
              attackerDiesInFirstStrike = !hasIndestructible;
            } else if (bPower >= aToughness) {
              // Blocker has enough power to kill attacker
              rulings.push({
                type: 'damage',
                subject: 'First strike damage',
                ruling: `The ${blockerPT} blocker with first strike deals ${bPower} damage to the ${attackerPT} attacker during the first strike damage step.`,
                citation: 'CR 702.7',
                confidence: 0.95
              });
              citations.push('CR 702.7');
              explanationParts.push(`The ${blockerPT} blocker with first strike deals ${bPower} damage during the first strike damage step.`);
              attackerDiesInFirstStrike = !hasIndestructible && bPower >= aToughness;
            } else {
              // Blocker has first strike but not enough power/deathtouch to kill
              rulings.push({
                type: 'damage',
                subject: 'First strike damage',
                ruling: `The ${blockerPT} blocker with first strike deals ${bPower} damage to the ${attackerPT} attacker during the first strike damage step.`,
                citation: 'CR 702.7',
                confidence: 0.95
              });
              citations.push('CR 702.7');
              explanationParts.push(`The ${blockerPT} blocker with first strike deals ${bPower} damage during the first strike damage step.`);
            }
            
            // Lifelink on blocker's first strike damage
            if (blockerHasLifelink) {
              rulings.push({
                type: 'state-change',
                subject: 'Blocker controller',
                ruling: `The blocker's controller gains ${bPower} life from lifelink damage dealt during the first strike step.`,
                citation: 'CR 702.15',
                confidence: 0.95
              });
              citations.push('CR 702.15');
              explanationParts.push(`The blocker's controller gains ${bPower} life from the blocker's lifelink.`);
            }
          }
          
          // If attacker dies in first strike, it can't deal damage in regular step
          if (attackerDiesInFirstStrike) {
            rulings.push({
              type: 'death',
              subject: 'Attacker',
              ruling: `The ${attackerPT} attacker dies during the first strike damage step and cannot deal damage in the regular damage step.`,
              citation: 'CR 704.5g',
              confidence: 0.9
            });
            citations.push('CR 704.5g');
            explanationParts.push(`The ${attackerPT} attacker dies before the regular combat damage step, so it cannot assign damage.`);
          }
        }
        
        // REGULAR DAMAGE PHASE: Only if attacker survived first strike
        if (!attackerDiesInFirstStrike) {
          // Attacker deals damage in regular step (if has double strike, or if no first strike at all)
          if (attackerKeywords.includes('double strike')) {
            // Double strike attacker deals damage again in regular step
            if (!blockerDiesInFirstStrike) {
              // Blocker is still alive, attacker deals damage to it
              rulings.push({
                type: 'damage',
                subject: 'Regular damage',
                ruling: `The ${attackerPT} attacker with double strike also deals ${aPower} damage to the ${blockerPT} blocker during the regular damage step.`,
                citation: 'CR 702.4',
                confidence: 0.95
              });
              citations.push('CR 702.4');
              explanationParts.push(`The ${attackerPT} attacker with double strike deals ${aPower} damage again during the regular damage step.`);
              
              // Check if blocker dies now (if it didn't die in first strike)
              if ((attackerHasDeathtouch || aPower >= bToughness) && !hasIndestructible) {
                rulings.push({
                  type: 'death',
                  subject: 'Blocker',
                  ruling: `The ${blockerPT} blocker dies from the regular damage.`,
                  citation: 'CR 704.5g',
                  confidence: 0.9
                });
                citations.push('CR 704.5g');
              }
              
              // Lifelink on attacker's regular damage
              if (attackerHasLifelink) {
                rulings.push({
                  type: 'state-change',
                  subject: 'Attacker controller',
                  ruling: `The attacker's controller gains ${aPower} life from lifelink damage dealt during the regular damage step.`,
                  citation: 'CR 702.15',
                  confidence: 0.95
                });
                citations.push('CR 702.15');
                explanationParts.push(`The attacker's controller gains ${aPower} more life from the attacker's lifelink.`);
              }
            } else {
              // Blocker already died in first strike - attacker with double strike deals damage to player (if trample) or nothing
              if (hasTrample) {
                rulings.push({
                  type: 'damage',
                  subject: 'Regular damage',
                  ruling: `The ${attackerPT} attacker with double strike and trample deals ${aPower} trample damage to the defending player during the regular damage step (blocker is already dead).`,
                  citation: 'CR 702.4, CR 702.19',
                  confidence: 0.95
                });
                citations.push('CR 702.4', 'CR 702.19');
              }
              
              // Lifelink on trample damage to player
              if (attackerHasLifelink && hasTrample) {
                rulings.push({
                  type: 'state-change',
                  subject: 'Attacker controller',
                  ruling: `The attacker's controller gains ${aPower} life from lifelink damage dealt to the player.`,
                  citation: 'CR 702.15',
                  confidence: 0.95
                });
                citations.push('CR 702.15');
              }
            }
          } else if (!hasFirstStrike || !blockerHasFirstStrike) {
            // Regular combat or attacker doesn't have first strike - handle trample/deathtouch
            // Deathtouch + Trample interaction - Calculate actual damage assignment
            if (attackerHasDeathtouch && hasTrample) {
              // With deathtouch + trample, attacker only needs to assign 1 damage to blocker
              const damageToBlocker = 1;
              const trampleDamage = Math.max(0, aPower - damageToBlocker);
              
              // Create concrete damage assignment ruling
              rulings.push({
                type: 'damage',
                subject: 'Damage assignment',
                ruling: `The ${attackerPT} attacker assigns ${damageToBlocker} damage to the ${blockerPT} blocker (lethal via deathtouch), and ${trampleDamage} damage tramples through to the defending player.`,
                citation: 'CR 702.2, CR 702.19',
                confidence: 0.95
              });
              citations.push('CR 702.2', 'CR 702.19');
              explanationParts.push(`Deathtouch + trample: The ${attackerPT} attacker only needs to assign 1 damage to the blocker (which is lethal due to deathtouch), and the remaining ${trampleDamage} damage tramples through to the defending player.`);
              
              // Blocker dies from deathtouch
              rulings.push({
                type: 'death',
                subject: 'Blocker',
                ruling: `The ${blockerPT} blocker dies from deathtouch damage.`,
                citation: 'CR 702.2',
                confidence: 0.9
              });
              citations.push('CR 702.2');
            } else if (hasTrample) {
              // Regular trample (no deathtouch) - assign lethal, rest tramples
              const lethalToBlocker = Math.min(aPower, bToughness);
              const trampleDamage = Math.max(0, aPower - lethalToBlocker);
              
              if (trampleDamage > 0) {
                rulings.push({
                  type: 'damage',
                  subject: 'Damage assignment',
                  ruling: `The ${attackerPT} attacker assigns ${lethalToBlocker} damage to the ${blockerPT} blocker, and ${trampleDamage} damage tramples through to the defending player.`,
                  citation: 'CR 702.19',
                  confidence: 0.95
                });
                citations.push('CR 702.19');
                explanationParts.push(`The ${attackerPT} attacker assigns ${lethalToBlocker} damage to the blocker (enough to destroy it) and ${trampleDamage} damage tramples through.`);
              } else {
                // No trample damage - all damage goes to blocker
                rulings.push({
                  type: 'damage',
                  subject: 'Damage assignment',
                  ruling: `The ${attackerPT} attacker assigns all ${aPower} damage to the ${blockerPT} blocker.`,
                  citation: 'CR 510.1',
                  confidence: 0.95
                });
                citations.push('CR 510.1');
              }
            } else {
              // Regular combat without trample - simultaneous damage
              rulings.push({
                type: 'damage',
                subject: 'Damage assignment',
                ruling: `The ${attackerPT} attacker deals ${aPower} damage to the ${blockerPT} blocker, and the blocker deals ${bPower} damage to the attacker.`,
                citation: 'CR 510.1',
                confidence: 0.95
              });
              citations.push('CR 510.1');
              explanationParts.push(`Combat damage is dealt simultaneously: ${attackerPT} deals ${aPower} to ${blockerPT}, ${blockerPT} deals ${bPower} to ${attackerPT}.`);
              
              // Lifelink on regular damage
              if (attackerHasLifelink) {
                rulings.push({
                  type: 'state-change',
                  subject: 'Attacker controller',
                  ruling: `The attacker's controller gains ${aPower} life from lifelink.`,
                  citation: 'CR 702.15',
                  confidence: 0.95
                });
                citations.push('CR 702.15');
              }
              if (blockerHasLifelink) {
                rulings.push({
                  type: 'state-change',
                  subject: 'Blocker controller',
                  ruling: `The blocker's controller gains ${bPower} life from lifelink.`,
                  citation: 'CR 702.15',
                  confidence: 0.95
                });
                citations.push('CR 702.15');
              }
            }
          }
          
          // Blocker deals damage back in regular step (if still alive and has double strike)
          if (!blockerDiesInFirstStrike && blockerKeywords.includes('double strike')) {
            // Blocker with double strike deals damage again in regular step
            rulings.push({
              type: 'damage',
              subject: 'Regular damage',
              ruling: `The ${blockerPT} blocker with double strike also deals ${bPower} damage to the ${attackerPT} attacker during the regular damage step.`,
              citation: 'CR 702.4',
              confidence: 0.95
            });
            citations.push('CR 702.4');
            
            // Check if attacker dies from blocker's regular damage
            if ((blockerHasDeathtouch || bPower >= aToughness) && !hasIndestructible) {
              rulings.push({
                type: 'death',
                subject: 'Attacker',
                ruling: `The ${attackerPT} attacker dies from the blocker's regular damage.`,
                citation: 'CR 704.5g',
                confidence: 0.9
              });
              citations.push('CR 704.5g');
            }
            
            // Lifelink on blocker's regular damage
            if (blockerHasLifelink) {
              rulings.push({
                type: 'state-change',
                subject: 'Blocker controller',
                ruling: `The blocker's controller gains ${bPower} life from lifelink damage dealt during the regular damage step.`,
                citation: 'CR 702.15',
                confidence: 0.95
              });
              citations.push('CR 702.15');
            }
          }
        }
      }
      
      // Calculate damage outcomes
      const attackerSurvives = hasIndestructible || bPower < aToughness;
      const blockerSurvives = (hasIndestructible && keywords.includes('indestructible')) || 
                              (!hasDeathtouch && aPower < bToughness) ||
                              (hasDeathtouch && bToughness > 0 && false); // Deathtouch is lethal
      
      // Death ruling (only add if not already added by trample+deathtouch logic above)
      if (!hasHumility && !hasDressDown) {
        // Only add blocker death if deathtouch is on blocker (not attacker with trample)
        if (hasDeathtouch && !hasIndestructible && !hasTrample) {
          rulings.push({
            type: 'death',
            subject: 'Blocker',
            ruling: `The ${blockerPT} blocker dies from deathtouch damage.`,
            citation: 'CR 702.2',
            confidence: 0.9
          });
        }
        
        // Attacker death if blocker's power >= attacker's toughness
        if (bPower >= aToughness && !hasIndestructible) {
          rulings.push({
            type: 'death',
            subject: 'Attacker',
            ruling: `The ${attackerPT} attacker takes ${bPower} damage from the blocker and dies.`,
            citation: 'CR 704.5g',
            confidence: 0.9
          });
        }
      } else if (hasHumility) {
        // With Humility: both are 1/1, both die
        if (aPower >= bToughness && bPower >= aToughness) {
          rulings.push({
            type: 'death',
            subject: 'Both creatures',
            ruling: 'Both creatures are destroyed as a state-based action.',
            citation: 'CR 704.5g',
            confidence: 0.95
          });
          citations.push('CR 704.5g');
        }
      }
      
      // Edge-case safety net: Always return at least one ruling if combat was detected
      if (rulings.length === 0 && ptMatches.length >= 2 && /block/i.test(text)) {
        rulings.push({
          type: 'damage',
          subject: 'Combat damage',
          ruling: `The ${ptMatches[0]} attacker deals damage to the ${ptMatches[1]} blocker, and vice versa.`,
          citation: 'CR 510.1',
          confidence: 0.8
        });
        citations.push('CR 510.1');
        explanationParts.push('Combat damage is dealt simultaneously.');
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
