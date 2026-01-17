/**
 * MTG Adaptive Router - Core Types
 * 
 * Complete type system for the adaptive intent routing,
 * personalization, and hybrid reasoning architecture.
 */

// ============================================================================
// INTENT KINDS
// ============================================================================

export type IntentKind =
  | 'CombatResolution'
  | 'CardInteraction'
  | 'KeywordRules'
  | 'CardRules'
  | 'StackTiming'
  | 'ZoneReplacement'
  | 'GeneralRules'
  | 'NonRules'
  | 'Clarification';

// ============================================================================
// RULE TOPICS
// ============================================================================

export type RuleTopic =
  | 'combat'
  | 'continuous'
  | 'layers'
  | 'stack'
  | 'timing'
  | 'triggers'
  | 'replacement'
  | 'zone-move'
  | 'targeting'
  | 'state-based'
  | 'keywords'
  | 'costs'
  | 'mana'
  | 'turn-structure';

// ============================================================================
// ANALYZED QUESTION
// ============================================================================

/**
 * Result of analyzing a user's question before routing
 */
export interface AnalyzedQuestion {
  /** Original question text */
  text: string;
  
  /** Normalized/cleaned text */
  normalizedText: string;
  
  /** Detected card names */
  cardNames: string[];
  
  /** Detected keywords (flying, deathtouch, etc.) */
  keywords: string[];
  
  /** Detected rule topics */
  ruleTopics: RuleTopic[];
  
  /** Detected P/T values like "5/5" or "2/2" */
  ptValues: Array<{ power: number; toughness: number }>;
  
  /** Intent hints from keyword database */
  intentHints: IntentKind[];
  
  /** Whether question mentions combat explicitly */
  mentionsCombat: boolean;
  
  /** Whether question asks about timing/stack */
  mentionsTiming: boolean;
  
  /** Whether question asks about interactions */
  mentionsInteraction: boolean;
  
  /** Whether this looks like a non-rules question */
  looksLikeNonRules: boolean;
  
  /** Raw features for scoring */
  features: QuestionFeatures;
}

/**
 * Feature vector for intent scoring
 */
export interface QuestionFeatures {
  // Combat features
  hasPowerToughness: boolean;
  hasBlocksAttacks: boolean;
  hasDamageWords: boolean;
  hasCombatKeywords: boolean;
  
  // Stack/timing features
  hasResponseWords: boolean;
  hasStackWords: boolean;
  hasPriorityWords: boolean;
  
  // Card features
  cardCount: number;
  hasLayerCards: boolean;
  hasReplacementCards: boolean;
  hasZoneMoveCards: boolean;
  
  // Question structure
  isHowDoesWork: boolean;
  isWhatHappens: boolean;
  isWhyQuestion: boolean;
  isCanQuestion: boolean;
  
  // Compound features (CD17 holistic fixes)
  hasCombatOverlap: boolean;      // Multiple combat keywords together (e.g., first strike + deathtouch)
  hasEffectPlusStack: boolean;   // ETB/zone move + stack timing (e.g., blink + fizzle)
  hasFizzle: boolean;            // Fizzle keyword detected
  hasETB: boolean;               // ETB/enters the battlefield detected
  hasCardEffectStackInteraction: boolean;  // Card effect + stack interaction (e.g., "respond to [card]'s trigger")
  hasTriggeredAbilityResponse: boolean;    // Triggered ability + response/timing question (CD17 Final Fix)
  // Future-proof compound features (CD17+)
  hasStaticEffectWithTiming: boolean;      // Static effect + timing question (e.g., "Leyline + flash")
  hasKeywordInteractionConflict: boolean;  // Keyword interaction conflict (e.g., "Hexproof + Protection")
  hasRuleConflict: boolean;                // Rule conflict (e.g., "Blood Moon + Urborg")
  hasSimultaneousTriggerResolution: boolean; // Two abilities resolve at the same time (Future-proof)
  hasCombatWithLayerModifier: boolean;       // Combat + layer effect cards (e.g., "combat with Humility")
  
  // Topic indicators
  topicScores: Record<RuleTopic, number>;
}

// ============================================================================
// SCORED INTENT
// ============================================================================

/**
 * An intent candidate with confidence score
 */
export interface ScoredIntent {
  /** The intent type */
  kind: IntentKind;
  
  /** Confidence score 0-1 */
  confidence: number;
  
  /** Reasons why this intent scored high */
  reasons: string[];
  
  /** Features that contributed to score */
  contributingFeatures: string[];
  
  /** Relevant rule topics for this intent */
  ruleTopics: RuleTopic[];
}

// ============================================================================
// ROUTED INTENT
// ============================================================================

/**
 * Final routing decision with full context
 */
export interface RoutedIntent {
  /** Primary intent */
  primary: ScoredIntent;
  
  /** Alternative intents (for disambiguation) */
  alternatives: ScoredIntent[];
  
  /** Whether clarification is needed */
  needsClarification: boolean;
  
  /** Clarification prompt if needed */
  clarificationPrompt?: string;
  
  /** Clarification options if needed */
  clarificationOptions?: string[];
  
  /** Full analysis of the question */
  analysis: AnalyzedQuestion;
  
  /** Debug trace of routing decisions */
  routingTrace: RoutingTraceEntry[];
  
  /** Timestamp */
  timestamp: number;
}

/**
 * Entry in the routing trace
 */
export interface RoutingTraceEntry {
  step: string;
  result: string;
  details?: Record<string, any>;
}

// ============================================================================
// HANDLER INPUT/OUTPUT
// ============================================================================

/**
 * Structured input for handlers
 */
export interface HandlerInput {
  /** Routed intent with context */
  routedIntent: RoutedIntent;
  
  /** Original question text */
  questionText: string;
  
  /** User profile for personalization */
  userProfile?: UserProfile;
  
  /** Whether to use LLM fallback if needed */
  allowLLMFallback: boolean;
  
  /** Request ID for tracing */
  requestId: string;
}

/**
 * Response from a handler
 */
export interface HandlerResponse {
  /** Success indicator */
  success: boolean;
  
  /** The answer text */
  answer: string;
  
  /** Step-by-step explanation */
  explanation: string[];
  
  /** CR rule citations */
  citations: string[];
  
  /** Confidence in the answer */
  confidence: number;
  
  /** Source of the answer */
  source: 'symbolic' | 'database' | 'llm' | 'hybrid';
  
  /** Debug information */
  debug?: HandlerDebugInfo;
}

/**
 * Debug info from handler
 */
export interface HandlerDebugInfo {
  handlerName: string;
  processingTimeMs: number;
  stepsExecuted: string[];
  dataSourcesUsed: string[];
  fallbackUsed: boolean;
  rawLLMResponse?: string;
}

// ============================================================================
// ENGINE RESPONSE (Frontend Contract)
// ============================================================================

/**
 * Final response sent to frontend
 */
export interface EngineResponse {
  /** Whether processing succeeded */
  success: boolean;
  
  /** The answer text */
  answer: string;
  
  /** Detailed explanation */
  explanation: string[];
  
  /** CR citations */
  citations: string[];
  
  /** Debug/trace info */
  debug: EngineDebugInfo;
}

/**
 * Debug info for frontend
 */
export interface EngineDebugInfo {
  /** Request ID */
  requestId: string;
  
  /** Total processing time */
  totalTimeMs: number;
  
  /** Routing decision */
  routedIntent: RoutedIntent;
  
  /** Handler used */
  handlerUsed: string;
  
  /** Handler debug info */
  handlerDebug?: HandlerDebugInfo;
  
  /** User profile used */
  userProfileApplied: boolean;
  
  /** LLM fallback used */
  llmFallbackUsed: boolean;
  
  /** Raw question analysis */
  analysis: AnalyzedQuestion;
}

// ============================================================================
// USER PROFILE (Personalization)
// ============================================================================

/**
 * User profile for personalization
 */
export interface UserProfile {
  /** Unique user ID */
  userId: string;
  
  /** Display name */
  displayName?: string;
  
  /** Card name aliases the user uses */
  aliases: Record<string, string>;
  
  /** User's preferred intents (boost these) */
  preferredIntents: IntentKind[];
  
  /** Topics user frequently asks about */
  frequentTopics: RuleTopic[];
  
  /** Intents that failed for this user */
  failedIntents: FailedIntentRecord[];
  
  /** Custom routing adjustments */
  routingAdjustments: RoutingAdjustment[];
  
  /** Question history (recent) */
  recentQuestions: QuestionHistoryEntry[];
  
  /** Skill level hint */
  skillLevel: 'beginner' | 'intermediate' | 'advanced' | 'judge';
  
  /** Created timestamp */
  createdAt: number;
  
  /** Updated timestamp */
  updatedAt: number;
}

/**
 * Record of a failed intent for learning
 */
export interface FailedIntentRecord {
  question: string;
  routedIntent: IntentKind;
  correctIntent?: IntentKind;
  timestamp: number;
  feedback?: string;
}

/**
 * Custom routing adjustment
 */
export interface RoutingAdjustment {
  /** Pattern to match in question */
  pattern: string;
  
  /** Intent to boost */
  boostIntent: IntentKind;
  
  /** Amount to boost (0-0.5) */
  boostAmount: number;
  
  /** Reason for adjustment */
  reason: string;
}

/**
 * Entry in question history
 */
export interface QuestionHistoryEntry {
  question: string;
  intentUsed: IntentKind;
  success: boolean;
  timestamp: number;
}

// ============================================================================
// KEYWORD HINT DATABASE
// ============================================================================

/**
 * Hint from keyword database
 */
export interface KeywordHint {
  /** The keyword/phrase */
  keyword: string;
  
  /** Suggested intents */
  intents: IntentKind[];
  
  /** Related topics */
  topics: RuleTopic[];
  
  /** Description for debugging */
  description?: string;
  
  /** Priority boost (0-1) */
  priority?: number;
}

// ============================================================================
// OLLAMA INTEGRATION
// ============================================================================

/**
 * Response from Ollama LLM
 */
export interface OllamaResponse {
  success: boolean;
  text: string;
  model: string;
  processingTimeMs: number;
  error?: string;
}

/**
 * Ollama configuration
 */
export interface OllamaConfig {
  baseUrl: string;
  model: string;
  timeout: number;
  temperature: number;
  maxTokens: number;
}

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * Adaptive router configuration
 */
export interface RouterConfig {
  /** Confidence threshold for clarification */
  clarificationThreshold: number;
  
  /** Max alternatives to show for disambiguation */
  maxAlternatives: number;
  
  /** Whether to enable LLM fallback */
  enableLLMFallback: boolean;
  
  /** Whether to enable personalization */
  enablePersonalization: boolean;
  
  /** Ollama configuration */
  ollama: OllamaConfig;
  
  /** Debug mode */
  debugMode: boolean;
}

/**
 * Default configuration
 */
export const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  clarificationThreshold: 0.6,
  maxAlternatives: 3,
  enableLLMFallback: true,
  enablePersonalization: true,
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2',
    timeout: 30000,
    temperature: 0.3,
    maxTokens: 1000
  },
  debugMode: false
};

// ============================================================================
// UTILITY TYPES
// ============================================================================

/**
 * Result of a database lookup
 */
export interface DatabaseLookupResult<T> {
  found: boolean;
  data?: T;
  matchScore: number;
  matchedKey?: string;
}

/**
 * Metrics for monitoring
 */
export interface RouterMetrics {
  totalRequests: number;
  successfulRoutes: number;
  clarificationsTriggered: number;
  llmFallbacksUsed: number;
  averageConfidence: number;
  intentDistribution: Record<IntentKind, number>;
  averageProcessingTimeMs: number;
}
