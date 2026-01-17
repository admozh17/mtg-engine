/**
 * MTG Adaptive Router
 * 
 * Complete adaptive intent routing system with:
 * - Semantic LLM-based classification (NEW in v3)
 * - Feature-based scoring (fallback)
 * - Hybrid routing with configurable blend strategies
 * - Feedback collection and learning
 * - Full trace logging
 * - Personalization (aliases, preferences, history)
 * - Modular handler architecture
 */

// Core types
export * from './core/types';

// Configuration
export {
  AppConfig,
  loadConfig,
  validateConfig,
  formatConfigForDisplay,
  generateEnvTemplate
} from './config';

// Keyword database
export { 
  KEYWORD_HINTS,
  getKeywordHints,
  getTopicsFromHints,
  getIntentHintsFromKeywords,
  getHintsForIntent
} from './core/keyword-hints';

// Question analyzer
export { 
  QuestionAnalyzer,
  createQuestionAnalyzer 
} from './core/question-analyzer';

// Original adaptive router (v2 - feature-based only)
export { 
  AdaptiveIntentRouter,
  createAdaptiveRouter 
} from './core/adaptive-intent-router';

// Original modular orchestrator (v2)
export { 
  ModularOrchestrator,
  createModularOrchestrator,
  Handler 
} from './core/modular-orchestrator';

// NEW v3: Semantic Intent Classifier
export {
  SemanticIntentClassifier,
  SemanticClassification,
  ClassifierConfig,
  createSemanticClassifier
} from './semantic/semantic-intent-classifier';

// NEW CD18: Multi-Intent Semantic Classifier
export {
  MultiIntentClassifier,
  MultiIntentClassification,
  ClassifiedIntent,
  MultiIntentClassifierConfig,
  createMultiIntentClassifier,
  toMultiIntentResult
} from './semantic/multi-intent-classifier';

// NEW CD18: Routing Context Loader
export {
  RoutingContextLoader,
  ContextInjectionConfig,
  DetectedSignals,
  InjectedContext,
  createRoutingContextLoader,
  detectRoutingSignals,
  needsRoutingContext
} from './semantic/context';

// NEW CD18: Multi-Intent Semantic Orchestrator
export {
  MultiIntentSemanticOrchestrator,
  SemanticOrchestratorResult,
  OrchestratorOptions,
  MultiIntentOrchestratorConfig,
  createMultiIntentSemanticOrchestrator
} from './semantic/multi-intent-orchestrator';

// NEW CD19: Verb-Based Intent Detection (No Card Knowledge Required)
export {
  VerbBasedIntentDetector,
  VerbBasedClassification,
  VerbSignal,
  StructuralSignal,
  DetectedVerbs,
  DetectedStructure,
  VERB_SIGNALS,
  STRUCTURAL_SIGNALS,
  CARD_DOMAIN_DICTIONARY,
  createVerbBasedDetector
} from './semantic/verb-based-detector';

// NEW CD19: Verb-Based LLM Classifier
export {
  VerbBasedLLMClassifier,
  VerbBasedLLMResult,
  VerbBasedLLMConfig,
  createVerbBasedLLMClassifier
} from './semantic/verb-based-llm-classifier';

// NEW CD20: Smart Card Detection
export {
  SmartCardDetector,
  SmartCardDetectorConfig,
  DetectedCard,
  CardDetectionResult,
  KNOWN_CARD_NAMES,
  COMMON_ALIASES,
  EXPANDED_CARD_DICTIONARY,
  createSmartCardDetector,
  getSmartCardDetector,
  detectCards,
  extractCardNames
} from './semantic/smart-card-detector';

// NEW v3: Feedback Collector
export {
  FeedbackCollector,
  FeedbackEntry,
  RoutingCorrection,
  FeedbackStats,
  FeedbackCollectorConfig,
  createFeedbackCollector,
  createInMemoryFeedbackCollector
} from './feedback/feedback-collector';

// NEW v3: Routing Trace Logger
export {
  RoutingTraceLogger,
  RoutingTrace,
  TraceBuilder,
  TraceLoggerConfig,
  createRoutingTraceLogger
} from './logging/routing-trace-logger';

// NEW v3: Hybrid Adaptive Router
export {
  HybridAdaptiveRouter,
  HybridRouterConfig,
  createHybridRouter
} from './router/hybrid-adaptive-router';

// NEW v3: Semantic Orchestrator
export {
  SemanticModularOrchestrator,
  SemanticOrchestratorConfig,
  createSemanticOrchestrator,
  Handler as SemanticHandler
} from './orchestrator/semantic-orchestrator';

// Personalization
export { 
  UserProfileManager,
  createUserProfileManager,
  createInMemoryProfileManager 
} from './personalization/user-profile-manager';

// Ollama client
export { 
  OllamaClient,
  createOllamaClient,
  parseLLMResponse 
} from './utils/ollama-client';

// Example handlers
export {
  BaseHandler,
  CombatResolutionHandler,
  CardInteractionHandler,
  KeywordRulesHandler,
  ZoneReplacementHandler,
  StackTimingHandler,
  GeneralRulesHandler,
  NonRulesHandler,
  createAllHandlers
} from './handlers/example-handlers';

// NEW v3: Telemetry & Metrics
export {
  TelemetryCollector,
  MetricSnapshot,
  RequestMetric,
  FeedbackMetric,
  TelemetryConfig,
  createTelemetryCollector
} from './telemetry/telemetry-collector';

// NEW v3: Triage Tools
export {
  TriageTools,
  TriageIssue,
  TriageReport,
  RoutingTestResult,
  createTriageTools
} from './triage/triage-tools';

// NEW v3: Training Data Logger
export {
  TrainingDataLogger,
  RoutingLogEntry,
  TrainingLoggerConfig,
  createTrainingDataLogger
} from './training/training-data-logger';

// NEW v3: Training Buffer
export {
  TrainingBuffer,
  TrainingExample,
  ContrastivePair,
  TrainingBufferConfig,
  BufferStats,
  createTrainingBuffer
} from './training/training-buffer';

// NEW v3: Routing Accuracy Auditor
export {
  RoutingAccuracyAuditor,
  AuditEntry,
  AccuracyMetrics,
  AuditConfig,
  createRoutingAccuracyAuditor
} from './audit/routing-accuracy-auditor';

// NEW v3: Enhanced Scoring Engine (Phase 1 improvements)
export {
  EnhancedScoringEngine,
  ScoringResult,
  ScoringConfig,
  FeatureContribution,
  createEnhancedScoringEngine
} from './scoring/enhanced-scoring-engine';

// ============================================================================
// CD17: MODULAR REASONING SYSTEM
// ============================================================================

// Modular Types
export {
  ModuleId,
  ModuleInput,
  ModuleOutput,
  ModuleRuling,
  ReasoningModule,
  EvaluatedGameState,
  CompositionResult,
  MultiIntentResult,
  ScoredModuleIntent,
  CompoundPattern,
  COMPOUND_PATTERNS,
  MODULE_DEPENDENCIES,
  MODULE_PRIORITY,
  PREPROCESSOR_CARD_TRIGGERS,
  createEmptyGameState
} from './modular/types';

// Multi-Intent Router
export {
  MultiIntentRouter,
  createMultiIntentRouter
} from './modular/multi-intent-router';

// Intent Composition Orchestrator
export {
  IntentCompositionOrchestrator,
  createIntentCompositionOrchestrator
} from './modular/intent-composition-orchestrator';

// Reasoning Modules
export {
  ContinuousEffectsModule,
  StateBasedActionsModule,
  CombatResolutionModule,
  ZoneTransitionsModule,
  KeywordProcessorModule,
  createDefaultModules,
  getDefaultModule
} from './modular/reasoning-modules';

// Trace Logger
export {
  ModularTraceLogger,
  createModularTraceLogger
} from './modular/trace-logger';

// Complete Modular Engine Factory
export {
  createModularEngine
} from './modular';

// CD21: Timestamp Conflict Resolution
export {
  TimestampConflictResolver,
  createTimestampConflictResolver,
  doesTimingMatter,
  getTimestampExplanation,
  LayerSublayer,
  CARD_LAYER_EFFECTS,
  KNOWN_DEPENDENCIES
} from './modular/timestamp-conflict-resolver';

// ============================================================================
// CD22: PERFORMANCE OPTIMIZATIONS
// ============================================================================

// LLM Caching
export {
  LLMCacheManager,
  getLLMCache,
  createLLMCache,
  cachedLLMCall
} from './performance/llm-cache';

// Performance Profiler
export {
  PerformanceProfiler,
  getProfiler,
  createProfiler,
  startTimer,
  endTimer,
  time,
  timeAsync,
  logTimer,
  Timed,
  TimedAsync
} from './performance/profiler';

// Optimized Card Lookup
export {
  OptimizedCardLookup,
  getCardLookup,
  createCardLookup,
  lookupCard,
  isKnownCard,
  getCardDomains
} from './performance/optimized-card-lookup';

// Parallel Executor
export {
  ParallelModuleExecutor,
  getParallelExecutor,
  createParallelExecutor
} from './performance/parallel-executor';

// Performance Utilities
export {
  initializePerformanceOptimizations,
  getPerformanceReport,
  resetPerformanceTracking
} from './performance';

// Server
export { createServer } from './server-v3';
