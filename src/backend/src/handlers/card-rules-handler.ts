/**
 * Card Rules Handler
 * 
 * Handles CardRules intents - questions about single cards.
 * "How does Humility work?"
 * "What does Rest in Peace do?"
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';
import { RulesKernel } from '../rules-kernel.js';

// ============================================================================
// KNOWN CARD EXPLANATIONS
// ============================================================================

const CARD_EXPLANATIONS: Record<string, {
  answer: string;
  explanation: string[];
  citations: Array<{ rule: string; text: string; relevance: string }>;
}> = {
  'humility': {
    answer: 'Humility removes all abilities from creatures and sets their power and toughness to 1/1.',
    explanation: [
      'Humility is an enchantment with a continuous effect.',
      'It affects all creatures on the battlefield.',
      'In the layer system: Type-changing (layer 4) → ability removal (layer 6) → P/T setting (layer 7b).',
      'Creatures that enter the battlefield while Humility is in play are immediately affected.',
      'Creatures lose ALL abilities, including ones that would make them harder to remove.'
    ],
    citations: [
      { rule: 'CR 613.1', text: 'Continuous effects are applied in layers', relevance: 'primary' },
      { rule: 'CR 613.4', text: 'Layer 6 removes abilities', relevance: 'primary' },
      { rule: 'CR 613.4c', text: 'Layer 7b sets P/T to specific values', relevance: 'primary' }
    ]
  },
  
  'opalescence': {
    answer: 'Opalescence turns all non-Aura enchantments into creatures with power/toughness equal to their mana value.',
    explanation: [
      'Opalescence is an enchantment that affects other enchantments.',
      'Non-Aura enchantments become creatures in addition to their other types.',
      'Their P/T equals their mana value (formerly "converted mana cost").',
      'This creates interesting interactions with Humility (both become creatures).',
      'The famous "Humility + Opalescence" puzzle depends on timestamps.'
    ],
    citations: [
      { rule: 'CR 613.4', text: 'Layer 4 changes types', relevance: 'primary' },
      { rule: 'CR 613.7', text: 'Dependency determines order within a layer', relevance: 'primary' }
    ]
  },
  
  'blood moon': {
    answer: 'Blood Moon makes all nonbasic lands Mountains. They lose their other land types and abilities.',
    explanation: [
      'Blood Moon is an enchantment with a continuous type-changing effect.',
      'It affects all nonbasic lands on the battlefield.',
      'Affected lands become Mountains (losing other land types).',
      'They lose all abilities and gain only "T: Add R".',
      'Urborg, Tomb of Yawgmoth is affected by Blood Moon (loses "Swamp" granting).'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 305.7', text: 'Basic land types have intrinsic mana abilities', relevance: 'primary' }
    ]
  },
  
  'urborg, tomb of yawgmoth': {
    answer: 'Urborg makes all lands Swamps in addition to their other types.',
    explanation: [
      'Urborg has a static ability that affects all lands.',
      'Lands gain the Swamp subtype without losing their other types.',
      'This means all lands can tap for black mana.',
      'Urborg itself is a Swamp and can tap for B.',
      'Under Blood Moon, Urborg becomes a Mountain and loses this ability.'
    ],
    citations: [
      { rule: 'CR 613.1d', text: 'Layer 4: Type-changing effects', relevance: 'primary' },
      { rule: 'CR 305.7', text: 'Basic land types have intrinsic mana abilities', relevance: 'primary' }
    ]
  },
  
  'rest in peace': {
    answer: 'Rest in Peace exiles cards that would go to graveyards. Existing cards in graveyards are also exiled.',
    explanation: [
      'Rest in Peace has both an ETB trigger and a replacement effect.',
      'When it enters, it exiles all cards from all graveyards.',
      'Its replacement effect: if a card would be put into a graveyard, exile it instead.',
      'This affects ALL cards going to graveyards, not just creature cards.',
      'This shuts down graveyard-based strategies like Dredge.'
    ],
    citations: [
      { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' },
      { rule: 'CR 614.6', text: 'Event replacement', relevance: 'primary' }
    ]
  },
  
  'leyline of the void': {
    answer: 'Leyline of the Void exiles cards that would be put into an opponent\'s graveyard.',
    explanation: [
      'Leyline can start in your opening hand and begin on the battlefield.',
      'If a card owned by an opponent would be put into a graveyard, exile it instead.',
      'Unlike Rest in Peace, it only affects opponents\' cards.',
      'It\'s a replacement effect, so cards never touch the graveyard.',
      'Cards that died still count as having died (for death triggers).'
    ],
    citations: [
      { rule: 'CR 614.1', text: 'Replacement effects', relevance: 'primary' },
      { rule: 'CR 103.6', text: 'Opening hand Leylines', relevance: 'primary' }
    ]
  }
};

// ============================================================================
// CARD RULES HANDLER
// ============================================================================

export class CardRulesHandler {
  constructor(private kernel?: RulesKernel) {}

  /**
   * Handle a CardRules intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['CardRulesHandler.handle()'];
    const { cards, analyzer } = intent;

    if (cards.length === 0) {
      // No specific card mentioned
      return {
        success: false,
        answer: 'I couldn\'t identify a specific card in your question.',
        explanation: [
          'Try asking about a specific card by name.',
          'For example: "How does Humility work?" or "What does Rest in Peace do?"'
        ],
        citations: [],
        trace
      };
    }

    const cardName = (cards[0].canonicalGuess || cards[0].rawText).toLowerCase();
    trace.push(`Looking up card: ${cardName}`);

    // Check our known cards database
    const explanation = CARD_EXPLANATIONS[cardName];
    if (explanation) {
      trace.push('Found in known cards database');
      return {
        success: true,
        answer: explanation.answer,
        explanation: explanation.explanation,
        citations: explanation.citations,
        trace
      };
    }

    // Card not in our database
    trace.push('Card not in database');
    return {
      success: false,
      answer: `I don't have detailed rules information for "${cards[0].canonicalGuess || cards[0].rawText}" in my database yet.`,
      explanation: [
        'Try asking about famous cards like Humility, Blood Moon, Rest in Peace, or Urborg.',
        'Or ask a specific rules question about the card\'s interaction with something else.'
      ],
      citations: [],
      trace
    };
  }
}
