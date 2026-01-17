/**
 * Common Card Name Aliases
 * 
 * Maps common abbreviations and shorthand to full card names.
 * These are used when users refer to cards by shortened names.
 * 
 * Priority order:
 * 1. User aliases (UserProfile.aliases) - highest priority
 * 2. Common aliases (this file) - medium priority
 * 3. EXPANDED_CARD_DICTIONARY lookup - comprehensive fallback
 */

export const COMMON_ALIASES: Record<string, string> = {
  // Zone replacement cards
  'rip': 'rest in peace',
  'rip ' : 'rest in peace', // With trailing space for word boundary matching
  'leyline': 'leyline of the void', // Context-dependent but commonly used
  
  // Artifact/Enchantment cards
  'pod': 'birthing pod',
  'vial': 'aether vial',
  
  // Instants/Sorceries
  'bolt': 'lightning bolt',
  'path': 'path to exile',
  'swords': 'swords to plowshares',
  'stp': 'swords to plowshares',
  
  // Creatures - Persist/Undying
  'finks': 'kitchen finks',
  'redcap': 'murderous redcap',
  
  // Planeswalkers (common abbreviations)
  'jace': 'jace, the mind sculptor',
  'lili': 'liliana of the veil',
  'oko': 'oko, thief of crowns',
  
  // Other common cards
  'goyf': 'tarmogoyf',
  'snap': 'snapcaster mage',
  'bob': 'dark confidant',
  'coco': 'collected company',
  'chord': 'chord of calling',
  
  // Layer/Effect cards
  'humility': 'humility', // Already exact, but ensures it's in the alias map
  'blood moon': 'blood moon', // Already exact
  'dress down': 'dress down', // Already exact
  
  // Flicker/Blink cards
  'flicker': 'flickerwisp', // Context-dependent
  'cloudshift': 'cloudshift', // Already exact
};

/**
 * Reverse lookup: Full card name → possible aliases
 * Useful for debugging or suggesting aliases to users
 */
export const CARD_TO_ALIASES: Record<string, string[]> = {
  'rest in peace': ['rip'],
  'leyline of the void': ['leyline'],
  'birthing pod': ['pod'],
  'aether vial': ['vial'],
  'lightning bolt': ['bolt'],
  'path to exile': ['path'],
  'swords to plowshares': ['swords', 'stp'],
  'kitchen finks': ['finks'],
  'murderous redcap': ['redcap'],
  'jace, the mind sculptor': ['jace'],
  'liliana of the veil': ['lili'],
  'oko, thief of crowns': ['oko'],
  'tarmogoyf': ['goyf'],
  'snapcaster mage': ['snap'],
  'dark confidant': ['bob'],
  'collected company': ['coco'],
  'chord of calling': ['chord'],
  'flickerwisp': ['flicker'],
};

/**
 * Check if a string is a known alias
 */
export function isCommonAlias(alias: string): boolean {
  return alias.toLowerCase() in COMMON_ALIASES;
}

/**
 * Resolve an alias to its full card name
 */
export function resolveAlias(alias: string): string | null {
  const normalized = alias.toLowerCase().trim();
  return COMMON_ALIASES[normalized] || COMMON_ALIASES[normalized + ' '] || null;
}

