/**
 * Zone Replacement Handler
 * 
 * Handles ZoneReplacement intents - questions about replacement effects and zone changes.
 * "What happens when a creature dies with Rest in Peace?"
 * "Does this go to the graveyard or exile?"
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';

// ============================================================================
// ZONE/REPLACEMENT EXPLANATIONS
// ============================================================================

const ZONE_EXPLANATIONS: Record<string, {
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}> = {
  'dies': {
    answer: '"Dies" means a creature is put into the graveyard from the battlefield.',
    explanation: [
      '"Dies" is shorthand for "is put into a graveyard from the battlefield".',
      'A creature dies when it takes lethal damage, is destroyed, or has 0 or less toughness.',
      'Tokens also "die" but cease to exist shortly after reaching the graveyard.',
      '"Whenever ~ dies" triggers look for this specific zone change.',
      'If a creature goes to exile instead of the graveyard, it didn\'t "die".'
    ],
    citations: [
      { rule: 'CR 700.4', text: 'Definition of "dies"', relevance: 'primary' },
      { rule: 'CR 704.5g', text: 'Lethal damage causes death', relevance: 'primary' }
    ]
  },
  
  'instead': {
    answer: 'Replacement effects use "instead" to change what happens. They replace one event with another.',
    explanation: [
      'Replacement effects modify events as they happen.',
      'If something would happen, something else happens instead.',
      'Each replacement effect can only apply once to a single event.',
      'The affected player (or controller) chooses the order if multiple apply.',
      'Common replacement effects: "If ~ would die, exile it instead".'
    ],
    citations: [
      { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' },
      { rule: 'CR 614.5', text: 'Only apply once per event', relevance: 'primary' },
      { rule: 'CR 616.1', text: 'Multiple replacement effects', relevance: 'primary' }
    ]
  },
  
  'exile': {
    answer: 'Exile is a zone where cards go that are removed from the game. Cards in exile are usually not accessible.',
    explanation: [
      'Exile is a game zone separate from the battlefield, graveyard, hand, and library.',
      'Cards in exile typically can\'t be interacted with.',
      'Some cards can retrieve or cast cards from exile with specific abilities.',
      '"Exile" replaced the old "remove from the game" terminology.',
      'Tokens cease to exist when exiled (like when they go to any zone other than battlefield).'
    ],
    citations: [
      { rule: 'CR 406.1', text: 'The exile zone', relevance: 'primary' },
      { rule: 'CR 406.3', text: 'Exiled cards face up by default', relevance: 'primary' }
    ]
  },
  
  'enters the battlefield': {
    answer: 'When a permanent enters the battlefield, it moves from another zone to the battlefield.',
    explanation: [
      'ETB (enters the battlefield) triggers look for permanents arriving on the battlefield.',
      'This includes being cast, put onto the battlefield, or returned from another zone.',
      '"As ~ enters the battlefield" effects are replacement effects, not triggers.',
      'A permanent entering doesn\'t trigger abilities on itself that require it to already be on the battlefield.',
      'ETB abilities go on the stack after the permanent is already on the battlefield.'
    ],
    citations: [
      { rule: 'CR 603.6a', text: 'ETB triggers', relevance: 'primary' },
      { rule: 'CR 614.1c', text: '"As enters" replacement effects', relevance: 'primary' }
    ]
  },
  
  'leaves the battlefield': {
    answer: 'When a permanent leaves the battlefield, it moves to another zone (graveyard, exile, hand, library).',
    explanation: [
      'LTB (leaves the battlefield) triggers look for permanents leaving the battlefield.',
      'This includes dying, being exiled, bounced to hand, or put on top of library.',
      'The trigger sees the permanent\'s last known information (its state just before leaving).',
      'If a permanent is exiled and immediately returned, it\'s a new object.',
      'LTB abilities trigger even if the permanent changes zones multiple times.'
    ],
    citations: [
      { rule: 'CR 603.6c', text: 'LTB triggers', relevance: 'primary' },
      { rule: 'CR 113.7a', text: 'Last known information', relevance: 'primary' }
    ]
  },
  
  'graveyard': {
    answer: 'The graveyard is where cards go when discarded, destroyed, countered, or otherwise put there from other zones.',
    explanation: [
      'Each player has their own graveyard.',
      'Cards in graveyards are face up and public information.',
      'The order of cards in the graveyard typically doesn\'t matter (legacy rule).',
      'Many strategies interact with the graveyard (reanimation, flashback, dredge).',
      'Replacement effects can redirect cards going to the graveyard (Rest in Peace exiles them).'
    ],
    citations: [
      { rule: 'CR 404.1', text: 'The graveyard zone', relevance: 'primary' },
      { rule: 'CR 404.2', text: 'Graveyard is public', relevance: 'primary' }
    ]
  }
};

// ============================================================================
// ZONE REPLACEMENT HANDLER
// ============================================================================

export class ZoneReplacementHandler {
  /**
   * Handle a ZoneReplacement intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['ZoneReplacementHandler.handle()'];
    const { zoneContext, analyzer } = intent;
    const lower = analyzer.normalized.lower;

    // Try to match specific zone/replacement topics
    for (const [topic, explanation] of Object.entries(ZONE_EXPLANATIONS)) {
      if (lower.includes(topic) || zoneContext?.includes(topic)) {
        trace.push(`Matched zone topic: ${topic}`);
        return {
          success: true,
          answer: explanation.answer,
          explanation: explanation.explanation,
          citations: explanation.citations,
          trace
        };
      }
    }

    // Check for "goes to graveyard or exile" style questions
    if ((lower.includes('graveyard') || lower.includes('die')) && lower.includes('exile')) {
      trace.push('Detected graveyard vs exile question');
      return {
        success: true,
        answer: 'Whether something goes to the graveyard or exile depends on replacement effects.',
        explanation: [
          'By default, destroyed creatures and countered spells go to the graveyard.',
          'Replacement effects can redirect this (e.g., Rest in Peace exiles instead).',
          'Effects that say "exile" directly put things in exile, not graveyard.',
          'If multiple replacement effects apply, the affected player chooses the order.',
          'Check for "if ~ would be put into a graveyard, exile it instead" effects.'
        ],
        citations: [
          { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' },
          { rule: 'CR 616.1', text: 'Multiple replacement effects', relevance: 'primary' }
        ],
        trace
      };
    }

    // Generic zone/replacement response
    trace.push('Using generic zone explanation');
    return {
      success: true,
      answer: 'Zone changes can be modified by replacement effects that use "instead".',
      explanation: [
        'Cards move between zones: library, hand, battlefield, graveyard, exile, stack.',
        'Replacement effects can change where cards go (using "instead").',
        '"Dies" specifically means battlefield to graveyard.',
        'If redirected to exile, the creature didn\'t "die" (no death triggers).',
        'ETB/LTB triggers watch for zone changes to/from the battlefield.'
      ],
      citations: [
        { rule: 'CR 400.1', text: 'Game zones', relevance: 'primary' },
        { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' }
      ],
      trace
    };
  }
}
