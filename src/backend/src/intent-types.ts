/**
 * Intent Types
 * 
 * Defines the richer IntentKind taxonomy and RoutedIntent structure.
 * This is used by the IntentRouter to classify questions deterministically.
 */

// ============================================================================
// INTENT KIND TAXONOMY
// ============================================================================

export type IntentKind =
  | 'CombatResolution'   // explicit attackers/blockers with P/T
  | 'KeywordRules'       // flying, deathtouch, indestructible, ward, etc.
  | 'CardRules'          // how does [Card Name] work?
  | 'CardInteraction'    // [Card A] + [Card B], what happens?
  | 'StackTiming'        // respond / in response / priority / stack
  | 'ZoneReplacement'    // dies vs exile / RIP vs Dredge / replacement effects
  | 'GeneralRules'       // layers, SBAs, priority, phases
  | 'NonRules';          // deckbuilding, strategy, memes; route elsewhere

// ============================================================================
// ROUTED INTENT
// ============================================================================

/**
 * The normalized output of the IntentRouter.
 * This is what the orchestrator uses to route to handlers.
 */
export interface RoutedIntent {
  kind: IntentKind;
  
  // Original question text
  text: string;
  
  // Extracted information
  foundKeywords: string[];       // ["deathtouch", "indestructible"]
  foundCardNames: string[];      // ["Humility", "Opalescence"]
  
  // Detection flags
  mentionsCombat: boolean;
  mentionsStack: boolean;
  mentionsZones: boolean;
  hasPowerToughness: boolean;    // saw "3/3", "5/5"
  
  // Original LLM intent (if available)
  rawIntent?: any;
  
  // Confidence in the routing (0-1)
  confidence: number;
  
  // Why this kind was chosen
  routingReason?: string;
}

// ============================================================================
// KEYWORD TYPE
// ============================================================================

export type Keyword =
  | 'flying'
  | 'reach'
  | 'deathtouch'
  | 'indestructible'
  | 'trample'
  | 'hexproof'
  | 'shroud'
  | 'ward'
  | 'protection'
  | 'defender'
  | 'vigilance'
  | 'lifelink'
  | 'first strike'
  | 'double strike'
  | 'haste'
  | 'menace'
  | 'flash'
  | 'infect'
  | 'wither';

// ============================================================================
// INTERACTION CONTEXT
// ============================================================================

export type InteractionContext =
  | 'combatDamage'
  | 'blocking'
  | 'targeting'
  | 'destroyEffect'
  | 'replacement'
  | 'generic';

// ============================================================================
// KEYWORD INTERACTION KEY
// ============================================================================

export interface KeywordInteractionKey {
  keywords: Keyword[];        // sorted alphabetically
  context: InteractionContext;
}

// ============================================================================
// KEYWORD INTERACTION ENTRY
// ============================================================================

export interface KeywordInteractionEntry {
  shortAnswer: string;
  explanation: string[];
  citations: { rule: string; note?: string }[];
}

// ============================================================================
// KNOWN KEYWORDS LIST
// ============================================================================

export const ALL_KEYWORDS: Keyword[] = [
  'flying',
  'reach',
  'deathtouch',
  'indestructible',
  'trample',
  'hexproof',
  'shroud',
  'ward',
  'protection',
  'defender',
  'vigilance',
  'lifelink',
  'first strike',
  'double strike',
  'haste',
  'menace',
  'flash',
  'infect',
  'wither'
];

// ============================================================================
// KNOWN CARD NAMES (famous interaction cards)
// ============================================================================

export const FAMOUS_CARDS: string[] = [
  // Layers/interaction famous cards
  'Humility',
  'Opalescence',
  'Blood Moon',
  'Urborg, Tomb of Yawgmoth',
  'Urborg',
  'Dryad of the Ilysian Grove',
  'Yavimaya, Cradle of Growth',
  
  // Replacement/zone famous cards
  'Rest in Peace',
  'Leyline of the Void',
  'Grafdigger\'s Cage',
  'Underworld Breach',
  
  // Protection/targeting famous cards
  'Hexproof',
  'True-Name Nemesis',
  'Carnage Tyrant',
  
  // Combat famous cards
  'Griselbrand',
  'Emrakul, the Aeons Torn',
  'Blightsteel Colossus',
  
  // Stack/timing famous cards
  'Stifle',
  'Trickbind',
  'Summary Dismissal'
];

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Create a lookup key from keywords and context
 */
export function makeInteractionKey(key: KeywordInteractionKey): string {
  const sorted = [...key.keywords].sort();
  return `${sorted.join('+')}|${key.context}`;
}

/**
 * Normalize a string to a Keyword (or undefined if not recognized)
 */
export function normalizeKeyword(kw: string): Keyword | undefined {
  const lower = kw.toLowerCase().trim();
  
  // Handle common variations
  const variations: Record<string, Keyword> = {
    'death touch': 'deathtouch',
    'first-strike': 'first strike',
    'double-strike': 'double strike',
    'life link': 'lifelink',
    'hex proof': 'hexproof',
  };
  
  if (variations[lower]) {
    return variations[lower];
  }
  
  if (ALL_KEYWORDS.includes(lower as Keyword)) {
    return lower as Keyword;
  }
  
  return undefined;
}

/**
 * Normalize an array of keyword strings
 */
export function normalizeKeywords(keywords: string[]): Keyword[] {
  return keywords
    .map(k => normalizeKeyword(k))
    .filter((k): k is Keyword => k !== undefined);
}
