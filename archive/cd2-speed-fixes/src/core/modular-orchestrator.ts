/**
 * MTG Adaptive Router - Modular Orchestrator
 * 
 * Main orchestrator that coordinates:
 * - Question analysis
 * - Intent routing with scoring
 * - Handler dispatch
 * - LLM fallback
 * - Personalization
 * - Response formatting
 */

import {
  EngineResponse,
  EngineDebugInfo,
  HandlerInput,
  HandlerResponse,
  RoutedIntent,
  IntentKind,
  UserProfile,
  RouterConfig,
  DEFAULT_ROUTER_CONFIG,
  AnalyzedQuestion
} from '../core/types';
import { AdaptiveIntentRouter, createAdaptiveRouter } from '../core/adaptive-intent-router';
import { UserProfileManager, createUserProfileManager } from '../personalization/user-profile-manager';
import { OllamaClient, createOllamaClient, parseLLMResponse } from '../utils/ollama-client';

// ============================================================================
// HANDLER INTERFACE
// ============================================================================

/**
 * Interface that all handlers must implement
 */
export interface Handler {
  name: string;
  canHandle(intent: IntentKind): boolean;
  handle(input: HandlerInput): Promise<HandlerResponse>;
}

// ============================================================================
// MODULAR ORCHESTRATOR CLASS
// ============================================================================

export class ModularOrchestrator {
  private router: AdaptiveIntentRouter;
  private profileManager: UserProfileManager;
  private ollamaClient: OllamaClient;
  private handlers: Map<IntentKind, Handler> = new Map();
  private config: RouterConfig;
  
  constructor(config: Partial<RouterConfig> = {}) {
    this.config = { ...DEFAULT_ROUTER_CONFIG, ...config };
    this.router = createAdaptiveRouter(this.config);
    this.profileManager = createUserProfileManager({ autoSave: false });
    this.ollamaClient = createOllamaClient(this.config.ollama);
  }
  
  // --------------------------------------------------------------------------
  // HANDLER REGISTRATION
  // --------------------------------------------------------------------------
  
  /**
   * Register a handler for an intent
   */
  public registerHandler(intent: IntentKind, handler: Handler): void {
    this.handlers.set(intent, handler);
  }
  
  /**
   * Register multiple handlers
   */
  public registerHandlers(handlers: Array<{ intent: IntentKind; handler: Handler }>): void {
    for (const { intent, handler } of handlers) {
      this.registerHandler(intent, handler);
    }
  }
  
  /**
   * Get registered handler for an intent
   */
  public getHandler(intent: IntentKind): Handler | undefined {
    return this.handlers.get(intent);
  }
  
  // --------------------------------------------------------------------------
  // MAIN PROCESSING
  // --------------------------------------------------------------------------
  
  /**
   * Process a question through the full pipeline
   */
  public async processQuestion(
    questionText: string,
    userId?: string
  ): Promise<EngineResponse> {
    const requestId = this.generateRequestId();
    const startTime = Date.now();
    
    // Get user profile if available
    const userProfile = userId 
      ? this.profileManager.getOrCreateProfile(userId)
      : undefined;
    
    // Step 1: Route the question
    const routedIntent = this.router.route(questionText, userProfile);
    
    // Step 2: Check for clarification needed
    if (routedIntent.needsClarification && !this.config.enableLLMFallback) {
      return this.buildClarificationResponse(routedIntent, requestId, startTime);
    }
    
    // Step 3: Get handler for intent
    const handler = this.handlers.get(routedIntent.primary.kind);
    
    // Step 4: Build handler input
    const handlerInput: HandlerInput = {
      routedIntent,
      questionText,
      userProfile,
      allowLLMFallback: this.config.enableLLMFallback,
      requestId
    };
    
    // Step 5: Try handler or fallback to LLM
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
      // No handler and no LLM fallback
      response = {
        success: false,
        answer: 'I apologize, but I cannot answer that question at this time.',
        explanation: ['No handler available for this question type.'],
        citations: [],
        confidence: 0,
        source: 'symbolic'
      };
    }
    
    // Step 6: Record result for personalization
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
        analysis: routedIntent.analysis
      }
    };
  }
  
  // --------------------------------------------------------------------------
  // LLM FALLBACK
  // --------------------------------------------------------------------------
  
  private async llmFallback(
    analysis: AnalyzedQuestion,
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
      confidence: 0.7, // LLM responses get moderate confidence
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
  // CLARIFICATION RESPONSE
  // --------------------------------------------------------------------------
  
  private buildClarificationResponse(
    routedIntent: RoutedIntent,
    requestId: string,
    startTime: number
  ): EngineResponse {
    return {
      success: true,
      answer: routedIntent.clarificationPrompt || 'Could you please clarify your question?',
      explanation: [
        'I detected multiple possible interpretations of your question.',
        ...routedIntent.alternatives.map(a => 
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
  // USER FEEDBACK
  // --------------------------------------------------------------------------
  
  /**
   * Record user feedback on a response
   */
  public recordFeedback(
    userId: string,
    questionText: string,
    wasCorrect: boolean,
    routedIntent: IntentKind,
    correctIntent?: IntentKind,
    feedback?: string
  ): void {
    if (wasCorrect) {
      this.profileManager.recordSuccess(userId, questionText, routedIntent);
    } else {
      this.profileManager.recordFailedIntent(
        userId,
        questionText,
        routedIntent,
        correctIntent,
        feedback
      );
    }
  }
  
  // --------------------------------------------------------------------------
  // PROFILE MANAGEMENT
  // --------------------------------------------------------------------------
  
  /**
   * Get user profile manager
   */
  public getProfileManager(): UserProfileManager {
    return this.profileManager;
  }
  
  /**
   * Set custom profile manager
   */
  public setProfileManager(manager: UserProfileManager): void {
    this.profileManager = manager;
  }
  
  // --------------------------------------------------------------------------
  // CONFIGURATION
  // --------------------------------------------------------------------------
  
  /**
   * Update configuration
   */
  public updateConfig(config: Partial<RouterConfig>): void {
    this.config = { ...this.config, ...config };
    this.router.updateConfig(config);
    
    if (config.ollama) {
      this.ollamaClient.updateConfig(config.ollama);
    }
  }
  
  /**
   * Get current configuration
   */
  public getConfig(): RouterConfig {
    return { ...this.config };
  }
  
  // --------------------------------------------------------------------------
  // UTILITIES
  // --------------------------------------------------------------------------
  
  private generateRequestId(): string {
    return `req_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }
  
  /**
   * Get router for direct access
   */
  public getRouter(): AdaptiveIntentRouter {
    return this.router;
  }
  
  /**
   * Get Ollama client for direct access
   */
  public getOllamaClient(): OllamaClient {
    return this.ollamaClient;
  }
}

// ============================================================================
// FACTORY FUNCTION
// ============================================================================

export function createModularOrchestrator(
  config?: Partial<RouterConfig>
): ModularOrchestrator {
  return new ModularOrchestrator(config);
}
