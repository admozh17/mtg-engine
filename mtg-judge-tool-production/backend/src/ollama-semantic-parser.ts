/**
 * Ollama Semantic Parser
 * 
 * Calls Ollama to parse natural language questions into NLIntent.
 * The LLM ONLY parses - it does NOT answer the rules question.
 */

import {
  NLIntent,
  NLIntentKind,
  NLCardMention,
  SemanticParseResult,
  COMBAT_KEYWORDS
} from './types.js';

// ============================================================================
// CONFIGURATION
// ============================================================================

const OLLAMA_BASE_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2';
const OLLAMA_TIMEOUT = parseInt(process.env.OLLAMA_TIMEOUT || '30000');

// ============================================================================
// PROMPT TEMPLATE
// ============================================================================

const SYSTEM_PROMPT = `You are a semantic parser for a Magic: The Gathering rules engine.

Your ONLY job is to parse the user's question into a structured JSON format.

DO NOT answer the rules question.
DO NOT explain anything.
DO NOT make up information.

Output ONLY valid JSON matching this structure:

{
  "kind": "combat" | "keyword" | "targeting" | "rules" | "layers" | "interaction",
  "cardMentions": [
    {
      "rawText": "the exact text from the question",
      "canonicalGuess": "Your best guess at the official card name (or null)",
      "controllerHint": "me" | "opponent" | "unspecified",
      "zoneHint": "battlefield" | "hand" | "graveyard" | "stack" | "library" | "unspecified"
    }
  ],
  "focus": "what_happens" | "who_dies" | "damage_result" | "is_legal" | "how_works" | "interaction",
  "combatHint": {
    "attackers": [0, 1],
    "blockers": { "0": [2] }
  },
  "textHints": {
    "powerToughness": ["2/2", "5/5"],
    "keywords": ["deathtouch", "trample"],
    "ruleRefs": ["702.2", "510.1"]
  },
  "questionText": "the original question",
  "confidence": 0.8
}

Guidelines:
- "kind" should match the primary intent of the question
- "combat" = questions about attacking, blocking, combat damage
- "keyword" = questions about what a keyword does
- "rules" = questions about specific rules or mechanics
- "layers" = questions about continuous effects, timestamps, dependency
- "interaction" = questions about how multiple cards interact
- "targeting" = questions about targeting rules

- For combat scenarios, identify attackers vs blockers
- Extract power/toughness patterns like "2/2" or "five power"
- Extract keywords like "deathtouch", "flying", "trample"
- If you see card names (even misspelled), include them in cardMentions
- "confidence" should be 0-1 based on how clear the question is

Return ONLY the JSON object, no markdown, no explanation.`;

// ============================================================================
// OLLAMA SEMANTIC PARSER CLASS
// ============================================================================

export class OllamaSemanticParser {
  private baseUrl: string;
  private model: string;
  private timeout: number;
  
  constructor(config?: { baseUrl?: string; model?: string; timeout?: number }) {
    this.baseUrl = config?.baseUrl || OLLAMA_BASE_URL;
    this.model = config?.model || OLLAMA_MODEL;
    this.timeout = config?.timeout || OLLAMA_TIMEOUT;
  }
  
  /**
   * Parse a question into NLIntent using Ollama
   */
  async parse(question: string): Promise<SemanticParseResult> {
    const startTime = Date.now();
    
    try {
      // Call Ollama
      const response = await this.callOllama(question);
      
      if (!response.success) {
        return {
          success: false,
          error: response.error,
          rawResponse: response.raw,
          parseTime: Date.now() - startTime
        };
      }
      
      // Parse the JSON response
      const nlIntent = this.parseJsonResponse(response.content, question);
      
      if (!nlIntent) {
        return {
          success: false,
          error: 'Failed to parse Ollama response as valid NLIntent',
          rawResponse: response.content,
          parseTime: Date.now() - startTime
        };
      }
      
      // Enrich with local extraction (in case LLM missed something)
      this.enrichIntent(nlIntent, question);
      
      return {
        success: true,
        nlIntent,
        rawResponse: response.content,
        parseTime: Date.now() - startTime
      };
      
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        parseTime: Date.now() - startTime
      };
    }
  }
  
  /**
   * Call Ollama API
   */
  private async callOllama(question: string): Promise<{
    success: boolean;
    content?: string;
    error?: string;
    raw?: string;
  }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);
    
    try {
      const response = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt: `${SYSTEM_PROMPT}\n\nQuestion to parse: "${question}"`,
          stream: false,
          options: {
            temperature: 0.1,  // Low temperature for consistent parsing
            num_predict: 1000
          }
        }),
        signal: controller.signal
      });
      
      clearTimeout(timeoutId);
      
      if (!response.ok) {
        return {
          success: false,
          error: `Ollama returned ${response.status}: ${response.statusText}`
        };
      }
      
      const data = await response.json();
      const content = data.response || '';
      
      return {
        success: true,
        content,
        raw: content
      };
      
    } catch (error) {
      clearTimeout(timeoutId);
      
      if (error instanceof Error && error.name === 'AbortError') {
        return {
          success: false,
          error: `Ollama request timed out after ${this.timeout}ms`
        };
      }
      
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }
  
  /**
   * Parse JSON response into NLIntent
   */
  private parseJsonResponse(content: string, originalQuestion: string): NLIntent | null {
    try {
      // Try to extract JSON from the response
      let jsonStr = content.trim();
      
      // Remove markdown code blocks if present
      if (jsonStr.startsWith('```')) {
        jsonStr = jsonStr.replace(/```json?\n?/g, '').replace(/```\n?/g, '');
      }
      
      // Try to find JSON object
      const jsonMatch = jsonStr.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonStr = jsonMatch[0];
      }
      
      const parsed = JSON.parse(jsonStr);
      
      // Validate required fields
      if (!parsed.kind || !Array.isArray(parsed.cardMentions)) {
        return null;
      }
      
      // Build NLIntent with defaults
      const nlIntent: NLIntent = {
        kind: this.normalizeKind(parsed.kind),
        cardMentions: this.normalizeCardMentions(parsed.cardMentions),
        focus: parsed.focus || 'what_happens',
        combatHint: parsed.combatHint,
        textHints: {
          powerToughness: parsed.textHints?.powerToughness || [],
          keywords: parsed.textHints?.keywords || [],
          ruleRefs: parsed.textHints?.ruleRefs || []
        },
        questionText: originalQuestion,
        confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.7
      };
      
      return nlIntent;
      
    } catch (e) {
      console.error('Failed to parse Ollama JSON:', e);
      return null;
    }
  }
  
  /**
   * Normalize intent kind to valid enum
   */
  private normalizeKind(kind: string): NLIntentKind {
    const lower = kind.toLowerCase();
    
    if (lower.includes('combat') || lower.includes('attack') || lower.includes('block')) {
      return 'combat';
    }
    if (lower.includes('keyword')) {
      return 'keyword';
    }
    if (lower.includes('layer') || lower.includes('continuous')) {
      return 'layers';
    }
    if (lower.includes('interact')) {
      return 'interaction';
    }
    if (lower.includes('target')) {
      return 'targeting';
    }
    if (lower.includes('rule')) {
      return 'rules';
    }
    
    return 'rules'; // Default
  }
  
  /**
   * Normalize card mentions
   */
  private normalizeCardMentions(mentions: any[]): NLCardMention[] {
    return mentions.map(m => ({
      rawText: String(m.rawText || m.raw || ''),
      canonicalGuess: m.canonicalGuess || m.canonical || undefined,
      controllerHint: this.normalizeControllerHint(m.controllerHint),
      zoneHint: m.zoneHint || 'battlefield'
    })).filter(m => m.rawText.length > 0);
  }
  
  /**
   * Normalize controller hint
   */
  private normalizeControllerHint(hint: any): 'me' | 'opponent' | 'unspecified' {
    if (!hint) return 'unspecified';
    const lower = String(hint).toLowerCase();
    if (lower === 'me' || lower === 'my' || lower === 'i' || lower === 'active') return 'me';
    if (lower === 'opponent' || lower === 'their' || lower === 'they' || lower === 'defending') return 'opponent';
    return 'unspecified';
  }
  
  /**
   * Enrich intent with local extraction
   * (In case LLM missed something obvious)
   */
  private enrichIntent(nlIntent: NLIntent, question: string): void {
    const lowerQuestion = question.toLowerCase();
    
    // Extract P/T patterns
    const ptPattern = /(\d+)\/(\d+)/g;
    let match;
    while ((match = ptPattern.exec(question)) !== null) {
      const pt = `${match[1]}/${match[2]}`;
      if (!nlIntent.textHints?.powerToughness?.includes(pt)) {
        nlIntent.textHints = nlIntent.textHints || { powerToughness: [], keywords: [], ruleRefs: [] };
        nlIntent.textHints.powerToughness = nlIntent.textHints.powerToughness || [];
        nlIntent.textHints.powerToughness.push(pt);
      }
    }
    
    // Extract keywords
    for (const keyword of COMBAT_KEYWORDS) {
      if (lowerQuestion.includes(keyword)) {
        nlIntent.textHints = nlIntent.textHints || { powerToughness: [], keywords: [], ruleRefs: [] };
        nlIntent.textHints.keywords = nlIntent.textHints.keywords || [];
        if (!nlIntent.textHints.keywords.includes(keyword)) {
          nlIntent.textHints.keywords.push(keyword);
        }
      }
    }
    
    // Extract CR references
    const crPattern = /(?:CR\s*)?(\d{3}(?:\.\d+[a-z]?)?)/gi;
    while ((match = crPattern.exec(question)) !== null) {
      const ref = match[1];
      nlIntent.textHints = nlIntent.textHints || { powerToughness: [], keywords: [], ruleRefs: [] };
      nlIntent.textHints.ruleRefs = nlIntent.textHints.ruleRefs || [];
      if (!nlIntent.textHints.ruleRefs.includes(ref)) {
        nlIntent.textHints.ruleRefs.push(ref);
      }
    }
    
    // Detect combat from question patterns
    if (nlIntent.kind === 'rules' || nlIntent.kind === 'unknown') {
      if (lowerQuestion.includes('block') || 
          lowerQuestion.includes('attack') ||
          lowerQuestion.includes('combat damage')) {
        nlIntent.kind = 'combat';
      }
    }
  }
}

// ============================================================================
// FALLBACK PARSER (when Ollama is unavailable)
// ============================================================================

/**
 * Simple regex-based fallback parser
 * Used when Ollama is unavailable or times out
 */
export function fallbackParse(question: string): NLIntent {
  const lowerQuestion = question.toLowerCase();
  
  // Determine kind
  let kind: NLIntentKind = 'rules';
  
  if (lowerQuestion.includes('block') || 
      lowerQuestion.includes('attack') || 
      lowerQuestion.includes('combat')) {
    kind = 'combat';
  } else if (lowerQuestion.match(/what (?:does|is) (\w+)/)) {
    kind = 'keyword';
  } else if (lowerQuestion.includes('layer') || 
             lowerQuestion.includes('humility') ||
             lowerQuestion.includes('opalescence') ||
             lowerQuestion.includes('blood moon')) {
    kind = 'layers';
  } else if (lowerQuestion.includes('interact') ||
             lowerQuestion.includes('together') ||
             lowerQuestion.includes('both')) {
    kind = 'interaction';
  }
  
  // Extract P/T
  const ptMatches = question.match(/(\d+)\/(\d+)/g) || [];
  
  // Extract keywords
  const keywords = COMBAT_KEYWORDS.filter(kw => lowerQuestion.includes(kw));
  
  // Build basic card mentions from P/T
  const cardMentions: NLCardMention[] = ptMatches.map((pt, idx) => ({
    rawText: pt,
    controllerHint: idx === 0 ? 'me' as const : 'opponent' as const,
    zoneHint: 'battlefield' as const
  }));
  
  return {
    kind,
    cardMentions,
    focus: 'what_happens',
    textHints: {
      powerToughness: ptMatches,
      keywords,
      ruleRefs: []
    },
    questionText: question,
    confidence: 0.5 // Lower confidence for fallback
  };
}

// ============================================================================
// EXPORT SINGLETON
// ============================================================================

export const semanticParser = new OllamaSemanticParser();
