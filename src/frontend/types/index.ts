/**
 * Types for MTG Rules Judge Frontend
 * Matches the backend EngineResponse contract
 */

export interface RuleCitation {
  rule: string;      // e.g. "CR 613.1f"
  text: string;      // Explanation of the rule
  relevance: 'primary' | 'secondary' | 'context';
}

export interface EngineResponse {
  success: boolean;
  answer: string;
  explanation: string[];
  citations: RuleCitation[];
  trace?: string[];
  suggestions?: string[];
  debug?: {
    nlIntent?: any;
    engineRequest?: any;
    buildWarnings?: string[];
    rawQuestion?: string;
    method?: string;
  };
}

// NLIntent types for debug display
export interface NLCardMention {
  rawText: string;
  canonicalGuess?: string;
  controllerHint?: 'me' | 'opponent' | 'unspecified';
  zoneHint?: string;
}

export interface NLIntent {
  kind: string;
  cardMentions: NLCardMention[];
  focus?: string;
  combatHint?: any;
  textHints?: {
    powerToughness?: string[];
    keywords?: string[];
    ruleRefs?: string[];
  };
  questionText?: string;
}

// Example questions for the UI
export const EXAMPLE_QUESTIONS = [
  "What happens when Humility and Opalescence are both on the battlefield?",
  "A 5/5 creature with trample is blocked by a 2/2 with deathtouch. How is damage assigned?",
  "Does Blood Moon affect lands that are also creatures?",
  "If a creature with lifelink deals combat damage to a player, when do I gain the life?",
  "What is the layer system in MTG?",
  "A 3/3 with first strike blocks a 4/4. What happens?",
  "Can I sacrifice a creature in response to a destroy spell targeting it?",
  "How does Urborg, Tomb of Yawgmoth interact with Blood Moon?",
] as const;

// Mana color types for visual styling
export type ManaColor = 'white' | 'blue' | 'black' | 'red' | 'green' | 'colorless';

export const MANA_SYMBOLS: Record<string, ManaColor> = {
  'W': 'white',
  'U': 'blue',
  'B': 'black',
  'R': 'red',
  'G': 'green',
  'C': 'colorless',
};
