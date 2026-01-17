/**
 * Semantic Modular Orchestrator (v3)
 * 
 * Updated orchestrator that integrates:
 * - Hybrid semantic + scored routing
 * - Feedback collection for learning
 * - Full trace logging
 * - Backward-compatible handler API
 */

import {
  IntentKind,
  EngineResponse,
  HandlerInput,
  HandlerResponse,
  UserProfile,
  RouterConfig
} from '../core/types.js';
import { 
  HybridAdaptiveRouter, 
  HybridRouterConfig,
  createHybridRouter 
} from '../router/hybrid-adaptive-router.js';
import { 
  UserProfileManager, 
  createUserProfileManager 
} from '../personalization/user-profile-manager.js';
import { 
  OllamaClient, 
  createOllamaClient,
  parseLLMResponse 
} from '../utils/ollama-client.js';
import {
  createMultiIntentRouter,
  createIntentCompositionOrchestrator,
  createDefaultModules,
  MultiIntentResult
} from '../modular/index.js';
import {
  MultiIntentClassifier,
  createMultiIntentClassifier,
  toMultiIntentResult
} from '../semantic/multi-intent-classifier.js';
import {
  VerbBasedLLMClassifier,
  createVerbBasedLLMClassifier
} from '../semantic/verb-based-llm-classifier.js';
import {
  SmartIntentBlender,
  createSmartIntentBlender,
  ClassifierResult
} from './smart-intent-blender.js';
import { createQuestionAnalyzer } from '../core/question-analyzer.js';

// ============================================================================
// HANDLER INTERFACE
// ============================================================================

export interface Handler {
  name: string;
  canHandle(intent: IntentKind): boolean;
  handle(input: HandlerInput): Promise<HandlerResponse>;
}

// ============================================================================
// ORCHESTRATOR CONFIG
// ============================================================================

export interface SemanticOrchestratorConfig extends HybridRouterConfig {
  /** Enable LLM fallback for handlers */
  enableLLMFallback: boolean;
  
  /** Enable user personalization */
  enablePersonalization: boolean;
  
  /** Enable CD18 modular system for compound queries */
  enableModularSystem?: boolean;
  
  /** Enable CD19 multi-intent LLM classifier (uses few-shot examples) */
  enableMultiIntentClassifier?: boolean;
  
  /** Enable CD20 verb-based classifier (fast pattern-based classification) */
  enableVerbBasedClassifier?: boolean;
  
  /** Use verb-based classifier as primary (fallback to multi-intent if needed) */
  verbBasedClassifierPrimary?: boolean;
  
  /** Enable CoT (Chain-of-Thought) logging for LLM outputs */
  enableCoTLogging?: boolean;
}

const DEFAULT_ORCHESTRATOR_CONFIG: SemanticOrchestratorConfig = {
  // Router defaults
  clarificationThreshold: 0.6,
  maxAlternatives: 3,
  debugMode: false,
  
  // Hybrid router defaults
  useSemanticRouter: true,
  semanticConfidenceThreshold: 0.7,
  blendStrategy: 'semantic-first',
  semanticWeight: 0.6,
  enableLearning: true,
  enableTracing: true,
  logLowConfidence: true,
  lowConfidenceThreshold: 0.5,
  
  // Orchestrator defaults
  enableLLMFallback: true,
  enablePersonalization: true,
  
  // CD20: Enable verb-based classifier by default
  enableVerbBasedClassifier: true,
  verbBasedClassifierPrimary: true,
  
  // Ollama defaults
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'llama3.2:latest',
    timeout: 30000,
    temperature: 0.3,
    maxTokens: 1000
  }
};

// ============================================================================
// SEMANTIC ORCHESTRATOR CLASS
// ============================================================================

export class SemanticModularOrchestrator {
  private config: SemanticOrchestratorConfig;
  private router: HybridAdaptiveRouter;
  private profileManager: UserProfileManager;
  private ollamaClient: OllamaClient;
  private handlers: Map<IntentKind, Handler> = new Map();
  
  // CD18 Modular System
  private multiIntentRouter?: ReturnType<typeof createMultiIntentRouter>;
  private compositionOrchestrator?: ReturnType<typeof createIntentCompositionOrchestrator>;
  
  // CD19 Multi-Intent LLM Classifier
  private multiIntentClassifier?: MultiIntentClassifier;
  
  // CD20 Verb-Based Classifier
  private verbBasedClassifier?: VerbBasedLLMClassifier;
  
  // CD20+ Smart Intent Blender
  private smartBlender?: SmartIntentBlender;
  
  private questionAnalyzer = createQuestionAnalyzer();
  
  constructor(config: Partial<SemanticOrchestratorConfig> = {}) {
    this.config = { 
      ...DEFAULT_ORCHESTRATOR_CONFIG, 
      enableModularSystem: true, // Enable by default
      enableMultiIntentClassifier: true, // Enable CD19 LLM classifier by default
      ...config 
    };
    
    this.router = createHybridRouter(this.config);
    this.profileManager = createUserProfileManager({
      persistEnabled: this.config.enablePersonalization
    });
    this.ollamaClient = createOllamaClient(this.config.ollama);
    
    // Initialize CD18 modular system if enabled
    if (this.config.enableModularSystem) {
      // Initialize CD19 Multi-Intent LLM Classifier if enabled
      if (this.config.enableMultiIntentClassifier) {
        this.multiIntentClassifier = createMultiIntentClassifier({
          baseUrl: this.config.ollama.baseUrl,
          model: this.config.ollama.model,
          timeout: 20000,
          temperature: 0.1,
          minIntentConfidence: 0.4,
          maxIntents: 4,
          enableChainOfThought: true,
          enableFewShot: true,
          enableContextInjection: true, // CD19: Enable routing context injection
          useCondensedContext: false,
          minSignalsForContext: 2,
          cacheMaxSize: 500
        });
      }
      
      // Initialize CD20 Verb-Based Classifier if enabled
      if (this.config.enableVerbBasedClassifier) {
        this.verbBasedClassifier = createVerbBasedLLMClassifier({
          baseUrl: this.config.ollama.baseUrl,
          model: this.config.ollama.model,
          timeout: 15000,
          temperature: 0.1,
          useLLM: !this.config.verbBasedClassifierPrimary, // Use LLM only if not primary (fast mode if primary)
          llmWeight: 0.4,
          minIntentScore: 0.4
        });
      }
      
      // Initialize CD20+ Smart Intent Blender
      this.smartBlender = createSmartIntentBlender({
        minIntentConfidence: 0.35,
        maxIntents: 3,
        confidenceDeltaThreshold: 0.15
      });
      
      // Feature-based router (fallback or blend)
      this.multiIntentRouter = createMultiIntentRouter({
        intentThreshold: 0.35,
        maxIntents: 4,
        confidenceGapForSingle: 0.25,
        enableCompoundDetection: true,
        compoundPatternBoost: 0.15
      });
      
      this.compositionOrchestrator = createIntentCompositionOrchestrator({
        moduleConfidenceThreshold: 0.35,
        maxModules: 5,
        moduleTimeoutMs: 5000,
        enableTracing: true,
        enablePreprocessor: true
      });
      
      // Register default reasoning modules
      const modules = createDefaultModules();
      this.compositionOrchestrator.registerModules(modules);
    }
  }
  
  // --------------------------------------------------------------------------
  // HANDLER REGISTRATION
  // --------------------------------------------------------------------------
  
  /**
   * Register a handler for an intent
   */
  registerHandler(intent: IntentKind, handler: Handler): void {
    this.handlers.set(intent, handler);
  }
  
  /**
   * Register multiple handlers
   */
  registerHandlers(handlers: Array<{ intent: IntentKind; handler: Handler }>): void {
    for (const { intent, handler } of handlers) {
      this.registerHandler(intent, handler);
    }
  }
  
  /**
   * Get handler for an intent
   */
  getHandler(intent: IntentKind): Handler | undefined {
    return this.handlers.get(intent);
  }
  
  // --------------------------------------------------------------------------
  // MAIN PROCESSING
  // --------------------------------------------------------------------------
  
  /**
   * Process a question through the full semantic pipeline
   */
  async processQuestion(
    questionText: string,
    userId?: string
  ): Promise<EngineResponse> {
    const requestId = this.generateRequestId();
    const startTime = Date.now();
    
    // Get user profile if personalization enabled
    const userProfile = this.config.enablePersonalization && userId
      ? this.profileManager.getOrCreateProfile(userId)
      : undefined;
    
    // CD18/CD19/CD20: Check if this is a compound query requiring modular system
    if (this.config.enableModularSystem && this.multiIntentRouter && this.compositionOrchestrator) {
      let multiIntentResult: MultiIntentResult;
      
      // CD20: Try verb-based classifier first if enabled and set as primary
      if (this.config.enableVerbBasedClassifier && this.verbBasedClassifier && this.config.verbBasedClassifierPrimary) {
        try {
          console.log('[DEBUG] Using verb-based classifier (fast mode)');
          const verbResult = await this.verbBasedClassifier.classify(questionText);
          
          console.log('[DEBUG] Verb-based result:', {
            finalIntents: verbResult.finalIntents.map(i => ({ intent: i.intent, confidence: i.confidence })),
            isCompound: verbResult.isCompound,
            executionOrder: verbResult.executionOrder
          });
          
          // Log CoT if enabled
          if (this.config.enableCoTLogging && verbResult.rawResponse) {
            await this.logCoT(questionText, verbResult.rawResponse, 'verb-based');
          }
          
          // Convert verb-based result to MultiIntentResult
          const analysis = this.questionAnalyzer.analyze(questionText);
          multiIntentResult = this.verbBasedToMultiIntent(verbResult, analysis);
          
          console.log('[DEBUG] MultiIntentResult from verb-based:', {
            intents: multiIntentResult.intents.map(i => ({ intent: i.intent, confidence: i.confidence })),
            isCompound: multiIntentResult.isCompound,
            primary: multiIntentResult.primary.intent
          });
          
          // If verb-based confidence is low, try multi-intent classifier
          // Threshold: use LLM when primary confidence < 0.65 (as per monitoring recommendation)
          const primaryConfidence = verbResult.finalIntents.length > 0 
            ? verbResult.finalIntents[0].confidence 
            : 0;
          
          if (verbResult.finalIntents.length === 0 || primaryConfidence < 0.65) {
            console.log(`[DEBUG] Verb-based confidence (${primaryConfidence.toFixed(2)}) below threshold (0.65), using LLM classifier`);
            if (this.config.enableMultiIntentClassifier && this.multiIntentClassifier) {
              try {
                const classification = await this.multiIntentClassifier.classify(questionText, analysis);
                const llmResult = toMultiIntentResult(classification, analysis);
                
                // Log CoT if enabled
                if (this.config.enableCoTLogging && classification.chainOfThought) {
                  await this.logCoT(questionText, classification.chainOfThought, 'multi-intent');
                }
                
                // Use LLM result if better
                if (classification.overallConfidence > 0.5) {
                  multiIntentResult = llmResult;
                }
              } catch (error) {
                // Keep verb-based result
                console.warn('Multi-intent classifier failed, using verb-based result:', error);
              }
            }
          }
        } catch (error) {
          // Fall through to multi-intent or feature-based routing
          console.warn('Verb-based classification failed:', error);
        }
      }
      
      // CD19: Try LLM-based multi-intent classification if verb-based not used or failed
      if (!multiIntentResult && this.config.enableMultiIntentClassifier && this.multiIntentClassifier) {
        try {
          console.log('[DEBUG] Using multi-intent LLM classifier');
          const analysis = this.questionAnalyzer.analyze(questionText);
          const classification = await this.multiIntentClassifier.classify(questionText, analysis);
          
          console.log('[DEBUG] LLM classification result:', {
            intents: classification.intents.map(i => ({ intent: i.intent, confidence: i.confidence, reason: i.reason })),
            isCompound: classification.isCompound,
            overallConfidence: classification.overallConfidence,
            executionHint: classification.executionHint
          });
          
          // Log CoT if enabled
          if (this.config.enableCoTLogging && classification.chainOfThought) {
            await this.logCoT(questionText, classification.chainOfThought, 'multi-intent');
          }
          
          // Convert LLM classification to MultiIntentResult
          multiIntentResult = toMultiIntentResult(classification, analysis);
          
          console.log('[DEBUG] MultiIntentResult from LLM:', {
            intents: multiIntentResult.intents.map(i => ({ intent: i.intent, confidence: i.confidence })),
            isCompound: multiIntentResult.isCompound,
            primary: multiIntentResult.primary.intent
          });
          
          // If LLM confidence is low, blend with feature-based routing
          if (classification.overallConfidence < 0.6 && this.multiIntentRouter) {
            const featureRouting = this.multiIntentRouter.route(questionText);
            // Blend: use LLM if confidence is reasonable, otherwise prefer features
            if (classification.overallConfidence >= 0.4) {
              // Blend the results
              const blendedIntents = [...multiIntentResult.intents];
              for (const featureIntent of featureRouting.intents) {
                const existing = blendedIntents.find(i => i.intent === featureIntent.intent);
                if (existing) {
                  // Average the confidences
                  existing.confidence = (existing.confidence + featureIntent.confidence) / 2;
                  existing.reasons.push(...featureIntent.reasons);
                } else {
                  blendedIntents.push(featureIntent);
                }
              }
              blendedIntents.sort((a, b) => b.confidence - a.confidence);
              multiIntentResult = {
                ...multiIntentResult,
                intents: blendedIntents.slice(0, 4),
                primary: blendedIntents[0],
                isCompound: blendedIntents.length > 1 || classification.isCompound
              };
            } else {
              // Low LLM confidence, use feature-based
              multiIntentResult = featureRouting;
            }
          }
        } catch (error) {
          // LLM failed, fall back to feature-based routing
          console.warn('Multi-intent LLM classification failed, using feature-based routing:', error);
          multiIntentResult = this.multiIntentRouter.route(questionText);
        }
      } else {
        // Use feature-based routing only
        multiIntentResult = this.multiIntentRouter.route(questionText);
      }
      
      // If compound query detected, use modular composition
      if (multiIntentResult.isCompound) {
        console.log('[DEBUG] Compound query detected, using composition orchestrator');
        console.log('[DEBUG] Intents to compose:', multiIntentResult.intents.map(i => ({ intent: i.intent, confidence: i.confidence })));
        console.log('[DEBUG] Compound pattern:', multiIntentResult.compoundPattern);
        try {
          const composition = await this.compositionOrchestrator.compose(
            questionText,
            multiIntentResult.analysis,
            multiIntentResult
          );
          
          console.log('[DEBUG] Composition result:', {
            answerLength: composition.answer.length,
            explanationParts: composition.explanation.split('\n\n').length,
            citations: composition.citations.length,
            trace: composition.trace?.slice(-5) // Last 5 trace entries
          });
          
          // Convert composition result to EngineResponse
          const totalTime = Date.now() - startTime;
          
          return {
            success: true,
            answer: composition.answer,
            explanation: composition.explanation.split('\n\n').filter(Boolean),
            citations: composition.citations.map(c => ({
              rule: c,
              text: '',
              relevance: 'primary' as const
            })),
            debug: {
              requestId,
              totalTimeMs: totalTime,
              routedIntent: {
                primary: {
                  kind: multiIntentResult.primary.intent,
                  confidence: multiIntentResult.primary.confidence,
                  reasons: multiIntentResult.primary.reasons,
                  contributingFeatures: [],
                  ruleTopics: multiIntentResult.analysis.ruleTopics
                },
                alternatives: multiIntentResult.intents.slice(1).map(i => ({
                  kind: i.intent,
                  confidence: i.confidence,
                  reasons: i.reasons,
                  contributingFeatures: [],
                  ruleTopics: []
                })),
                needsClarification: false,
                analysis: multiIntentResult.analysis,
                trace: multiIntentResult.trace.map(t => ({
                  step: t.step,
                  result: t.result,
                  details: t.details
                }))
              },
              handlerUsed: 'ModularComposition',
              handlerDebug: {
                modulesExecuted: composition.modulesExecuted,
                compoundPattern: multiIntentResult.compoundPattern,
                executionOrder: multiIntentResult.executionOrder,
                compositionTrace: composition.trace
              },
              userProfileApplied: !!userProfile,
              llmFallbackUsed: false,
              analysis: multiIntentResult.analysis,
              modularSystem: {
                enabled: true,
                isCompound: true,
                compoundPattern: multiIntentResult.compoundPattern,
                modulesExecuted: composition.modulesExecuted,
                rulingsCount: composition.rulings.length
              }
            }
          };
        } catch (error) {
          // Fall through to regular handler path if composition fails
          console.error('Modular composition failed:', error);
        }
      }
    }
    
    // Step 1: Route the question using hybrid router (fallback for non-compound or if modular system disabled)
    const routedIntent = await this.router.route(questionText, userProfile);
    
    // Step 2: Check for clarification needed (and no LLM fallback)
    if (routedIntent.needsClarification && !this.config.enableLLMFallback) {
      return this.buildClarificationResponse(routedIntent, requestId, startTime);
    }
    
    // Step 3: Get handler
    const handler = this.handlers.get(routedIntent.primary.kind);
    
    // Step 4: Build handler input
    const handlerInput: HandlerInput = {
      routedIntent,
      questionText,
      userProfile,
      allowLLMFallback: this.config.enableLLMFallback,
      requestId
    };
    
    // Step 5: Execute handler or fallback
    let response: HandlerResponse;
    let handlerUsed = routedIntent.primary.kind;
    let llmFallbackUsed = false;
    
    if (handler) {
      response = await handler.handle(handlerInput);
      
      // If handler failed and LLM fallback enabled, try LLM
      if (!response.success && this.config.enableLLMFallback) {
        response = await this.llmFallback(routedIntent.analysis, questionText);
        llmFallbackUsed = true;
        handlerUsed = 'LLM Fallback' as any;
      }
    } else if (this.config.enableLLMFallback) {
      // No handler, use LLM
      response = await this.llmFallback(routedIntent.analysis, questionText);
      llmFallbackUsed = true;
      handlerUsed = 'LLM Fallback' as any;
    } else {
      // No handler and no fallback
      response = {
        success: false,
        answer: 'I cannot answer that question at this time.',
        explanation: ['No handler available for this question type.'],
        citations: [],
        confidence: 0,
        source: 'symbolic'
      };
    }
    
    // Step 6: Record success for personalization
    if (userId && response.success) {
      this.profileManager.recordSuccess(userId, questionText, routedIntent.primary.kind);
    }
    
    // Step 7: Build final response
    const totalTime = Date.now() - startTime;
    
    return {
      success: response.success,
      answer: response.answer,
      explanation: response.explanation,
      citations: response.citations,
      debug: {
        requestId,
        totalTimeMs: totalTime,
        routedIntent,
        handlerUsed: String(handlerUsed),
        handlerDebug: response.debug,
        userProfileApplied: !!userProfile,
        llmFallbackUsed,
        analysis: routedIntent.analysis,
        // New v3 debug fields
        semanticRouting: {
          enabled: this.config.useSemanticRouter,
          blendStrategy: this.config.blendStrategy,
          semanticConfidence: routedIntent.routingTrace.find(t => t.step === 'semantic')?.details?.confidence,
          finalSource: routedIntent.routingTrace.find(t => t.step === 'blend')?.details?.strategy || 'unknown'
        }
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // LLM FALLBACK
  // --------------------------------------------------------------------------
  
  private async llmFallback(
    analysis: any,
    questionText: string
  ): Promise<HandlerResponse> {
    const startTime = Date.now();
    
    // Check if Ollama is available
    const available = await this.ollamaClient.isAvailable();
    if (!available) {
      return {
        success: false,
        answer: 'LLM service is not available.',
        explanation: ['Could not connect to Ollama.'],
        citations: [],
        confidence: 0,
        source: 'llm',
        debug: {
          handlerName: 'LLM Fallback',
          processingTimeMs: Date.now() - startTime,
          stepsExecuted: ['check_ollama'],
          dataSourcesUsed: [],
          fallbackUsed: true
        }
      };
    }
    
    // Get response from Ollama
    const ollamaResponse = await this.ollamaClient.answerFromAnalysis(analysis);
    
    if (!ollamaResponse.success) {
      return {
        success: false,
        answer: 'Failed to get response from LLM.',
        explanation: [ollamaResponse.error || 'Unknown error'],
        citations: [],
        confidence: 0,
        source: 'llm',
        debug: {
          handlerName: 'LLM Fallback',
          processingTimeMs: Date.now() - startTime,
          stepsExecuted: ['check_ollama', 'generate'],
          dataSourcesUsed: ['ollama'],
          fallbackUsed: true
        }
      };
    }
    
    // Parse the response
    const parsed = parseLLMResponse(ollamaResponse.text);
    
    return {
      success: true,
      answer: parsed.answer || ollamaResponse.text,
      explanation: parsed.explanation.length > 0 ? parsed.explanation : [ollamaResponse.text],
      citations: parsed.citations,
      confidence: 0.7,
      source: 'llm',
      debug: {
        handlerName: 'LLM Fallback',
        processingTimeMs: Date.now() - startTime,
        stepsExecuted: ['check_ollama', 'generate', 'parse'],
        dataSourcesUsed: ['ollama'],
        fallbackUsed: true,
        rawLLMResponse: ollamaResponse.text
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // CLARIFICATION
  // --------------------------------------------------------------------------
  
  private buildClarificationResponse(
    routedIntent: any,
    requestId: string,
    startTime: number
  ): EngineResponse {
    return {
      success: true,
      answer: routedIntent.clarificationPrompt || 'Could you please clarify your question?',
      explanation: [
        'I detected multiple possible interpretations of your question.',
        ...routedIntent.alternatives.map((a: any) => 
          `• ${a.kind}: ${(a.confidence * 100).toFixed(1)}% confidence`
        )
      ],
      citations: [],
      debug: {
        requestId,
        totalTimeMs: Date.now() - startTime,
        routedIntent,
        handlerUsed: 'Clarification',
        userProfileApplied: false,
        llmFallbackUsed: false,
        analysis: routedIntent.analysis
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // FEEDBACK
  // --------------------------------------------------------------------------
  
  /**
   * Record user feedback for learning
   */
  recordFeedback(
    userId: string,
    questionText: string,
    wasCorrect: boolean,
    routedIntent: IntentKind,
    correctIntent?: IntentKind,
    feedback?: string
  ): void {
    // Record in profile manager
    if (wasCorrect) {
      this.profileManager.recordSuccess(userId, questionText, routedIntent);
    } else if (correctIntent) {
      this.profileManager.recordFailedIntent(
        userId,
        questionText,
        routedIntent,
        correctIntent,
        feedback
      );
    }
    
    // Record in hybrid router's feedback collector
    if (!wasCorrect && correctIntent) {
      this.router.recordFeedback(
        questionText,
        routedIntent,
        correctIntent,
        0.5, // Default confidence
        userId
      );
    }
  }
  
  // --------------------------------------------------------------------------
  // ACCESSORS
  // --------------------------------------------------------------------------
  
  getRouter(): HybridAdaptiveRouter {
    return this.router;
  }
  
  getProfileManager(): UserProfileManager {
    return this.profileManager;
  }
  
  getOllamaClient(): OllamaClient {
    return this.ollamaClient;
  }
  
  getConfig(): SemanticOrchestratorConfig {
    return { ...this.config };
  }
  
  updateConfig(config: Partial<SemanticOrchestratorConfig>): void {
    this.config = { ...this.config, ...config };
    this.router.updateConfig(config);
  }
  
  /**
   * Get comprehensive system statistics
   */
  getStats(): {
    routing: ReturnType<HybridAdaptiveRouter['getStats']>;
    handlers: { registered: IntentKind[]; count: number };
    system: {
      semanticEnabled: boolean;
      llmFallbackEnabled: boolean;
      personalizationEnabled: boolean;
      blendStrategy: string;
    };
  } {
    return {
      routing: this.router.getStats(),
      handlers: {
        registered: Array.from(this.handlers.keys()),
        count: this.handlers.size
      },
      system: {
        semanticEnabled: this.config.useSemanticRouter,
        llmFallbackEnabled: this.config.enableLLMFallback,
        personalizationEnabled: this.config.enablePersonalization,
        blendStrategy: this.config.blendStrategy
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // CD20: VERB-BASED CLASSIFIER INTEGRATION
  // --------------------------------------------------------------------------
  
  /**
   * Convert verb-based classifier result to MultiIntentResult format
   * Also supplements with card dictionary and keyword detection
   */
  private verbBasedToMultiIntent(
    verbResult: import('../semantic/verb-based-llm-classifier.js').VerbBasedLLMResult,
    analysis: ReturnType<typeof this.questionAnalyzer.analyze>
  ): MultiIntentResult {
    const intents = verbResult.finalIntents.map(intent => ({
      intent: intent.intent,
      confidence: intent.confidence,
      reasons: intent.sources.map(s => `verb-based:${s}`)
    }));
    
    // Supplement with card dictionary detection
    const cardIntents = new Set<IntentKind>();
    for (const cardName of analysis.cardNames) {
      const lowerCard = cardName.toLowerCase();
      // Check if card is in dictionary (layer cards like Humility)
      const layerCards = ['humility', 'opalescence', 'blood moon', 'urborg', 'dress down'];
      if (layerCards.some(c => lowerCard.includes(c))) {
        cardIntents.add('CardInteraction');
      }
    }
    
    // Supplement with keyword detection
    const keywordIntents = new Set<IntentKind>();
    const keywordPattern = /\b(trample|deathtouch|first\s+strike|double\s+strike|lifelink|flying|reach|vigilance|menace|haste|hexproof|shroud|protection|indestructible|ward|persist|undying)\b/i;
    if (keywordPattern.test(analysis.normalizedText)) {
      keywordIntents.add('KeywordRules');
    }
    
    // Add supplemental intents if not already present
    for (const intentKind of cardIntents) {
      const exists = intents.find(i => i.intent === intentKind);
      if (!exists) {
        intents.push({
          intent: intentKind,
          confidence: 0.7,
          reasons: ['card-dictionary:layer-card']
        });
      }
    }
    
    for (const intentKind of keywordIntents) {
      const exists = intents.find(i => i.intent === intentKind);
      if (!exists) {
        intents.push({
          intent: intentKind,
          confidence: 0.65,
          reasons: ['keyword-detection:pattern-match']
        });
      }
    }
    
    // Re-sort by confidence
    intents.sort((a, b) => b.confidence - a.confidence);
    
    // Determine if compound (multiple intents with confidence >= 0.5)
    const highConfidenceIntents = intents.filter(i => i.confidence >= 0.5);
    const isCompound = highConfidenceIntents.length > 1;
    
    // Determine compound pattern
    let compoundPattern: string | undefined;
    if (isCompound) {
      const intentKinds = highConfidenceIntents.map(i => i.intent);
      if (intentKinds.includes('CardInteraction') && intentKinds.includes('CombatResolution')) {
        compoundPattern = 'combat-with-layers';
      } else if (intentKinds.includes('KeywordRules') && intentKinds.includes('CombatResolution')) {
        compoundPattern = 'combat-with-keywords';
      } else if (intentKinds.includes('CardInteraction') && intentKinds.includes('KeywordRules') && intentKinds.includes('CombatResolution')) {
        compoundPattern = 'combat-with-layers-and-keywords';
      }
    }
    
    return {
      intents,
      primary: intents[0] || { intent: 'GeneralRules' as IntentKind, confidence: 0.5, reasons: [] },
      isCompound,
      compoundPattern: compoundPattern || (verbResult.isCompound ? 'verb-detected' : undefined),
      executionOrder: verbResult.executionOrder,
      analysis,
      trace: [
        { step: 'verb-based-classification', result: `Detected ${intents.length} intents` },
        ...verbResult.verbAnalysis.recommendedIntents.map(r => ({
          step: 'verb-signal',
          result: `${r.intent}: ${r.score.toFixed(2)} (${r.sources.join(', ')})`
        }))
      ]
    };
  }
  
  // --------------------------------------------------------------------------
  // CD20: CoT LOGGING
  // --------------------------------------------------------------------------
  
  /**
   * Log Chain-of-Thought reasoning for debugging
   */
  private async logCoT(question: string, cot: string, classifierType: 'verb-based' | 'multi-intent'): Promise<void> {
    if (!this.config.enableCoTLogging) return;
    
    const logEntry = {
      timestamp: new Date().toISOString(),
      question,
      classifierType,
      chainOfThought: cot,
      requestId: `cot-${Date.now()}`
    };
    
    // Console log
    console.log('[LLM Chain-of-Thought]', JSON.stringify(logEntry, null, 2));
    
    // File log (if logs directory exists)
    try {
      const fs = await import('fs');
      const path = await import('path');
      const logDir = path.join(process.cwd(), 'logs');
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }
      const logFile = path.join(logDir, 'classifier-trace.log');
      fs.appendFileSync(logFile, JSON.stringify(logEntry) + '\n');
    } catch (error) {
      // File logging failed, continue without it
      console.warn('CoT file logging failed:', error);
    }
  }
  
  /**
   * Check if semantic routing is available
   */
  async isSemanticAvailable(): Promise<boolean> {
    return this.router.isSemanticAvailable();
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private generateRequestId(): string {
    return `req_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createSemanticOrchestrator(
  config?: Partial<SemanticOrchestratorConfig>
): SemanticModularOrchestrator {
  return new SemanticModularOrchestrator(config);
}
