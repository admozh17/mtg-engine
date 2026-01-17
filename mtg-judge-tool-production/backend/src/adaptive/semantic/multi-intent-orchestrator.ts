/**
 * Multi-Intent Semantic Orchestrator
 * 
 * CD18: Complete orchestrator that combines multi-intent LLM classification
 * with the modular reasoning engine. Supports compound queries.
 */

import { AnalyzedQuestion, IntentKind } from '../core/types.js';
import { createQuestionAnalyzer, QuestionAnalyzer } from '../core/question-analyzer.js';
import {
  MultiIntentClassifier,
  MultiIntentClassification,
  createMultiIntentClassifier,
  toMultiIntentResult
} from './multi-intent-classifier.js';
import {
  IntentCompositionOrchestrator,
  createIntentCompositionOrchestrator
} from '../modular/intent-composition-orchestrator.js';
import {
  MultiIntentRouter,
  createMultiIntentRouter
} from '../modular/multi-intent-router.js';
import {
  createDefaultModules,
  ReasoningModule
} from '../modular/reasoning-modules.js';
import {
  MultiIntentResult,
  CompositionResult,
  EvaluatedGameState
} from '../modular/types.js';

// ============================================================================
// TYPES
// ============================================================================

export interface SemanticOrchestratorResult {
  /** The original question */
  question: string;
  
  /** Question analysis */
  analysis: AnalyzedQuestion;
  
  /** Multi-intent classification from LLM */
  classification: MultiIntentClassification;
  
  /** Routing result */
  routing: MultiIntentResult;
  
  /** Module composition result */
  composition: CompositionResult;
  
  /** Final answer */
  answer: string;
  
  /** Full explanation */
  explanation: string;
  
  /** CR citations */
  citations: string[];
  
  /** Overall confidence */
  confidence: number;
  
  /** Total processing time */
  totalTimeMs: number;
  
  /** Detailed timing breakdown */
  timing: {
    analysisMs: number;
    classificationMs: number;
    routingMs: number;
    compositionMs: number;
  };
}

export interface OrchestratorOptions {
  /** Bypass LLM classification, use feature-based only */
  bypassLLM?: boolean;
  
  /** Force specific intents (for testing) */
  forceIntents?: IntentKind[];
  
  /** Skip module execution, return classification only */
  classifyOnly?: boolean;
  
  /** Use fast classification (no chain-of-thought) */
  fastMode?: boolean;
}

export interface MultiIntentOrchestratorConfig {
  /** Enable LLM classification */
  enableSemanticClassification: boolean;
  
  /** Minimum confidence to trust LLM classification */
  semanticConfidenceThreshold: number;
  
  /** Fall back to feature-based if LLM confidence is low */
  enableFeatureFallback: boolean;
  
  /** Maximum modules to execute */
  maxModules: number;
  
  /** Enable trace logging */
  enableTracing: boolean;
  
  /** LLM classifier config */
  classifierConfig?: Parameters<typeof createMultiIntentClassifier>[0];
  
  /** Orchestrator config */
  orchestratorConfig?: Parameters<typeof createIntentCompositionOrchestrator>[0];
}

const DEFAULT_ORCHESTRATOR_CONFIG: MultiIntentOrchestratorConfig = {
  enableSemanticClassification: true,
  semanticConfidenceThreshold: 0.6,
  enableFeatureFallback: true,
  maxModules: 5,
  enableTracing: true
};

// ============================================================================
// MULTI-INTENT SEMANTIC ORCHESTRATOR
// ============================================================================

export class MultiIntentSemanticOrchestrator {
  private config: MultiIntentOrchestratorConfig;
  private analyzer: QuestionAnalyzer;
  private classifier: MultiIntentClassifier;
  private featureRouter: MultiIntentRouter;
  private compositionOrchestrator: IntentCompositionOrchestrator;
  private isInitialized = false;
  
  constructor(config: Partial<MultiIntentOrchestratorConfig> = {}) {
    this.config = { ...DEFAULT_ORCHESTRATOR_CONFIG, ...config };
    
    // Initialize components
    this.analyzer = createQuestionAnalyzer();
    this.classifier = createMultiIntentClassifier(this.config.classifierConfig);
    this.featureRouter = createMultiIntentRouter();
    this.compositionOrchestrator = createIntentCompositionOrchestrator(
      this.config.orchestratorConfig
    );
  }
  
  // --------------------------------------------------------------------------
  // INITIALIZATION
  // --------------------------------------------------------------------------
  
  /**
   * Initialize the orchestrator with modules
   */
  async initialize(customModules?: ReasoningModule[]): Promise<void> {
    const modules = customModules || createDefaultModules();
    this.compositionOrchestrator.registerModules(modules);
    this.isInitialized = true;
  }
  
  /**
   * Check if LLM is available
   */
  async isLLMAvailable(): Promise<boolean> {
    return this.classifier.isAvailable();
  }
  
  // --------------------------------------------------------------------------
  // MAIN PROCESSING
  // --------------------------------------------------------------------------
  
  /**
   * Process a question through the full pipeline
   */
  async process(
    question: string,
    options: OrchestratorOptions = {}
  ): Promise<SemanticOrchestratorResult> {
    if (!this.isInitialized) {
      await this.initialize();
    }
    
    const startTime = Date.now();
    const timing = {
      analysisMs: 0,
      classificationMs: 0,
      routingMs: 0,
      compositionMs: 0
    };
    
    // Step 1: Analyze the question
    const analysisStart = Date.now();
    const analysis = this.analyzer.analyze(question);
    timing.analysisMs = Date.now() - analysisStart;
    
    // Step 2: Get multi-intent classification
    const classificationStart = Date.now();
    let classification: MultiIntentClassification;
    let routing: MultiIntentResult;
    
    if (options.forceIntents) {
      // Use forced intents for testing
      classification = this.createForcedClassification(options.forceIntents);
      routing = toMultiIntentResult(classification, analysis);
    } else if (options.bypassLLM || !this.config.enableSemanticClassification) {
      // Use feature-based routing only
      routing = this.featureRouter.route(question);
      classification = this.routingToClassification(routing);
    } else {
      // Use LLM classification
      classification = options.fastMode
        ? await this.classifier.classifyFast(question)
        : await this.classifier.classify(question, analysis);
      
      // Check confidence and potentially fall back
      if (classification.overallConfidence < this.config.semanticConfidenceThreshold && 
          this.config.enableFeatureFallback) {
        // Low confidence, blend with feature-based
        const featureRouting = this.featureRouter.route(question);
        routing = this.blendRoutings(classification, featureRouting, analysis);
      } else {
        routing = toMultiIntentResult(classification, analysis);
      }
    }
    timing.classificationMs = Date.now() - classificationStart;
    
    // Step 3: If classify only, return early
    if (options.classifyOnly) {
      return {
        question,
        analysis,
        classification,
        routing,
        composition: this.createEmptyComposition(),
        answer: 'Classification only mode',
        explanation: `Primary intent: ${classification.primary.intent}`,
        citations: [],
        confidence: classification.overallConfidence,
        totalTimeMs: Date.now() - startTime,
        timing
      };
    }
    
    // Step 4: Execute module composition
    const compositionStart = Date.now();
    const composition = await this.compositionOrchestrator.compose(
      question,
      analysis,
      routing
    );
    timing.compositionMs = Date.now() - compositionStart;
    timing.routingMs = timing.classificationMs; // Routing is part of classification
    
    // Step 5: Build final result
    return {
      question,
      analysis,
      classification,
      routing,
      composition,
      answer: composition.answer,
      explanation: this.buildExplanation(classification, composition),
      citations: composition.citations,
      confidence: this.calculateOverallConfidence(classification, composition),
      totalTimeMs: Date.now() - startTime,
      timing
    };
  }
  
  /**
   * Quick classification without module execution
   */
  async classify(question: string): Promise<MultiIntentClassification> {
    const analysis = this.analyzer.analyze(question);
    return this.classifier.classify(question, analysis);
  }
  
  /**
   * Get routing without module execution
   */
  async route(question: string): Promise<MultiIntentResult> {
    const analysis = this.analyzer.analyze(question);
    const classification = await this.classifier.classify(question, analysis);
    return toMultiIntentResult(classification, analysis);
  }
  
  // --------------------------------------------------------------------------
  // ROUTING BLENDING
  // --------------------------------------------------------------------------
  
  /**
   * Blend LLM and feature-based routing when LLM confidence is low
   */
  private blendRoutings(
    classification: MultiIntentClassification,
    featureRouting: MultiIntentResult,
    analysis: AnalyzedQuestion
  ): MultiIntentResult {
    const llmWeight = classification.overallConfidence;
    const featureWeight = 1 - llmWeight;
    
    // Combine intents from both sources
    const intentScores = new Map<IntentKind, { confidence: number; reasons: string[] }>();
    
    // Add LLM intents
    for (const intent of classification.intents) {
      intentScores.set(intent.intent, {
        confidence: intent.confidence * llmWeight,
        reasons: [intent.reason]
      });
    }
    
    // Add feature-based intents
    for (const intent of featureRouting.intents) {
      const existing = intentScores.get(intent.intent);
      if (existing) {
        existing.confidence += intent.confidence * featureWeight;
        existing.reasons.push(...intent.reasons);
      } else {
        intentScores.set(intent.intent, {
          confidence: intent.confidence * featureWeight,
          reasons: intent.reasons
        });
      }
    }
    
    // Convert back to sorted array
    const intents = Array.from(intentScores.entries())
      .map(([intent, data], index) => ({
        intent,
        confidence: data.confidence,
        reasons: data.reasons,
        priority: index + 1
      }))
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, this.config.maxModules);
    
    // Determine execution order
    const executionOrder = classification.executionHint.length > 0
      ? classification.executionHint
      : intents.map(i => i.intent);
    
    return {
      intents,
      primary: intents[0],
      isCompound: intents.length > 1,
      compoundPattern: classification.compoundPattern || featureRouting.compoundPattern,
      executionOrder,
      analysis,
      trace: [
        ...featureRouting.trace,
        {
          step: 'blend',
          result: `Blended LLM (${(llmWeight * 100).toFixed(0)}%) with features (${(featureWeight * 100).toFixed(0)}%)`,
          timestamp: Date.now()
        }
      ]
    };
  }
  
  // --------------------------------------------------------------------------
  // HELPERS
  // --------------------------------------------------------------------------
  
  /**
   * Create classification from forced intents
   */
  private createForcedClassification(intents: IntentKind[]): MultiIntentClassification {
    const classifiedIntents = intents.map((intent, index) => ({
      intent,
      confidence: 1 - (index * 0.1),
      reason: 'Forced for testing'
    }));
    
    return {
      intents: classifiedIntents,
      primary: classifiedIntents[0],
      isCompound: intents.length > 1,
      executionHint: intents,
      topics: [],
      overallConfidence: 1.0,
      processingTimeMs: 0
    };
  }
  
  /**
   * Convert routing to classification format
   */
  private routingToClassification(routing: MultiIntentResult): MultiIntentClassification {
    return {
      intents: routing.intents.map(i => ({
        intent: i.intent,
        confidence: i.confidence,
        reason: i.reasons.join(', ')
      })),
      primary: {
        intent: routing.primary.intent,
        confidence: routing.primary.confidence,
        reason: routing.primary.reasons.join(', ')
      },
      isCompound: routing.isCompound,
      executionHint: routing.executionOrder,
      compoundPattern: routing.compoundPattern,
      topics: [],
      overallConfidence: routing.primary.confidence,
      processingTimeMs: 0
    };
  }
  
  /**
   * Create empty composition for classify-only mode
   */
  private createEmptyComposition(): CompositionResult {
    return {
      answer: '',
      explanation: '',
      rulings: [],
      citations: [],
      modulesExecuted: [],
      finalState: {
        powerToughness: {},
        abilities: {},
        flags: new Set(),
        continuousEffects: [],
        pendingTriggers: [],
        pendingSBAs: [],
        stack: [],
        metadata: {}
      },
      confidence: 0,
      trace: [],
      totalExecutionTimeMs: 0
    };
  }
  
  /**
   * Build comprehensive explanation
   */
  private buildExplanation(
    classification: MultiIntentClassification,
    composition: CompositionResult
  ): string {
    const parts: string[] = [];
    
    // Classification info
    if (classification.isCompound) {
      parts.push(`This is a compound question involving ${classification.intents.map(i => i.intent).join(' + ')}.`);
      if (classification.compoundPattern) {
        parts.push(`Detected pattern: ${classification.compoundPattern}`);
      }
    }
    
    // Chain of thought
    if (classification.chainOfThought) {
      parts.push(`\nAnalysis: ${classification.chainOfThought}`);
    }
    
    // Module explanations
    if (composition.explanation) {
      parts.push(`\n${composition.explanation}`);
    }
    
    return parts.join('\n');
  }
  
  /**
   * Calculate overall confidence
   */
  private calculateOverallConfidence(
    classification: MultiIntentClassification,
    composition: CompositionResult
  ): number {
    // Weighted average of classification and composition confidence
    const classificationWeight = 0.4;
    const compositionWeight = 0.6;
    
    return (
      classification.overallConfidence * classificationWeight +
      composition.confidence * compositionWeight
    );
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  updateConfig(config: Partial<MultiIntentOrchestratorConfig>): void {
    this.config = { ...this.config, ...config };
  }
  
  getConfig(): MultiIntentOrchestratorConfig {
    return { ...this.config };
  }
  
  /**
   * Get the underlying classifier
   */
  getClassifier(): MultiIntentClassifier {
    return this.classifier;
  }
  
  /**
   * Get the underlying composition orchestrator
   */
  getCompositionOrchestrator(): IntentCompositionOrchestrator {
    return this.compositionOrchestrator;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createMultiIntentSemanticOrchestrator(
  config?: Partial<MultiIntentOrchestratorConfig>
): MultiIntentSemanticOrchestrator {
  return new MultiIntentSemanticOrchestrator(config);
}
