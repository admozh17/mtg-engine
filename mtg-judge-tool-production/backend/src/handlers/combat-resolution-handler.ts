/**
 * Combat Resolution Handler
 * 
 * Handles CombatResolution intents by:
 * 1. Building a combat scenario from the routed intent
 * 2. Converting to an EngineRequest
 * 3. Calling the RulesKernel
 * 4. Converting the QAResult to a HandlerResult
 */

import { RulesKernel } from '../rules-kernel.js';
import { RoutedIntent, HandlerResult, CombatHint } from '../intent-router-types.js';
import { SimulationEngineRequest, PermanentDefinition, ScenarioDefinition } from '../types.js';

export class CombatResolutionHandler {
  constructor(private kernel: RulesKernel) {}

  /**
   * Handle a CombatResolution intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['CombatResolutionHandler.handle()'];

    // Try to build a combat scenario from the intent
    const scenario = this.buildScenario(intent, trace);
    
    if (!scenario) {
      return {
        success: false,
        answer: 'I could not build a clear combat scenario from your question.',
        explanation: [
          'Try including power/toughness (for example, "2/2 blocks 5/5").',
          'Specify who is attacking and who is blocking.',
          'Include relevant keywords like deathtouch, first strike, lifelink, etc.'
        ],
        citations: [],
        trace
      };
    }

    // Apply layer effects (e.g., Humility) to the scenario
    const modifiedScenario = this.applyLayerEffects(scenario, intent, trace);

    // Build the engine request
    const engineRequest = this.buildEngineRequest(modifiedScenario, intent, trace);

    // Call the kernel
    try {
      const qaResult = this.kernel.handle(engineRequest);
      
      return {
        success: qaResult.success,
        answer: qaResult.answer,
        explanation: qaResult.details || [],
        citations: qaResult.citations.map(c => ({
          rule: c.rule,
          text: c.text || '',
          relevance: 'primary'
        })),
        trace: [...trace, ...(qaResult.trace || [])],
        data: qaResult.data
      };
    } catch (error) {
      return {
        success: false,
        answer: 'An error occurred while resolving combat.',
        explanation: [
          error instanceof Error ? error.message : String(error)
        ],
        citations: [],
        trace
      };
    }
  }

  /**
   * Build a combat scenario from the routed intent
   */
  private buildScenario(intent: RoutedIntent, trace: string[]): CombatScenarioInternal | null {
    const { analyzer, combatHint } = intent;
    const { detected, normalized } = analyzer;
    
    // Try to use combat hint if available
    if (combatHint && combatHint.attackers?.length > 0) {
      trace.push('Using combatHint from intent');
      return this.buildFromCombatHint(combatHint, detected.keywords, trace);
    }

    // Fall back to P/T detection
    const ptValues = detected.powerToughness;
    if (ptValues.length < 2) {
      trace.push(`Not enough P/T values: found ${ptValues.length}`);
      return null;
    }

    trace.push(`Building scenario from ${ptValues.length} P/T values`);
    return this.buildFromPowerToughness(ptValues, detected.keywords, normalized.lower, trace);
  }

  /**
   * Build scenario from combat hint
   */
  private buildFromCombatHint(
    hint: CombatHint,
    keywords: string[],
    trace: string[]
  ): CombatScenarioInternal | null {
    const attackers: CreatureInternal[] = hint.attackers.map((a, i) => ({
      id: `attacker-${i}`,
      name: a.name || `${a.power}/${a.toughness} Attacker`,
      power: a.power,
      toughness: a.toughness,
      keywords: a.keywords || [],
      controller: 'P1'
    }));

    const blockers: CreatureInternal[] = [];
    const blockerAssignments: Record<string, string[]> = {};

    for (const assignment of hint.blockers) {
      const attackerId = `attacker-${assignment.attackerIndex}`;
      blockerAssignments[attackerId] = [];
      
      for (let i = 0; i < assignment.creatures.length; i++) {
        const b = assignment.creatures[i];
        const blockerId = `blocker-${blockers.length}`;
        blockers.push({
          id: blockerId,
          name: b.name || `${b.power}/${b.toughness} Blocker`,
          power: b.power,
          toughness: b.toughness,
          keywords: b.keywords || [],
          controller: 'P2'
        });
        blockerAssignments[attackerId].push(blockerId);
      }
    }

    trace.push(`Combat hint: ${attackers.length} attackers, ${blockers.length} blockers`);

    return { attackers, blockers, blockerAssignments };
  }

  /**
   * Build scenario from P/T values extracted from text
   */
  private buildFromPowerToughness(
    ptValues: string[],
    keywords: string[],
    lowerText: string,
    trace: string[]
  ): CombatScenarioInternal | null {
    // Parse P/T values
    const parsed = ptValues.map(pt => {
      const match = pt.match(/(\d+)\s*\/\s*(\d+)/);
      if (!match) return null;
      return { power: parseInt(match[1]), toughness: parseInt(match[2]) };
    }).filter(Boolean) as Array<{ power: number; toughness: number }>;

    if (parsed.length < 2) {
      return null;
    }

    // Determine attacker vs blocker based on text patterns
    const { attackerKeywords, blockerKeywords } = this.attributeKeywords(keywords, lowerText);

    // Check for "X blocks Y" vs "X blocked by Y" patterns
    let attackerIndex = 0;
    let blockerIndices = [1];

    if (/(\d+\s*\/\s*\d+).*blocked\s+by.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      // "X/Y is blocked by A/B" - first is attacker, second is blocker
      attackerIndex = 0;
      blockerIndices = [1];
      trace.push('Detected "blocked by" pattern: first P/T is attacker, second is blocker');
    } else if (/(\d+\s*\/\s*\d+).*blocks.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      // "X/Y blocks A/B" - first is blocker, second is attacker
      attackerIndex = 1;
      blockerIndices = [0];
      trace.push('Detected "blocks" pattern: first P/T is blocker, second is attacker');
    } else if (/can.*(\d+\s*\/\s*\d+).*block.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      // "can X/Y block A/B" - first is blocker, second is attacker
      attackerIndex = 1;
      blockerIndices = [0];
      trace.push('Detected "can block" pattern: first P/T is blocker, second is attacker');
    } else {
      // Default: assume first is attacker, second is blocker (common pattern)
      trace.push('Using default pattern: first P/T is attacker, second is blocker');
    }

    // Handle multi-block: "blocked by two 3/3s" or multiple P/T after "blocked by"
    const multiBlockMatch = lowerText.match(/blocked by\s+(two|three|four|five|\d+)/i);
    if (multiBlockMatch && parsed.length === 2) {
      const count = this.parseBlockerCount(multiBlockMatch[1]);
      blockerIndices = Array(count).fill(blockerIndices[0]);
    } else if (parsed.length > 2) {
      // Multiple P/T values - first is attacker, rest are blockers
      attackerIndex = 0;
      blockerIndices = parsed.slice(1).map((_, i) => i + 1);
    }

    const attacker: CreatureInternal = {
      id: 'attacker-0',
      name: `${parsed[attackerIndex].power}/${parsed[attackerIndex].toughness} Attacker`,
      power: parsed[attackerIndex].power,
      toughness: parsed[attackerIndex].toughness,
      keywords: attackerKeywords,
      controller: 'P1'
    };

    const blockers: CreatureInternal[] = blockerIndices.map((idx, i) => ({
      id: `blocker-${i}`,
      name: `${parsed[Math.min(idx, parsed.length - 1)].power}/${parsed[Math.min(idx, parsed.length - 1)].toughness} Blocker`,
      power: parsed[Math.min(idx, parsed.length - 1)].power,
      toughness: parsed[Math.min(idx, parsed.length - 1)].toughness,
      keywords: blockerKeywords,
      controller: 'P2'
    }));

    const blockerAssignments: Record<string, string[]> = {
      'attacker-0': blockers.map(b => b.id)
    };

    trace.push(`Built scenario: 1 attacker vs ${blockers.length} blockers`);
    trace.push(`Attacker keywords: ${attackerKeywords.join(', ') || 'none'}`);
    trace.push(`Blocker keywords: ${blockerKeywords.join(', ') || 'none'}`);

    return { attackers: [attacker], blockers, blockerAssignments };
  }

  /**
   * Attribute keywords to attacker vs blocker based on text context
   */
  private attributeKeywords(keywords: string[], lowerText: string): {
    attackerKeywords: string[];
    blockerKeywords: string[];
  } {
    const attackerKeywords: string[] = [];
    const blockerKeywords: string[] = [];

    // Find P/T positions
    const ptMatches = [...lowerText.matchAll(/(\d+)\s*\/\s*(\d+)/g)];
    if (ptMatches.length < 2) {
      // Can't determine, assign all to attacker
      return { attackerKeywords: keywords, blockerKeywords: [] };
    }

    // Determine which P/T is attacker vs blocker
    let attackerPTIndex = ptMatches[0].index!;
    let blockerPTIndex = ptMatches[1].index!;

    // Check for "X blocked by Y" pattern (first is attacker, second is blocker)
    if (/(\d+\s*\/\s*\d+).*blocked\s+by.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      attackerPTIndex = ptMatches[0].index!;
      blockerPTIndex = ptMatches[1].index!;
    }
    // Check for "X blocks Y" pattern (first is blocker)
    else if (/(\d+\s*\/\s*\d+).*blocks.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      blockerPTIndex = ptMatches[0].index!;
      attackerPTIndex = ptMatches[1].index!;
    }
    // Check for "can X block Y" pattern (first is blocker)
    else if (/can.*(\d+\s*\/\s*\d+).*block.*(\d+\s*\/\s*\d+)/i.test(lowerText)) {
      blockerPTIndex = ptMatches[0].index!;
      attackerPTIndex = ptMatches[1].index!;
    }

    for (const kw of keywords) {
      const kwIndex = lowerText.indexOf(kw);
      if (kwIndex === -1) continue;

      // Keyword describes the creature it follows (comes after P/T)
      const distToAttacker = kwIndex - attackerPTIndex;
      const distToBlocker = kwIndex - blockerPTIndex;

      const followsAttacker = distToAttacker > 0 && distToAttacker < 50;
      const followsBlocker = distToBlocker > 0 && distToBlocker < 50;

      if (followsAttacker && followsBlocker) {
        // Closer one wins
        if (distToAttacker < distToBlocker) {
          attackerKeywords.push(kw);
        } else {
          blockerKeywords.push(kw);
        }
      } else if (followsAttacker) {
        attackerKeywords.push(kw);
      } else if (followsBlocker) {
        blockerKeywords.push(kw);
      } else {
        // Before both - default to attacker
        attackerKeywords.push(kw);
      }
    }

    return { attackerKeywords, blockerKeywords };
  }

  /**
   * Parse blocker count from text like "two", "three", "2", "3"
   */
  private parseBlockerCount(text: string): number {
    const lower = text.toLowerCase();
    if (lower === 'two') return 2;
    if (lower === 'three') return 3;
    if (lower === 'four') return 4;
    if (lower === 'five') return 5;
    return parseInt(text) || 1;
  }

  /**
   * Apply layer effects (like Humility) to combat scenario
   */
  private applyLayerEffects(
    scenario: CombatScenarioInternal,
    intent: RoutedIntent,
    trace: string[]
  ): CombatScenarioInternal {
    const cardNames = intent.cards.map(c => (c.canonicalGuess || c.rawText).toLowerCase());
    
    // Check if Humility is present
    const hasHumility = cardNames.some(n => n.includes('humility'));
    
    if (hasHumility) {
      trace.push('Applying Humility effect: all creatures become 1/1 with no abilities');
      
      // Apply Humility's effect: all creatures become 1/1 with no abilities
      const modifiedAttackers = scenario.attackers.map(a => ({
        ...a,
        power: 1,
        toughness: 1,
        keywords: [], // Humility removes all abilities
        name: `${a.name} (1/1 due to Humility)`
      }));
      
      const modifiedBlockers = scenario.blockers.map(b => ({
        ...b,
        power: 1,
        toughness: 1,
        keywords: [], // Humility removes all abilities
        name: `${b.name} (1/1 due to Humility)`
      }));
      
      return {
        ...scenario,
        attackers: modifiedAttackers,
        blockers: modifiedBlockers
      };
    }
    
    // Add more layer effects here as needed (Opalescence, Blood Moon on lands, etc.)
    
    return scenario;
  }

  /**
   * Build an EngineRequest from the internal scenario
   */
  private buildEngineRequest(
    scenario: CombatScenarioInternal,
    intent: RoutedIntent,
    trace: string[]
  ): SimulationEngineRequest {
    const battlefield: PermanentDefinition[] = [];

    // Add attackers
    for (const attacker of scenario.attackers) {
      battlefield.push({
        id: attacker.id,
        name: attacker.name,
        controllerId: attacker.controller,
        zone: 'battlefield',
        power: attacker.power,
        toughness: attacker.toughness,
        keywords: attacker.keywords,
        damage: 0,
        tapped: true
      });
    }

    // Add blockers
    for (const blocker of scenario.blockers) {
      battlefield.push({
        id: blocker.id,
        name: blocker.name,
        controllerId: blocker.controller,
        zone: 'battlefield',
        power: blocker.power,
        toughness: blocker.toughness,
        keywords: blocker.keywords,
        damage: 0,
        tapped: false
      });
    }

    const scenarioDef: ScenarioDefinition = {
      players: [
        { id: 'P1', life: 20, isActive: true },
        { id: 'P2', life: 20, isActive: false }
      ],
      battlefield
    };

    trace.push(`Built engine request with ${battlefield.length} permanents`);

    return {
      kind: 'Simulation',
      scenario: scenarioDef,
      question: {
        type: 'explainCombatOutcome',
        attackers: scenario.attackers.map(a => a.id),
        blockers: scenario.blockerAssignments
      }
    };
  }
}

// ============================================================================
// INTERNAL TYPES
// ============================================================================

interface CreatureInternal {
  id: string;
  name: string;
  power: number;
  toughness: number;
  keywords: string[];
  controller: string;
}

interface CombatScenarioInternal {
  attackers: CreatureInternal[];
  blockers: CreatureInternal[];
  blockerAssignments: Record<string, string[]>;
}
