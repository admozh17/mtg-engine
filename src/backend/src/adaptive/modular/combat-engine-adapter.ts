/**
 * Combat Engine Adapter
 * 
 * Converts between ModuleInput/ModuleOutput format and CombatEngine format
 */

import { CombatEngine, CombatScenario, CreatureInfo } from '../../core/combat-engine.js';
import { ModuleInput, ModuleOutput, ModuleRuling } from './types.js';
import { AnalyzedQuestion } from '../core/types.js';

/**
 * Convert ModuleInput to CombatScenario for the CombatEngine
 */
export function convertModuleInputToCombatScenario(input: ModuleInput): CombatScenario | null {
  const text = input.analysis.normalizedText;
  const keywords = input.keywords.map(k => k.toLowerCase());
  
  // Extract P/T values from the question
  const ptMatches = text.match(/(\d+)\/(\d+)/g) || [];
  
  if (ptMatches.length < 2 || !/block/i.test(text)) {
    return null; // Not enough information to build a scenario
  }

  // Parse P/T values
  const parsed = ptMatches.map(pt => {
    const match = pt.match(/(\d+)\s*\/\s*(\d+)/);
    if (!match) return null;
    return { power: parseInt(match[1]), toughness: parseInt(match[2]) };
  }).filter(Boolean) as Array<{ power: number; toughness: number }>;

  if (parsed.length < 2) {
    return null;
  }

  // Determine attacker vs blocker based on text patterns
  let attackerIndex = 0;
  let blockerIndices = [1];

  // Check for "blocked by" pattern
  if (/(\d+\s*\/\s*\d+).*blocked\s+by.*(\d+\s*\/\s*\d+)/i.test(text)) {
    attackerIndex = 0;
    blockerIndices = [1];
  } else if (/(\d+\s*\/\s*\d+).*blocks.*(\d+\s*\/\s*\d+)/i.test(text)) {
    attackerIndex = 1;
    blockerIndices = [0];
  } else if (parsed.length > 2) {
    attackerIndex = 0;
    blockerIndices = parsed.slice(1).map((_, i) => i + 1);
  }

  // Normalize keywords and attribute to attacker/blocker
  const normalizedKeywords = keywords.map(k => {
    const normalized = k.toLowerCase().trim();
    if (normalized === 'doublestrike' || normalized === 'double-strike') return 'double strike';
    if (normalized === 'firststrike' || normalized === 'first-strike') return 'first strike';
    return normalized;
  });

  // Attribute keywords based on proximity to P/T values
  const attackerKeywords: string[] = [];
  const blockerKeywords: string[] = [];
  
  const attackerPTString = ptMatches[attackerIndex];
  const attackerPTIndex = text.indexOf(attackerPTString);
  
  for (let i = 0; i < normalizedKeywords.length; i++) {
    const kw = normalizedKeywords[i];
    const originalKw = keywords[i].toLowerCase();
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
    let distToAttacker = Infinity;
    let distToBlocker = Infinity;
    
    if (kwIndex > attackerPTIndex) {
      distToAttacker = kwIndex - attackerPTIndex;
    }
    
    for (const blockerIdx of blockerIndices) {
      if (blockerIdx < parsed.length && blockerIdx < ptMatches.length) {
        const blockerPTString = ptMatches[blockerIdx];
        const blockerPTIndex = text.indexOf(blockerPTString);
        if (kwIndex > blockerPTIndex) {
          const dist = kwIndex - blockerPTIndex;
          if (dist < distToBlocker) distToBlocker = dist;
        }
      }
    }
    
    // Check if appears after "blocked by"
    const blockedByIndex = text.toLowerCase().indexOf('blocked by');
    if (blockedByIndex !== -1 && blockedByIndex < kwIndex) {
      blockerKeywords.push(kw);
    } else if (distToAttacker < distToBlocker && distToAttacker < 50) {
      attackerKeywords.push(kw);
    } else if (distToBlocker < distToAttacker && distToBlocker < 50) {
      blockerKeywords.push(kw);
    } else {
      // Default to attacker if ambiguous
      attackerKeywords.push(kw);
    }
  }

  // Check for continuous effects (Humility, Dress Down)
  const hasHumility = input.gameState.flags.has('all-creatures-lose-abilities');
  const hasDressDown = input.gameState.flags.has('creatures-lose-abilities-until-eot');
  const abilitiesRemoved = hasHumility || hasDressDown;

  // Build attacker
  const attackerPTData = parsed[attackerIndex];
  const attacker: CreatureInfo = {
    name: `${attackerPTData.power}/${attackerPTData.toughness} Attacker`,
    power: hasHumility ? 1 : attackerPTData.power,
    toughness: hasHumility ? 1 : attackerPTData.toughness,
    keywords: abilitiesRemoved ? [] : attackerKeywords,
    controller: 'active'
  };

  // Build blockers
  const blockers = blockerIndices.map((idx, i) => {
    if (idx >= parsed.length) return null;
    const blockerPTData = parsed[idx];
    return {
      attackerIndex: 0, // All blockers block the first (and only) attacker
      blockedBy: [{
        name: `${blockerPTData.power}/${blockerPTData.toughness} Blocker`,
        power: hasHumility ? 1 : blockerPTData.power,
        toughness: hasHumility ? 1 : blockerPTData.toughness,
        keywords: abilitiesRemoved ? [] : blockerKeywords,
        controller: 'defending'
      }]
    };
  }).filter(Boolean) as Array<{ attackerIndex: number; blockedBy: CreatureInfo[] }>;

  // If multiple blockers, combine into single assignment
  const blockerAssignment = blockers.length > 0 ? {
    attackerIndex: 0,
    blockedBy: blockers.flatMap(b => b.blockedBy)
  } : undefined;

  return {
    attackers: [attacker],
    blockers: blockerAssignment ? [blockerAssignment] : [],
    phase: 'damage'
  };
}

/**
 * Convert EngineResponse from CombatEngine to ModuleOutput
 */
export function convertEngineResponseToModuleOutput(
  response: ReturnType<CombatEngine['resolve']>,
  input: ModuleInput
): ModuleOutput {
  const rulings: ModuleRuling[] = [];
  const citations: string[] = [];

  // Convert citations
  response.citations.forEach(citation => {
    citations.push(citation.rule);
  });

  // Extract rulings from explanation
  // Split explanation into logical parts and create rulings
  const explanationParts = response.explanation;
  
  // Look for damage rulings
  for (const part of explanationParts) {
    if (part.includes('deals') && part.includes('damage')) {
      const match = part.match(/(.+?)\s+deals\s+(\d+)\s+damage/);
      if (match) {
        rulings.push({
          type: 'damage',
          subject: match[1].trim(),
          ruling: part,
          citation: citations[citations.length - 1] || 'CR 510.1',
          confidence: 0.95
        });
      }
    }
    
    // Look for death rulings
    if (part.includes('dies') || part.includes('destroyed')) {
      rulings.push({
        type: 'death',
        subject: part.match(/^([^,]+)/)?.[0] || 'Creature',
        ruling: part,
        citation: 'CR 704.5g',
        confidence: 0.9
      });
    }
    
    // Look for lifelink rulings
    if (part.includes('gains') && part.includes('life')) {
      rulings.push({
        type: 'state-change',
        subject: 'Life total',
        ruling: part,
        citation: 'CR 702.15',
        confidence: 0.95
      });
    }
  }

  // If no specific rulings found, create a summary ruling
  if (rulings.length === 0) {
    rulings.push({
      type: 'ability',
      subject: 'Combat resolution',
      ruling: response.answer,
      citation: citations[0] || 'CR 510.1',
      confidence: 0.9
    });
  }

  // Combine explanation parts
  const explanation = explanationParts.join('\n\n');

  return {
    moduleId: 'CombatResolution',
    gameState: input.gameState,
    rulings,
    explanation,
    citations: Array.from(new Set(citations)), // Deduplicate
    wasRelevant: true,
    executionTimeMs: 0, // Will be set by module
    warnings: []
  };
}

