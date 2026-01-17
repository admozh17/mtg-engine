/**
 * Card Interaction Handler
 * 
 * Handles CardInteraction intents - questions about how multiple cards interact.
 * "What happens with Humility and Opalescence?"
 * "Blood Moon + Urborg, Tomb of Yawgmoth?"
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';
import { RulesKernel } from '../rules-kernel.js';

// ============================================================================
// KNOWN CARD INTERACTIONS
// ============================================================================

interface CardInteractionEntry {
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}

const CARD_INTERACTIONS: Record<string, CardInteractionEntry> = {
  // Humility + Opalescence (the famous puzzle)
  'humility+opalescence': {
    answer: 'The result depends on timestamps. The newer enchantment\'s effect is applied last in layer 7b.',
    explanation: [
      'Both Humility and Opalescence affect creatures with continuous effects.',
      'Opalescence makes enchantments into creatures (layer 4).',
      'Both then try to set P/T in layer 7b.',
      'Since both effects are in the same layer with no dependency, timestamps break the tie.',
      'If Humility entered first: Opalescence\'s "P/T = mana value" wins → Humility is 4/4.',
      'If Opalescence entered first: Humility\'s "all creatures are 1/1" wins → everything is 1/1.',
      'In both cases, Humility removes all abilities from creatures (layer 6).'
    ],
    citations: [
      { rule: 'CR 613.7', text: 'Dependency and timestamp order', relevance: 'primary' },
      { rule: 'CR 613.4', text: 'Layer 6 and 7 effects', relevance: 'primary' },
      { rule: 'CR 613.7m', text: 'Timestamp order as tiebreaker', relevance: 'primary' }
    ]
  },
  
  // Blood Moon + Urborg
  'blood moon+urborg': {
    answer: 'Urborg loses its ability and becomes a Mountain. It can only tap for red mana.',
    explanation: [
      'Both Blood Moon and Urborg have type-changing effects (layer 4).',
      'Blood Moon makes nonbasic lands Mountains.',
      'Urborg is a nonbasic land, so it becomes a Mountain.',
      'When it becomes a Mountain, it loses all abilities and gains "T: Add R".',
      'Urborg\'s ability to make lands Swamps is lost.',
      'All other nonbasic lands are also Mountains (only tapping for R).'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 305.7', text: 'Basic land types grant intrinsic mana abilities', relevance: 'primary' },
      { rule: 'CR 613.7', text: 'Dependency: Blood Moon\'s effect depends on Urborg\'s', relevance: 'primary' }
    ]
  },
  
  'urborg+blood moon': {
    answer: 'Urborg loses its ability and becomes a Mountain. It can only tap for red mana.',
    explanation: [
      'Both Blood Moon and Urborg have type-changing effects (layer 4).',
      'Blood Moon makes nonbasic lands Mountains.',
      'Urborg is a nonbasic land, so it becomes a Mountain.',
      'When it becomes a Mountain, it loses all abilities and gains "T: Add R".',
      'Urborg\'s ability to make lands Swamps is lost.',
      'All other nonbasic lands are also Mountains (only tapping for R).'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 305.7', text: 'Basic land types grant intrinsic mana abilities', relevance: 'primary' },
      { rule: 'CR 613.7', text: 'Dependency: Blood Moon\'s effect depends on Urborg\'s', relevance: 'primary' }
    ]
  },
  
  // Rest in Peace + Dredge
  'rest in peace+dredge': {
    answer: 'Dredge doesn\'t work. Cards would go to exile instead of the graveyard, so there\'s nothing to dredge.',
    explanation: [
      'Rest in Peace has a replacement effect: cards that would go to graveyards are exiled instead.',
      'Dredge replaces your draw with putting cards from library into graveyard.',
      'With RIP in play, those cards go to exile instead.',
      'Since no cards go to the graveyard, you can\'t dredge (nothing to return from graveyard).',
      'Additionally, any existing graveyard was exiled when RIP entered.'
    ],
    citations: [
      { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' },
      { rule: 'CR 702.52', text: 'Dredge mechanic', relevance: 'primary' }
    ]
  },
  
  // Blood Moon + Dryad of the Ilysian Grove
  'blood moon+dryad of the ilysian grove': {
    answer: 'The result depends on timestamps. The newer effect wins in layer 4.',
    explanation: [
      'Both have type-changing effects in layer 4.',
      'Dryad makes lands all basic land types (in addition to other types).',
      'Blood Moon makes nonbasic lands Mountains (losing other types).',
      'If Blood Moon entered first: Dryad\'s effect wins → lands are all types.',
      'If Dryad entered first: Blood Moon\'s effect wins → nonbasics are only Mountains.',
      'Note: Dependency doesn\'t apply because neither effect changes what the other applies to.'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 613.7m', text: 'Timestamp order as tiebreaker', relevance: 'primary' }
    ]
  },
  
  'dryad of the ilysian grove+blood moon': {
    answer: 'The result depends on timestamps. The newer effect wins in layer 4.',
    explanation: [
      'Both have type-changing effects in layer 4.',
      'Dryad makes lands all basic land types (in addition to other types).',
      'Blood Moon makes nonbasic lands Mountains (losing other types).',
      'If Blood Moon entered first: Dryad\'s effect wins → lands are all types.',
      'If Dryad entered first: Blood Moon\'s effect wins → nonbasics are only Mountains.',
      'Note: Dependency doesn\'t apply because neither effect changes what the other applies to.'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 613.7m', text: 'Timestamp order as tiebreaker', relevance: 'primary' }
    ]
  },
  
  // Painter's Servant + Iona
  'painter\'s servant+iona': {
    answer: 'If Iona names the color chosen by Painter\'s Servant, opponents can\'t cast any spells (all spells are that color).',
    explanation: [
      'Painter\'s Servant makes all cards in all zones the chosen color (in addition to other colors).',
      'Iona prevents opponents from casting spells of the chosen color.',
      'If both name the same color, all spells are that color → opponents can\'t cast any spells.',
      'This combo is banned in Commander for this reason.',
      'Note: This doesn\'t affect abilities, only spells.'
    ],
    citations: [
      { rule: 'CR 613.1e', text: 'Layer 5: Color-changing effects', relevance: 'primary' },
      { rule: 'CR 101.2', text: 'Can\'t overrides can', relevance: 'primary' }
    ]
  }
};

// ============================================================================
// CARD INTERACTION HANDLER
// ============================================================================

export class CardInteractionHandler {
  constructor(private kernel?: RulesKernel) {}

  /**
   * Handle a CardInteraction intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['CardInteractionHandler.handle()'];
    const { cards, analyzer } = intent;

    if (cards.length < 2) {
      return {
        success: false,
        answer: 'I need at least two cards to explain an interaction.',
        explanation: [
          'Try asking about specific card combinations.',
          'For example: "How do Humility and Opalescence interact?"',
          'Or: "What happens with Blood Moon and Urborg?"'
        ],
        citations: [],
        trace
      };
    }

    // Build a lookup key from card names
    const cardNames = cards
      .map(c => (c.canonicalGuess || c.rawText).toLowerCase().trim())
      .sort()
      .join('+');

    trace.push(`Looking up interaction: ${cardNames}`);

    // Check our known interactions database
    const interaction = CARD_INTERACTIONS[cardNames];
    if (interaction) {
      trace.push('Found in known interactions database');
      return {
        success: true,
        answer: interaction.answer,
        explanation: interaction.explanation,
        citations: interaction.citations,
        trace
      };
    }

    // Try alternate key orderings
    const altKey = cards
      .map(c => (c.canonicalGuess || c.rawText).toLowerCase().trim())
      .reverse()
      .join('+');
    
    const altInteraction = CARD_INTERACTIONS[altKey];
    if (altInteraction) {
      trace.push('Found in known interactions database (alternate order)');
      return {
        success: true,
        answer: altInteraction.answer,
        explanation: altInteraction.explanation,
        citations: altInteraction.citations,
        trace
      };
    }

    // Interaction not in our database
    trace.push('Interaction not in database');
    return {
      success: false,
      answer: `I don't have a pre-built explanation for the interaction between ${cards.map(c => c.canonicalGuess || c.rawText).join(' and ')}.`,
      explanation: [
        'This specific card combination isn\'t in my database yet.',
        'Try asking about famous interactions like:',
        '• Humility + Opalescence (layer puzzle)',
        '• Blood Moon + Urborg (type-changing)',
        '• Rest in Peace + Dredge (replacement effects)'
      ],
      citations: [],
      trace
    };
  }
}
