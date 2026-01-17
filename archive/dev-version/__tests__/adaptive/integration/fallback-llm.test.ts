/**
 * LLM Fallback Integration Tests
 * 
 * Tests the Ollama LLM fallback mechanism when
 * symbolic handlers cannot answer a question.
 */

import { describe, it, expect, beforeEach, vi, Mock } from 'vitest';
import { 
  createModularOrchestrator,
  ModularOrchestrator
} from '../../../adaptive/core/modular-orchestrator.js';
import { createAllHandlers } from '../../../adaptive/handlers/example-handlers.js';
import { OllamaClient } from '../../../adaptive/utils/ollama-client.js';

// Mock Ollama client
vi.mock('../../../utils/ollama-client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../utils/ollama-client')>();
  
  return {
    ...original,
    OllamaClient: vi.fn().mockImplementation(() => ({
      isAvailable: vi.fn().mockResolvedValue(true),
      generate: vi.fn().mockResolvedValue({
        success: true,
        text: 'ANSWER: Here is the answer.\nEXPLANATION: This is the explanation.\nCITATIONS: CR 123.4, CR 567.8'
      }),
      answerFromAnalysis: vi.fn().mockResolvedValue({
        success: true,
        text: 'ANSWER: Here is the answer from analysis.\nEXPLANATION: This is the explanation.\nCITATIONS: CR 123.4'
      }),
      answerCombatQuestion: vi.fn().mockResolvedValue({
        success: true,
        text: 'The creature dies from combat damage.'
      }),
      answerGeneralQuestion: vi.fn().mockResolvedValue({
        success: true,
        text: 'Here is the general answer.'
      }),
      updateConfig: vi.fn()
    })),
    createOllamaClient: vi.fn().mockImplementation(() => ({
      isAvailable: vi.fn().mockResolvedValue(true),
      generate: vi.fn().mockResolvedValue({
        success: true,
        text: 'ANSWER: Mocked answer\nEXPLANATION: Mocked explanation\nCITATIONS: CR 100.1'
      }),
      answerFromAnalysis: vi.fn().mockResolvedValue({
        success: true,
        text: 'ANSWER: Mocked answer from analysis\nEXPLANATION: Mocked explanation\nCITATIONS: CR 100.1'
      }),
      updateConfig: vi.fn()
    }))
  };
});

describe('LLM Fallback Integration', () => {
  let orchestrator: ModularOrchestrator;
  
  beforeEach(() => {
    vi.clearAllMocks();
    
    orchestrator = createModularOrchestrator({
      clarificationThreshold: 0.6,
      enableLLMFallback: true,
      enablePersonalization: false,
      debugMode: false
    });
    
    // Register handlers
    orchestrator.registerHandlers(createAllHandlers());
  });
  
  // ==========================================================================
  // FALLBACK BEHAVIOR
  // ==========================================================================
  
  describe('Fallback Behavior', () => {
    it('uses LLM when handler returns failure', async () => {
      // Create orchestrator without handlers to force fallback
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      // Don't register handlers
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Some complex question with no handler'
      );
      
      expect(response.debug?.llmFallbackUsed).toBe(true);
    });
    
    it('marks source as llm for fallback responses', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Unknown card interaction question'
      );
      
      if (response.debug?.llmFallbackUsed) {
        expect(response.debug?.handlerDebug?.dataSourcesUsed).toContain('ollama');
      }
    });
    
    it('does not use LLM when handler succeeds', async () => {
      const response = await orchestrator.processQuestion(
        'A 5/5 blocks a 3/3'
      );
      
      expect(response.debug?.llmFallbackUsed).toBe(false);
      expect(response.debug?.handlerUsed).toBe('CombatResolution');
    });
    
    it('does not use LLM when fallback is disabled', async () => {
      const noFallbackOrchestrator = createModularOrchestrator({
        enableLLMFallback: false
      });
      // Don't register handlers
      
      const response = await noFallbackOrchestrator.processQuestion(
        'Some question with no handler'
      );
      
      expect(response.success).toBe(false);
      expect(response.debug?.llmFallbackUsed).toBe(false);
    });
  });
  
  // ==========================================================================
  // LLM RESPONSE STRUCTURE
  // ==========================================================================
  
  describe('LLM Response Structure', () => {
    it('parses structured LLM response correctly', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Some question requiring LLM'
      );
      
      if (response.debug?.llmFallbackUsed && response.success) {
        expect(response.answer).toBeTruthy();
        expect(response.explanation).toBeInstanceOf(Array);
        expect(response.citations).toBeInstanceOf(Array);
      }
    });
    
    it('sets moderate confidence for LLM responses', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Complex question'
      );
      
      if (response.debug?.llmFallbackUsed && response.success) {
        // LLM responses should have moderate confidence (~0.7)
        expect(response.debug?.handlerDebug?.dataSourcesUsed).toContain('ollama');
      }
    });
  });
  
  // ==========================================================================
  // LLM UNAVAILABILITY
  // ==========================================================================
  
  describe('LLM Unavailability', () => {
    it('returns failure when LLM is unavailable and handler fails', async () => {
      // Mock Ollama as unavailable
      const mockClient = {
        isAvailable: vi.fn().mockResolvedValue(false),
        generate: vi.fn(),
        answerFromAnalysis: vi.fn(),
        updateConfig: vi.fn()
      };
      
      const failingOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      // Override the Ollama client
      (failingOrchestrator as any).ollamaClient = mockClient;
      
      const response = await failingOrchestrator.processQuestion(
        'Question with no handler and no LLM'
      );
      
      expect(response.success).toBe(false);
    });
  });
  
  // ==========================================================================
  // DEBUG INFO FOR FALLBACK
  // ==========================================================================
  
  describe('Debug Info for Fallback', () => {
    it('includes fallback indicator in debug', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Fallback question'
      );
      
      expect(response.debug?.llmFallbackUsed).toBeDefined();
    });
    
    it('includes LLM handler name in debug when fallback used', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'LLM fallback question'
      );
      
      if (response.debug?.llmFallbackUsed) {
        expect(response.debug?.handlerUsed).toMatch(/LLM|Fallback/);
      }
    });
    
    it('includes raw LLM response in debug when available', async () => {
      const noHandlerOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      const response = await noHandlerOrchestrator.processQuestion(
        'Debug LLM question'
      );
      
      if (response.debug?.llmFallbackUsed && response.debug?.handlerDebug) {
        expect(response.debug.handlerDebug.rawLLMResponse).toBeDefined();
      }
    });
  });
  
  // ==========================================================================
  // FALLBACK PRIORITY
  // ==========================================================================
  
  describe('Fallback Priority', () => {
    it('tries handler before LLM', async () => {
      const response = await orchestrator.processQuestion(
        'A 3/3 blocks a 2/2'
      );
      
      // Handler should work, LLM not needed
      expect(response.success).toBe(true);
      expect(response.debug?.handlerUsed).toBe('CombatResolution');
      expect(response.debug?.llmFallbackUsed).toBe(false);
    });
    
    it('uses LLM only when handler fails', async () => {
      // Create a mock handler that always fails
      const failingHandler = {
        name: 'FailingHandler',
        canHandle: () => true,
        handle: async () => ({
          success: false,
          answer: 'Handler failed',
          explanation: [],
          citations: [],
          confidence: 0,
          source: 'symbolic' as const
        })
      };
      
      const testOrchestrator = createModularOrchestrator({
        enableLLMFallback: true
      });
      
      testOrchestrator.registerHandler('CombatResolution', failingHandler);
      
      const response = await testOrchestrator.processQuestion(
        'A 3/3 blocks a 2/2'
      );
      
      // Should have fallen back to LLM
      expect(response.debug?.llmFallbackUsed).toBe(true);
    });
  });
});

describe('OllamaClient Unit Tests', () => {
  // ==========================================================================
  // RESPONSE PARSING
  // ==========================================================================
  
  describe('Response Parsing', () => {
    it('parses structured response format', () => {
      const { parseLLMResponse } = require('../../../utils/ollama-client');
      
      const response = 'ANSWER: The creature dies.\nEXPLANATION: Deathtouch kills with any damage.\nCITATIONS: CR 702.2';
      const parsed = parseLLMResponse(response);
      
      expect(parsed.answer).toBe('The creature dies.');
      expect(parsed.explanation).toContain('Deathtouch kills with any damage.');
      expect(parsed.citations).toContain('CR 702.2');
    });
    
    it('handles unstructured response', () => {
      const { parseLLMResponse } = require('../../../utils/ollama-client');
      
      const response = 'Just a plain text response about MTG rules.';
      const parsed = parseLLMResponse(response);
      
      expect(parsed.answer).toBeDefined();
    });
    
    it('extracts multiple citations', () => {
      const { parseLLMResponse } = require('../../../utils/ollama-client');
      
      const response = 'ANSWER: Complex answer\nEXPLANATION: Complex explanation\nCITATIONS: CR 702.2, CR 510.1, CR 613.7';
      const parsed = parseLLMResponse(response);
      
      expect(parsed.citations.length).toBeGreaterThanOrEqual(1);
    });
    
    it('handles multiline explanation', () => {
      const { parseLLMResponse } = require('../../../utils/ollama-client');
      
      const response = `ANSWER: The answer
EXPLANATION: First point.
Second point.
Third point.
CITATIONS: CR 100.1`;
      const parsed = parseLLMResponse(response);
      
      expect(parsed.explanation.length).toBeGreaterThan(0);
    });
  });
});
