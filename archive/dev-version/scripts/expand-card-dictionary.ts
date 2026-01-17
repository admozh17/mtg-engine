/**
 * Expand Card Domain Dictionary from Existing Card Databases
 * 
 * This script extracts cards from CARD_EXPLANATIONS and CARD_INTERACTIONS
 * and maps them to appropriate domains based on their characteristics.
 */

import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Read card-rules-handler.ts to extract CARD_EXPLANATIONS
const cardRulesPath = join(__dirname, '../src/handlers/card-rules-handler.ts');
const cardRulesContent = readFileSync(cardRulesPath, 'utf-8');

// Read card-interaction-handler.ts to extract CARD_INTERACTIONS
const cardInteractionPath = join(__dirname, '../src/handlers/card-interaction-handler.ts');
const cardInteractionContent = readFileSync(cardInteractionPath, 'utf-8');

// Extract card names from CARD_EXPLANATIONS
const cardExplanationsMatch = cardRulesContent.match(/const CARD_EXPLANATIONS[^=]*=\s*\{([^}]+)\}/s);
const cardExplanations: Record<string, any> = {};

if (cardExplanationsMatch) {
  // Extract card entries
  const entries = cardExplanationsMatch[1].match(/'([^']+)':\s*\{/g) || [];
  entries.forEach(entry => {
    const cardName = entry.match(/'([^']+)'/)?.[1];
    if (cardName) {
      cardExplanations[cardName.toLowerCase()] = true;
    }
  });
}

// Extract card names from CARD_INTERACTIONS
const cardInteractionsMatch = cardInteractionContent.match(/const CARD_INTERACTIONS[^=]*=\s*\{([^}]+)\}/s);
const cardInteractions: Record<string, any> = {};

if (cardInteractionsMatch) {
  // Extract interaction keys (card1+card2 format)
  const entries = cardInteractionsMatch[1].match(/'([^']+)':\s*\{/g) || [];
  entries.forEach(entry => {
    const key = entry.match(/'([^']+)'/)?.[1];
    if (key && key.includes('+')) {
      const cards = key.split('+');
      cards.forEach(card => {
        cardInteractions[card.toLowerCase()] = true;
      });
    }
  });
}

// Map cards to domains based on their characteristics
function determineDomain(cardName: string, isInInteractions: boolean): string[] {
  const lower = cardName.toLowerCase();
  const domains: string[] = [];
  
  // Layer/Continuous Effect cards → CardInteraction
  const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 'dress down', 
                      'godhead of awe', 'painter\'s servant', 'enchanted evening',
                      'mycosynth lattice', 'overwhelming splendor', 'yixlid jailer'];
  if (layerCards.some(c => lower.includes(c))) {
    domains.push('CardInteraction');
  }
  
  // Replacement effect cards → ZoneReplacement
  const replacementCards = ['rest in peace', 'leyline of the void', 'grafdigger\'s cage',
                            'yawgmoth\'s will', 'underworld breach', 'anafenza',
                            'dauthi voidwalker', 'planar void', 'samurai of the pale curtain',
                            'wheel of sun and moon'];
  if (replacementCards.some(c => lower.includes(c))) {
    domains.push('ZoneReplacement');
  }
  
  // If card appears in interactions, it's likely CardInteraction
  if (isInInteractions && !domains.includes('CardInteraction')) {
    domains.push('CardInteraction');
  }
  
  // Default: if no specific domain, use CardInteraction for layer cards or GeneralRules
  if (domains.length === 0) {
    // Check if it's mentioned in layer-related explanations
    if (lower.includes('layer') || lower.includes('continuous') || lower.includes('effect')) {
      domains.push('CardInteraction');
    } else {
      domains.push('CardRules'); // Single card questions
    }
  }
  
  return domains;
}

// Build expanded dictionary
const expandedDictionary: Record<string, string[]> = {};

// Add cards from CARD_EXPLANATIONS
for (const cardName of Object.keys(cardExplanations)) {
  const isInInteractions = cardName in cardInteractions;
  const domains = determineDomain(cardName, isInInteractions);
  expandedDictionary[cardName] = domains;
}

// Add cards from CARD_INTERACTIONS (if not already in explanations)
for (const cardName of Object.keys(cardInteractions)) {
  if (!(cardName in expandedDictionary)) {
    const domains = determineDomain(cardName, true);
    expandedDictionary[cardName] = domains;
  }
}

// Generate dictionary code
function generateDictionaryCode(dict: Record<string, string[]>): string {
  const entries = Object.entries(dict)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([card, domains]) => {
      const domainsStr = domains.map(d => `'${d}'`).join(', ');
      return `  '${card}': [${domainsStr}],`;
    })
    .join('\n');
  
  return `// Expanded from CARD_EXPLANATIONS and CARD_INTERACTIONS\n${entries}`;
}

const dictionaryCode = generateDictionaryCode(expandedDictionary);

console.log('Expanded Card Domain Dictionary:');
console.log('='.repeat(80));
console.log(dictionaryCode);
console.log('='.repeat(80));
console.log(`\nTotal cards: ${Object.keys(expandedDictionary).length}`);

// Write to a file for review
const outputPath = join(__dirname, '../data/expanded-card-dictionary.txt');
writeFileSync(outputPath, dictionaryCode, 'utf-8');
console.log(`\nDictionary written to: ${outputPath}`);


