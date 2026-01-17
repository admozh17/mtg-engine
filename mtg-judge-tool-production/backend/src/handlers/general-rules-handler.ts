/**
 * General Rules Handler
 * 
 * Handles GeneralRules intents - questions about layers, SBAs, priority, phases, etc.
 * "How do layers work?"
 * "What are state-based actions?"
 * "What's the turn structure?"
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';

// ============================================================================
// GENERAL RULES EXPLANATIONS
// ============================================================================

const GENERAL_EXPLANATIONS: Record<string, {
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}> = {
  'layer': {
    answer: 'Layers are the system for applying continuous effects in a specific order.',
    explanation: [
      'There are 7 layers for continuous effects:',
      '1. Copy effects',
      '2. Control-changing effects',
      '3. Text-changing effects',
      '4. Type-changing effects',
      '5. Color-changing effects',
      '6. Ability-adding/removing effects',
      '7. Power/toughness-changing effects (with sublayers 7a-7e)',
      'Within a layer, effects are applied by timestamp (or dependency if applicable).',
      'This determines final characteristics of permanents.'
    ],
    citations: [
      { rule: 'CR 613.1', text: 'Layer system for continuous effects', relevance: 'primary' },
      { rule: 'CR 613.7', text: 'Dependency and timestamps', relevance: 'primary' }
    ]
  },
  
  'state-based': {
    answer: 'State-based actions (SBAs) are automatic game actions that happen whenever a player would get priority.',
    explanation: [
      'SBAs are checked before any player gets priority.',
      'Common SBAs:',
      '• Creature with 0 or less toughness dies',
      '• Creature with lethal damage marked on it dies',
      '• Player with 0 or less life loses',
      '• +1/+1 and -1/-1 counters on same permanent annihilate',
      '• Legend rule (keep one, others go to graveyard)',
      'SBAs don\'t use the stack and can\'t be responded to.',
      'They repeat until no more SBAs apply.'
    ],
    citations: [
      { rule: 'CR 704.3', text: 'SBAs are checked continuously', relevance: 'primary' },
      { rule: 'CR 704.5', text: 'List of state-based actions', relevance: 'primary' }
    ]
  },
  
  'sba': {
    answer: 'State-based actions (SBAs) are automatic game actions that happen whenever a player would get priority.',
    explanation: [
      'SBAs are checked before any player gets priority.',
      'Common SBAs:',
      '• Creature with 0 or less toughness dies',
      '• Creature with lethal damage marked on it dies',
      '• Player with 0 or less life loses',
      '• +1/+1 and -1/-1 counters on same permanent annihilate',
      '• Legend rule (keep one, others go to graveyard)',
      'SBAs don\'t use the stack and can\'t be responded to.',
      'They repeat until no more SBAs apply.'
    ],
    citations: [
      { rule: 'CR 704.3', text: 'SBAs are checked continuously', relevance: 'primary' },
      { rule: 'CR 704.5', text: 'List of state-based actions', relevance: 'primary' }
    ]
  },
  
  'turn': {
    answer: 'A turn has these phases: Beginning, Pre-combat Main, Combat, Post-combat Main, End.',
    explanation: [
      'Beginning Phase: Untap, Upkeep, Draw',
      'Pre-combat Main Phase: Play lands, cast sorceries',
      'Combat Phase: Beginning of Combat, Declare Attackers, Declare Blockers, Combat Damage, End of Combat',
      'Post-combat Main Phase: Play another land (if you haven\'t), cast sorceries',
      'End Phase: End Step, Cleanup',
      'Players get priority during most steps (not Untap or Cleanup normally).'
    ],
    citations: [
      { rule: 'CR 500.1', text: 'Turn structure', relevance: 'primary' },
      { rule: 'CR 505.1', text: 'Main phase', relevance: 'primary' }
    ]
  },
  
  'phase': {
    answer: 'Phases are the major divisions of a turn. Each phase contains one or more steps.',
    explanation: [
      'There are 5 phases in a turn:',
      '1. Beginning Phase (Untap, Upkeep, Draw steps)',
      '2. Pre-combat Main Phase',
      '3. Combat Phase (5 steps)',
      '4. Post-combat Main Phase',
      '5. Ending Phase (End, Cleanup steps)',
      'Some effects refer to phases ("at the beginning of combat") or steps ("during your upkeep").'
    ],
    citations: [
      { rule: 'CR 500.1', text: 'Turn structure', relevance: 'primary' },
      { rule: 'CR 501-514', text: 'Phase definitions', relevance: 'primary' }
    ]
  },
  
  'combat': {
    answer: 'The combat phase has 5 steps: Beginning of Combat, Declare Attackers, Declare Blockers, Combat Damage, End of Combat.',
    explanation: [
      'Beginning of Combat: Last chance to act before attackers declared.',
      'Declare Attackers: Active player chooses which creatures attack.',
      'Declare Blockers: Defending player assigns blockers.',
      'Combat Damage: Damage is dealt (may have 2 steps if first strike involved).',
      'End of Combat: "At end of combat" triggers happen.',
      'Players get priority during each step (except there\'s no Declare Blockers if no attackers).'
    ],
    citations: [
      { rule: 'CR 506', text: 'Combat phase', relevance: 'primary' },
      { rule: 'CR 510', text: 'Combat damage step', relevance: 'primary' }
    ]
  },
  
  'timestamp': {
    answer: 'Timestamps determine the order of continuous effects within the same layer.',
    explanation: [
      'Each object gets a timestamp when it enters the battlefield or gains an ability.',
      'Within a layer, effects are applied in timestamp order (earliest first).',
      'The effect with the later timestamp "wins" if they set the same value.',
      'Dependency can override timestamp order (if one effect depends on another).',
      'Gaining a new ability resets that ability\'s timestamp.'
    ],
    citations: [
      { rule: 'CR 613.7', text: 'Timestamp order', relevance: 'primary' },
      { rule: 'CR 613.7m', text: 'Timestamp as tiebreaker', relevance: 'primary' }
    ]
  },
  
  'dependency': {
    answer: 'Dependency determines effect order when one effect changes what another effect applies to.',
    explanation: [
      'Effect A depends on effect B if:',
      '• Applying B changes the existence, text, or value of A, OR',
      '• Applying B changes what A applies to.',
      'Dependent effects are applied after the effects they depend on.',
      'If there\'s circular dependency, use timestamps instead.',
      'Example: Blood Moon depends on Urborg (Blood Moon\'s "nonbasic" check changes).'
    ],
    citations: [
      { rule: 'CR 613.8', text: 'Dependency rules', relevance: 'primary' },
      { rule: 'CR 613.8a', text: 'Definition of dependency', relevance: 'primary' }
    ]
  }
};

// ============================================================================
// GENERAL RULES HANDLER
// ============================================================================

export class GeneralRulesHandler {
  /**
   * Handle a GeneralRules intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['GeneralRulesHandler.handle()'];
    const lower = intent.analyzer.normalized.lower;

    // Try to match specific topics
    for (const [topic, explanation] of Object.entries(GENERAL_EXPLANATIONS)) {
      if (lower.includes(topic)) {
        trace.push(`Matched general rules topic: ${topic}`);
        return {
          success: true,
          answer: explanation.answer,
          explanation: explanation.explanation,
          citations: explanation.citations,
          trace
        };
      }
    }

    // Generic fallback
    trace.push('No specific topic matched');
    return {
      success: false,
      answer: 'I understood this as a general rules question, but I need more specifics.',
      explanation: [
        'Try asking about specific rules concepts:',
        '• Layers (how continuous effects are applied)',
        '• State-based actions (automatic game cleanup)',
        '• Turn structure and phases',
        '• Combat steps',
        '• Timestamps and dependency'
      ],
      citations: [],
      trace
    };
  }
}
