/**
 * Keyword Interaction Brain
 * 
 * Handles "does X beat Y?" style questions about keyword interactions.
 * Uses a pre-built map of common keyword interactions with proper CR citations.
 * 
 * This fixes questions like:
 * - "does deathtouch kill indestructible?"
 * - "can flying be blocked by a 4/4?"
 * - "does first strike beat deathtouch?"
 */

import {
  Keyword,
  InteractionContext,
  KeywordInteractionKey,
  KeywordInteractionEntry,
  RoutedIntent,
  makeInteractionKey,
  normalizeKeywords
} from './intent-types.js';
import { EngineResponse } from './types.js';

// ============================================================================
// INTERACTION MAP
// ============================================================================

const INTERACTIONS: Record<string, KeywordInteractionEntry> = {
  // ============================================================================
  // DEATHTOUCH INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['deathtouch', 'indestructible'], context: 'combatDamage' })]: {
    shortAnswer: 'No. A creature with indestructible does not die from deathtouch damage.',
    explanation: [
      'Deathtouch makes any amount of damage from that source lethal.',
      'However, indestructible prevents the creature from being destroyed by damage or effects that say "destroy".',
      'State-based actions see lethal damage, but destruction is prevented, so the creature stays on the battlefield.',
      'The indestructible creature still takes the damage (it\'s marked on the creature), it just doesn\'t die from it.'
    ],
    citations: [
      { rule: 'CR 702.2b', note: 'Deathtouch makes damage from the source lethal.' },
      { rule: 'CR 702.12b', note: 'Indestructible prevents destruction from damage and "destroy" effects.' },
      { rule: 'CR 704.5h', note: 'Creatures with lethal damage are destroyed as a state-based action (but indestructible prevents this).' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['deathtouch', 'indestructible'], context: 'generic' })]: {
    shortAnswer: 'No. Indestructible creatures cannot be destroyed by deathtouch.',
    explanation: [
      'Deathtouch makes any amount of damage lethal, but indestructible prevents destruction.',
      'The creature survives because it can\'t be destroyed by damage or "destroy" effects.'
    ],
    citations: [
      { rule: 'CR 702.2', note: 'Deathtouch' },
      { rule: 'CR 702.12', note: 'Indestructible' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['deathtouch', 'first strike'], context: 'combatDamage' })]: {
    shortAnswer: 'A creature with first strike and deathtouch can kill the other creature before it deals damage (if the other lacks first strike).',
    explanation: [
      'First strike creatures deal combat damage in the first combat damage step.',
      'If a first strike creature has deathtouch, it deals lethal damage in that first step.',
      'The opposing creature dies before the regular combat damage step, so it never deals its damage.',
      'However, if BOTH creatures have first strike, they deal damage simultaneously and both may die.'
    ],
    citations: [
      { rule: 'CR 702.7', note: 'First strike damage happens in a separate, earlier combat damage step.' },
      { rule: 'CR 702.2', note: 'Deathtouch makes any damage lethal.' },
      { rule: 'CR 510.4', note: 'If any creatures have first strike, there are two combat damage steps.' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['deathtouch', 'trample'], context: 'combatDamage' })]: {
    shortAnswer: 'A creature with deathtouch and trample only needs to assign 1 damage to each blocker (lethal due to deathtouch), and the rest tramples through.',
    explanation: [
      'Trample requires assigning lethal damage to all blockers before assigning damage to the player.',
      'Deathtouch makes 1 damage lethal.',
      'Therefore, a 10/10 with deathtouch and trample blocked by three creatures only needs to assign 1 damage to each (3 total), and 7 tramples to the player.'
    ],
    citations: [
      { rule: 'CR 702.19c', note: 'Trample considers deathtouch when determining lethal damage.' },
      { rule: 'CR 702.2', note: 'Deathtouch makes any nonzero amount of damage lethal.' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['deathtouch', 'lifelink'], context: 'combatDamage' })]: {
    shortAnswer: 'Deathtouch and lifelink work independently. The creature deals lethal damage AND its controller gains life.',
    explanation: [
      'Deathtouch makes any damage from the source lethal to creatures.',
      'Lifelink causes the controller to gain life equal to the damage dealt.',
      'Both abilities function simultaneously on the same damage event.',
      'For example, a 1/1 with deathtouch and lifelink deals 1 lethal damage and gains 1 life.'
    ],
    citations: [
      { rule: 'CR 702.2', note: 'Deathtouch' },
      { rule: 'CR 702.15', note: 'Lifelink' }
    ]
  },
  
  // ============================================================================
  // FLYING INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['flying'], context: 'blocking' })]: {
    shortAnswer: 'A creature with flying can only be blocked by creatures with flying or reach.',
    explanation: [
      'Flying is an evasion ability.',
      'A creature with flying can\'t be blocked except by creatures with flying and/or reach.',
      'Power/toughness (like being a 4/4) doesn\'t matter for this restriction.',
      'The blocking creature must have flying OR reach to legally block a flyer.'
    ],
    citations: [
      { rule: 'CR 702.9b', note: 'Flying restricts which creatures can block.' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['flying', 'reach'], context: 'blocking' })]: {
    shortAnswer: 'Yes. A creature with reach can block a creature with flying.',
    explanation: [
      'Reach is an ability that allows a creature to block creatures with flying.',
      'A creature with reach doesn\'t need flying itself; reach alone is enough to block flyers.',
      'This is reach\'s entire purpose.'
    ],
    citations: [
      { rule: 'CR 702.17b', note: 'Creatures with reach can block creatures with flying.' }
    ]
  },
  
  // ============================================================================
  // FIRST STRIKE / DOUBLE STRIKE INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['first strike', 'double strike'], context: 'combatDamage' })]: {
    shortAnswer: 'Double strike includes first strike. Both deal damage in the first combat damage step, then double strike deals again in the regular step.',
    explanation: [
      'First strike deals damage only in the first combat damage step.',
      'Double strike deals damage in BOTH the first strike step AND the regular combat damage step.',
      'If a first strike creature faces a double strike creature, they trade in the first step, but the double strike creature also deals damage again if it survives.'
    ],
    citations: [
      { rule: 'CR 702.4', note: 'Double strike deals combat damage twice.' },
      { rule: 'CR 702.7', note: 'First strike deals combat damage in the first combat damage step.' },
      { rule: 'CR 510.4', note: 'Two combat damage steps exist when any creature has first strike or double strike.' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['first strike'], context: 'combatDamage' })]: {
    shortAnswer: 'A creature with first strike deals its combat damage before creatures without first strike.',
    explanation: [
      'When any creature in combat has first strike (or double strike), combat damage happens in two steps.',
      'First, creatures with first strike deal their damage.',
      'Then, if any creatures survived, creatures without first strike deal their damage.',
      'This means a first strike creature can kill an attacker or blocker before that creature can deal damage back.'
    ],
    citations: [
      { rule: 'CR 702.7', note: 'First strike' },
      { rule: 'CR 510.4', note: 'Two combat damage steps when first strike is involved.' }
    ]
  },
  
  // ============================================================================
  // HEXPROOF / SHROUD INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['hexproof'], context: 'targeting' })]: {
    shortAnswer: 'Hexproof prevents opponents from targeting the permanent, but not the controller.',
    explanation: [
      'A permanent with hexproof can\'t be the target of spells or abilities your opponents control.',
      'The controller CAN still target their own hexproof permanent.',
      'Board wipes and effects that don\'t target still affect hexproof creatures.'
    ],
    citations: [
      { rule: 'CR 702.11', note: 'Hexproof' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['shroud'], context: 'targeting' })]: {
    shortAnswer: 'Shroud prevents ALL targeting, including by its controller.',
    explanation: [
      'A permanent with shroud can\'t be the target of spells or abilities.',
      'Unlike hexproof, this includes the controller\'s own spells and abilities.',
      'Board wipes and effects that don\'t target still affect shroud creatures.'
    ],
    citations: [
      { rule: 'CR 702.18', note: 'Shroud' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['hexproof', 'shroud'], context: 'targeting' })]: {
    shortAnswer: 'Both prevent opponents from targeting. Shroud also prevents the controller from targeting.',
    explanation: [
      'Hexproof: Opponents can\'t target, but you can target your own.',
      'Shroud: Nobody can target, including you.',
      'Having both doesn\'t really change anything over just shroud.'
    ],
    citations: [
      { rule: 'CR 702.11', note: 'Hexproof' },
      { rule: 'CR 702.18', note: 'Shroud' }
    ]
  },
  
  // ============================================================================
  // TRAMPLE INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['trample'], context: 'combatDamage' })]: {
    shortAnswer: 'Trample allows excess damage to be dealt to the defending player after assigning lethal damage to blockers.',
    explanation: [
      'When a creature with trample is blocked, it must assign lethal damage to all blockers.',
      'Any remaining damage can be assigned to the defending player or planeswalker.',
      'Lethal damage is normally equal to the blocker\'s toughness, but deathtouch makes it 1.'
    ],
    citations: [
      { rule: 'CR 702.19', note: 'Trample' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['trample', 'indestructible'], context: 'combatDamage' })]: {
    shortAnswer: 'Trample still assigns lethal damage to an indestructible blocker, then the rest goes to the player.',
    explanation: [
      'Indestructible doesn\'t change what "lethal damage" means for trample calculations.',
      'The trampling creature must still assign damage equal to the blocker\'s toughness.',
      'The blocker survives (because it\'s indestructible), but the rest of the damage still tramples through.'
    ],
    citations: [
      { rule: 'CR 702.19', note: 'Trample' },
      { rule: 'CR 702.12', note: 'Indestructible' }
    ]
  },
  
  // ============================================================================
  // PROTECTION INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['protection'], context: 'generic' })]: {
    shortAnswer: 'Protection prevents Damage, Enchanting/Equipping, Blocking, and Targeting (DEBT) from sources with the specified quality.',
    explanation: [
      'D - Damage from sources with that quality is prevented.',
      'E - Can\'t be Enchanted or Equipped by permanents with that quality.',
      'B - Can\'t be Blocked by creatures with that quality.',
      'T - Can\'t be Targeted by spells or abilities from sources with that quality.',
      'Protection does NOT prevent board wipes, sacrifice effects, or other non-DEBT effects.'
    ],
    citations: [
      { rule: 'CR 702.16', note: 'Protection' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['protection', 'deathtouch'], context: 'combatDamage' })]: {
    shortAnswer: 'Protection from a color/type prevents all damage from deathtouch creatures with that quality.',
    explanation: [
      'Protection prevents damage from sources with the specified quality.',
      'If a creature has protection from black, a black creature with deathtouch deals 0 damage to it.',
      'Zero damage is not lethal, so the protected creature survives.'
    ],
    citations: [
      { rule: 'CR 702.16', note: 'Protection prevents damage.' },
      { rule: 'CR 702.2', note: 'Deathtouch only matters if damage is actually dealt.' }
    ]
  },
  
  // ============================================================================
  // MENACE INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['menace'], context: 'blocking' })]: {
    shortAnswer: 'A creature with menace can only be blocked by two or more creatures.',
    explanation: [
      'Menace is an evasion ability that requires multiple blockers.',
      'If the defending player can\'t assign at least two creatures to block, they can\'t block at all.',
      'This makes menace creatures harder to block profitably.'
    ],
    citations: [
      { rule: 'CR 702.110', note: 'Menace' }
    ]
  },
  
  // ============================================================================
  // VIGILANCE INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['vigilance'], context: 'combatDamage' })]: {
    shortAnswer: 'Vigilance means the creature doesn\'t tap when attacking.',
    explanation: [
      'Normally, attacking causes a creature to tap.',
      'A creature with vigilance doesn\'t tap when declared as an attacker.',
      'This means it can still block on the opponent\'s turn, or use tap abilities.'
    ],
    citations: [
      { rule: 'CR 702.20', note: 'Vigilance' }
    ]
  },
  
  // ============================================================================
  // LIFELINK INTERACTIONS
  // ============================================================================
  
  [makeInteractionKey({ keywords: ['lifelink'], context: 'combatDamage' })]: {
    shortAnswer: 'Damage dealt by a source with lifelink causes its controller to gain that much life.',
    explanation: [
      'Lifelink works on all damage dealt by the source, not just combat damage.',
      'The life gain happens as the damage is dealt, not as a triggered ability.',
      'Multiple instances of lifelink are redundant; you only gain life once per damage event.'
    ],
    citations: [
      { rule: 'CR 702.15', note: 'Lifelink' }
    ]
  },
  
  [makeInteractionKey({ keywords: ['lifelink', 'trample'], context: 'combatDamage' })]: {
    shortAnswer: 'You gain life from ALL damage dealt, including trample damage to the player.',
    explanation: [
      'If a 6/6 with lifelink and trample is blocked by a 2/2, it assigns 2 to the blocker and 4 to the player.',
      'You gain 6 life total (all damage dealt by the creature).'
    ],
    citations: [
      { rule: 'CR 702.15', note: 'Lifelink' },
      { rule: 'CR 702.19', note: 'Trample' }
    ]
  }
};

// ============================================================================
// KEYWORD INTERACTION BRAIN CLASS
// ============================================================================

export class KeywordInteractionBrain {
  /**
   * Try to answer a keyword interaction question
   * Returns EngineResponse if it can answer, null otherwise
   */
  tryAnswer(intent: RoutedIntent): EngineResponse | null {
    const keywords = normalizeKeywords(intent.foundKeywords);
    
    if (keywords.length === 0) {
      return null;
    }
    
    // Infer the context from the question text
    const context = this.inferContext(intent.text, keywords);
    
    // Try to find an exact match
    let entry = this.findEntry(keywords, context);
    
    // If no exact match, try generic context
    if (!entry && context !== 'generic') {
      entry = this.findEntry(keywords, 'generic');
    }
    
    // If still no match but we have 1 keyword, try single-keyword entries
    if (!entry && keywords.length === 1) {
      entry = this.findEntry(keywords, context) || this.findEntry(keywords, 'generic');
    }
    
    if (!entry) {
      return null;
    }
    
    return {
      success: true,
      answer: entry.shortAnswer,
      explanation: entry.explanation,
      citations: entry.citations.map(c => ({
        rule: c.rule,
        text: c.note || '',
        relevance: 'primary' as const
      })),
      trace: [`KeywordInteractionBrain answered: ${keywords.join(' + ')} in ${context} context`]
    };
  }
  
  /**
   * Find an entry for the given keywords and context
   */
  private findEntry(keywords: Keyword[], context: InteractionContext): KeywordInteractionEntry | null {
    const key = makeInteractionKey({ keywords, context });
    return INTERACTIONS[key] || null;
  }
  
  /**
   * Infer the interaction context from question text
   */
  private inferContext(text: string, keywords: Keyword[]): InteractionContext {
    const lc = text.toLowerCase();
    
    // Check for specific context patterns
    if (/die|dies|kill|kills|killed|combat damage|deals? damage|lethal/.test(lc)) {
      return 'combatDamage';
    }
    
    if (/block|blocked|blocking|blocks|can.+block/.test(lc)) {
      return 'blocking';
    }
    
    if (/target|targets|targeting|can.+target|spell|ability/.test(lc)) {
      return 'targeting';
    }
    
    if (/destroy|destroys|destroyed|wrath|board wipe/.test(lc)) {
      return 'destroyEffect';
    }
    
    if (/instead|replacement|replaced|would/.test(lc)) {
      return 'replacement';
    }
    
    return 'generic';
  }
  
  /**
   * Check if this brain can handle a question (without answering it)
   */
  canHandle(intent: RoutedIntent): boolean {
    const keywords = normalizeKeywords(intent.foundKeywords);
    if (keywords.length === 0) return false;
    
    const context = this.inferContext(intent.text, keywords);
    
    // Check if we have an entry for this combo
    const exactMatch = this.findEntry(keywords, context);
    const genericMatch = this.findEntry(keywords, 'generic');
    
    return exactMatch !== null || genericMatch !== null;
  }
  
  /**
   * Get all available keyword interactions (for debugging)
   */
  getAvailableInteractions(): string[] {
    return Object.keys(INTERACTIONS);
  }
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const keywordBrain = new KeywordInteractionBrain();
