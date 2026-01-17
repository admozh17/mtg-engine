/**
 * Verb-Based Intent Detector
 * 
 * CD20: Pattern-based classification that doesn't require LLM to know card effects.
 * 
 * Philosophy:
 * - Classify based on VERBS and STRUCTURAL PATTERNS, not card knowledge
 * - Card names map to DOMAINS, not effects (we don't care WHAT they do)
 * - LLM classifies question structure; dictionary handles card → domain mapping
 * 
 * Example: "What happens when a 5/5 blocks a 2/2 with Humility in play?"
 * - Structural signals: "blocks" (combat verb), "5/5", "2/2" (P/T pattern)
 * - Card signal: "Humility" → maps to [CardInteraction] domain
 * - Result: CombatResolution + CardInteraction (without knowing what Humility does)
 */

import { IntentKind } from '../core/types.js';
import { EXPANDED_CARD_DICTIONARY } from './expanded-card-dictionary.js';

// ============================================================================
// TYPES
// ============================================================================

export interface VerbSignal {
  verb: string;
  domain: IntentKind;
  weight: number;
  patterns: RegExp[];
}

export interface StructuralSignal {
  name: string;
  domain: IntentKind;
  weight: number;
  pattern: RegExp;
}

export interface DetectedVerbs {
  verbs: string[];
  domains: Map<IntentKind, number>;
}

export interface DetectedStructure {
  patterns: string[];
  domains: Map<IntentKind, number>;
}

export interface VerbBasedClassification {
  /** Detected verb-based signals */
  verbSignals: DetectedVerbs;
  
  /** Detected structural patterns */
  structuralSignals: DetectedStructure;
  
  /** Card domain mappings (from dictionary) */
  cardDomains: Map<IntentKind, string[]>;
  
  /** Combined domain scores */
  domainScores: Map<IntentKind, number>;
  
  /** Recommended intents (sorted by score) */
  recommendedIntents: Array<{ intent: IntentKind; score: number; sources: string[] }>;
  
  /** Is this likely a compound query? */
  isCompound: boolean;
  
  /** Suggested execution order */
  executionOrder: IntentKind[];
}

// ============================================================================
// VERB SIGNALS - What ACTION is being asked about?
// ============================================================================

/**
 * Verbs that signal specific rule domains.
 * These are action words that indicate what the question is about.
 */
export const VERB_SIGNALS: VerbSignal[] = [
  // Combat verbs → CombatResolution
  {
    verb: 'block',
    domain: 'CombatResolution',
    weight: 0.9,
    patterns: [/\bblocks?\b/i, /\bblocking\b/i, /\bblocked\b/i, /\bblocker\b/i]
  },
  {
    verb: 'attack',
    domain: 'CombatResolution',
    weight: 0.9,
    patterns: [/\battacks?\b/i, /\battacking\b/i, /\battacker\b/i, /\bis\s+attacking\b/i]
  },
  {
    verb: 'deal damage',
    domain: 'CombatResolution',
    weight: 0.85,
    patterns: [/\bdeal(?:s|ing)?\s+(?:\d+\s+)?damage\b/i, /\bdamage\s+(?:is\s+)?dealt\b/i]
  },
  {
    verb: 'combat damage',
    domain: 'CombatResolution',
    weight: 0.9,
    patterns: [/\bcombat\s+damage\b/i]
  },
  {
    verb: 'fight',
    domain: 'CombatResolution',
    weight: 0.9,
    patterns: [/\bfights?\b/i, /\bfighting\b/i]
  },
  {
    verb: 'assign damage',
    domain: 'CombatResolution',
    weight: 0.95,
    patterns: [/\bassign(?:s|ing)?\s+damage\b/i, /\bdamage\s+assignment\b/i, /\bassigns\s+damage\b/i]
  },
  
  // Stack/Timing verbs → StackTiming
  {
    verb: 'respond',
    domain: 'StackTiming',
    weight: 0.95,
    patterns: [/\brespond\b/i, /\bin\s+response\b/i, /\bresponding\b/i]
  },
  {
    verb: 'resolve',
    domain: 'StackTiming',
    weight: 0.85,
    patterns: [/\bresolves?\b/i, /\bresolving\b/i, /\bresolution\b/i]
  },
  {
    verb: 'counter',
    domain: 'StackTiming',
    weight: 0.9,
    patterns: [/\bcounter(?:s|ed|ing)?\b/i, /\bcounterspell\b/i]
  },
  {
    verb: 'fizzle',
    domain: 'StackTiming',
    weight: 0.95,
    patterns: [/\bfizzle[sd]?\b/i]
  },
  {
    verb: 'hold priority',
    domain: 'StackTiming',
    weight: 0.95,
    patterns: [/\bhold(?:ing)?\s+priority\b/i, /\bpriority\b/i]
  },
  {
    verb: 'cast',
    domain: 'StackTiming',
    weight: 0.6,
    patterns: [/\bcasts?\b/i, /\bcasting\b/i]
  },
  {
    verb: 'bolt',
    domain: 'StackTiming',
    weight: 0.7,
    patterns: [/\bbolt(?:s|ed|ing)?\b/i]
  },
  {
    verb: 'stack empty',
    domain: 'StackTiming',
    weight: 0.9,
    patterns: [/\bstack\s+empty\b/i, /\bempty\s+stack\b/i]
  },
  {
    verb: 'activate',
    domain: 'StackTiming',
    weight: 0.6,
    patterns: [/\bactivate[sd]?\b/i, /\bactivating\b/i, /\bactivation\b/i]
  },
  
  // Zone verbs → ZoneReplacement
  {
    verb: 'exile',
    domain: 'ZoneReplacement',
    weight: 0.85,
    patterns: [/\bexile[sd]?\b/i, /\bexiling\b/i]
  },
  {
    verb: 'die',
    domain: 'ZoneReplacement',
    weight: 0.8,
    patterns: [/\bdies?\b/i, /\bdying\b/i, /\bdied\b/i, /\bdeath\b/i]
  },
  {
    verb: 'return',
    domain: 'ZoneReplacement',
    weight: 0.7,
    patterns: [/\breturn(?:s|ed|ing)?\b/i, /\breturned?\s+to\b/i]
  },
  {
    verb: 'blink',
    domain: 'ZoneReplacement',
    weight: 0.95,
    patterns: [/\bblink(?:s|ed|ing)?\b/i, /\bflicker(?:s|ed|ing)?\b/i]
  },
  {
    verb: 'enter',
    domain: 'ZoneReplacement',
    weight: 0.75,
    patterns: [/\benter(?:s|ed|ing)?\b/i, /\betb\b/i, /\benters?\s+the\s+battlefield\b/i]
  },
  {
    verb: 'leave',
    domain: 'ZoneReplacement',
    weight: 0.75,
    patterns: [/\bleave(?:s|d)?\b/i, /\bleaving\b/i, /\bltb\b/i]
  },
  {
    verb: 'sacrifice',
    domain: 'ZoneReplacement',
    weight: 0.7,
    patterns: [/\bsacrifice[sd]?\b/i, /\bsacrificing\b/i, /\bsac\b/i]
  },
  {
    verb: 'discard',
    domain: 'ZoneReplacement',
    weight: 0.65,
    patterns: [/\bdiscard(?:s|ed|ing)?\b/i]
  },
  {
    verb: 'mill',
    domain: 'ZoneReplacement',
    weight: 0.7,
    patterns: [/\bmill(?:s|ed|ing)?\b/i]
  },
  
  // Trigger verbs → ZoneReplacement (triggers are zone-related) or StackTiming
  {
    verb: 'trigger',
    domain: 'ZoneReplacement',
    weight: 0.8,
    patterns: [/\btrigger(?:s|ed|ing)?\b/i, /\btriggered\s+ability\b/i]
  },
  
  // Replacement verbs → ZoneReplacement
  {
    verb: 'instead',
    domain: 'ZoneReplacement',
    weight: 0.95,
    patterns: [/\binstead\b/i, /\breplacement\b/i, /\breplaces?\b/i]
  },
  
  // Targeting verbs → Could be StackTiming or GeneralRules
  {
    verb: 'target',
    domain: 'StackTiming',
    weight: 0.6,
    patterns: [/\btarget(?:s|ed|ing)?\b/i]
  },
  
  // Copying verbs → CardInteraction
  {
    verb: 'copy',
    domain: 'CardInteraction',
    weight: 0.8,
    patterns: [/\bcop(?:y|ies|ied|ying)\b/i, /\bclone[sd]?\b/i]
  },
  
  // Generic interaction verbs → CardInteraction
  {
    verb: 'interact',
    domain: 'CardInteraction',
    weight: 0.85,
    patterns: [/\binteract(?:s|ion|ing)?\b/i, /\bwork(?:s)?\s+with\b/i, /\bwork(?:s)?\s+together\b/i]
  },
  {
    verb: 'affect',
    domain: 'CardInteraction',
    weight: 0.7,
    patterns: [/\baffect(?:s|ed|ing)?\b/i, /\bappl(?:y|ies)\b/i]
  }
];

// ============================================================================
// STRUCTURAL SIGNALS - What PATTERNS indicate the domain?
// ============================================================================

/**
 * Structural patterns in the question that indicate domains.
 * These are syntax patterns, not semantic understanding.
 */
export const STRUCTURAL_SIGNALS: StructuralSignal[] = [
  // P/T pattern → CombatResolution
  {
    name: 'power-toughness',
    domain: 'CombatResolution',
    weight: 0.85,
    pattern: /\b\d+\/\d+\b/
  },
  
  // P/T + blocked pattern → CombatResolution (strong signal)
  {
    name: 'pt-blocked',
    domain: 'CombatResolution',
    weight: 0.95,
    pattern: /\b\d+\/\d+.*\bblocked\b/i
  },
  
  // Keywords + P/T pattern → KeywordRules + CombatResolution
  {
    name: 'keyword-with-pt',
    domain: 'KeywordRules',
    weight: 0.8,
    pattern: /\b(trample|deathtouch|first\s+strike|double\s+strike|lifelink|flying|reach|vigilance|menace|haste|hexproof|shroud|protection|indestructible|ward|persist|undying)\b.*\b\d+\/\d+\b/i
  },
  
  // P/T + keyword pattern → CombatResolution + KeywordRules
  {
    name: 'pt-with-keyword',
    domain: 'CombatResolution',
    weight: 0.85,
    pattern: /\b\d+\/\d+.*\b(trample|deathtouch|first\s+strike|double\s+strike|lifelink|flying|reach|vigilance|menace|haste|hexproof|shroud|protection|indestructible|ward|persist|undying)\b/i
  },
  
  // "when X, Y" pattern → ZoneReplacement (trigger)
  {
    name: 'when-clause',
    domain: 'ZoneReplacement',
    weight: 0.7,
    pattern: /\bwhen(?:ever)?\s+\w+/i
  },
  
  // "if X would Y" → ZoneReplacement (replacement)
  {
    name: 'would-clause',
    domain: 'ZoneReplacement',
    weight: 0.85,
    pattern: /\bif\s+\w+\s+would\b/i
  },
  
  // "X and Y" with two card names → CardInteraction
  {
    name: 'card-conjunction',
    domain: 'CardInteraction',
    weight: 0.6,
    pattern: /\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s+and\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/
  },
  
  // "before/after X resolves" → StackTiming
  {
    name: 'timing-clause',
    domain: 'StackTiming',
    weight: 0.9,
    pattern: /\b(?:before|after)\s+\w+\s+resolves?\b/i
  },
  
  // Stack empty pattern → StackTiming
  {
    name: 'stack-empty',
    domain: 'StackTiming',
    weight: 0.9,
    pattern: /\bstack\s+empty\b/i
  },
  
  // Keyword comparison pattern → KeywordRules
  {
    name: 'keyword-comparison',
    domain: 'KeywordRules',
    weight: 0.8,
    pattern: /\b\w+\s+(?:vs|versus|compared\s+to|compared\s+with)\s+\w+\b/i
  },
  
  // Direct keyword mentions → KeywordRules
  {
    name: 'keyword-mention',
    domain: 'KeywordRules',
    weight: 0.75,
    pattern: /\b(trample|deathtouch|first\s+strike|double\s+strike|lifelink|flying|reach|vigilance|menace|haste|hexproof|shroud|protection|indestructible|ward|persist|undying|banding|bushido|cascade|dredge|exalted|extort|flashback|haste|infect|intimidate|landwalk|prowess|regenerate|skulk|soulshift|splice|storm|sunburst|suspend|transmute|unearth|wither)\b/i
  },
  
  // "in play" / "on the battlefield" → Could be CardInteraction
  {
    name: 'battlefield-reference',
    domain: 'CardInteraction',
    weight: 0.5,
    pattern: /\b(?:in\s+play|on\s+the\s+battlefield|out)\b/i
  },
  
  // "first" / "second" / "order" → StackTiming or CombatResolution
  {
    name: 'ordering-reference',
    domain: 'StackTiming',
    weight: 0.6,
    pattern: /\b(?:first|second|order|which\s+happens?\s+first)\b/i
  },
  
  // Layer keywords → CardInteraction
  {
    name: 'layer-reference',
    domain: 'CardInteraction',
    weight: 0.95,
    pattern: /\b(?:layer|timestamp|dependency|continuous\s+effect)\b/i
  },
  
  // State-based action reference → GeneralRules
  {
    name: 'sba-reference',
    domain: 'GeneralRules',
    weight: 0.9,
    pattern: /\b(?:state-?based|sba|legend\s+rule|704)\b/i
  },
  
  // How does X work → Single domain questions
  {
    name: 'how-works',
    domain: 'KeywordRules',
    weight: 0.7,
    pattern: /\bhow\s+does?\s+\w+\s+work\b/i
  },
  
  // "what is" / "explain" → Could be KeywordRules or GeneralRules
  {
    name: 'explanation-request',
    domain: 'GeneralRules',
    weight: 0.5,
    pattern: /\b(?:what\s+is|explain|define)\b/i
  }
];

// ============================================================================
// CARD DOMAIN DICTIONARY - Maps cards to domains (NOT effects!)
// ============================================================================

/**
 * Card → Domain mapping.
 * 
 * IMPORTANT: This does NOT describe what cards do!
 * It only maps cards to the rule domains they're associated with.
 * 
 * The LLM doesn't need to know that Humility "sets P/T to 1/1 and removes abilities".
 * It only needs to know that when Humility is mentioned, the CardInteraction domain is relevant.
 * 
 * This dictionary is expanded from our card database (CARD_EXPLANATIONS and CARD_INTERACTIONS).
 * 
 * To expand the dictionary, run: npm run expand-dictionary
 */
export const CARD_DOMAIN_DICTIONARY: Record<string, IntentKind[]> = {
  // Layer/Continuous Effect cards → CardInteraction
  'humility': ['CardInteraction'],
  'opalescence': ['CardInteraction'],
  'blood moon': ['CardInteraction'],
  'urborg': ['CardInteraction'],
  'urborg, tomb of yawgmoth': ['CardInteraction'],
  'dress down': ['CardInteraction'],
  'godhead of awe': ['CardInteraction'],
  'painter\'s servant': ['CardInteraction'],
  'enchanted evening': ['CardInteraction'],
  'mycosynth lattice': ['CardInteraction'],
  'overwhelming splendor': ['CardInteraction'],
  'yixlid jailer': ['CardInteraction'],
  'living plane': ['CardInteraction'],
  'kormus bell': ['CardInteraction'],
  'life and limb': ['CardInteraction'],
  
  // Replacement effect cards → ZoneReplacement
  'rest in peace': ['ZoneReplacement'],
  'leyline of the void': ['ZoneReplacement'],
  'grafdigger\'s cage': ['ZoneReplacement'],
  'yawgmoth\'s will': ['ZoneReplacement'],
  'underworld breach': ['ZoneReplacement'],
  'anafenza': ['ZoneReplacement'],
  'anafenza, the foremost': ['ZoneReplacement'],
  'dauthi voidwalker': ['ZoneReplacement'],
  'planar void': ['ZoneReplacement'],
  'samurai of the pale curtain': ['ZoneReplacement'],
  'wheel of sun and moon': ['ZoneReplacement'],
  'dryad of the ilysian grove': ['CardInteraction'], // From CARD_INTERACTIONS
  'iona': ['CardInteraction'], // From CARD_INTERACTIONS (Painter's Servant + Iona)
  'dredge': ['ZoneReplacement'], // From CARD_INTERACTIONS (Rest in Peace + Dredge)
  
  // Trigger-heavy cards → ZoneReplacement (trigger domain)
  'blood artist': ['ZoneReplacement'],
  'zulaport cutthroat': ['ZoneReplacement'],
  'cruel celebrant': ['ZoneReplacement'],
  'panharmonicon': ['ZoneReplacement'],
  'yarok': ['ZoneReplacement'],
  'yarok, the desecrated': ['ZoneReplacement'],
  'teysa karlov': ['ZoneReplacement'],
  
  // Stack/Timing cards → StackTiming
  'aether vial': ['StackTiming'],
  'teferi, mage of zhalfir': ['StackTiming'],
  'teferi, time raveler': ['StackTiming'],
  'grand abolisher': ['StackTiming'],
  'city of solitude': ['StackTiming'],
  'drannith magistrate': ['StackTiming'],
  'void mirror': ['StackTiming'],
  'counterbalance': ['StackTiming'],
  'isochron scepter': ['StackTiming'],
  
  // Blink/Flicker cards → ZoneReplacement
  'ephemerate': ['ZoneReplacement'],
  'flickerwisp': ['ZoneReplacement'],
  'restoration angel': ['ZoneReplacement'],
  'thassa, deep-dwelling': ['ZoneReplacement'],
  'conjurer\'s closet': ['ZoneReplacement'],
  'cloudshift': ['ZoneReplacement'],
  'ghostly flicker': ['ZoneReplacement'],
  'yorion': ['ZoneReplacement'],
  'yorion, sky nomad': ['ZoneReplacement'],
  
  // Copy cards → CardInteraction
  'clone': ['CardInteraction'],
  'clever impersonator': ['CardInteraction'],
  'phyrexian metamorph': ['CardInteraction'],
  'sakashima': ['CardInteraction'],
  'spark double': ['CardInteraction'],
  'helm of the host': ['CardInteraction'],
  'mirror gallery': ['CardInteraction'],
  
  // Protection/Keyword cards → KeywordRules (when asking about the ability itself)
  'akroma': ['KeywordRules'],
  'akroma, angel of wrath': ['KeywordRules'],
  'baneslayer angel': ['KeywordRules'],
  'sphinx of the steel wind': ['KeywordRules'],
  'zetalpa': ['KeywordRules'],
  
  // Combat-focused cards → CombatResolution
  'gisela, blade of goldnight': ['CombatResolution'],
  'furnace of rath': ['CombatResolution'],
  'dictate of the twin gods': ['CombatResolution'],
  'embercleave': ['CombatResolution'],
  'torbran': ['CombatResolution'],
  'torbran, thane of red fell': ['CombatResolution'],
  
  // Merge expanded dictionary from database
  ...EXPANDED_CARD_DICTIONARY
};

// ============================================================================
// VERB-BASED DETECTOR CLASS
// ============================================================================

export class VerbBasedIntentDetector {
  private verbSignals: VerbSignal[];
  private structuralSignals: StructuralSignal[];
  private cardDictionary: Record<string, IntentKind[]>;
  
  constructor(
    customVerbs?: VerbSignal[],
    customStructure?: StructuralSignal[],
    customCards?: Record<string, IntentKind[]>
  ) {
    this.verbSignals = customVerbs || VERB_SIGNALS;
    this.structuralSignals = customStructure || STRUCTURAL_SIGNALS;
    this.cardDictionary = customCards || CARD_DOMAIN_DICTIONARY;
  }
  
  // --------------------------------------------------------------------------
  // MAIN DETECTION
  // --------------------------------------------------------------------------
  
  /**
   * Analyze a question using verb/pattern-based detection.
   * This does NOT require understanding what cards do.
   */
  detect(question: string): VerbBasedClassification {
    const verbSignals = this.detectVerbs(question);
    const structuralSignals = this.detectStructure(question);
    const cardDomains = this.detectCardDomains(question);
    
    // Combine all signals
    const domainScores = this.combineSignals(verbSignals, structuralSignals, cardDomains);
    
    // Build recommended intents
    const recommendedIntents = this.buildRecommendations(domainScores, verbSignals, structuralSignals, cardDomains);
    
    // Determine if compound
    const isCompound = recommendedIntents.filter(r => r.score >= 0.5).length > 1;
    
    // Determine execution order
    const executionOrder = this.determineExecutionOrder(recommendedIntents);
    
    return {
      verbSignals,
      structuralSignals,
      cardDomains,
      domainScores,
      recommendedIntents,
      isCompound,
      executionOrder
    };
  }
  
  // --------------------------------------------------------------------------
  // VERB DETECTION
  // --------------------------------------------------------------------------
  
  private detectVerbs(question: string): DetectedVerbs {
    const verbs: string[] = [];
    const domains = new Map<IntentKind, number>();
    
    for (const signal of this.verbSignals) {
      for (const pattern of signal.patterns) {
        if (pattern.test(question)) {
          verbs.push(signal.verb);
          
          const current = domains.get(signal.domain) || 0;
          domains.set(signal.domain, Math.max(current, signal.weight));
          
          break; // Only count each verb once
        }
      }
    }
    
    return { verbs, domains };
  }
  
  // --------------------------------------------------------------------------
  // STRUCTURAL DETECTION
  // --------------------------------------------------------------------------
  
  private detectStructure(question: string): DetectedStructure {
    const patterns: string[] = [];
    const domains = new Map<IntentKind, number>();
    
    for (const signal of this.structuralSignals) {
      if (signal.pattern.test(question)) {
        patterns.push(signal.name);
        
        const current = domains.get(signal.domain) || 0;
        domains.set(signal.domain, Math.max(current, signal.weight));
      }
    }
    
    return { patterns, domains };
  }
  
  // --------------------------------------------------------------------------
  // CARD DOMAIN DETECTION
  // --------------------------------------------------------------------------
  
  private detectCardDomains(question: string): Map<IntentKind, string[]> {
    const lower = question.toLowerCase();
    const result = new Map<IntentKind, string[]>();
    
    for (const [card, domains] of Object.entries(this.cardDictionary)) {
      if (lower.includes(card.toLowerCase())) {
        for (const domain of domains) {
          const existing = result.get(domain) || [];
          existing.push(card);
          result.set(domain, existing);
        }
      }
    }
    
    return result;
  }
  
  // --------------------------------------------------------------------------
  // SIGNAL COMBINATION
  // --------------------------------------------------------------------------
  
  private combineSignals(
    verbs: DetectedVerbs,
    structure: DetectedStructure,
    cards: Map<IntentKind, string[]>
  ): Map<IntentKind, number> {
    const combined = new Map<IntentKind, number>();
    
    // Add verb signals (weight: 1.0)
    for (const [domain, score] of verbs.domains) {
      combined.set(domain, (combined.get(domain) || 0) + score);
    }
    
    // Add structural signals (weight: 0.8)
    for (const [domain, score] of structure.domains) {
      combined.set(domain, (combined.get(domain) || 0) + score * 0.8);
    }
    
    // Add card signals (weight: 0.9)
    for (const [domain, cardList] of cards) {
      // More cards = higher score, but capped
      const cardBonus = Math.min(0.9, 0.5 + cardList.length * 0.2);
      combined.set(domain, (combined.get(domain) || 0) + cardBonus);
    }
    
    // Normalize scores to 0-1 range
    const maxScore = Math.max(...combined.values(), 1);
    for (const [domain, score] of combined) {
      combined.set(domain, Math.min(1.0, score / maxScore));
    }
    
    return combined;
  }
  
  // --------------------------------------------------------------------------
  // RECOMMENDATIONS
  // --------------------------------------------------------------------------
  
  private buildRecommendations(
    domainScores: Map<IntentKind, number>,
    verbs: DetectedVerbs,
    structure: DetectedStructure,
    cards: Map<IntentKind, string[]>
  ): Array<{ intent: IntentKind; score: number; sources: string[] }> {
    const recommendations: Array<{ intent: IntentKind; score: number; sources: string[] }> = [];
    
    for (const [domain, score] of domainScores) {
      const sources: string[] = [];
      
      // Track what contributed to this domain
      if (verbs.domains.has(domain)) {
        const matchedVerbs = this.verbSignals
          .filter(v => v.domain === domain && verbs.verbs.includes(v.verb))
          .map(v => `verb:${v.verb}`);
        sources.push(...matchedVerbs);
      }
      
      if (structure.domains.has(domain)) {
        const matchedPatterns = this.structuralSignals
          .filter(s => s.domain === domain && structure.patterns.includes(s.name))
          .map(s => `pattern:${s.name}`);
        sources.push(...matchedPatterns);
      }
      
      if (cards.has(domain)) {
        sources.push(...cards.get(domain)!.map(c => `card:${c}`));
      }
      
      recommendations.push({ intent: domain, score, sources });
    }
    
    // Sort by score descending
    recommendations.sort((a, b) => b.score - a.score);
    
    return recommendations;
  }
  
  // --------------------------------------------------------------------------
  // EXECUTION ORDER
  // --------------------------------------------------------------------------
  
  /**
   * Determine execution order based on domain dependencies.
   * Continuous effects → State-based → Combat → Stack
   */
  private determineExecutionOrder(
    recommendations: Array<{ intent: IntentKind; score: number }>
  ): IntentKind[] {
    const EXECUTION_PRIORITY: Record<IntentKind, number> = {
      'CardInteraction': 1,    // Layers/continuous effects first
      'GeneralRules': 2,       // General rules (SBAs, etc.)
      'ZoneReplacement': 3,    // Zone transitions
      'KeywordRules': 4,       // Keyword rules
      'CombatResolution': 5,   // Combat
      'StackTiming': 6,        // Stack/timing
      'CardRules': 7,          // Single card rules
      'NonRules': 8,           // Non-rules
      'Clarification': 9       // Clarification
    };
    
    return recommendations
      .filter(r => r.score >= 0.4)
      .sort((a, b) => 
        (EXECUTION_PRIORITY[a.intent] || 99) - (EXECUTION_PRIORITY[b.intent] || 99)
      )
      .map(r => r.intent);
  }
  
  // --------------------------------------------------------------------------
  // DICTIONARY MANAGEMENT
  // --------------------------------------------------------------------------
  
  /**
   * Add a card to the domain dictionary
   */
  addCard(cardName: string, domains: IntentKind[]): void {
    this.cardDictionary[cardName.toLowerCase()] = domains;
  }
  
  /**
   * Add multiple cards to the dictionary
   */
  addCards(cards: Record<string, IntentKind[]>): void {
    for (const [cardName, domains] of Object.entries(cards)) {
      this.cardDictionary[cardName.toLowerCase()] = domains;
    }
  }
  
  /**
   * Add a verb signal
   */
  addVerb(signal: VerbSignal): void {
    this.verbSignals.push(signal);
  }
  
  /**
   * Get the current card dictionary
   */
  getCardDictionary(): Record<string, IntentKind[]> {
    return { ...this.cardDictionary };
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createVerbBasedDetector(
  customVerbs?: VerbSignal[],
  customStructure?: StructuralSignal[],
  customCards?: Record<string, IntentKind[]>
): VerbBasedIntentDetector {
  return new VerbBasedIntentDetector(customVerbs, customStructure, customCards);
}

