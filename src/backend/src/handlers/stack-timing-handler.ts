/**
 * Stack Timing Handler
 * 
 * Handles StackTiming intents - questions about the stack, priority, responses.
 * "Can I respond to this?"
 * "How does the stack work?"
 * "When do I have priority?"
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';

// ============================================================================
// TIMING EXPLANATIONS
// ============================================================================

const TIMING_EXPLANATIONS: Record<string, {
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}> = {
  'stack': {
    answer: 'The stack is a zone where spells and abilities wait to resolve. They resolve in last-in, first-out (LIFO) order.',
    explanation: [
      'When you cast a spell or activate an ability, it goes on the stack.',
      'Players can respond by adding more spells/abilities to the stack.',
      'Once all players pass priority in succession, the top item on the stack resolves.',
      'Then players get priority again before the next item resolves.',
      'The stack is "last-in, first-out" - the most recent thing resolves first.'
    ],
    citations: [
      { rule: 'CR 405.1', text: 'The stack is a zone', relevance: 'primary' },
      { rule: 'CR 117.3', text: 'Objects on the stack resolve one at a time', relevance: 'primary' },
      { rule: 'CR 405.5', text: 'LIFO resolution order', relevance: 'primary' }
    ]
  },
  
  'priority': {
    answer: 'Priority is the permission to take an action. The active player (whose turn it is) gets priority first.',
    explanation: [
      'The active player receives priority at the beginning of most steps and phases.',
      'A player can cast spells, activate abilities, or pass when they have priority.',
      'After a player does something, they retain priority.',
      'If a player passes, the next player in turn order gets priority.',
      'When all players pass in succession, the top object on the stack resolves (or the phase ends if stack is empty).'
    ],
    citations: [
      { rule: 'CR 117.1', text: 'Priority determines who can act', relevance: 'primary' },
      { rule: 'CR 117.3a', text: 'Active player gets priority first', relevance: 'primary' },
      { rule: 'CR 117.4', text: 'Passing priority', relevance: 'primary' }
    ]
  },
  
  'respond': {
    answer: 'You can respond to a spell or ability if you have priority and it\'s still on the stack.',
    explanation: [
      'After a spell is cast or ability is activated, the player who did so retains priority.',
      'They can respond to their own spell/ability first.',
      'Then priority passes around the table.',
      'You can cast instants, activate abilities, or do other instant-speed things in response.',
      'Your response goes on top of the stack and will resolve before the original spell/ability.'
    ],
    citations: [
      { rule: 'CR 117.1', text: 'Priority to respond', relevance: 'primary' },
      { rule: 'CR 117.3', text: 'Objects resolve one at a time', relevance: 'primary' }
    ]
  },
  
  'instant speed': {
    answer: 'Instant speed means you can do it any time you have priority, including during other players\' turns.',
    explanation: [
      'Instants can be cast whenever you have priority.',
      'Flash allows permanents to be cast at instant speed.',
      'Activated abilities (unless stated otherwise) can be activated at instant speed.',
      'Sorcery speed means only during your main phase with an empty stack.',
      'Common instant-speed things: instants, abilities, cards with flash.'
    ],
    citations: [
      { rule: 'CR 117.1', text: 'When you can act', relevance: 'primary' },
      { rule: 'CR 702.8', text: 'Flash keyword', relevance: 'primary' }
    ]
  },
  
  'counter': {
    answer: 'Counterspells target spells on the stack. If the spell is countered, it goes to the graveyard without resolving.',
    explanation: [
      'To counter a spell, you cast a counterspell while the target spell is on the stack.',
      'If the counterspell resolves, the targeted spell is put into its owner\'s graveyard.',
      'The countered spell\'s effects don\'t happen.',
      '"Can\'t be countered" prevents this - the counterspell resolves but does nothing.',
      'Abilities on the stack can\'t be countered by normal counterspells (need "counter target ability").'
    ],
    citations: [
      { rule: 'CR 701.5', text: 'Counter action', relevance: 'primary' },
      { rule: 'CR 701.5a', text: 'Countered spell goes to graveyard', relevance: 'primary' }
    ]
  }
};

// ============================================================================
// STACK TIMING HANDLER
// ============================================================================

export class StackTimingHandler {
  /**
   * Handle a StackTiming intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['StackTimingHandler.handle()'];
    const { timingContext, analyzer } = intent;
    const lower = analyzer.normalized.lower;

    // Try to match specific timing topics
    for (const [topic, explanation] of Object.entries(TIMING_EXPLANATIONS)) {
      if (lower.includes(topic) || timingContext?.includes(topic)) {
        trace.push(`Matched timing topic: ${topic}`);
        return {
          success: true,
          answer: explanation.answer,
          explanation: explanation.explanation,
          citations: explanation.citations,
          trace
        };
      }
    }

    // Check for "can I respond" style questions
    if (lower.includes('can i respond') || lower.includes('can i cast')) {
      trace.push('Detected "can I respond" question');
      return {
        success: true,
        answer: 'Yes, you can respond to most spells and abilities while they\'re on the stack, if you have priority.',
        explanation: [
          'After a spell is cast or ability activates, players get priority in turn order.',
          'You can cast instants, activate abilities, or do anything at instant speed.',
          'Your response goes on the stack above the original spell/ability.',
          'Note: Mana abilities and certain special actions don\'t use the stack and can\'t be responded to.'
        ],
        citations: [
          { rule: 'CR 117.1', text: 'Priority to respond', relevance: 'primary' },
          { rule: 'CR 117.3', text: 'Stack resolution', relevance: 'primary' }
        ],
        trace
      };
    }

    // Generic stack/timing response
    trace.push('Using generic stack explanation');
    return {
      success: true,
      answer: 'The stack is where spells and abilities wait to resolve. Players can respond before each resolution.',
      explanation: [
        'Spells and abilities go on the stack when cast/activated.',
        'Players can respond by adding more to the stack.',
        'The stack resolves one at a time, from top to bottom (LIFO).',
        'After each resolution, players get priority to respond again.',
        'Mana abilities and special actions don\'t use the stack.'
      ],
      citations: [
        { rule: 'CR 405.1', text: 'The stack zone', relevance: 'primary' },
        { rule: 'CR 117.3', text: 'Priority and resolution', relevance: 'primary' }
      ],
      trace
    };
  }
}
