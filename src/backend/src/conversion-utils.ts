/**
 * Conversion Utilities
 * 
 * Converts between:
 * - NLIntent → EngineRequest (for the rules kernel)
 * - CombatScenario → EngineRequest (for fast path)
 * - QAResult → EngineResponse (for frontend)
 */

import {
  NLIntent,
  NLCardMention,
  EngineRequest,
  SimulationEngineRequest,
  StaticEngineRequest,
  ScenarioDefinition,
  PermanentDefinition,
  PlayerDefinition,
  CombatScenario,
  CreatureInfo,
  QAResult,
  EngineResponse,
  RuleCitation,
  COMBAT_KEYWORDS
} from './types.js';

// ============================================================================
// NL INTENT → ENGINE REQUEST
// ============================================================================

export interface ConversionResult {
  success: boolean;
  request?: EngineRequest;
  errors?: string[];
  warnings?: string[];
}

/**
 * Convert NLIntent to EngineRequest
 * This is the main conversion function that routes based on intent kind
 */
export function convertNLIntentToEngineRequest(nlIntent: NLIntent): ConversionResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  try {
    switch (nlIntent.kind) {
      case 'combat':
        return convertCombatIntent(nlIntent, errors, warnings);
      
      case 'keyword':
        return convertKeywordIntent(nlIntent, errors, warnings);
      
      case 'rules':
        return convertRulesIntent(nlIntent, errors, warnings);
      
      case 'layers':
      case 'interaction':
        return convertInteractionIntent(nlIntent, errors, warnings);
      
      case 'targeting':
        return convertTargetingIntent(nlIntent, errors, warnings);
      
      default:
        return {
          success: false,
          errors: [`Unknown intent kind: ${nlIntent.kind}`],
          warnings
        };
    }
  } catch (error) {
    return {
      success: false,
      errors: [`Conversion error: ${error instanceof Error ? error.message : String(error)}`],
      warnings
    };
  }
}

/**
 * Convert combat intent to simulation request
 */
function convertCombatIntent(
  nlIntent: NLIntent,
  errors: string[],
  warnings: string[]
): ConversionResult {
  // Need at least some creature mentions or P/T hints
  const ptHints = nlIntent.textHints?.powerToughness || [];
  const keywordHints = nlIntent.textHints?.keywords || [];
  
  if (nlIntent.cardMentions.length === 0 && ptHints.length === 0) {
    return {
      success: false,
      errors: ['No creatures identified for combat scenario'],
      warnings
    };
  }
  
  // Build creatures from card mentions and P/T hints
  const creatures: PermanentDefinition[] = [];
  let idCounter = 1;
  
  // First, process card mentions
  for (const mention of nlIntent.cardMentions) {
    const creature = cardMentionToCreature(mention, idCounter++, keywordHints);
    if (creature) {
      creatures.push(creature);
    }
  }
  
  // If no creatures from mentions, try P/T hints
  if (creatures.length === 0 && ptHints.length > 0) {
    for (const pt of ptHints) {
      const match = pt.match(/(\d+)\/(\d+)/);
      if (match) {
        creatures.push({
          id: `creature-${idCounter++}`,
          name: `${match[1]}/${match[2]} Creature`,
          controllerId: creatures.length === 0 ? 'P1' : 'P2',
          zone: 'battlefield',
          power: parseInt(match[1]),
          toughness: parseInt(match[2]),
          keywords: keywordHints,
          damage: 0,
          tapped: false
        });
      }
    }
  }
  
  if (creatures.length < 2) {
    warnings.push('Only one creature identified; combat typically needs at least two');
  }
  
  // Build scenario
  const scenario: ScenarioDefinition = {
    players: [
      { id: 'P1', life: 20, isActive: true },
      { id: 'P2', life: 20, isActive: false }
    ],
    battlefield: creatures
  };
  
  // Build combat question
  const attackerIds = creatures
    .filter(c => c.controllerId === 'P1')
    .map(c => c.id);
  
  const blockerMap: Record<string, string[]> = {};
  const blockers = creatures.filter(c => c.controllerId === 'P2');
  
  if (attackerIds.length > 0 && blockers.length > 0) {
    // Default: first blocker blocks first attacker
    blockerMap[attackerIds[0]] = blockers.map(b => b.id);
  }
  
  const request: SimulationEngineRequest = {
    kind: 'Simulation',
    scenario,
    question: {
      type: 'explainCombatOutcome',
      attackers: attackerIds,
      blockers: blockerMap
    }
  };
  
  return { success: true, request, warnings };
}

/**
 * Convert keyword intent to static request
 */
function convertKeywordIntent(
  nlIntent: NLIntent,
  errors: string[],
  warnings: string[]
): ConversionResult {
  const keywords = nlIntent.textHints?.keywords || [];
  
  if (keywords.length === 0) {
    // Try to extract from question text
    const questionKeywords = extractKeywordsFromText(nlIntent.questionText || '');
    if (questionKeywords.length === 0) {
      return {
        success: false,
        errors: ['No keywords identified in question'],
        warnings
      };
    }
    keywords.push(...questionKeywords);
  }
  
  const request: StaticEngineRequest = {
    kind: 'Static',
    question: {
      type: 'keywordRules',
      keywords
    }
  };
  
  return { success: true, request, warnings };
}

/**
 * Convert rules intent to static request
 */
function convertRulesIntent(
  nlIntent: NLIntent,
  errors: string[],
  warnings: string[]
): ConversionResult {
  const ruleRefs = nlIntent.textHints?.ruleRefs || [];
  
  if (ruleRefs.length > 0) {
    // Direct rule lookup
    const request: StaticEngineRequest = {
      kind: 'Static',
      question: {
        type: 'rulesSection',
        crRefs: ruleRefs
      }
    };
    return { success: true, request, warnings };
  }
  
  // Card-based rules question
  const cardNames = nlIntent.cardMentions.map(m => m.canonicalGuess || m.rawText);
  
  if (cardNames.length > 0) {
    const request: StaticEngineRequest = {
      kind: 'Static',
      question: {
        type: 'cardRules',
        cardIds: cardNames
      }
    };
    return { success: true, request, warnings };
  }
  
  // Generic rules question - extract keywords
  const keywords = nlIntent.textHints?.keywords || [];
  if (keywords.length > 0) {
    const request: StaticEngineRequest = {
      kind: 'Static',
      question: {
        type: 'keywordRules',
        keywords
      }
    };
    return { success: true, request, warnings };
  }
  
  return {
    success: false,
    errors: ['Could not determine what rules to look up'],
    warnings
  };
}

/**
 * Convert interaction/layers intent to simulation request
 */
function convertInteractionIntent(
  nlIntent: NLIntent,
  errors: string[],
  warnings: string[]
): ConversionResult {
  if (nlIntent.cardMentions.length === 0) {
    return {
      success: false,
      errors: ['No cards identified for interaction analysis'],
      warnings
    };
  }
  
  // Build battlefield with mentioned cards
  const battlefield: PermanentDefinition[] = nlIntent.cardMentions.map((mention, idx) => ({
    id: `perm-${idx + 1}`,
    name: mention.canonicalGuess || mention.rawText,
    controllerId: mention.controllerHint === 'opponent' ? 'P2' : 'P1',
    zone: 'battlefield' as const,
    keywords: nlIntent.textHints?.keywords || []
  }));
  
  const scenario: ScenarioDefinition = {
    players: [
      { id: 'P1', life: 20, isActive: true },
      { id: 'P2', life: 20, isActive: false }
    ],
    battlefield
  };
  
  const request: SimulationEngineRequest = {
    kind: 'Simulation',
    scenario,
    question: {
      type: 'explainInteraction',
      focusObjects: battlefield.map(p => p.id)
    }
  };
  
  return { success: true, request, warnings };
}

/**
 * Convert targeting intent to simulation request
 */
function convertTargetingIntent(
  nlIntent: NLIntent,
  errors: string[],
  warnings: string[]
): ConversionResult {
  // For now, treat as interaction
  return convertInteractionIntent(nlIntent, errors, warnings);
}

// ============================================================================
// COMBAT SCENARIO → ENGINE REQUEST (Fast Path)
// ============================================================================

/**
 * Convert direct-parsed CombatScenario to EngineRequest
 */
export function convertCombatScenarioToEngineRequest(scenario: CombatScenario): EngineRequest {
  // Build creatures for battlefield
  const battlefield: PermanentDefinition[] = [];
  let idCounter = 1;
  
  // Add attackers
  const attackerIds: string[] = [];
  for (const attacker of scenario.attackers) {
    const id = `attacker-${idCounter++}`;
    attackerIds.push(id);
    battlefield.push({
      id,
      name: attacker.name || `${attacker.power}/${attacker.toughness} Attacker`,
      controllerId: 'P1',
      zone: 'battlefield',
      power: attacker.power,
      toughness: attacker.toughness,
      keywords: attacker.keywords,
      damage: attacker.damage,
      tapped: true // Attackers are tapped
    });
  }
  
  // Add blockers
  const blockerMap: Record<string, string[]> = {};
  for (const assignment of scenario.blockers) {
    const attackerId = attackerIds[assignment.attackerIndex];
    if (!attackerId) continue;
    
    blockerMap[attackerId] = [];
    
    for (const blocker of assignment.blockedBy) {
      const id = `blocker-${idCounter++}`;
      blockerMap[attackerId].push(id);
      battlefield.push({
        id,
        name: blocker.name || `${blocker.power}/${blocker.toughness} Blocker`,
        controllerId: 'P2',
        zone: 'battlefield',
        power: blocker.power,
        toughness: blocker.toughness,
        keywords: blocker.keywords,
        damage: blocker.damage,
        tapped: false
      });
    }
  }
  
  const scenarioDef: ScenarioDefinition = {
    players: [
      { id: 'P1', life: 20, isActive: true },
      { id: 'P2', life: 20, isActive: false }
    ],
    battlefield
  };
  
  return {
    kind: 'Simulation',
    scenario: scenarioDef,
    question: {
      type: 'explainCombatOutcome',
      attackers: attackerIds,
      blockers: blockerMap
    }
  };
}

// ============================================================================
// QA RESULT → ENGINE RESPONSE
// ============================================================================

/**
 * Convert QAResult (from rules kernel) to EngineResponse (for frontend)
 */
export function convertQAResultToEngineResponse(
  qaResult: QAResult,
  debugInfo?: any
): EngineResponse {
  return {
    success: qaResult.success,
    answer: qaResult.answer,
    explanation: qaResult.details,
    citations: qaResult.citations.map(c => ({
      rule: c.rule,
      text: c.note || '',
      relevance: 'primary' as const
    })),
    trace: qaResult.trace,
    debug: debugInfo
  };
}

/**
 * Build an error response
 */
export function buildErrorResponse(
  message: string,
  errors: string[],
  suggestions?: string[],
  debugInfo?: any
): EngineResponse {
  return {
    success: false,
    answer: message,
    explanation: errors,
    citations: [],
    suggestions: suggestions || [
      'Try naming specific cards',
      'Include power/toughness for creatures (e.g., "3/3")',
      'Mention relevant keywords (e.g., "with deathtouch")',
      'Specify who controls what (e.g., "my creature", "opponent\'s")'
    ],
    debug: debugInfo
  };
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Convert a card mention to a creature permanent
 */
function cardMentionToCreature(
  mention: NLCardMention,
  id: number,
  keywordHints: string[]
): PermanentDefinition | null {
  // Try to extract P/T from raw text
  const ptMatch = mention.rawText.match(/(\d+)\/(\d+)/);
  
  // Extract keywords from raw text
  const mentionKeywords = extractKeywordsFromText(mention.rawText);
  const allKeywords = [...new Set([...mentionKeywords, ...keywordHints])];
  
  return {
    id: `creature-${id}`,
    name: mention.canonicalGuess || mention.rawText,
    controllerId: mention.controllerHint === 'opponent' ? 'P2' : 'P1',
    zone: 'battlefield',
    power: ptMatch ? parseInt(ptMatch[1]) : undefined,
    toughness: ptMatch ? parseInt(ptMatch[2]) : undefined,
    keywords: allKeywords,
    damage: 0,
    tapped: false
  };
}

/**
 * Extract keywords from text
 */
function extractKeywordsFromText(text: string): string[] {
  const lowerText = text.toLowerCase();
  return COMBAT_KEYWORDS.filter(kw => lowerText.includes(kw));
}

/**
 * Parse keywords from a string like "deathtouch, flying"
 */
export function parseKeywordsFromString(text: string): string[] {
  if (!text) return [];
  
  const lowerText = text.toLowerCase();
  const found: string[] = [];
  
  for (const kw of COMBAT_KEYWORDS) {
    if (lowerText.includes(kw)) {
      found.push(kw);
    }
  }
  
  return found;
}
