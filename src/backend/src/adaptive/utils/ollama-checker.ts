/**
 * Ollama Availability Checker
 * 
 * Checks if Ollama server is available before running LLM-dependent tests.
 */

import { createOllamaClient } from './ollama-client.js';

let ollamaAvailable: boolean | null = null;
let lastCheck: number = 0;
const CHECK_CACHE_MS = 5000; // Cache check for 5 seconds

/**
 * Check if Ollama is available
 */
export async function isOllamaAvailable(
  baseUrl: string = 'http://localhost:11434',
  timeout: number = 2000
): Promise<boolean> {
  // Use cached result if recent
  const now = Date.now();
  if (ollamaAvailable !== null && (now - lastCheck) < CHECK_CACHE_MS) {
    return ollamaAvailable;
  }
  
  try {
    const client = createOllamaClient({
      baseUrl,
      model: 'llama3.2:latest',
      timeout,
      temperature: 0.1,
      maxTokens: 10
    });
    
    // Try a minimal request
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeout)
    });
    
    ollamaAvailable = response.ok;
    lastCheck = now;
    return ollamaAvailable;
  } catch (error) {
    ollamaAvailable = false;
    lastCheck = now;
    return false;
  }
}

/**
 * Reset the cache (useful for testing)
 */
export function resetOllamaCheckCache(): void {
  ollamaAvailable = null;
  lastCheck = 0;
}


