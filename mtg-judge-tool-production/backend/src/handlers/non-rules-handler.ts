/**
 * Non-Rules Handler
 * 
 * Handles NonRules intents - questions that aren't about rules.
 * Deck building, strategy, metagame questions, etc.
 * Politely redirects users to appropriate resources.
 */

import { RoutedIntent, HandlerResult } from '../intent-router-types.js';

// ============================================================================
// NON-RULES HANDLER
// ============================================================================

export class NonRulesHandler {
  /**
   * Handle a NonRules intent
   */
  handle(intent: RoutedIntent): HandlerResult {
    const trace: string[] = ['NonRulesHandler.handle()'];
    const lower = intent.analyzer.normalized.lower;

    // Detect specific non-rules topics
    if (lower.includes('deck') || lower.includes('sideboard')) {
      trace.push('Detected deck building question');
      return {
        success: false,
        answer: 'I\'m focused on MTG rules questions, not deck building.',
        explanation: [
          'I can help with rules interactions and combat scenarios.',
          'For deck building advice, try:',
          '• EDHREC (for Commander)',
          '• MTGGoldfish (for competitive formats)',
          '• Reddit\'s r/magicTCG or format-specific subreddits'
        ],
        citations: [],
        trace
      };
    }

    if (lower.includes('meta') || lower.includes('tier') || lower.includes('best deck')) {
      trace.push('Detected metagame question');
      return {
        success: false,
        answer: 'I\'m focused on MTG rules questions, not metagame analysis.',
        explanation: [
          'I can help with rules interactions and combat scenarios.',
          'For metagame information, try:',
          '• MTGGoldfish metagame pages',
          '• MTGTop8 for tournament results',
          '• Format-specific Discord servers'
        ],
        citations: [],
        trace
      };
    }

    if (lower.includes('price') || lower.includes('cost') || lower.includes('budget') || lower.includes('expensive')) {
      trace.push('Detected price/budget question');
      return {
        success: false,
        answer: 'I\'m focused on MTG rules questions, not card prices.',
        explanation: [
          'I can help with rules interactions and combat scenarios.',
          'For card prices, try:',
          '• Scryfall (with price data from multiple vendors)',
          '• TCGPlayer',
          '• CardKingdom'
        ],
        citations: [],
        trace
      };
    }

    if (lower.includes('should i') || lower.includes('what should')) {
      trace.push('Detected strategy question');
      return {
        success: false,
        answer: 'I\'m focused on MTG rules questions, not gameplay strategy.',
        explanation: [
          'I can tell you WHAT happens according to the rules.',
          'For strategic advice (whether you SHOULD do something), try:',
          '• MTG community forums',
          '• Format-specific Discord servers',
          '• Content creators and streamers'
        ],
        citations: [],
        trace
      };
    }

    // Generic non-rules response
    trace.push('Generic non-rules response');
    return {
      success: false,
      answer: 'I\'m focused on MTG rules questions.',
      explanation: [
        'I can help with:',
        '• Combat resolution (attackers, blockers, damage)',
        '• Keyword interactions (deathtouch, flying, etc.)',
        '• Card interactions (layers, replacement effects)',
        '• Stack and timing questions',
        'For deck building, strategy, or prices, try other MTG resources.'
      ],
      citations: [],
      trace
    };
  }
}
