/**
 * CD20+ Enhanced Test Helpers
 * 
 * Utilities for test categorization, Ollama checks, and test guards.
 */

import { describe, it, beforeAll } from 'vitest';
import { isOllamaAvailable } from '../../adaptive/utils/ollama-checker.js';

// ============================================================================
// TEST TAGS AND GUARDS
// ============================================================================

/**
 * Test tags for categorization
 */
export const TEST_TAGS = {
  FAST: '@fast',
  LLM: '@llm',
  INTEGRATION: '@integration',
  SLOW: '@slow'
} as const;

/**
 * Skip test if Ollama is not available
 */
export async function skipIfOllamaUnavailable(testName: string): Promise<boolean> {
  const available = await isOllamaAvailable();
  if (!available) {
    console.warn(`⚠️  Skipping LLM test "${testName}" - Ollama not available`);
    return true;
  }
  return false;
}

/**
 * Create a test guard that checks Ollama availability
 */
export function createLLMTestGuard() {
  let ollamaAvailable: boolean | null = null;
  
  beforeAll(async () => {
    ollamaAvailable = await isOllamaAvailable();
    if (!ollamaAvailable) {
      console.warn('⚠️  Ollama not available - LLM tests will be skipped');
    }
  });
  
  return {
    skipIfUnavailable: (testName: string) => {
      if (ollamaAvailable === false) {
        it.skip(testName, () => {});
        return true;
      }
      return false;
    },
    isAvailable: () => ollamaAvailable === true
  };
}

/**
 * Increase test timeout for LLM tests
 */
export function withLLMTimeout(timeoutMs: number = 30000) {
  return (testFn: () => void | Promise<void>) => {
    return async () => {
      const originalTimeout = (global as any).testTimeout;
      (global as any).testTimeout = timeoutMs;
      try {
        await testFn();
      } finally {
        (global as any).testTimeout = originalTimeout;
      }
    };
  };
}


