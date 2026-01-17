/**
 * Intent Router
 * 
 * Deterministic router that:
 * 1. Refines the LLM's intent guess
 * 2. Uses cheap heuristics on raw question text
 * 3. Picks a final IntentKind with confidence
 * 
 * This sits between the LLM parser and the engine handlers.
 */

import {
  IntentKind,
  RoutedIntent,
  Keyword,
  ALL_KEYWORDS,
  FAMOUS_CARDS,
  normalizeKeyword
} from './intent-types.js';

// ============================================================================
// DETECTION WORD LISTS
// ============================================================================

const COMBAT_WORDS = [
  'block', 'blocked', 'blocking', 'blocks',
  'attack', 'attacks', 'attacking', 'attacker', 'attackers',
  'combat', 'combat damage', 'damage step',
  'declare attackers', 'declare blockers',
  'fights', 'fight', 'fighting'
];

const STACK_WORDS = [
  'respond', 'in response', 'response',
  'stack', 'priority', 'pass priority',
  'resolves', 'resolve', 'resolving',
  'trigger', 'triggered', 'triggers', 'triggered ability',
  'cast', 'casting', 'casts',
  'counter', 'countered', 'counterspell',
  'instant speed', 'sorcery speed'
];

const ZONE_WORDS = [
  'graveyard', 'exile', 'exiled', 'library', 'hand', 'battlefield',
  'instead', 'replacement', 'replaced',
  'dies', 'die', 'dying', 'death trigger',
  'goes to', 'leaves the battlefield', 'enters the battlefield',
  'etb', 'ltb', 'leaves play', 'enters play',
  'put into', 'moved to'
];

const GENERAL_RULES_WORDS = [
  'layer', 'layers', 'timestamp',
  'state-based', 'sba', 'sbas', 'state based action',
  'priority', 'active player', 'turn order',
  'phase', 'phases', 'step', 'steps',
  'upkeep', 'draw step', 'main phase', 'end step', 'cleanup',
  'beginning of combat', 'end of combat',
  'mana ability', 'mana abilities'
];

const NON_RULES_WORDS = [
  'deck', 'deckbuilding', 'sideboard',
  'meta', 'metagame', 'tier',
  'budget', 'expensive', 'cheap',
  'strategy', 'win rate', 'matchup',
  'best', 'worst', 'top', 'strongest'
];

// ============================================================================
// INTENT ROUTER CLASS
// ============================================================================

export class IntentRouter {
  /**
   * Route a question to the appropriate IntentKind
   */
  route(questionText: string, llmIntent?: any): RoutedIntent {
    const text = questionText.toLowerCase();
    
    // Extract information
    const foundKeywords = this.extractKeywords(text);
    const foundCardNames = this.extractCardNames(llmIntent, text);
    const mentionsCombat = this.detectCombat(text);
    const mentionsStack = this.detectStack(text);
    const mentionsZones = this.detectZones(text);
    const hasPowerToughness = this.detectPowerToughness(text);
    
    // Determine the kind
    const { kind, confidence, reason } = this.determineKind({
      text,
      foundKeywords,
      foundCardNames,
      mentionsCombat,
      mentionsStack,
      mentionsZones,
      hasPowerToughness,
      llmIntent
    });
    
    return {
      kind,
      text: questionText,
      foundKeywords,
      foundCardNames,
      mentionsCombat,
      mentionsStack,
      mentionsZones,
      hasPowerToughness,
      rawIntent: llmIntent,
      confidence,
      routingReason: reason
    };
  }
  
  // ============================================================================
  // EXTRACTION METHODS
  // ============================================================================
  
  /**
   * Extract keywords from text
   */
  private extractKeywords(text: string): string[] {
    const found: string[] = [];
    
    for (const kw of ALL_KEYWORDS) {
      if (text.includes(kw)) {
        found.push(kw);
      }
    }
    
    // Also check for "death touch" (space variant)
    if (text.includes('death touch') && !found.includes('deathtouch')) {
      found.push('deathtouch');
    }
    
    return found;
  }
  
  /**
   * Extract card names from LLM intent and/or text
   */
  private extractCardNames(llmIntent: any, text: string): string[] {
    const found: string[] = [];
    
    // Trust LLM's recognized card names if present
    if (llmIntent?.cardMentions && Array.isArray(llmIntent.cardMentions)) {
      for (const mention of llmIntent.cardMentions) {
        const name = mention.canonicalGuess || mention.rawText;
        if (name && typeof name === 'string' && name.length > 2) {
          found.push(name);
        }
      }
    }
    
    // Also check for famous cards in text
    for (const card of FAMOUS_CARDS) {
      const lowerCard = card.toLowerCase();
      if (text.includes(lowerCard) && !found.some(f => f.toLowerCase() === lowerCard)) {
        found.push(card);
      }
    }
    
    return found;
  }
  
  /**
   * Detect combat-related content
   */
  private detectCombat(text: string): boolean {
    return COMBAT_WORDS.some(w => text.includes(w));
  }
  
  /**
   * Detect stack/timing-related content
   */
  private detectStack(text: string): boolean {
    return STACK_WORDS.some(w => text.includes(w));
  }
  
  /**
   * Detect zone/replacement-related content
   */
  private detectZones(text: string): boolean {
    return ZONE_WORDS.some(w => text.includes(w));
  }
  
  /**
   * Detect power/toughness notation
   */
  private detectPowerToughness(text: string): boolean {
    return /\d+\/\d+/.test(text);
  }
  
  /**
   * Detect non-rules content
   */
  private detectNonRules(text: string): boolean {
    return NON_RULES_WORDS.some(w => text.includes(w));
  }
  
  /**
   * Detect general rules concepts
   */
  private detectGeneralRules(text: string): boolean {
    return GENERAL_RULES_WORDS.some(w => text.includes(w));
  }
  
  // ============================================================================
  // KIND DETERMINATION
  // ============================================================================
  
  /**
   * Determine the IntentKind using heuristics + LLM hint
   */
  private determineKind(ctx: {
    text: string;
    foundKeywords: string[];
    foundCardNames: string[];
    mentionsCombat: boolean;
    mentionsStack: boolean;
    mentionsZones: boolean;
    hasPowerToughness: boolean;
    llmIntent: any;
  }): { kind: IntentKind; confidence: number; reason: string } {
    
    const {
      text,
      foundKeywords,
      foundCardNames,
      mentionsCombat,
      mentionsStack,
      mentionsZones,
      hasPowerToughness
    } = ctx;
    
    // Priority 1: NonRules (deck building, strategy)
    if (this.detectNonRules(text) && !mentionsCombat && foundKeywords.length === 0) {
      return {
        kind: 'NonRules',
        confidence: 0.8,
        reason: 'Detected non-rules content (deckbuilding/strategy)'
      };
    }
    
    // Priority 2: CardInteraction (2+ card names)
    if (foundCardNames.length >= 2) {
      return {
        kind: 'CardInteraction',
        confidence: 0.9,
        reason: `Found ${foundCardNames.length} card names: ${foundCardNames.join(', ')}`
      };
    }
    
    // Priority 3: StackTiming (respond / stack / priority)
    if (mentionsStack && !mentionsCombat) {
      return {
        kind: 'StackTiming',
        confidence: 0.85,
        reason: 'Detected stack/timing language'
      };
    }
    
    // Priority 4: ZoneReplacement (RIP vs Dredge style)
    if (mentionsZones && /instead|replacement|dies|exile/.test(text)) {
      return {
        kind: 'ZoneReplacement',
        confidence: 0.85,
        reason: 'Detected zone replacement language'
      };
    }
    
    // Priority 5: CombatResolution (combat + P/T or card names)
    if (mentionsCombat && (hasPowerToughness || foundCardNames.length >= 1)) {
      return {
        kind: 'CombatResolution',
        confidence: 0.9,
        reason: 'Combat scenario with creatures identified'
      };
    }
    
    // Priority 6: CardRules (1 card name, no obvious interaction)
    if (foundCardNames.length === 1 && !mentionsCombat && !mentionsStack) {
      return {
        kind: 'CardRules',
        confidence: 0.85,
        reason: `Single card question about ${foundCardNames[0]}`
      };
    }
    
    // Priority 7: KeywordRules (keywords but no concrete scenario)
    if (foundKeywords.length >= 1 && !hasPowerToughness && foundCardNames.length === 0) {
      return {
        kind: 'KeywordRules',
        confidence: 0.9,
        reason: `Keyword question about: ${foundKeywords.join(', ')}`
      };
    }
    
    // Priority 8: GeneralRules (layers, SBAs, priority, phases)
    if (this.detectGeneralRules(text)) {
      return {
        kind: 'GeneralRules',
        confidence: 0.8,
        reason: 'Detected general rules concepts'
      };
    }
    
    // Priority 9: Combat with just keywords (no P/T)
    // This catches "does deathtouch kill indestructible" without P/T
    if (foundKeywords.length >= 2 && this.isKeywordInteractionQuestion(text)) {
      return {
        kind: 'KeywordRules',
        confidence: 0.85,
        reason: `Keyword interaction question: ${foundKeywords.join(' vs ')}`
      };
    }
    
    // Priority 10: Combat mentioned but no details
    if (mentionsCombat) {
      return {
        kind: 'CombatResolution',
        confidence: 0.6,
        reason: 'Combat mentioned but lacking creature details'
      };
    }
    
    // Priority 11: Use LLM suggestion if available
    const llmKind = ctx.llmIntent?.kind as IntentKind | undefined;
    if (llmKind && this.isValidIntentKind(llmKind)) {
      return {
        kind: llmKind,
        confidence: 0.7,
        reason: 'Using LLM intent suggestion'
      };
    }
    
    // Default: GeneralRules
    return {
      kind: 'GeneralRules',
      confidence: 0.5,
      reason: 'Default fallback to GeneralRules'
    };
  }
  
  /**
   * Check if this looks like a keyword interaction question
   */
  private isKeywordInteractionQuestion(text: string): boolean {
    const patterns = [
      /does .+ (?:beat|kill|stop|work against|affect)/,
      /can .+ (?:block|be blocked|die|survive)/,
      /if .+ has .+ and .+ has/,
      /.+ vs .+/,
      /.+ against .+/,
      /what happens (?:when|if) .+ (?:and|with) .+/
    ];
    
    return patterns.some(p => p.test(text));
  }
  
  /**
   * Validate that a kind is valid
   */
  private isValidIntentKind(kind: any): kind is IntentKind {
    const validKinds: IntentKind[] = [
      'CombatResolution',
      'KeywordRules',
      'CardRules',
      'CardInteraction',
      'StackTiming',
      'ZoneReplacement',
      'GeneralRules',
      'NonRules'
    ];
    return validKinds.includes(kind);
  }
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const intentRouter = new IntentRouter();
