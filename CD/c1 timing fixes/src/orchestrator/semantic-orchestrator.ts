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
} from '../core/types';
import { 
  HybridAdaptiveRouter, 
  HybridRouterConfig,
  createHybridRouter 
} from '../router/hybrid-adaptive-router';
import { 
  UserProfileManager, 
  createUserProfileManager 
} from '../personalization/user-profile-manager';
import { 
  OllamaClient, 
  createOllamaClient,
  parseLLMResponse 
} from '../utils/ollama-client';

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
  
  // Ollama defaults
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2',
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
  
  constructor(config: Partial<SemanticOrchestratorConfig> = {}) {
    this.config = { ...DEFAULT_ORCHESTRATOR_CONFIG, ...config };
    
    this.router = createHybridRouter(this.config);
    this.profileManager = createUserProfileManager({
      persistEnabled: this.config.enablePersonalization
    });
    this.ollamaClient = createOllamaClient(this.config.ollama);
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
    
    // Step 1: Route the question using hybrid router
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
