/**
 * MTG Adaptive Router - Question Analyzer
 * 
 * Analyzes user questions to extract features for intent routing.
 * Handles card name detection, keyword extraction, and topic identification.
 * 
 * CD20: Now uses SmartCardDetector for comprehensive card name detection
 * with support for 30k+ card dictionary, aliases, and fuzzy matching.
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
import {
  SmartCardDetector,
  createSmartCardDetector,
  DetectedCard,
  CardDetectionResult
} from '../semantic/smart-card-detector';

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
  combatKeywords: /\b(first strike|double strike|deathtouch|trample|lifelink|vigilance|menace|flying|reach|indestructible|protection)\b/i,
  
  // Layer cards
  layerCards: /\b(humility|opalescence|blood moon|urborg|dryad of the ilysian grove|painter's servant|dress down|yixlid jailer|godhead of awe)\b/i,
  
  // Layer system phrases (Step 1.A.4 - explicit layer questions)
  layerPhrases: /\b(layer\s*[1-7]|layer system|layers|timestamp\s*(order|vs|versus)?|dependency\s*(rule|order)?|continuous\s+effect|power\s+and\s+toughness\s+(setting|changing)|characteristic.defining|cda)\b/i,
  
  // Replacement effect cards (Step 1.A.1 - expanded Rest in Peace)
  replacementCards: /\b(rest in peace|rip|leyline of the void|grafdigger'?s cage|replacement effect|graveyard exiled|cards?\s+can'?t\s+go\s+to\s+(the\s+)?graveyard|if\s+.+\s+would\s+.+\s+instead)\b/i,
  
  // Zone move cards/keywords (Step 1.A.2 - added dredge variations)
  zoneMoveCards: /\b(flicker|blink|ephemerate|flickerwisp|cloudshift|exile\s+and\s+return|persist|undying|dredge\s*\d*|golgari\s+grave.?troll|stinkweed\s+imp|life\s+from\s+the\s+loam)\b/i,
  
  // Turn structure patterns (Step 1.A.3 - expanded)
  turnStructure: /\b(phases?\s+of\s+(a|the)\s+turn|turn\s+structure|describe\s+(the\s+)?turn|beginning\s+phase|upkeep\s+(step|trigger)?|draw\s+step|main\s+phase|precombat|postcombat|combat\s+phase|end\s+step|cleanup\s+step|untap\s+step|turn\s+order)\b/i,
  
  // State-based actions
  sbaPatterns: /\b(state.based|sba|legend\s+rule|0\s+toughness|lethal\s+damage|simultaneous|when\s+does\s+.+\s+die|check\s+(for\s+)?death)\b/i,
  
  // Non-rules indicators
  nonRulesIndicators: /\b(lore|story|flavor|best|worst|meme|joke|competitive|meta|price|value|buy|sell|trade)\b/i,
  
  // Card name pattern (capitalized words)
  possibleCardName: /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\b/g,
  
  // Damage words
  damageWords: /\b(damage|deals?\s+\d+|takes?\s+\d+)\b/i,
  
  // Priority words
  priorityWords: /\b(priority|pass|hold|active player|non-active)\b/i,
  
  // Dredge-specific patterns (Step 1.A.2)
  dredgePatterns: /\b(dredge|mill.*(dredge|graveyard)|graveyard.*(dredge|mill)|replace.*(draw|library))\b/i,
  
  // Exile patterns (for zone replacement)
  exilePatterns: /\b(exile|exiled|exiling|from\s+exile|to\s+exile|exiled\s+from\s+graveyard)\b/i,
  
  // General rules indicators
  generalRulesIndicators: /\b(comprehensive\s+rules?|cr\s+\d|rule\s+\d|mtg\s+rules?|how\s+do\s+.+\s+rules?\s+work)\b/i,
};

// ============================================================================
// QUESTION ANALYZER CLASS
// ============================================================================

export class QuestionAnalyzer {
  private cardDetector: SmartCardDetector;
  
  constructor() {
    this.cardDetector = createSmartCardDetector({
      enableFuzzyMatching: false, // Enable if needed
      debug: false
    });
  }
  
  /**
   * Analyze a question and extract features
   */
  public analyze(
    text: string,
    userProfile?: UserProfile
  ): AnalyzedQuestion {
    const normalizedText = this.normalizeText(text);
    
    // Extract card names using SmartCardDetector (CD20)
    const cardDetection = this.cardDetector.detect(
      normalizedText,
      userProfile?.aliases
    );
    const cardNames = cardDetection.cardNames;
    
    // Extract other features
    const ptValues = this.extractPTValues(normalizedText);
    const keywordHints = getKeywordHints(normalizedText);
    const keywords = this.extractKeywords(normalizedText);
    const ruleTopics = getTopicsFromHints(keywordHints);
    const intentHints = getIntentHintsFromKeywords(keywordHints);
    
    // Build feature vector
    const features = this.buildFeatures(normalizedText, cardNames, ptValues, ruleTopics, cardDetection);
    
    // Detect question properties
    const mentionsCombat = this.detectsCombat(normalizedText, features);
    const mentionsTiming = this.detectsTiming(normalizedText, features);
    const mentionsInteraction = this.detectsInteraction(normalizedText, cardNames);
    const looksLikeNonRules = this.detectsNonRules(normalizedText, features);
    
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
      features
    };
  }
  
  /**
   * Get the underlying card detector for advanced use
   */
  public getCardDetector(): SmartCardDetector {
    return this.cardDetector;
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
      'split second', 'convoke', 'delve'
    ];
    
    const lowerText = text.toLowerCase();
    for (const kw of keywordList) {
      if (lowerText.includes(kw)) {
        keywords.push(kw);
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
    ruleTopics: RuleTopic[],
    cardDetection?: CardDetectionResult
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
    
    // New pattern-based topic boosting
    if (PATTERNS.layerPhrases.test(text)) topicScores.layers += 0.4;
    if (PATTERNS.turnStructure.test(text)) topicScores['turn-structure'] += 0.4;
    if (PATTERNS.sbaPatterns.test(text)) topicScores['state-based'] += 0.4;
    if (PATTERNS.dredgePatterns.test(text)) {
      topicScores['zone-move'] += 0.3;
      topicScores.replacement += 0.3;
    }
    if (PATTERNS.exilePatterns.test(text)) topicScores['zone-move'] += 0.2;
    
    // Detect zone replacement signals
    const hasZoneReplacement = 
      PATTERNS.replacementCards.test(text) ||
      PATTERNS.dredgePatterns.test(text) ||
      (PATTERNS.exilePatterns.test(text) && /\b(graveyard|instead|would)\b/i.test(text));
    
    // Detect layer system question (not card interaction)
    const hasLayerPhrases = PATTERNS.layerPhrases.test(text);
    
    // Detect turn structure question
    const hasTurnStructure = PATTERNS.turnStructure.test(text);
    
    // Detect SBA question
    const hasSBAQuestion = PATTERNS.sbaPatterns.test(text);
    
    // Detect general rules question
    const hasGeneralRulesPhrases = 
      PATTERNS.generalRulesIndicators.test(text) ||
      (hasLayerPhrases && cardNames.length === 0) ||
      hasTurnStructure ||
      hasSBAQuestion;
    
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
      
      // New feature flags
      hasLayerPhrases,
      hasTurnStructure,
      hasSBAQuestion,
      hasZoneReplacement,
      hasDredge: PATTERNS.dredgePatterns.test(text),
      hasExile: PATTERNS.exilePatterns.test(text),
      hasGeneralRulesPhrases,
      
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
  
  private detectsNonRules(text: string, features: QuestionFeatures): boolean {
    // Check for non-rules indicators
    if (PATTERNS.nonRulesIndicators.test(text)) return true;
    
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
