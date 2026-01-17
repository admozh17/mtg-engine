/**
 * Answer Post-Processor
 * 
 * Post-processes module outputs to resolve contradictions and improve clarity.
 * Specifically handles cases where abilities are mentioned but removed.
 */

import { ModuleOutput, ModuleRuling } from './types.js';
import { EvaluatedGameState } from './types.js';

export interface PostProcessingResult {
  explanation: string;
  warnings: string[];
  contradictionsResolved: number;
}

/**
 * Post-process module outputs to resolve contradictions
 */
export function postProcessAnswer(
  explanation: string,
  rulings: ModuleRuling[],
  gameState: EvaluatedGameState
): PostProcessingResult {
  const warnings: string[] = [];
  let processedExplanation = explanation;
  let contradictionsResolved = 0;
  
  // Check for ability removal flags
  const abilitiesRemoved = gameState.flags.has('all-creatures-lose-abilities') ||
                          gameState.flags.has('creatures-lose-abilities-until-eot');
  
  // Check for Dress Down (removes abilities but not P/T)
  const dressDownActive = gameState.flags.has('creatures-lose-abilities-until-eot');
  
  // Check for Humility (removes abilities AND sets P/T to 1/1)
  const humilityActive = gameState.flags.has('all-creatures-1-1');
  
  if (abilitiesRemoved) {
    // List of ability keywords that might be incorrectly referenced
    const abilityKeywords = [
      'trample', 'deathtouch', 'first strike', 'double strike',
      'lifelink', 'flying', 'reach', 'vigilance', 'haste',
      'hexproof', 'shroud', 'protection', 'indestructible',
      'ward', 'menace', 'persist', 'undying'
    ];
    
    // Check if explanation mentions abilities that are removed
    const mentionedAbilities: string[] = [];
    for (const keyword of abilityKeywords) {
      const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
      if (regex.test(processedExplanation)) {
        mentionedAbilities.push(keyword);
      }
    }
    
    if (mentionedAbilities.length > 0) {
      // Check if any ruling mentions these abilities in a way that suggests they're active
      const hasActiveAbilityMention = rulings.some(r => {
        const rulingText = r.ruling.toLowerCase();
        return mentionedAbilities.some(ability => {
          const abilityRegex = new RegExp(`\\b${ability}\\b`, 'i');
          if (abilityRegex.test(rulingText)) {
            // Check if it's mentioned in a way that suggests it's active
            // (e.g., "with trample" or "trample damage" vs "loses trample")
            const activePatterns = [
              new RegExp(`(?:with|has|gains|gets)\\s+${ability}`, 'i'),
              new RegExp(`${ability}\\s+(?:damage|ability|effect)`, 'i'),
              new RegExp(`(?:uses|applies|assigns).*${ability}`, 'i')
            ];
            return activePatterns.some(pattern => pattern.test(rulingText));
          }
          return false;
        });
      });
      
      if (hasActiveAbilityMention) {
        // Add clarification
        let clarification = '';
        if (humilityActive) {
          clarification = ' Note: All abilities mentioned above are removed by Humility, so they do not affect combat resolution.';
        } else if (dressDownActive) {
          clarification = ' Note: All abilities mentioned above are removed by Dress Down, so they do not affect combat resolution.';
        } else {
          clarification = ' Note: All abilities mentioned above are removed, so they do not affect combat resolution.';
        }
        
        processedExplanation += clarification;
        contradictionsResolved++;
        
        warnings.push(`Resolved contradiction: Abilities (${mentionedAbilities.join(', ')}) mentioned but removed`);
      }
    }
  }
  
  // Check for P/T contradictions
  if (humilityActive) {
    // Check if explanation mentions P/T values other than 1/1
    const ptPattern = /\b(\d+)\/(\d+)\b/g;
    const matches = Array.from(processedExplanation.matchAll(ptPattern));
    const nonOneOne = matches.filter(m => m[1] !== '1' || m[2] !== '1');
    
    if (nonOneOne.length > 0) {
      // Check if these are in the context of combat resolution (not just mentioned in the question)
      const combatContextPattern = /\b(?:attacks?|blocks?|combat|damage|assigns?)\b/i;
      const hasCombatContext = combatContextPattern.test(processedExplanation);
      
      if (hasCombatContext) {
        // Add clarification that P/T is modified
        const clarification = ' All creatures have base power and toughness 1/1 due to Humility.';
        if (!processedExplanation.includes('1/1')) {
          processedExplanation += clarification;
          contradictionsResolved++;
          warnings.push('Resolved contradiction: P/T values mentioned but modified by Humility');
        }
      }
    }
  }
  
  return {
    explanation: processedExplanation,
    warnings,
    contradictionsResolved
  };
}

/**
 * Post-process answer summary to resolve contradictions
 */
export function postProcessAnswerSummary(
  answer: string,
  gameState: EvaluatedGameState
): string {
  const abilitiesRemoved = gameState.flags.has('all-creatures-lose-abilities') ||
                          gameState.flags.has('creatures-lose-abilities-until-eot');
  
  const dressDownActive = gameState.flags.has('creatures-lose-abilities-until-eot');
  const humilityActive = gameState.flags.has('all-creatures-1-1');
  
  if (!abilitiesRemoved) {
    return answer;
  }
  
  // Check for ability keywords in answer
  const abilityKeywords = ['trample', 'deathtouch', 'first strike', 'double strike'];
  const mentionedAbilities: string[] = [];
  
  for (const keyword of abilityKeywords) {
    const regex = new RegExp(`\\b${keyword}\\b`, 'gi');
    if (regex.test(answer)) {
      // Check if it's mentioned in a way that suggests it's active
      const activePatterns = [
        new RegExp(`(?:with|has)\\s+${keyword}`, 'i'),
        new RegExp(`${keyword}\\s+(?:damage|ability)`, 'i')
      ];
      
      if (activePatterns.some(pattern => pattern.test(answer))) {
        mentionedAbilities.push(keyword);
      }
    }
  }
  
  if (mentionedAbilities.length > 0) {
    // Check if answer already clarifies that abilities are removed
    const hasClarification = /(?:loses?|removes?|no abilities|abilities.*removed)/i.test(answer);
    
    if (!hasClarification) {
      // Add clarification at the end
      let clarification = '';
      if (humilityActive) {
        clarification = ' (Abilities are removed by Humility.)';
      } else if (dressDownActive) {
        clarification = ' (Abilities are removed by Dress Down.)';
      }
      
      if (clarification) {
        return answer + clarification;
      }
    }
  }
  
  return answer;
}

