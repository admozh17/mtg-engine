/**
 * MTG Adaptive Router - Question Analyzer
 * 
 * Analyzes user questions to extract features for intent routing.
 * Handles card name detection, keyword extraction, and topic identification.
 */

import {
  AnalyzedQuestion,
  QuestionFeatures,
  RuleTopic,
  IntentKind,
  UserProfile
} from './types';
import {
  getKeywordHints,
  getTopicsFromHints,
  getIntentHintsFromKeywords
} from './keyword-hints';
import { COMMON_ALIASES, resolveAlias } from '../../constants/common-aliases.js';
import { EXPANDED_CARD_DICTIONARY } from '../semantic/expanded-card-dictionary.js';
import { appendFileSync } from 'fs';

// ============================================================================
// NORMALIZED DICTIONARY CACHE
// ============================================================================

// Normalized dictionary cache for performance (created on first use)
let normalizedDictionaryCache: Map<string, string> | null = null;

/**
 * Get or create normalized dictionary cache
 * Maps normalized card names (lowercase, punctuation removed) to original card names
 */
function getNormalizedDictionaryCache(): Map<string, string> {
  if (normalizedDictionaryCache === null) {
    normalizedDictionaryCache = new Map<string, string>();
    
    // Normalize all dictionary keys
    for (const cardName of Object.keys(EXPANDED_CARD_DICTIONARY)) {
      const normalized = cardName
        .toLowerCase()
        .replace(/[,.'"\-]/g, ' ')  // Remove punctuation
        .replace(/\s+/g, ' ')        // Normalize whitespace
        .trim();
      
      // Only store first occurrence (avoid overwriting)
      if (!normalizedDictionaryCache.has(normalized)) {
        normalizedDictionaryCache.set(normalized, cardName);
      }
    }
  }
  
  return normalizedDictionaryCache;
}

// ============================================================================
// REGEX PATTERNS
// ============================================================================

const PATTERNS = {
  // P/T patterns like "5/5", "2/2"
  powerToughness: /\b(\d+)\/(\d+)\b/g,
  
  // Combat action words
  combatActions: /\b(blocks?|attacks?|blocking|attacking|combat|damage)\b/i,
  
  // Response/timing words
  responseWords: /\b(in response|responds?|counter|before|after|when|while|during)\b/i,
  
  // Stack words
  stackWords: /\b(stack|resolves?|fizzles?|countered?|priority)\b/i,
  
  // Question types
  howDoesWork: /\bhow\s+(does|do|would)\s+.+\s+work/i,
  whatHappens: /\bwhat\s+(happens?|would happen|occurs?)/i,
  whyQuestion: /\bwhy\s+(does|do|is|are|can|can't|cannot)/i,
  canQuestion: /\bcan\s+(i|you|we|they|a|the|my)\b/i,
  
  // Combat keywords
    combatKeywords: /\b(first strike|double strike|doublestrike|deathtouch|trample|lifelink|vigilance|menace|flying|reach|indestructible|protection)\b/i,
  
  // Layer cards
  layerCards: /\b(humility|opalescence|blood moon|urborg|dryad of the ilysian grove|painter's servant|dress down)\b/i,
  
  // Replacement effect cards
  replacementCards: /\b(rest in peace|leyline of the void|grafdigger's cage|replacement effect)\b/i,
  
  // Zone move cards/keywords
  zoneMoveCards: /\b(flicker|blink|ephemerate|flickerwisp|cloudshift|exile and return|persist|undying|dredge)\b/i,
  
  // Non-rules indicators
  nonRulesIndicators: /\b(lore|story|flavor|best|worst|meme|joke|competitive|meta|price|value|buy|sell|trade|cost|worth|should i play|deck should|what deck)\b/i,
  
  // Card name pattern (capitalized words)
  possibleCardName: /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\b/g,
  
  // Damage words
  damageWords: /\b(damage|deals?\s+\d+|takes?\s+\d+)\b/i,
  
  // Priority words
  priorityWords: /\b(priority|pass|hold|active player|non-active)\b/i,
};

// ============================================================================
// WELL-KNOWN CARD NAMES
// ============================================================================

const KNOWN_CARD_NAMES = new Set([
  'lightning bolt', 'giant growth', 'shock', 'counterspell',
  'wrath of god', 'path to exile', 'swords to plowshares',
  'blood moon', 'humility', 'opalescence', 'urborg',
  'dryad of the ilysian grove', "painter's servant",
  'dress down',  // Important: Add Dress Down to known card names
  'rest in peace', 'leyline of the void', 'grafdigger\'s cage',
  'flickerwisp', 'ephemerate', 'cloudshift', 'restoration angel',
  'blood artist', 'zulaport cutthroat', 'cruel celebrant',
  'panharmonicon', 'yarok', 'yarok, the desecrated',
  'aether vial', 'collected company', 'chord of calling',
  'thoughtseize', 'inquisition of kozilek', 'duress',
  'storm crow', 'colossal dreadmaw', 'grizzly bears',
  'serra angel', 'shivan dragon', 'dark ritual',
  'llanowar elves', 'birds of paradise', 'noble hierarch',
  'tarmogoyf', 'snapcaster mage', 'dark confidant',
  'jace, the mind sculptor', 'liliana of the veil',
  'uro, titan of nature\'s wrath', 'oko, thief of crowns',
  'mulldrifter', 'thragtusk', 'siege rhino',
  'goblin guide', 'monastery swiftspear', 'eidolon of the great revel',
  'death\'s shadow', 'scourge of the skyclaves', 'murktide regent',
  'solitude', 'fury', 'grief', 'endurance', 'subtlety',
  'force of will', 'force of negation', 'pact of negation',
  'chalice of the void', 'trinisphere', 'ensnaring bridge',
  'birthing pod', 'pod',
  'kitchen finks', 'finks',  // Persist card
  'murderous redcap', 'redcap',  // Persist card
  'black lotus'  // For price questions
]);

// ============================================================================
// QUESTION ANALYZER CLASS
// ============================================================================

export class QuestionAnalyzer {
  /**
   * Analyze a question and extract features
   */
  public analyze(
    text: string,
    userProfile?: UserProfile
  ): AnalyzedQuestion {
    const normalizedText = this.normalizeText(text);
    
    // Extract basic features
    const cardNames = this.extractCardNames(normalizedText, userProfile);
    const ptValues = this.extractPTValues(normalizedText);
    const keywordHints = getKeywordHints(normalizedText);
    const keywords = this.extractKeywords(normalizedText);
    const ruleTopics = getTopicsFromHints(keywordHints);
    const intentHints = getIntentHintsFromKeywords(keywordHints);
    
    // Build feature vector
    const features = this.buildFeatures(normalizedText, cardNames, ptValues, ruleTopics);
    
    // Detect question properties
    const mentionsCombat = this.detectsCombat(normalizedText, features);
    const mentionsTiming = this.detectsTiming(normalizedText, features);
    const mentionsInteraction = this.detectsInteraction(normalizedText, cardNames);
    const looksLikeNonRules = this.detectsNonRules(normalizedText, features);
    
    // Build compound features (CD17 holistic fixes)
    // Pass cardNames to detectCompoundFeatures for better detection
    const compoundFeatures = this.detectCompoundFeatures(normalizedText, keywords, cardNames);
    
    return {
      text,
      normalizedText,
      cardNames,
      keywords,
      ruleTopics,
      ptValues,
      intentHints,
      mentionsCombat,
      mentionsTiming,
      mentionsInteraction,
      looksLikeNonRules,
      features: {
        ...features,
        ...compoundFeatures
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // TEXT NORMALIZATION
  // --------------------------------------------------------------------------
  
  private normalizeText(text: string): string {
    return text
      .toLowerCase()
      .replace(/['']/g, "'")
      .replace(/[""]/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  /**
   * Normalize card name for matching (remove punctuation, commas)
   */
  private normalizeCardName(cardName: string): string {
    return cardName
      .toLowerCase()
      .replace(/[,.'"\-]/g, ' ')  // Remove commas, periods, quotes, hyphens
      .replace(/\s+/g, ' ')        // Normalize whitespace
      .trim();
  }
  
  // --------------------------------------------------------------------------
  // CARD NAME EXTRACTION
  // --------------------------------------------------------------------------
  
  private extractCardNames(
    text: string,
    userProfile?: UserProfile
  ): string[] {
    const found: string[] = [];
    const lowerText = text.toLowerCase();
    const normalizedText = this.normalizeCardName(text);
    
    // ========================================================================
    // STEP 1: Check user aliases (highest priority)
    // ========================================================================
    // Track all aliases matched from user profile to prevent COMMON_ALIASES conflicts
    const userAliasesMatched = new Set<string>();
    
    if (userProfile?.aliases) {
      for (const [alias, cardName] of Object.entries(userProfile.aliases)) {
        const aliasLower = alias.toLowerCase();
        // Use word boundary matching for better accuracy
        const aliasRegex = new RegExp(`\\b${aliasLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (aliasRegex.test(text)) {
          const normalizedCardName = this.normalizeCardName(cardName);
          if (!found.includes(normalizedCardName)) {
            found.push(normalizedCardName);
            userAliasesMatched.add(aliasLower); // Track matched alias
          }
        }
      }
    }
    
    // ========================================================================
    // STEP 2: Check KNOWN_CARD_NAMES (fast path for common cards)
    // ========================================================================
    // Sort by length (longest first) to match "Urborg, Tomb of Yawgmoth" before "Urborg"
    const sortedCardNames = Array.from(KNOWN_CARD_NAMES).sort((a, b) => b.length - a.length);
    
    // Create normalized card name map
    const normalizedCardMap = new Map<string, string>();
    for (const cardName of sortedCardNames) {
      const normalized = this.normalizeCardName(cardName);
      if (!normalizedCardMap.has(normalized)) {
        normalizedCardMap.set(normalized, cardName);
      }
    }
    
    // Match using normalized text
    for (const [normalizedCard, originalCard] of normalizedCardMap.entries()) {
      // Check if normalized card name appears in normalized text
      if (normalizedText.includes(normalizedCard)) {
        // Verify it's a complete word match (not substring)
        if (this.matchesWordSequence(normalizedText, normalizedCard)) {
          if (!found.includes(originalCard)) {
            found.push(originalCard);
          }
        }
      }
    }
    
    // Also check original text with word boundaries for exact matches
    for (const cardName of sortedCardNames) {
      const cardRegex = new RegExp(`\\b${cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (cardRegex.test(text) && !found.includes(cardName)) {
        found.push(cardName);
      }
    }
    
    // ========================================================================
    // STEP 3: Check COMMON_ALIASES (CD21 enhancement)
    // ========================================================================
    // Check for common aliases like "rip" → "rest in peace"
    // Skip if user alias already matched this term (user aliases take priority)
    for (const [alias, cardName] of Object.entries(COMMON_ALIASES)) {
      const aliasLower = alias.toLowerCase().trim();
      
      // Skip if user alias already matched this term
      if (userAliasesMatched.has(aliasLower)) {
        continue;
      }
      
      const aliasRegex = new RegExp(`\\b${aliasLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (aliasRegex.test(text)) {
        const normalizedCardName = this.normalizeCardName(cardName);
        if (!found.includes(normalizedCardName)) {
          found.push(normalizedCardName);
        }
      }
    }
    
    // ========================================================================
    // STEP 4: Check EXPANDED_CARD_DICTIONARY (CD21 enhancement - comprehensive)
    // ========================================================================
    // Only check if we haven't found enough matches (performance optimization)
    // Also check lowercase queries that might not have matched yet
    const MAX_DICTIONARY_MATCHES = 10; // Performance limit (reduced from 20 for better performance)
    let dictionaryMatchCount = 0;
    
    // Use cached normalized dictionary for performance
    const dictionaryNormalizedMap = getNormalizedDictionaryCache();
    
    // Normalize query text for matching (case-insensitive, punctuation removed)
    const queryNormalized = normalizedText.toLowerCase();
    
    // Match against EXPANDED_CARD_DICTIONARY using normalized lookup
    for (const [normalizedCard, originalCard] of dictionaryNormalizedMap.entries()) {
      if (dictionaryMatchCount >= MAX_DICTIONARY_MATCHES) {
        break; // Performance: Stop after MAX matches
      }
      
      // Skip if already found
      if (found.includes(originalCard)) {
        continue;
      }
      
      // Check if normalized card name appears in normalized query text
      if (queryNormalized.includes(normalizedCard)) {
        // Verify it's a complete word match (not substring)
        if (this.matchesWordSequence(queryNormalized, normalizedCard)) {
          found.push(originalCard);
          dictionaryMatchCount++;
          
          // Log for debugging (can be removed in production)
          if (process.env.DEBUG_CARD_DETECTION) {
            console.log(`[DEBUG] Detected card from EXPANDED_CARD_DICTIONARY: ${originalCard}`);
          }
        }
      }
    }
    
    // Also check original text with word boundaries for exact matches in dictionary
    // This handles case-sensitive matches like "Dress Down" vs "dress down"
    for (const cardName of Object.keys(EXPANDED_CARD_DICTIONARY)) {
      if (dictionaryMatchCount >= MAX_DICTIONARY_MATCHES) {
        break;
      }
      
      if (found.includes(cardName)) {
        continue;
      }
      
      // Case-insensitive word boundary match
      const cardRegex = new RegExp(`\\b${cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (cardRegex.test(text)) {
        found.push(cardName);
        dictionaryMatchCount++;
      }
    }
    
    // ========================================================================
    // STEP 5: Look for capitalized multi-word phrases (potential card names)
    // ========================================================================
    const originalText = text; // Use original for capitalization check
    const matches = originalText.match(PATTERNS.possibleCardName);
    if (matches) {
      for (const match of matches) {
        const lower = match.toLowerCase();
        const normalized = this.normalizeCardName(match);
        
        // CRITICAL FIX: Filter out P/T values like "5/5", "2/2" that match the pattern
        // These are power/toughness descriptors, not card names
        if (PATTERNS.powerToughness.test(match)) {
          continue; // Skip P/T values
        }
        
        // Skip common words
        if (!['the', 'a', 'an', 'if', 'when', 'what', 'how', 'why', 'can', 'does', 'do', 'is', 'are', 'i', 'my', 'this', 'that'].includes(lower)) {
          // Check if normalized version matches a known card
          if (normalizedCardMap.has(normalized)) {
            const originalCard = normalizedCardMap.get(normalized)!;
            if (!found.includes(originalCard)) {
              found.push(originalCard);
            }
          } else if (dictionaryNormalizedMap.has(normalized)) {
            // Check against EXPANDED_CARD_DICTIONARY
            const originalCard = dictionaryNormalizedMap.get(normalized)!;
            if (!found.includes(originalCard)) {
              found.push(originalCard);
            }
          } else if (!found.includes(lower)) {
            // Only add if it looks like a card name (2+ words or in known list)
            // Also skip single-digit numbers or P/T patterns
            if ((match.includes(' ') || KNOWN_CARD_NAMES.has(lower) || lower in EXPANDED_CARD_DICTIONARY) && 
                !/^\d+\/\d+$/.test(match) && // Not a P/T value
                !/^\d+$/.test(match)) {      // Not just a number
              found.push(lower);
            }
          }
        }
      }
    }
    
    // ========================================================================
    // STEP 6: Optional Fuzzy Matching Fallback (only if no matches found)
    // ========================================================================
    // Only enabled if ENABLE_FUZZY_MATCHING=true and no matches found
    // Note: Fuzzy matching is disabled by default and requires fuse.js
    // To enable: npm install fuse.js && ENABLE_FUZZY_MATCHING=true
    // For now, fuzzy matching is skipped to keep the API synchronous
    // Future enhancement: Can be added as an async optional step
    
    // ========================================================================
    // AMBIGUITY MONITORING: Log when too many matches are detected
    // ========================================================================
    const MAX_EXPECTED_MATCHES = 3;
    if (found.length > MAX_EXPECTED_MATCHES) {
      const logMessage = `[CARD_DETECTION] Multiple card matches detected (${found.length}): ${found.join(', ')}`;
      
      if (process.env.CARD_MATCH_DEBUG === 'true' || process.env.DEBUG_CARD_DETECTION === 'true') {
        console.warn(logMessage);
        console.warn(`  Query: "${text}"`);
      }
      
      // Optional: Log to file if CARD_DETECTION_LOG_FILE is set
      // Note: File logging is synchronous to avoid making the API async
      // If file logging fails, it's silently ignored to avoid breaking the flow
      if (process.env.CARD_DETECTION_LOG_FILE) {
        try {
          const logEntry = {
            timestamp: new Date().toISOString(),
            query: text,
            matches: found,
            count: found.length
          };
          appendFileSync(
            process.env.CARD_DETECTION_LOG_FILE,
            JSON.stringify(logEntry) + '\n'
          );
        } catch (error) {
          // Silently fail if logging fails - don't break card detection
          if (process.env.DEBUG_CARD_DETECTION) {
            console.warn('[DEBUG] File logging failed:', error);
          }
        }
      }
    }
    
    return [...new Set(found)];
  }
  
  /**
   * Helper method to verify word sequence match
   * Ensures all words in card name appear consecutively in text
   */
  private matchesWordSequence(text: string, cardName: string): boolean {
    const cardWords = cardName.split(/\s+/).filter(w => w.length > 0);
    const textWords = text.split(/\s+/).filter(w => w.length > 0);
    
    // Check if all words appear in sequence
    for (let i = 0; i <= textWords.length - cardWords.length; i++) {
      let match = true;
      for (let j = 0; j < cardWords.length; j++) {
        if (textWords[i + j] !== cardWords[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        return true;
      }
    }
    return false;
  }
  
  // --------------------------------------------------------------------------
  // P/T VALUE EXTRACTION
  // --------------------------------------------------------------------------
  
  private extractPTValues(text: string): Array<{ power: number; toughness: number }> {
    const values: Array<{ power: number; toughness: number }> = [];
    const matches = text.matchAll(PATTERNS.powerToughness);
    
    for (const match of matches) {
      values.push({
        power: parseInt(match[1], 10),
        toughness: parseInt(match[2], 10)
      });
    }
    
    return values;
  }
  
  // --------------------------------------------------------------------------
  // KEYWORD EXTRACTION
  // --------------------------------------------------------------------------
  
  private extractKeywords(text: string): string[] {
    const keywords: string[] = [];
    const keywordList = [
      'flying', 'first strike', 'double strike', 'deathtouch', 'trample',
      'lifelink', 'vigilance', 'menace', 'reach', 'haste', 'flash',
      'indestructible', 'hexproof', 'shroud', 'protection', 'unblockable',
      'wither', 'infect', 'persist', 'undying', 'dredge', 'cascade',
      'storm', 'flashback', 'madness', 'cycling', 'kicker', 'overload',
      'split second', 'convoke', 'delve',
      // Add plural/verb forms for better detection
      'fizzle', 'fizzles', 'fizzled',  // Stack timing
      'blink', 'blinks', 'blinked',    // Zone replacement
      'flicker', 'flickers', 'flickered' // Zone replacement
    ];
    
    const lowerText = text.toLowerCase();
    
    // Check for exact keyword matches (including plurals/verbs)
    for (const kw of keywordList) {
      // Use word boundary matching for better accuracy
      const kwRegex = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (kwRegex.test(lowerText)) {
        // Normalize to base form for consistency
        const baseForm = kw.replace(/s$/, '').replace(/ed$/, '').replace(/ing$/, '');
        if (!keywords.includes(baseForm) && !keywords.includes(kw)) {
          keywords.push(kw);
        }
      }
    }
    
    // Also check for compound keyword patterns
    const compoundPatterns = [
      { pattern: /\bfirst strike.*deathtouch|deathtouch.*first strike\b/i, keyword: 'first strike deathtouch' },
      { pattern: /\bfirst strike.*trample|trample.*first strike\b/i, keyword: 'first strike trample' },
      { pattern: /\bdeathtouch.*trample|trample.*deathtouch\b/i, keyword: 'deathtouch trample' }
    ];
    
    for (const compound of compoundPatterns) {
      if (compound.pattern.test(lowerText) && !keywords.includes(compound.keyword)) {
        keywords.push(compound.keyword);
      }
    }
    
    return keywords;
  }
  
  // --------------------------------------------------------------------------
  // FEATURE BUILDING
  // --------------------------------------------------------------------------
  
  private buildFeatures(
    text: string,
    cardNames: string[],
    ptValues: Array<{ power: number; toughness: number }>,
    ruleTopics: RuleTopic[]
  ): QuestionFeatures {
    const topicScores: Record<RuleTopic, number> = {
      'combat': 0,
      'continuous': 0,
      'layers': 0,
      'stack': 0,
      'timing': 0,
      'triggers': 0,
      'replacement': 0,
      'zone-move': 0,
      'targeting': 0,
      'state-based': 0,
      'keywords': 0,
      'costs': 0,
      'mana': 0,
      'turn-structure': 0
    };
    
    // Boost detected topics
    for (const topic of ruleTopics) {
      topicScores[topic] = (topicScores[topic] || 0) + 0.5;
    }
    
    // Additional topic detection
    if (PATTERNS.combatActions.test(text)) topicScores.combat += 0.3;
    if (PATTERNS.stackWords.test(text)) topicScores.stack += 0.3;
    if (PATTERNS.responseWords.test(text)) topicScores.timing += 0.3;
    if (PATTERNS.damageWords.test(text)) topicScores.combat += 0.2;
    if (PATTERNS.priorityWords.test(text)) topicScores.timing += 0.2;
    
    return {
      hasPowerToughness: ptValues.length > 0,
      hasBlocksAttacks: PATTERNS.combatActions.test(text),
      hasDamageWords: PATTERNS.damageWords.test(text),
      hasCombatKeywords: PATTERNS.combatKeywords.test(text),
      
      hasResponseWords: PATTERNS.responseWords.test(text),
      hasStackWords: PATTERNS.stackWords.test(text),
      hasPriorityWords: PATTERNS.priorityWords.test(text),
      
      cardCount: cardNames.length,
      hasLayerCards: PATTERNS.layerCards.test(text),
      hasReplacementCards: PATTERNS.replacementCards.test(text),
      hasZoneMoveCards: PATTERNS.zoneMoveCards.test(text),
      
      isHowDoesWork: PATTERNS.howDoesWork.test(text),
      isWhatHappens: PATTERNS.whatHappens.test(text),
      isWhyQuestion: PATTERNS.whyQuestion.test(text),
      isCanQuestion: PATTERNS.canQuestion.test(text),
      
      topicScores
    };
  }
  
  // --------------------------------------------------------------------------
  // DETECTION HELPERS
  // --------------------------------------------------------------------------
  
  private detectsCombat(text: string, features: QuestionFeatures): boolean {
    return (
      features.hasBlocksAttacks ||
      features.hasCombatKeywords ||
      (features.hasPowerToughness && features.hasDamageWords) ||
      /\b(combat|attack|block|damage step)\b/i.test(text)
    );
  }
  
  private detectsTiming(text: string, features: QuestionFeatures): boolean {
    return (
      features.hasResponseWords ||
      features.hasStackWords ||
      features.hasPriorityWords ||
      /\b(when can|timing|instant speed|sorcery speed)\b/i.test(text)
    );
  }
  
  private detectsInteraction(text: string, cardNames: string[]): boolean {
    // 2+ cards suggests interaction question
    if (cardNames.length >= 2) return true;
    
    // Keywords suggesting interaction
    return /\b(interact|together|combine|with|and|versus|vs\.?)\b/i.test(text);
  }
  
  // --------------------------------------------------------------------------
  // COMPOUND FEATURE DETECTION (CD17 Holistic Fixes)
  // --------------------------------------------------------------------------
  
  /**
   * Detect compound features that indicate specific intent combinations
   */
  private detectCompoundFeatures(
    text: string,
    keywords: string[],
    cardNames: string[] = []
  ): Pick<QuestionFeatures, 'hasCombatOverlap' | 'hasEffectPlusStack' | 'hasFizzle' | 'hasETB' | 'hasCardEffectStackInteraction' | 'hasTriggeredAbilityResponse' | 'hasStaticEffectWithTiming' | 'hasKeywordInteractionConflict' | 'hasRuleConflict' | 'hasSimultaneousTriggerResolution' | 'hasCombatWithLayerModifier'> {
    const lowerText = text.toLowerCase();
    
    // hasCombatOverlap: Multiple combat keywords together
    const combatKeywords = ['first strike', 'double strike', 'trample', 'deathtouch', 'lifelink', 'menace', 'vigilance', 'flying', 'reach'];
    const foundCombatKeywords = combatKeywords.filter(k => 
      keywords.some(ak => ak.toLowerCase() === k) || lowerText.includes(k)
    );
    const hasCombatOverlap = foundCombatKeywords.length >= 2;
    
    // hasFizzle: Fizzle keyword detected
    const hasFizzle = /\b(fizzle|fizzles|fizzled)\b/i.test(lowerText);
    
    // hasETB: ETB/enters the battlefield detected
    const hasETB = /\b(etb|enters?\s+the\s+battlefield|enters?|blink|blinks|flicker|flickers)\b/i.test(lowerText);
    
    // hasEffectPlusStack: ETB/zone move + stack timing
    const hasEffectPlusStack = hasETB && (hasFizzle || /\b(stack|resolve|resolves|priority)\b/i.test(lowerText));
    
    // hasCardEffectStackInteraction: Card effect + stack interaction (e.g., "respond to [card]'s trigger")
    // More flexible patterns to catch various phrasings (CD17 Final Fix)
    const hasCardNames = cardNames.length > 0;
    const hasTriggerKeyword = /\b(trigger|ability|triggers|abilities)\b/i.test(lowerText);
    const hasResolvesQuestion = /\b(what|which|how).*\b(resolves?|first|order|stack)\b/i.test(lowerText);
    const hasRespondPattern = /\brespond\s+(to|with)\b/i.test(lowerText);
    
    // Enhanced patterns for card effect + stack interaction (CD17 Final Fix - Enhanced)
    const hasCardEffectStackInteraction = 
      // "respond(ed|s|ing) to/with [card] trigger/ability" (handles all verb forms)
      /\brespond(ed|s|ing)?\s+(to|with)\b.*?\b(trigger|ability|effect)\b/i.test(lowerText) ||
      // Card names + trigger + resolves question (comprehensive pattern)
      (hasCardNames && hasTriggerKeyword && hasResolvesQuestion) ||
      // "[card] trigger + stack/resolves"
      /\b(card|creature|spell).*\b(trigger|ability).*\b(stack|resolve|resolves)\b/i.test(lowerText) ||
      // "what resolves first" + trigger/ability
      (/\b(what resolves|resolves first|order|stack order)\b/i.test(lowerText) && hasTriggerKeyword) ||
      // "respond to [card] trigger/ability + what/which/how + resolve/resolves/first"
      /\brespond to .+ (trigger|ability).+ (what|which|how).* (resolve|resolves|first)\b/i.test(lowerText) ||
      // "(stack|resolves) + (first|next)" patterns
      /\b(stack|resolves?)\b.*\b(first|next|order)\b/i.test(lowerText) ||
      // "what.*resolves.*(first|last)" patterns
      /\bwhat.*resolves?.*\b(first|last|next)\b/i.test(lowerText) ||
      // Specific card patterns: "Aether Vial trigger" + response
      /\b(aether vial|vial).*\b(trigger|ability|effect)\b.*\brespond(ed|ing|s)?\b/i.test(lowerText) ||
      // "trigger resolves/goes off/fires" + timing
      /\btrigger.*\b(resolves?|goes off|fires)\b.*(first|next|before|after)?/i.test(lowerText) ||
      // "what resolves/happens" + order/timing
      /\bwhat\s+(resolves?|happens).*?\b(order|first|next|before|after)\b/i.test(lowerText);
    
    // hasTriggeredAbilityResponse: Triggered ability + response/timing question (CD17 Final Fix)
    const hasTriggeredAbilityResponse = 
      // "respond to triggered ability/effect"
      /\brespond.*triggered?\s+(ability|effect)\b/i.test(lowerText) ||
      // "trigger" + (resolve|stack|respond|answer|timing)
      /\btrigger.*\b(resolve|stack|respond|answer|timing)\b/i.test(lowerText) ||
      // Card names + trigger + respond/resolves
      (hasCardNames && hasTriggerKeyword && (hasRespondPattern || hasResolvesQuestion)) ||
      // "ability goes on the stack" + timing question
      /\b(ability|trigger).*\b(goes on the stack|waits to resolve|in response to)\b/i.test(lowerText);
    
    // Future-proof compound features (CD17+)
    // hasStaticEffectWithTiming: Static effect + timing question (e.g., "Leyline + flash")
    const hasStaticEffectWithTiming = /\b(leyline|static|enchantment).*\b(flash|instant|timing|when can)\b/i.test(lowerText) ||
                                      /\b(flash|instant).*\b(leyline|static|enchantment)\b/i.test(lowerText);
    
    // hasKeywordInteractionConflict: Keyword interaction conflict (e.g., "Hexproof + Protection")
    const hasKeywordInteractionConflict = (/\b(hexproof|shroud)\b/i.test(lowerText) && /\b(protection)\b/i.test(lowerText)) ||
                                         (/\b(protection)\b/i.test(lowerText) && /\b(hexproof|shroud)\b/i.test(lowerText));
    
    // hasRuleConflict: Rule conflict (e.g., "Blood Moon + Urborg")
    const hasRuleConflict = (/\b(blood moon|urborg)\b/i.test(lowerText) && /\b(interact|conflict|work together|both)\b/i.test(lowerText)) ||
                           (/\b(layer|layers)\b/i.test(lowerText) && /\b(conflict|interact|both|together)\b/i.test(lowerText));
    
    // hasSimultaneousTriggerResolution: Two abilities resolve at the same time (Future-proof)
    const hasSimultaneousTriggerResolution = /\b(two|both|multiple).*\b(abilities?|triggers?)\b.*\b(resolve|resolve at the same time|simultaneous)\b/i.test(lowerText) ||
                                            /\b(simultaneous|at the same time).*\b(abilities?|triggers?)\b/i.test(lowerText);
    
    // hasCombatWithLayerModifier: Combat + layer effect cards (e.g., "combat with Humility")
    const hasCombatContext = hasCombatOverlap || 
                             /\b(combat|attack|block|damage|attacks?|blocks?|blocking|attacking)\b/i.test(lowerText) ||
                             /\b(\d+\s*\/\s*\d+).*(block|attack|combat)/i.test(lowerText);
    const hasLayerCards = PATTERNS.layerCards.test(lowerText) || 
                          cardNames.some(name => ['humility', 'opalescence', 'blood moon', 'urborg', 'dress down'].includes(name.toLowerCase()));
    const hasCombatWithLayerModifier = hasCombatContext && hasLayerCards;
    
    return {
      hasCombatOverlap,
      hasEffectPlusStack,
      hasFizzle,
      hasETB,
      hasCardEffectStackInteraction,
      hasTriggeredAbilityResponse,
      hasStaticEffectWithTiming,
      hasKeywordInteractionConflict,
      hasRuleConflict,
      hasSimultaneousTriggerResolution,
      hasCombatWithLayerModifier
    };
  }
  
  private detectsNonRules(text: string, features: QuestionFeatures): boolean {
    // Strong non-rules indicators that override card name detection
    const strongNonRulesPatterns = /\b(price|cost|worth|how much|buy|sell|trade|value|meme|joke|good card|best card|worst card|storm crow)\b/i;
    if (strongNonRulesPatterns.test(text)) {
      return true;  // Always match these, even with card names
    }
    
    // Check for non-rules indicators
    if (PATTERNS.nonRulesIndicators.test(text)) return true;
    
    // If card names are detected, reduce aggressiveness for vague patterns
    if (features.cardCount > 0) {
      // Don't match vague verbs like "explain" if card names present
      return false;
    }
    
    // No rules-related features at all
    const hasRulesFeatures = (
      features.hasBlocksAttacks ||
      features.hasCombatKeywords ||
      features.hasResponseWords ||
      features.hasStackWords ||
      features.topicScores.combat > 0 ||
      features.topicScores.stack > 0 ||
      features.topicScores.timing > 0 ||
      features.topicScores.triggers > 0
    );
    
    // Very short question with no rules features
    if (!hasRulesFeatures && text.split(' ').length < 5) {
      return true;
    }
    
    return false;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createQuestionAnalyzer(): QuestionAnalyzer {
  return new QuestionAnalyzer();
}
