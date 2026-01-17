/**
 * MTG Adaptive Router - Keyword Hints Database
 * 
 * Comprehensive database of MTG keywords, card names, and patterns
 * that provide hints for intent routing.
 */

import { KeywordHint, IntentKind, RuleTopic } from './types';

// ============================================================================
// KEYWORD HINTS DATABASE
// ============================================================================

export const KEYWORD_HINTS: KeywordHint[] = [
  // =========================================================================
  // COMBAT KEYWORDS
  // =========================================================================
  {
    keyword: 'blocks',
    intents: ['CombatResolution'],
    topics: ['combat'],
    description: 'Blocking action',
    priority: 0.9
  },
  {
    keyword: 'attacks',
    intents: ['CombatResolution'],
    topics: ['combat'],
    description: 'Attacking action',
    priority: 0.9
  },
  {
    keyword: 'combat damage',
    intents: ['CombatResolution'],
    topics: ['combat'],
    priority: 0.95
  },
  {
    keyword: 'combat phase',
    intents: ['CombatResolution'],
    topics: ['combat', 'turn-structure'],
    priority: 0.9
  },
  {
    keyword: 'declare attackers',
    intents: ['CombatResolution'],
    topics: ['combat', 'turn-structure'],
    priority: 0.95
  },
  {
    keyword: 'declare blockers',
    intents: ['CombatResolution'],
    topics: ['combat', 'turn-structure'],
    priority: 0.95
  },
  {
    keyword: 'first strike',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'double strike',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'deathtouch',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords', 'state-based'],
    priority: 0.8
  },
  // NEW: Compound combat keyword patterns (CD17 Fix)
  {
    keyword: 'first strike deathtouch',
    intents: ['CombatResolution'],
    topics: ['combat', 'keywords'],
    priority: 0.95
  },
  {
    keyword: 'deathtouch first strike',
    intents: ['CombatResolution'],
    topics: ['combat', 'keywords'],
    priority: 0.95
  },
  {
    keyword: 'first strike trample',
    intents: ['CombatResolution'],
    topics: ['combat', 'keywords'],
    priority: 0.95
  },
  {
    keyword: 'trample deathtouch',
    intents: ['CombatResolution'],
    topics: ['combat', 'keywords'],
    priority: 0.95
  },
  {
    keyword: 'trample',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'lifelink',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'vigilance',
    intents: ['KeywordRules', 'CombatResolution'],
    topics: ['combat', 'keywords'],
    priority: 0.7
  },
  {
    keyword: 'menace',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'flying',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.7
  },
  {
    keyword: 'reach',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.7
  },
  {
    keyword: 'indestructible',
    intents: ['KeywordRules', 'CombatResolution'],
    topics: ['keywords', 'combat', 'state-based'],
    priority: 0.8
  },
  {
    keyword: 'hexproof',
    intents: ['KeywordRules'],
    topics: ['keywords', 'targeting'],
    priority: 0.8
  },
  {
    keyword: 'shroud',
    intents: ['KeywordRules'],
    topics: ['keywords', 'targeting'],
    priority: 0.8
  },
  {
    keyword: 'protection',
    intents: ['KeywordRules', 'CombatResolution'],
    topics: ['keywords', 'combat', 'targeting'],
    priority: 0.85
  },
  {
    keyword: 'protection from',
    intents: ['KeywordRules'],
    topics: ['keywords', 'targeting', 'combat'],
    priority: 0.9
  },
  {
    keyword: 'protection',
    intents: ['KeywordRules'],
    topics: ['keywords', 'targeting', 'combat'],
    priority: 0.85
  },
  {
    keyword: 'unblockable',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: "can't be blocked",
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'wither',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },
  {
    keyword: 'infect',
    intents: ['CombatResolution', 'KeywordRules'],
    topics: ['combat', 'keywords'],
    priority: 0.8
  },

  // =========================================================================
  // LAYER/CONTINUOUS EFFECT CARDS
  // =========================================================================
  {
    keyword: 'humility',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    description: 'Layer 6/7 ability removal',
    priority: 0.9
  },
  {
    keyword: 'opalescence',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    description: 'Layer 4 type change',
    priority: 0.9
  },
  {
    keyword: 'blood moon',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    description: 'Layer 4 land type change',
    priority: 0.9
  },
  {
    keyword: 'urborg',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    description: 'Urborg, Tomb of Yawgmoth',
    priority: 0.85
  },
  {
    keyword: 'urborg, tomb of yawgmoth',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.9
  },
  {
    keyword: 'dryad of the ilysian grove',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.9
  },
  {
    keyword: 'dryad',
    intents: ['CardInteraction'],
    topics: ['continuous', 'layers'],
    priority: 0.7
  },
  {
    keyword: "painter's servant",
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.9
  },
  {
    keyword: 'dress down',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.85
  },
  {
    keyword: 'godhead of awe',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.85
  },
  {
    keyword: 'yixlid jailer',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['continuous', 'layers'],
    priority: 0.85
  },

  // =========================================================================
  // ZONE MOVEMENT / REPLACEMENT EFFECTS
  // =========================================================================
  {
    keyword: 'rest in peace',
    intents: ['ZoneReplacement', 'CardRules'],
    topics: ['replacement', 'zone-move'],
    description: 'Graveyard replacement effect',
    priority: 0.9
  },
  {
    keyword: 'dredge',
    intents: ['ZoneReplacement', 'KeywordRules'],
    topics: ['replacement', 'zone-move', 'keywords'],
    priority: 0.85
  },
  {
    keyword: 'blink',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    description: 'Exile and return effect',
    priority: 0.85
  },
  {
    keyword: 'flicker',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    description: 'Exile and return effect',
    priority: 0.85
  },
  {
    keyword: 'flickerwisp',
    intents: ['ZoneReplacement', 'CardRules'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'ephemerate',
    intents: ['ZoneReplacement', 'CardRules'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'cloudshift',
    intents: ['ZoneReplacement', 'CardRules'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'exile and return',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.9
  },
  {
    keyword: 'persist',
    intents: ['ZoneReplacement', 'KeywordRules'],
    topics: ['zone-move', 'triggers', 'state-based', 'keywords'],
    priority: 0.85
  },
  {
    keyword: 'undying',
    intents: ['ZoneReplacement', 'KeywordRules'],
    topics: ['zone-move', 'triggers', 'state-based', 'keywords'],
    priority: 0.85
  },
  {
    keyword: 'dies',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers', 'state-based'],
    priority: 0.7
  },
  {
    keyword: 'leaves the battlefield',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.8
  },
  {
    keyword: 'enters the battlefield',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85  // Increased from 0.75
  },
  {
    keyword: 'enter the battlefield',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'etb',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.75
  },
  {
    keyword: 'ltb',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.75
  },
  // NEW: Additional keyword variants (CD17+)
  {
    keyword: 'blinked',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'blinks',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'flickered',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'flickers',
    intents: ['ZoneReplacement'],
    topics: ['zone-move', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'phased out',
    intents: ['ZoneReplacement'],
    topics: ['zone-move'],
    priority: 0.8
  },
  {
    keyword: 'phasing',
    intents: ['ZoneReplacement'],
    topics: ['zone-move'],
    priority: 0.8
  },
  {
    keyword: 'copy',
    intents: ['StackTiming', 'CardRules'],
    topics: ['stack', 'timing'],
    priority: 0.7
  },
  {
    keyword: 'copies',
    intents: ['StackTiming', 'CardRules'],
    topics: ['stack', 'timing'],
    priority: 0.7
  },
  {
    keyword: 'triggered',
    intents: ['StackTiming'],
    topics: ['triggers', 'stack'],
    priority: 0.8
  },
  {
    keyword: 'triggering',
    intents: ['StackTiming'],
    topics: ['triggers', 'stack'],
    priority: 0.8
  },
  // NEW: Triggered ability response patterns (CD17 Final Fix)
  {
    keyword: 'respond to trigger',
    intents: ['StackTiming'],
    topics: ['triggers', 'stack', 'timing'],
    priority: 0.9
  },
  {
    keyword: 'respond to ability',
    intents: ['StackTiming'],
    topics: ['triggers', 'stack', 'timing'],
    priority: 0.9
  },
  {
    keyword: 'triggered ability timing',
    intents: ['StackTiming'],
    topics: ['triggers', 'stack', 'timing'],
    priority: 0.85
  },
  {
    keyword: 'effect resolves order',
    intents: ['StackTiming'],
    topics: ['stack', 'timing', 'order'],
    priority: 0.85
  },
  {
    keyword: 'what resolves first',
    intents: ['StackTiming'],
    topics: ['stack', 'timing', 'order'],
    priority: 0.9
  },
  {
    keyword: 'order of resolution',
    intents: ['StackTiming'],
    topics: ['stack', 'timing', 'order'],
    priority: 0.9
  },
  {
    keyword: 'goes on the stack',
    intents: ['StackTiming'],
    topics: ['stack', 'triggers'],
    priority: 0.85
  },
  {
    keyword: 'waits to resolve',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.85
  },
  {
    keyword: 'in response to',
    intents: ['StackTiming'],
    topics: ['stack', 'timing', 'priority'],
    priority: 0.9
  },

  // =========================================================================
  // STACK/TIMING
  // =========================================================================
  {
    keyword: 'in response',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.9
  },
  {
    keyword: 'responds',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.85
  },
  {
    keyword: 'counter',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.75
  },
  {
    keyword: 'counterspell',
    intents: ['StackTiming', 'CardRules'],
    topics: ['stack', 'timing'],
    priority: 0.8
  },
  {
    keyword: 'fizzle',
    intents: ['StackTiming'],
    topics: ['stack', 'targeting'],
    description: 'Spell countered on resolution',
    priority: 0.9
  },
  {
    keyword: 'fizzles',
    intents: ['StackTiming'],
    topics: ['stack', 'targeting'],
    description: 'Spell countered on resolution',
    priority: 0.9
  },
  {
    keyword: 'split second',
    intents: ['StackTiming', 'KeywordRules'],
    topics: ['stack', 'timing', 'keywords'],
    priority: 0.9
  },
  {
    keyword: 'priority',
    intents: ['StackTiming', 'GeneralRules'],
    topics: ['stack', 'timing', 'turn-structure'],
    priority: 0.8
  },
  {
    keyword: 'resolve',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.7
  },
  {
    keyword: 'resolves',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.7
  },
  {
    keyword: 'stack',
    intents: ['StackTiming', 'GeneralRules'],
    topics: ['stack', 'timing'],
    priority: 0.8
  },
  {
    keyword: 'instant speed',
    intents: ['StackTiming'],
    topics: ['stack', 'timing'],
    priority: 0.8
  },
  {
    keyword: 'flash',
    intents: ['StackTiming', 'KeywordRules'],
    topics: ['timing', 'keywords'],
    priority: 0.75
  },

  // =========================================================================
  // TRIGGERS
  // =========================================================================
  {
    keyword: 'trigger',
    intents: ['CardInteraction', 'GeneralRules'],
    topics: ['triggers'],
    priority: 0.7
  },
  {
    keyword: 'triggers',
    intents: ['CardInteraction', 'GeneralRules'],
    topics: ['triggers'],
    priority: 0.7
  },
  {
    keyword: 'blood artist',
    intents: ['CardInteraction'],
    topics: ['triggers'],
    description: 'Dies trigger',
    priority: 0.85
  },
  {
    keyword: 'zulaport cutthroat',
    intents: ['CardInteraction'],
    topics: ['triggers'],
    description: 'Dies trigger',
    priority: 0.85
  },
  {
    keyword: 'cruel celebrant',
    intents: ['CardInteraction'],
    topics: ['triggers'],
    priority: 0.85
  },
  {
    keyword: 'apnap',
    intents: ['CardInteraction', 'GeneralRules'],
    topics: ['triggers', 'timing'],
    description: 'Active Player Non-Active Player order',
    priority: 0.95
  },
  {
    keyword: 'trigger order',
    intents: ['CardInteraction'],
    topics: ['triggers', 'timing'],
    priority: 0.9
  },
  {
    keyword: 'panharmonicon',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['triggers', 'replacement'],
    priority: 0.85
  },
  {
    keyword: 'yarok',
    intents: ['CardInteraction', 'CardRules'],
    topics: ['triggers', 'replacement'],
    priority: 0.85
  },

  // =========================================================================
  // CARD-SPECIFIC (Timing-Related)
  // =========================================================================
  {
    keyword: 'aether vial',
    intents: ['CardRules'],
    topics: ['timing', 'stack'],
    priority: 0.9
  },
  {
    keyword: 'lightning bolt',
    intents: ['CardRules'],
    topics: ['timing'],
    priority: 0.7
  },
  {
    keyword: 'giant growth',
    intents: ['CardRules'],
    topics: ['timing', 'continuous'],
    priority: 0.7
  },
  {
    keyword: 'shock',
    intents: ['CardRules'],
    topics: ['timing'],
    priority: 0.7
  },

  // =========================================================================
  // MEME / NON-RULES
  // =========================================================================
  {
    keyword: 'storm crow',
    intents: ['NonRules'],
    topics: [],
    description: 'MTG meme card',
    priority: 0.95
  },
  {
    keyword: 'meme',
    intents: ['NonRules'],
    topics: [],
    priority: 0.9
  },
  {
    keyword: 'good card',
    intents: ['NonRules'],
    topics: [],
    priority: 0.8
  },
  {
    keyword: 'best card',
    intents: ['NonRules'],
    topics: [],
    priority: 0.8
  },
  {
    keyword: 'worst card',
    intents: ['NonRules'],
    topics: [],
    priority: 0.8
  },
  {
    keyword: 'joke',
    intents: ['NonRules'],
    topics: [],
    priority: 0.9
  },
  {
    keyword: 'lore',
    intents: ['NonRules'],
    topics: [],
    priority: 0.85
  },
  {
    keyword: 'story',
    intents: ['NonRules'],
    topics: [],
    priority: 0.8
  },
  {
    keyword: 'flavor',
    intents: ['NonRules'],
    topics: [],
    priority: 0.8
  },

  // =========================================================================
  // STATE-BASED ACTIONS
  // =========================================================================
  {
    keyword: 'state-based',
    intents: ['GeneralRules'],
    topics: ['state-based'],
    priority: 0.9
  },
  {
    keyword: 'sba',
    intents: ['GeneralRules'],
    topics: ['state-based'],
    priority: 0.9
  },
  {
    keyword: 'legend rule',
    intents: ['GeneralRules'],
    topics: ['state-based'],
    priority: 0.9
  },
  {
    keyword: 'legendary',
    intents: ['GeneralRules'],
    topics: ['state-based'],
    priority: 0.6
  },
  {
    keyword: 'lethal damage',
    intents: ['CombatResolution', 'GeneralRules'],
    topics: ['combat', 'state-based'],
    priority: 0.8
  },
  {
    keyword: '0 toughness',
    intents: ['GeneralRules'],
    topics: ['state-based'],
    priority: 0.85
  },

  // =========================================================================
  // LAYER SYSTEM
  // =========================================================================
  {
    keyword: 'layer',
    intents: ['GeneralRules', 'CardInteraction'],
    topics: ['layers', 'continuous'],
    priority: 0.85
  },
  {
    keyword: 'layers',
    intents: ['GeneralRules', 'CardInteraction'],
    topics: ['layers', 'continuous'],
    priority: 0.85
  },
  {
    keyword: 'how do layers work',
    intents: ['GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.95
  },
  {
    keyword: 'how layers work',
    intents: ['GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.95
  },
  {
    keyword: 'layer system',
    intents: ['GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.95
  },
  {
    keyword: 'phases of a turn',
    intents: ['GeneralRules'],
    topics: ['turn-structure'],
    priority: 0.95
  },
  {
    keyword: 'phases of turn',
    intents: ['GeneralRules'],
    topics: ['turn-structure'],
    priority: 0.95
  },
  {
    keyword: 'turn phases',
    intents: ['GeneralRules'],
    topics: ['turn-structure'],
    priority: 0.90
  },
  {
    keyword: 'layer system',
    intents: ['GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.95
  },
  {
    keyword: 'how do layers work',
    intents: ['GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.95
  },
  {
    keyword: 'timestamp',
    intents: ['CardInteraction', 'GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.8
  },
  {
    keyword: 'dependency',
    intents: ['CardInteraction', 'GeneralRules'],
    topics: ['layers', 'continuous'],
    priority: 0.85
  },

  // =========================================================================
  // MANA
  // =========================================================================
  {
    keyword: 'mana',
    intents: ['GeneralRules'],
    topics: ['mana'],
    priority: 0.6
  },
  {
    keyword: 'mana ability',
    intents: ['GeneralRules', 'StackTiming'],
    topics: ['mana', 'timing'],
    priority: 0.8
  },
  {
    keyword: 'tap for mana',
    intents: ['GeneralRules'],
    topics: ['mana'],
    priority: 0.75
  },

  // =========================================================================
  // COSTS
  // =========================================================================
  {
    keyword: 'additional cost',
    intents: ['GeneralRules'],
    topics: ['costs'],
    priority: 0.8
  },
  {
    keyword: 'alternative cost',
    intents: ['GeneralRules'],
    topics: ['costs'],
    priority: 0.8
  },
  {
    keyword: 'kicker',
    intents: ['KeywordRules'],
    topics: ['costs', 'keywords'],
    priority: 0.75
  },
  {
    keyword: 'overload',
    intents: ['KeywordRules'],
    topics: ['costs', 'keywords'],
    priority: 0.75
  }
];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Get hints for a given text
 */
export function getKeywordHints(text: string): KeywordHint[] {
  const lowerText = text.toLowerCase();
  const matches: KeywordHint[] = [];
  
  for (const hint of KEYWORD_HINTS) {
    if (lowerText.includes(hint.keyword.toLowerCase())) {
      matches.push(hint);
    }
  }
  
  // Sort by priority (highest first)
  return matches.sort((a, b) => (b.priority || 0.5) - (a.priority || 0.5));
}

/**
 * Get all unique topics from hints
 */
export function getTopicsFromHints(hints: KeywordHint[]): RuleTopic[] {
  const topics = new Set<RuleTopic>();
  for (const hint of hints) {
    for (const topic of hint.topics) {
      topics.add(topic);
    }
  }
  return Array.from(topics);
}

/**
 * Get all unique intent hints
 */
export function getIntentHintsFromKeywords(hints: KeywordHint[]): IntentKind[] {
  const intents = new Set<IntentKind>();
  for (const hint of hints) {
    for (const intent of hint.intents) {
      intents.add(intent);
    }
  }
  return Array.from(intents);
}

/**
 * Get hints that match specific intents
 */
export function getHintsForIntent(intent: IntentKind): KeywordHint[] {
  return KEYWORD_HINTS.filter(h => h.intents.includes(intent));
}
