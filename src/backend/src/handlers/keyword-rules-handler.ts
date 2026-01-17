/**
 * Keyword Rules Handler
 * 
 * Handles KeywordRules intents by:
 * 1. Using the KeywordInteractionBrain for common combos
 * 2. Falling back to keyword-specific explanations
 * 3. Returning proper CR citations
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';
import { keywordBrain } from '../keyword-interactions.js';

// ============================================================================
// KEYWORD RULES HANDLER
// ============================================================================

export class KeywordRulesHandler {
  /**
   * Handle a KeywordRules intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['KeywordRulesHandler.handle()'];
    const { detected, normalized } = intent.analyzer;
    const keywords = detected.keywords;

    trace.push(`Detected keywords: ${keywords.join(', ')}`);

    // Try the keyword brain first
    const brainResult = this.tryKeywordBrain(intent, trace);
    if (brainResult) {
      return brainResult;
    }

    // Try single-keyword explanations
    if (keywords.length === 1) {
      const singleResult = this.handleSingleKeyword(keywords[0], normalized.lower, trace);
      if (singleResult) {
        return singleResult;
      }
    }

    // Fallback for unimplemented combinations
    return {
      success: false,
      answer: `I understood this as a rules question about ${keywords.join(' and ')}, but I don't have a detailed answer for this specific combination yet.`,
      explanation: [
        'I recognized this as a keyword interaction question.',
        `Keywords detected: ${keywords.join(', ')}`,
        'The keyword engine is not fully configured for this specific pair yet.',
        'Try asking about common interactions like "deathtouch vs indestructible" or "flying vs reach".'
      ],
      citations: [],
      trace
    };
  }

  /**
   * Try to answer using the KeywordInteractionBrain
   */
  private tryKeywordBrain(intent: RoutedIntent, trace: string[]): HandlerResult | null {
    // Convert RoutedIntent to the format KeywordBrain expects
    const brainIntent = {
      kind: 'KeywordRules' as const,
      text: intent.analyzer.normalized.raw,
      foundKeywords: intent.analyzer.detected.keywords,
      foundCardNames: intent.cards.map(c => c.canonicalGuess || c.rawText),
      mentionsCombat: false,
      mentionsStack: false,
      mentionsZones: false,
      hasPowerToughness: intent.analyzer.detected.powerToughness.length > 0,
      confidence: intent.confidence
    };

    const brainResponse = keywordBrain.tryAnswer(brainIntent);
    
    if (brainResponse && brainResponse.success) {
      trace.push('KeywordInteractionBrain answered successfully');
      return {
        success: true,
        answer: brainResponse.answer,
        explanation: brainResponse.explanation || [],
        citations: brainResponse.citations?.map(c => ({
          rule: c.rule,
          text: c.text || '',
          relevance: c.relevance || 'primary'
        })) || [],
        trace: [...trace, ...(brainResponse.trace || [])]
      };
    }

    trace.push('KeywordInteractionBrain could not answer');
    return null;
  }

  /**
   * Handle questions about a single keyword
   */
  private handleSingleKeyword(keyword: string, questionText: string, trace: string[]): HandlerResult | null {
    trace.push(`Handling single keyword: ${keyword}`);
    
    const explanation = SINGLE_KEYWORD_EXPLANATIONS[keyword.toLowerCase()];
    if (!explanation) {
      return null;
    }

    return {
      success: true,
      answer: explanation.shortAnswer,
      explanation: explanation.explanation,
      citations: explanation.citations,
      trace
    };
  }
}

// ============================================================================
// SINGLE KEYWORD EXPLANATIONS
// ============================================================================

const SINGLE_KEYWORD_EXPLANATIONS: Record<string, {
  shortAnswer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}> = {
  'flying': {
    shortAnswer: 'A creature with flying can only be blocked by creatures with flying or reach.',
    explanation: [
      'Flying is an evasion ability.',
      'A creature with flying can\'t be blocked except by creatures with flying and/or reach.',
      'This makes flying creatures harder to block in combat.',
      'Flying does not affect how a creature can block other creatures.'
    ],
    citations: [
      { rule: 'CR 702.9', text: 'Flying', relevance: 'primary' },
      { rule: 'CR 702.9b', text: 'A creature with flying can\'t be blocked except by creatures with flying or reach.', relevance: 'primary' }
    ]
  },
  
  'reach': {
    shortAnswer: 'A creature with reach can block creatures with flying.',
    explanation: [
      'Reach allows a creature to block flying creatures.',
      'Reach has no effect on blocking non-flying creatures (all creatures can already do that).',
      'A creature with reach but without flying can still be blocked by any creature.',
      'Reach is often found on "ground-based" creatures like spiders and archers.'
    ],
    citations: [
      { rule: 'CR 702.17', text: 'Reach', relevance: 'primary' },
      { rule: 'CR 702.17b', text: 'A creature with reach can block a creature with flying.', relevance: 'primary' }
    ]
  },
  
  'deathtouch': {
    shortAnswer: 'Any amount of damage dealt by a source with deathtouch to a creature is lethal damage.',
    explanation: [
      'Deathtouch is a static ability.',
      'If a source with deathtouch deals damage to a creature, that creature is destroyed as a state-based action.',
      'This means even 1 damage from a deathtouch source kills any creature (unless it\'s indestructible).',
      'Deathtouch is particularly effective with trample (only need 1 damage to each blocker).'
    ],
    citations: [
      { rule: 'CR 702.2', text: 'Deathtouch', relevance: 'primary' },
      { rule: 'CR 702.2b', text: 'A creature with toughness greater than 0 that\'s been dealt damage by a source with deathtouch since the last time state-based actions were checked is destroyed as a state-based action.', relevance: 'primary' }
    ]
  },
  
  'lifelink': {
    shortAnswer: 'Damage dealt by a source with lifelink causes that source\'s controller to gain that much life.',
    explanation: [
      'Lifelink is a static ability.',
      'Whenever a creature with lifelink deals damage, its controller gains that much life.',
      'This applies to combat damage and any other damage the creature deals.',
      'Multiple instances of lifelink on the same object are redundant.',
      'The life gain happens simultaneously with the damage.'
    ],
    citations: [
      { rule: 'CR 702.15', text: 'Lifelink', relevance: 'primary' },
      { rule: 'CR 702.15b', text: 'Damage dealt by a source with lifelink causes that source\'s controller to gain that much life.', relevance: 'primary' }
    ]
  },
  
  'first strike': {
    shortAnswer: 'A creature with first strike deals combat damage before creatures without first strike.',
    explanation: [
      'When any creature has first strike (or double strike), combat damage is dealt in two steps.',
      'First, creatures with first strike deal their combat damage.',
      'Then, if creatures without first strike survived, they deal their combat damage.',
      'This can allow a first strike creature to kill an attacker/blocker before it can deal damage back.'
    ],
    citations: [
      { rule: 'CR 702.7', text: 'First strike', relevance: 'primary' },
      { rule: 'CR 510.4', text: 'If at least one attacking or blocking creature has first strike or double strike, combat damage is dealt in two steps.', relevance: 'primary' }
    ]
  },
  
  'double strike': {
    shortAnswer: 'A creature with double strike deals combat damage twice: once during the first strike step, and once during the regular combat damage step.',
    explanation: [
      'Double strike combines first strike and regular damage.',
      'The creature deals damage in the first combat damage step (like first strike).',
      'Then it deals damage again in the regular combat damage step.',
      'This effectively doubles the creature\'s combat damage output.',
      'Double strike also triggers lifelink twice if the creature has both.'
    ],
    citations: [
      { rule: 'CR 702.4', text: 'Double strike', relevance: 'primary' },
      { rule: 'CR 702.4b', text: 'If a creature has double strike, it deals combat damage during the first combat damage step even if it also has first strike.', relevance: 'primary' }
    ]
  },
  
  'indestructible': {
    shortAnswer: 'A permanent with indestructible can\'t be destroyed.',
    explanation: [
      'Indestructible prevents destruction from damage and from effects that say "destroy".',
      'Lethal damage does not cause an indestructible creature to be destroyed.',
      'Effects that say "destroy" don\'t work on indestructible permanents.',
      'However, indestructible doesn\'t prevent: sacrifice, exile, -X/-X effects reducing toughness to 0, or being put into the graveyard as a state-based action for having 0 or less toughness.'
    ],
    citations: [
      { rule: 'CR 702.12', text: 'Indestructible', relevance: 'primary' },
      { rule: 'CR 702.12b', text: 'A permanent with indestructible can\'t be destroyed. Such permanents aren\'t destroyed by lethal damage, and they ignore the state-based action that checks for lethal damage.', relevance: 'primary' }
    ]
  },
  
  'trample': {
    shortAnswer: 'If a creature with trample would assign enough damage to kill all blocking creatures, it can assign the rest to the defending player.',
    explanation: [
      'Trample is a static ability that modifies how combat damage is assigned.',
      'The attacking creature must assign lethal damage to each blocker first.',
      'Any damage beyond what\'s needed to kill all blockers can be assigned to the player.',
      'With deathtouch, only 1 damage is needed per blocker (deathtouch makes 1 damage lethal).',
      'If the creature is blocked but all blockers are removed, all damage goes to the player.'
    ],
    citations: [
      { rule: 'CR 702.19', text: 'Trample', relevance: 'primary' },
      { rule: 'CR 702.19b', text: 'The attacking creature with trample first assigns damage to the blocking creature(s). Once each blocking creature is assigned lethal damage, any excess damage is assigned to the defending player or planeswalker.', relevance: 'primary' }
    ]
  },
  
  'hexproof': {
    shortAnswer: 'A permanent with hexproof can\'t be the target of spells or abilities your opponents control.',
    explanation: [
      'Hexproof is a static ability.',
      'Your opponents can\'t target a creature you control with hexproof with their spells or abilities.',
      'You can still target your own hexproof creatures with your own spells and abilities.',
      'Hexproof doesn\'t prevent effects that don\'t target (like board wipes).',
      'Compare with shroud, which prevents targeting from ANY player including the controller.'
    ],
    citations: [
      { rule: 'CR 702.11', text: 'Hexproof', relevance: 'primary' },
      { rule: 'CR 702.11b', text: 'A permanent with hexproof can\'t be the target of spells or abilities controlled by that permanent\'s controller\'s opponents.', relevance: 'primary' }
    ]
  },
  
  'menace': {
    shortAnswer: 'A creature with menace can\'t be blocked except by two or more creatures.',
    explanation: [
      'Menace is an evasion ability.',
      'If a creature has menace, it requires at least two creatures to block it.',
      'A single creature, no matter how large, cannot block a creature with menace alone.',
      'Multiple creatures with menace blocking each other follow normal blocking rules (each menace creature would need 2+ blockers).'
    ],
    citations: [
      { rule: 'CR 702.110', text: 'Menace', relevance: 'primary' },
      { rule: 'CR 702.110b', text: 'A creature with menace can\'t be blocked except by two or more creatures.', relevance: 'primary' }
    ]
  },
  
  'vigilance': {
    shortAnswer: 'Attacking doesn\'t cause a creature with vigilance to tap.',
    explanation: [
      'Vigilance is a static ability.',
      'Normally, attacking causes a creature to tap (unless it has an ability like vigilance).',
      'A creature with vigilance remains untapped when it attacks.',
      'This allows it to block on the opponent\'s turn or use tap abilities.',
      'Multiple instances of vigilance are redundant.'
    ],
    citations: [
      { rule: 'CR 702.20', text: 'Vigilance', relevance: 'primary' },
      { rule: 'CR 702.20b', text: 'Attacking doesn\'t cause a creature with vigilance to tap.', relevance: 'primary' }
    ]
  },
  
  'haste': {
    shortAnswer: 'A creature with haste can attack and use tap abilities the turn it comes under your control.',
    explanation: [
      'Haste removes "summoning sickness".',
      'Normally, a creature can\'t attack or use tap abilities the turn it enters the battlefield.',
      'Haste allows the creature to attack and tap immediately.',
      'If a creature loses haste after being declared as an attacker, it remains an attacker.',
      'Multiple instances of haste are redundant.'
    ],
    citations: [
      { rule: 'CR 702.10', text: 'Haste', relevance: 'primary' },
      { rule: 'CR 702.10b', text: 'If a creature has haste, it can attack even if it hasn\'t been controlled by its controller continuously since their most recent turn began.', relevance: 'primary' }
    ]
  }
};
