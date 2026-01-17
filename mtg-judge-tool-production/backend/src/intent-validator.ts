/**
 * Intent Validator
 * 
 * Validates NLIntent structure and enriches with additional context.
 * Does NOT call external services - purely local validation.
 */

import {
  NLIntent,
  NLIntentKind,
  ValidationResult,
  ProcessedIntent,
  COMBAT_KEYWORDS
} from './types.js';

// ============================================================================
// INTENT VALIDATOR CLASS
// ============================================================================

export class IntentValidator {
  /**
   * Validate an NLIntent
   */
  validate(nlIntent: NLIntent | null | undefined): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];
    
    // Check if intent exists
    if (!nlIntent) {
      return {
        isValid: false,
        errors: ['No intent provided'],
        warnings: []
      };
    }
    
    // Validate kind
    if (!this.isValidKind(nlIntent.kind)) {
      errors.push(`Invalid intent kind: ${nlIntent.kind}`);
    }
    
    // Validate card mentions structure
    if (!Array.isArray(nlIntent.cardMentions)) {
      errors.push('cardMentions must be an array');
    }
    
    // Kind-specific validation
    switch (nlIntent.kind) {
      case 'combat':
        this.validateCombatIntent(nlIntent, errors, warnings);
        break;
      case 'keyword':
        this.validateKeywordIntent(nlIntent, errors, warnings);
        break;
      case 'layers':
      case 'interaction':
        this.validateInteractionIntent(nlIntent, errors, warnings);
        break;
      case 'rules':
        this.validateRulesIntent(nlIntent, errors, warnings);
        break;
    }
    
    // Build processed intent if valid
    if (errors.length === 0) {
      const processedIntent = this.buildProcessedIntent(nlIntent);
      return {
        isValid: true,
        errors: [],
        warnings,
        processedIntent
      };
    }
    
    return {
      isValid: false,
      errors,
      warnings
    };
  }
  
  /**
   * Check if kind is valid
   */
  private isValidKind(kind: any): kind is NLIntentKind {
    const validKinds: NLIntentKind[] = [
      'combat', 'keyword', 'targeting', 'rules', 'layers', 'interaction', 'unknown'
    ];
    return validKinds.includes(kind);
  }
  
  /**
   * Validate combat intent
   */
  private validateCombatIntent(
    nlIntent: NLIntent,
    errors: string[],
    warnings: string[]
  ): void {
    // Combat needs either card mentions or P/T hints
    const hasMentions = nlIntent.cardMentions.length > 0;
    const hasPT = (nlIntent.textHints?.powerToughness?.length || 0) > 0;
    
    if (!hasMentions && !hasPT) {
      errors.push('Combat scenario needs creatures with power/toughness');
    }
    
    // Warn if only one creature
    const ptCount = nlIntent.textHints?.powerToughness?.length || 0;
    const mentionCount = nlIntent.cardMentions.length;
    
    if (ptCount + mentionCount === 1) {
      warnings.push('Only one creature identified; combat typically involves at least two');
    }
    
    // Check for combat hints
    if (nlIntent.combatHint) {
      if (nlIntent.combatHint.attackers && !Array.isArray(nlIntent.combatHint.attackers)) {
        errors.push('combatHint.attackers must be an array');
      }
    }
  }
  
  /**
   * Validate keyword intent
   */
  private validateKeywordIntent(
    nlIntent: NLIntent,
    errors: string[],
    warnings: string[]
  ): void {
    const keywords = nlIntent.textHints?.keywords || [];
    
    if (keywords.length === 0) {
      // Try to extract from question
      const questionKeywords = this.extractKeywordsFromQuestion(nlIntent.questionText || '');
      if (questionKeywords.length === 0) {
        errors.push('No keywords identified in question');
      } else {
        // Auto-fix: add extracted keywords
        nlIntent.textHints = nlIntent.textHints || { keywords: [], powerToughness: [], ruleRefs: [] };
        nlIntent.textHints.keywords = questionKeywords;
      }
    }
    
    // Validate known keywords
    for (const kw of keywords) {
      if (!COMBAT_KEYWORDS.includes(kw as any)) {
        warnings.push(`Unknown keyword: "${kw}" (may still be valid)`);
      }
    }
  }
  
  /**
   * Validate interaction/layers intent
   */
  private validateInteractionIntent(
    nlIntent: NLIntent,
    errors: string[],
    warnings: string[]
  ): void {
    if (nlIntent.cardMentions.length === 0) {
      errors.push('Interaction questions need at least one card mentioned');
    }
    
    if (nlIntent.cardMentions.length === 1) {
      warnings.push('Interaction typically involves multiple cards');
    }
    
    // Check for known problematic interactions
    const cardNames = nlIntent.cardMentions.map(m => 
      (m.canonicalGuess || m.rawText).toLowerCase()
    );
    
    if (cardNames.includes('humility') && cardNames.includes('opalescence')) {
      // This is a famous complex interaction
      warnings.push('This is a complex timestamp-dependent interaction');
    }
    
    if (cardNames.includes('blood moon') && cardNames.includes('urborg')) {
      warnings.push('This interaction depends on timestamp order');
    }
  }
  
  /**
   * Validate rules intent
   */
  private validateRulesIntent(
    nlIntent: NLIntent,
    errors: string[],
    warnings: string[]
  ): void {
    // Rules questions are fairly permissive
    // Just need SOMETHING to go on
    const hasCards = nlIntent.cardMentions.length > 0;
    const hasKeywords = (nlIntent.textHints?.keywords?.length || 0) > 0;
    const hasRuleRefs = (nlIntent.textHints?.ruleRefs?.length || 0) > 0;
    const hasQuestion = (nlIntent.questionText?.length || 0) > 10;
    
    if (!hasCards && !hasKeywords && !hasRuleRefs && !hasQuestion) {
      errors.push('Rules question too vague - need more context');
    }
  }
  
  /**
   * Extract keywords from question text
   */
  private extractKeywordsFromQuestion(question: string): string[] {
    const lower = question.toLowerCase();
    return COMBAT_KEYWORDS.filter(kw => lower.includes(kw));
  }
  
  /**
   * Build processed intent for downstream use
   */
  private buildProcessedIntent(nlIntent: NLIntent): ProcessedIntent {
    // Map NLIntentKind to ProcessedIntent type
    let type: ProcessedIntent['type'];
    
    switch (nlIntent.kind) {
      case 'combat':
        type = 'combat';
        break;
      case 'keyword':
        type = 'keyword';
        break;
      case 'layers':
      case 'interaction':
        type = 'layers';
        break;
      case 'targeting':
        type = 'targeting';
        break;
      default:
        type = 'rules';
    }
    
    return {
      type,
      data: nlIntent,
      confidence: nlIntent.confidence || 0.7
    };
  }
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const intentValidator = new IntentValidator();
