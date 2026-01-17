/**
 * Expand Card Dictionary from Normalized Database and Scryfall
 * 
 * Extracts cards from:
 * 1. Normalized card database (data/normalized_cards.db)
 * 2. Scryfall database (Scryfall/mtg_complete.db)
 * 3. CARD_EXPLANATIONS and CARD_INTERACTIONS handlers (fallback)
 * 
 * Generates domain mappings for the verb-based classifier dictionary.
 * Only maps card names to domains (IntentKind[]), NOT card effects.
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import Database from 'better-sqlite3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ============================================================================
// CARD DOMAIN MAPPING LOGIC
// ============================================================================

/**
 * Determine domains for a card based on its oracle text and type line.
 * Only determines domains, NOT what the card does.
 */
function determineDomainsFromCardData(
  cardName: string,
  oracleText?: string,
  typeLine?: string,
  normalizedData?: any
): string[] {
  const lower = cardName.toLowerCase();
  const lowerOracle = (oracleText || '').toLowerCase();
  const lowerType = (typeLine || '').toLowerCase();
  const domains: string[] = [];
  
  // Check normalized data for hints
  const hasReplacement = normalizedData?.normalized?.replacements?.length > 0;
  const hasTriggers = normalizedData?.normalized?.triggers?.length > 0;
  const hasStaticEffects = normalizedData?.normalized?.effects?.length > 0;
  
  // Layer/Continuous Effect cards → CardInteraction
  // Check oracle text for layer-related keywords
  if (
    lowerOracle.includes('layer') ||
    lowerOracle.includes('continuous effect') ||
    lowerOracle.includes('all creatures') ||
    lowerOracle.includes('all permanents') ||
    lowerOracle.includes('all lands') ||
    lowerOracle.includes('all cards') ||
    lowerOracle.includes('type-changing') ||
    lowerOracle.includes('becomes') ||
    lowerOracle.includes('are') && (lowerOracle.includes('1/1') || lowerOracle.includes('lose all abilities')) ||
    hasStaticEffects && (lowerOracle.includes('affect') || lowerOracle.includes('apply'))
  ) {
    domains.push('CardInteraction');
  }
  
  // Replacement effect cards → ZoneReplacement
  // Check oracle text for replacement keywords
  if (
    lowerOracle.includes('instead') ||
    lowerOracle.includes('would') && lowerOracle.includes('exile') ||
    lowerOracle.includes('would') && lowerOracle.includes('graveyard') ||
    lowerOracle.includes('replacement effect') ||
    hasReplacement ||
    lowerOracle.includes('if') && lowerOracle.includes('would be put') ||
    lowerOracle.includes('if') && lowerOracle.includes('would go')
  ) {
    domains.push('ZoneReplacement');
  }
  
  // Stack/Timing cards → StackTiming
  // Check oracle text for stack/timing keywords
  if (
    lowerOracle.includes('can\'t be countered') ||
    lowerOracle.includes('can\'t be responded') ||
    lowerOracle.includes('flash') ||
    lowerOracle.includes('instant speed') ||
    lowerType.includes('instant') ||
    lowerOracle.includes('cast') && lowerOracle.includes('only') ||
    lowerOracle.includes('activate') && lowerOracle.includes('only')
  ) {
    domains.push('StackTiming');
  }
  
  // Trigger-heavy cards → ZoneReplacement
  // Check oracle text for trigger keywords
  if (
    lowerOracle.includes('when') ||
    lowerOracle.includes('whenever') ||
    lowerOracle.includes('at the beginning') ||
    lowerOracle.includes('enters the battlefield') ||
    lowerOracle.includes('dies') ||
    lowerOracle.includes('leaves the battlefield') ||
    hasTriggers
  ) {
    domains.push('ZoneReplacement');
  }
  
  // Blink/Flicker cards → ZoneReplacement
  // Check oracle text for blink keywords
  if (
    lowerOracle.includes('exile') && lowerOracle.includes('return') ||
    lowerOracle.includes('exile') && lowerOracle.includes('battlefield') ||
    lowerOracle.includes('flicker') ||
    lowerOracle.includes('blink')
  ) {
    domains.push('ZoneReplacement');
  }
  
  // Copy cards → CardInteraction
  // Check oracle text for copy keywords
  if (
    lowerOracle.includes('copy') ||
    lowerOracle.includes('becomes a copy') ||
    lowerOracle.includes('clone')
  ) {
    domains.push('CardInteraction');
  }
  
  // Combat-focused cards → CombatResolution
  // Check oracle text for combat keywords
  if (
    lowerOracle.includes('combat') ||
    lowerOracle.includes('damage') && (lowerOracle.includes('double') || lowerOracle.includes('twice')) ||
    lowerOracle.includes('attacks') && lowerOracle.includes('deal') ||
    lowerOracle.includes('blocking') && lowerOracle.includes('deal')
  ) {
    domains.push('CombatResolution');
  }
  
  // Known layer cards (hardcoded for famous cards)
  const layerCards = [
    'humility', 'opalescence', 'blood moon', 'urborg', 'dress down',
    'godhead of awe', 'painter\'s servant', 'enchanted evening',
    'mycosynth lattice', 'overwhelming splendor', 'yixlid jailer',
    'living plane', 'kormus bell', 'life and limb', 'dryad of the ilysian grove'
  ];
  
  if (layerCards.some(c => lower.includes(c))) {
    if (!domains.includes('CardInteraction')) {
      domains.push('CardInteraction');
    }
  }
  
  // Known replacement cards
  const replacementCards = [
    'rest in peace', 'leyline of the void', 'grafdigger\'s cage',
    'yawgmoth\'s will', 'underworld breach', 'anafenza',
    'dauthi voidwalker', 'planar void', 'samurai of the pale curtain',
    'wheel of sun and moon', 'dredge'
  ];
  
  if (replacementCards.some(c => lower.includes(c))) {
    if (!domains.includes('ZoneReplacement')) {
      domains.push('ZoneReplacement');
    }
  }
  
  // Known stack cards
  const stackCards = [
    'aether vial', 'teferi', 'grand abolisher', 'city of solitude',
    'drannith magistrate', 'void mirror', 'counterbalance', 'isochron scepter'
  ];
  
  if (stackCards.some(c => lower.includes(c))) {
    if (!domains.includes('StackTiming')) {
      domains.push('StackTiming');
    }
  }
  
  // Default: If no specific domain found, use CardRules for single card questions
  if (domains.length === 0) {
    domains.push('CardRules');
  }
  
  return domains;
}

// ============================================================================
// EXTRACT CARDS FROM DATABASES
// ============================================================================

interface CardInfo {
  name: string;
  oracleText?: string;
  typeLine?: string;
  normalizedData?: any;
}

/**
 * Extract cards from normalized database
 */
function extractFromNormalizedDB(): Map<string, CardInfo> {
  const cards = new Map<string, CardInfo>();
  // Try multiple possible locations
  const possiblePaths = [
    join(__dirname, '../../../data/normalized_cards.db'), // From workspace root
    join(__dirname, '../../data/normalized_cards.db'),    // From backend root
    join(process.cwd(), 'data/normalized_cards.db')       // From current working directory
  ];
  
  let dbPath: string | null = null;
  for (const path of possiblePaths) {
    if (existsSync(path)) {
      dbPath = path;
      break;
    }
  }
  
  if (!dbPath) {
    console.warn(`Normalized database not found. Tried: ${possiblePaths.join(', ')}`);
    return cards;
  }
  
  if (!existsSync(dbPath)) {
    console.warn(`Normalized database not found: ${dbPath}`);
    return cards;
  }
  
  try {
    const db = new Database(dbPath);
    
    // Query normalized cards
    const rows = db.prepare(`
      SELECT DISTINCT card_name, normalized_data
      FROM normalized_cards
      WHERE card_name IS NOT NULL
      ORDER BY card_name
    `).all() as Array<{ card_name: string; normalized_data: string }>;
    
    for (const row of rows) {
      try {
        const normalizedData = JSON.parse(row.normalized_data || '{}');
        cards.set(row.card_name.toLowerCase(), {
          name: row.card_name,
          normalizedData
        });
      } catch (e) {
        // Skip invalid JSON
      }
    }
    
    db.close();
    console.log(`✅ Extracted ${cards.size} cards from normalized database`);
  } catch (error) {
    console.warn(`Error reading normalized database: ${error}`);
  }
  
  return cards;
}

/**
 * Extract cards from Scryfall database
 */
function extractFromScryfallDB(): Map<string, CardInfo> {
  const cards = new Map<string, CardInfo>();
  // Try multiple possible locations
  const possiblePaths = [
    join(__dirname, '../../../Scryfall/mtg_complete.db'), // From workspace root
    join(__dirname, '../../Scryfall/mtg_complete.db'),      // From backend root
    join(process.cwd(), 'Scryfall/mtg_complete.db')        // From current working directory
  ];
  
  let dbPath: string | null = null;
  for (const path of possiblePaths) {
    if (existsSync(path)) {
      dbPath = path;
      break;
    }
  }
  
  if (!dbPath) {
    console.warn(`Scryfall database not found. Tried: ${possiblePaths.join(', ')}`);
    return cards;
  }
  
  if (!existsSync(dbPath)) {
    console.warn(`Scryfall database not found: ${dbPath}`);
    return cards;
  }
  
  try {
    const db = new Database(dbPath);
    
    // Query cards with oracle text
    // Try card_faces first (for multi-faced cards), then fall back to cards table
    let rows: any[] = [];
    
    try {
      rows = db.prepare(`
        SELECT DISTINCT
          COALESCE(cf.name, c.name) as name,
          COALESCE(cf.oracle_text, c.oracle_text) as oracle_text,
          COALESCE(cf.type_line, c.type_line) as type_line
        FROM cards c
        LEFT JOIN card_faces cf ON c.oracle_id = cf.oracle_id
        WHERE COALESCE(cf.oracle_text, c.oracle_text) IS NOT NULL
          AND COALESCE(cf.oracle_text, c.oracle_text) != ''
        ORDER BY name
        LIMIT 10000
      `).all();
    } catch (e) {
      // Fallback to simple query
      try {
        rows = db.prepare(`
          SELECT DISTINCT name, oracle_text, type_line
          FROM cards
          WHERE oracle_text IS NOT NULL AND oracle_text != ''
          ORDER BY name
          LIMIT 10000
        `).all();
      } catch (e2) {
        console.warn('Could not query Scryfall database:', e2);
        db.close();
        return cards;
      }
    }
    
    for (const row of rows) {
      if (row.name && row.oracle_text) {
        const key = row.name.toLowerCase();
        if (!cards.has(key)) {
          cards.set(key, {
            name: row.name,
            oracleText: row.oracle_text,
            typeLine: row.type_line
          });
        }
      }
    }
    
    db.close();
    console.log(`✅ Extracted ${cards.size} cards from Scryfall database`);
  } catch (error) {
    console.warn(`Error reading Scryfall database: ${error}`);
  }
  
  return cards;
}

/**
 * Extract cards from handlers (fallback)
 */
function extractCardsFromHandlers(): Map<string, CardInfo> {
  const cards = new Map<string, CardInfo>();
  
  // Read card-rules-handler.ts
  const cardRulesPath = join(__dirname, '../src/handlers/card-rules-handler.ts');
  if (existsSync(cardRulesPath)) {
    const content = readFileSync(cardRulesPath, 'utf-8');
    const explanationsMatch = content.match(/const CARD_EXPLANATIONS[^=]*=\s*\{([\s\S]*?)\};/);
    if (explanationsMatch) {
      const entries = explanationsMatch[1].match(/'([^']+)':\s*\{/g) || [];
      entries.forEach(entry => {
        const cardName = entry.match(/'([^']+)'/)?.[1];
        if (cardName) {
          cards.set(cardName.toLowerCase(), { name: cardName });
        }
      });
    }
  }
  
  // Read card-interaction-handler.ts
  const cardInteractionPath = join(__dirname, '../src/handlers/card-interaction-handler.ts');
  if (existsSync(cardInteractionPath)) {
    const content = readFileSync(cardInteractionPath, 'utf-8');
    const interactionsMatch = content.match(/const CARD_INTERACTIONS[^=]*=\s*\{([\s\S]*?)\};/);
    if (interactionsMatch) {
      const entries = interactionsMatch[1].match(/'([^']+)':\s*\{/g) || [];
      entries.forEach(entry => {
        const key = entry.match(/'([^']+)'/)?.[1];
        if (key && key.includes('+')) {
          const cardNames = key.split('+').map(c => c.trim());
          cardNames.forEach(cardName => {
            if (!cards.has(cardName.toLowerCase())) {
              cards.set(cardName.toLowerCase(), { name: cardName });
            }
          });
        }
      });
    }
  }
  
  if (cards.size > 0) {
    console.log(`✅ Extracted ${cards.size} cards from handlers`);
  }
  
  return cards;
}

// ============================================================================
// GENERATE DICTIONARY CODE
// ============================================================================

function generateDictionaryCode(allCards: Map<string, CardInfo>): string {
  const entries: Array<{ card: string; domains: string[] }> = [];
  
  for (const [cardName, cardInfo] of allCards.entries()) {
    const domains = determineDomainsFromCardData(
      cardInfo.name,
      cardInfo.oracleText,
      cardInfo.typeLine,
      cardInfo.normalizedData
    );
    entries.push({ card: cardName, domains });
  }
  
  // Sort by card name
  entries.sort((a, b) => a.card.localeCompare(b.card));
  
  // Group by domain for better organization
  const byDomain = new Map<string, string[]>();
  for (const { card, domains } of entries) {
    for (const domain of domains) {
      if (!byDomain.has(domain)) {
        byDomain.set(domain, []);
      }
      byDomain.get(domain)!.push(card);
    }
  }
  
  let code = '/**\n';
  code += ' * Expanded Card Domain Dictionary\n';
  code += ' * \n';
  code += ' * Generated from:\n';
  code += ' * - Normalized card database (data/normalized_cards.db)\n';
  code += ' * - Scryfall database (Scryfall/mtg_complete.db)\n';
  code += ' * - CARD_EXPLANATIONS and CARD_INTERACTIONS handlers\n';
  code += ' * \n';
  code += ' * This dictionary maps card names to rule domains (IntentKind[]).\n';
  code += ' * It does NOT describe what cards do - only which domains are relevant.\n';
  code += ' * \n';
  code += ' * To regenerate: npm run expand-dictionary\n';
  code += ' */\n\n';
  code += 'import { IntentKind } from \'../core/types.js\';\n\n';
  code += `export const EXPANDED_CARD_DICTIONARY: Record<string, IntentKind[]> = {\n`;
  
  // Generate entries grouped by domain
  // Use a Set to track cards we've already added to avoid duplicates
  const addedCards = new Set<string>();
  const domainOrder = ['CardInteraction', 'ZoneReplacement', 'StackTiming', 'CombatResolution', 'KeywordRules', 'CardRules'];
  
  for (const domain of domainOrder) {
    const domainCards = byDomain.get(domain) || [];
    if (domainCards.length > 0) {
      code += `\n  // ${domain} cards (${domainCards.length} cards)\n`;
      for (const card of domainCards.sort()) {
        // Skip if already added
        if (addedCards.has(card)) continue;
        addedCards.add(card);
        
        const cardInfo = allCards.get(card);
        const domains = determineDomainsFromCardData(
          cardInfo?.name || card,
          cardInfo?.oracleText,
          cardInfo?.typeLine,
          cardInfo?.normalizedData
        );
        const domainsStr = domains.map(d => `'${d}'`).join(', ');
        // Escape single quotes in card names
        const escapedCard = card.replace(/'/g, "\\'");
        code += `  '${escapedCard}': [${domainsStr}],\n`;
      }
    }
  }
  
  // Add remaining cards
  const remainingCards = entries.filter(e => {
    const cardInfo = allCards.get(e.card);
    const domains = determineDomainsFromCardData(
      cardInfo?.name || e.card,
      cardInfo?.oracleText,
      cardInfo?.typeLine,
      cardInfo?.normalizedData
    );
    return !domainOrder.some(d => domains.includes(d));
  });
  
    if (remainingCards.length > 0) {
      code += '\n  // Other cards\n';
      for (const { card, domains } of remainingCards) {
        // Skip if already added
        if (addedCards.has(card)) continue;
        addedCards.add(card);
        
        const domainsStr = domains.map(d => `'${d}'`).join(', ');
        // Escape single quotes in card names
        const escapedCard = card.replace(/'/g, "\\'");
        code += `  '${escapedCard}': [${domainsStr}],\n`;
      }
    }
  
  code += '};\n';
  
  return code;
}

// ============================================================================
// MAIN
// ============================================================================

function main() {
  console.log('Expanding Card Dictionary from Databases...\n');
  
  // Extract from all sources
  const allCards = new Map<string, CardInfo>();
  
  // 1. Try normalized database first (most accurate)
  const normalizedCards = extractFromNormalizedDB();
  for (const [key, value] of normalizedCards.entries()) {
    allCards.set(key, value);
  }
  
  // 2. Try Scryfall database (comprehensive)
  const scryfallCards = extractFromScryfallDB();
  for (const [key, value] of scryfallCards.entries()) {
    // Only add if not already in normalized database
    if (!allCards.has(key)) {
      allCards.set(key, value);
    }
  }
  
  // 3. Add cards from handlers (fallback)
  const handlerCards = extractCardsFromHandlers();
  for (const [key, value] of handlerCards.entries()) {
    if (!allCards.has(key)) {
      allCards.set(key, value);
    }
  }
  
  console.log(`\nTotal unique cards: ${allCards.size}\n`);
  
  if (allCards.size === 0) {
    console.error('❌ No cards found in any database!');
    console.error('Please ensure at least one of the following exists:');
    console.error('  - data/normalized_cards.db');
    console.error('  - Scryfall/mtg_complete.db');
    console.error('  - src/handlers/card-rules-handler.ts');
    process.exit(1);
  }
  
  // Generate dictionary code
  const dictionaryCode = generateDictionaryCode(allCards);
  
  // Write to file
  const outputPath = join(__dirname, '../src/adaptive/semantic/expanded-card-dictionary.ts');
  writeFileSync(outputPath, dictionaryCode, 'utf-8');
  
  console.log('Dictionary generated:');
  console.log(`  File: ${outputPath}`);
  console.log(`  Cards: ${allCards.size}`);
  
  // Count by domain
  const domainCounts = new Map<string, number>();
  for (const cardInfo of allCards.values()) {
    const domains = determineDomainsFromCardData(
      cardInfo.name,
      cardInfo.oracleText,
      cardInfo.typeLine,
      cardInfo.normalizedData
    );
    for (const domain of domains) {
      domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1);
    }
  }
  
  console.log('\nDomain distribution:');
  for (const [domain, count] of Array.from(domainCounts.entries()).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${domain}: ${count} cards`);
  }
  
  // Also write to data directory for reference
  const dataDir = join(__dirname, '../data');
  if (!existsSync(dataDir)) {
    const fs = require('fs');
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dataPath = join(dataDir, 'expanded-card-dictionary.txt');
  writeFileSync(dataPath, dictionaryCode, 'utf-8');
  console.log(`\nReference copy saved to: ${dataPath}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { extractFromNormalizedDB, extractFromScryfallDB, determineDomainsFromCardData, generateDictionaryCode };
