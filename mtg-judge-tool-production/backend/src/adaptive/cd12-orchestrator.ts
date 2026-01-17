/**
 * CD12 Semantic Orchestrator Wrapper
 * 
 * Wraps the CD12 Semantic Orchestrator with existing handlers
 * to provide a drop-in replacement for the existing orchestrator.
 */

import { SemanticModularOrchestrator, createSemanticOrchestrator, SemanticOrchestratorConfig } from './orchestrator/semantic-orchestrator.js';
import { createCD12WrappedHandlers } from './cd12-handler-adapter.js';
import { RulesKernel } from '../rules-kernel.js';
import { EngineResponse } from '../types.js';
import { createTrainingDataLogger, TrainingDataLogger } from './training/training-data-logger.js';
import { createTrainingBuffer, TrainingBuffer } from './training/training-buffer.js';

export class CD12Orchestrator {
  private orchestrator: SemanticModularOrchestrator;
  private kernel: RulesKernel;
  private trainingLogger: TrainingDataLogger;
  private trainingBuffer: TrainingBuffer;
  
  constructor(config?: Partial<SemanticOrchestratorConfig>, kernel?: RulesKernel) {
    // Use provided kernel or create new one
    // Note: RulesKernel must be imported by caller in ES module context
    if (!kernel) {
      // For ES modules, we need to import synchronously
      // This will be set by the caller or we'll create it lazily
      throw new Error('RulesKernel must be provided in ES module context. Import RulesKernel and pass it to createCD12Orchestrator.');
    }
    this.kernel = kernel;
    
    const defaultConfig: Partial<SemanticOrchestratorConfig> = {
      useSemanticRouter: true,
      semanticConfidenceThreshold: 0.7,
      blendStrategy: 'semantic-first',
      enableLLMFallback: true,
      enablePersonalization: true,
      enableLearning: true,
      enableTracing: true,
      logLowConfidence: true,
      lowConfidenceThreshold: 0.5,
      ollama: {
        baseUrl: process.env.OLLAMA_URL || 'http://localhost:11434',
        model: process.env.OLLAMA_MODEL || 'llama3.2',
        timeout: 30000,
        temperature: 0.3,
        maxTokens: 1000
      }
    };
    
    this.orchestrator = createSemanticOrchestrator({
      ...defaultConfig,
      ...config
    });
    
    // Register wrapped handlers
    const handlers = createCD12WrappedHandlers(this.kernel);
    this.orchestrator.registerHandlers(handlers);
    
    // Initialize training logging system
    this.trainingLogger = createTrainingDataLogger({
      storagePath: './data/training-logs',
      enabled: process.env.ENABLE_TRAINING_LOGS !== 'false',
      filePattern: 'daily',
      maxFileSize: 50 * 1024 * 1024, // 50MB
      includeRawTrace: false,
      bufferSize: 10
    });
    
    this.trainingBuffer = createTrainingBuffer({
      storagePath: './data/training-buffer',
      ambiguousThreshold: 0.6,
      correctThreshold: 0.8,
      autoCategorize: true
    });
  }
  
  /**
   * Process a question (compatible with existing orchestrator interface)
   */
  async processQuestion(
    question: string,
    userId?: string,
    source?: { file?: string; tag?: string; sessionId?: string }
  ): Promise<EngineResponse> {
    const response = await this.orchestrator.processQuestion(question, userId);
    
    // Log to training data logger
    if (response.debug?.routedIntent && response.debug?.analysis) {
      this.trainingLogger.logFromResponse(
        question,
        response.debug.analysis,
        response.debug.routedIntent,
        response,
        { userId, ...source }
      );
    }
    
    // Convert CD12 EngineResponse to existing EngineResponse format
    return {
      success: response.success,
      answer: response.answer,
      explanation: response.explanation,
      citations: response.citations.map(c => ({
        rule: typeof c === 'string' ? c : c.rule || c,
        text: typeof c === 'object' ? c.text : undefined,
        relevance: typeof c === 'object' ? c.relevance : 'primary'
      })),
      debug: response.debug as any
    };
  }
  
  /**
   * Record feedback for learning
   */
  recordFeedback(
    userId: string,
    questionText: string,
    wasCorrect: boolean,
    routedIntent: string,
    correctIntent?: string,
    feedback?: string
  ): void {
    this.orchestrator.recordFeedback(
      userId,
      questionText,
      wasCorrect,
      routedIntent as any,
      correctIntent as any,
      feedback
    );
  }
  
  /**
   * Get the underlying orchestrator for advanced usage
   */
  getOrchestrator(): SemanticModularOrchestrator {
    return this.orchestrator;
  }
  
  /**
   * Get statistics
   */
  getStats() {
    return this.orchestrator.getStats();
  }
  
  /**
   * Check if semantic routing is available
   */
  async isSemanticAvailable(): Promise<boolean> {
    return this.orchestrator.isSemanticAvailable();
  }
  
  /**
   * Get training logger instance
   */
  getTrainingLogger(): TrainingDataLogger {
    return this.trainingLogger;
  }
  
  /**
   * Get training buffer instance
   */
  getTrainingBuffer(): TrainingBuffer {
    return this.trainingBuffer;
  }
  
  /**
   * Flush training logs to disk
   */
  flushTrainingLogs(): void {
    this.trainingLogger.flush();
  }
  
  /**
   * Categorize recent logs into training buffer
   */
  categorizeTrainingLogs(options?: { startDate?: Date; endDate?: Date }): { correct: number; misrouted: number; ambiguous: number } {
    return this.trainingBuffer.categorizeFromLogs(this.trainingLogger, options || {});
  }
}

export function createCD12Orchestrator(
  config?: Partial<SemanticOrchestratorConfig>,
  kernel?: RulesKernel
): CD12Orchestrator {
  return new CD12Orchestrator(config, kernel);
}

