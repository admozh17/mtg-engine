/**
 * MTG Adaptive Router - Configuration
 * 
 * Runtime configuration with environment variable support
 * and sensible defaults.
 */

import { OllamaConfig, RouterConfig } from './core/types';

// ============================================================================
// APP CONFIG INTERFACE
// ============================================================================

export interface AppConfig extends RouterConfig {
  /** Server port */
  port: number;
  
  /** Profile storage path */
  profileStoragePath: string;
  
  /** Enable profile persistence */
  persistProfiles: boolean;
}

// ============================================================================
// DEFAULT VALUES
// ============================================================================

const DEFAULT_APP_CONFIG: AppConfig = {
  // Server
  port: 3001,
  
  // Router
  clarificationThreshold: 0.6,
  maxAlternatives: 3,
  enableLLMFallback: true,
  enablePersonalization: true,
  debugMode: false,
  
  // Ollama
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'llama3.2:latest',
    timeout: 30000,
    temperature: 0.3,
    maxTokens: 1000
  },
  
  // Profiles
  profileStoragePath: './data/profiles',
  persistProfiles: true
};

// ============================================================================
// LOAD CONFIG FROM ENV
// ============================================================================

/**
 * Load configuration from environment variables with defaults
 */
export function loadConfig(): AppConfig {
  return {
    // Server
    port: parseInt(process.env.PORT || String(DEFAULT_APP_CONFIG.port), 10),
    
    // Router
    clarificationThreshold: parseFloat(
      process.env.CLARIFICATION_THRESHOLD || 
      String(DEFAULT_APP_CONFIG.clarificationThreshold)
    ),
    maxAlternatives: parseInt(
      process.env.MAX_ALTERNATIVES || 
      String(DEFAULT_APP_CONFIG.maxAlternatives), 
      10
    ),
    enableLLMFallback: process.env.ENABLE_LLM_FALLBACK !== 'false',
    enablePersonalization: process.env.ENABLE_PERSONALIZATION !== 'false',
    debugMode: process.env.DEBUG_MODE === 'true',
    
    // Ollama
    ollama: {
      baseUrl: process.env.OLLAMA_BASE_URL || DEFAULT_APP_CONFIG.ollama.baseUrl,
      model: process.env.OLLAMA_MODEL || DEFAULT_APP_CONFIG.ollama.model,
      timeout: parseInt(
        process.env.OLLAMA_TIMEOUT || 
        String(DEFAULT_APP_CONFIG.ollama.timeout), 
        10
      ),
      temperature: parseFloat(
        process.env.OLLAMA_TEMPERATURE || 
        String(DEFAULT_APP_CONFIG.ollama.temperature)
      ),
      maxTokens: parseInt(
        process.env.OLLAMA_MAX_TOKENS || 
        String(DEFAULT_APP_CONFIG.ollama.maxTokens), 
        10
      )
    },
    
    // Profiles
    profileStoragePath: process.env.PROFILE_STORAGE_PATH || 
      DEFAULT_APP_CONFIG.profileStoragePath,
    persistProfiles: process.env.PERSIST_PROFILES !== 'false'
  };
}

// ============================================================================
// CONFIG VALIDATION
// ============================================================================

/**
 * Validate configuration values
 */
export function validateConfig(config: AppConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  // Port
  if (config.port < 1 || config.port > 65535) {
    errors.push(`Invalid port: ${config.port}`);
  }
  
  // Threshold
  if (config.clarificationThreshold < 0 || config.clarificationThreshold > 1) {
    errors.push(`Clarification threshold must be 0-1: ${config.clarificationThreshold}`);
  }
  
  // Max alternatives
  if (config.maxAlternatives < 1 || config.maxAlternatives > 10) {
    errors.push(`Max alternatives must be 1-10: ${config.maxAlternatives}`);
  }
  
  // Ollama
  if (config.ollama.timeout < 1000) {
    errors.push(`Ollama timeout too low: ${config.ollama.timeout}`);
  }
  
  if (config.ollama.temperature < 0 || config.ollama.temperature > 2) {
    errors.push(`Ollama temperature must be 0-2: ${config.ollama.temperature}`);
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

// ============================================================================
// CONFIG DISPLAY
// ============================================================================

/**
 * Format config for display (hide sensitive values)
 */
export function formatConfigForDisplay(config: AppConfig): Record<string, any> {
  return {
    server: {
      port: config.port
    },
    router: {
      clarificationThreshold: config.clarificationThreshold,
      maxAlternatives: config.maxAlternatives,
      llmFallback: config.enableLLMFallback,
      personalization: config.enablePersonalization,
      debug: config.debugMode
    },
    ollama: {
      baseUrl: config.ollama.baseUrl,
      model: config.ollama.model,
      timeout: `${config.ollama.timeout}ms`,
      temperature: config.ollama.temperature
    },
    profiles: {
      storagePath: config.profileStoragePath,
      persist: config.persistProfiles
    }
  };
}

// ============================================================================
// ENV FILE TEMPLATE
// ============================================================================

/**
 * Generate .env template
 */
export function generateEnvTemplate(): string {
  return `# MTG Adaptive Router Configuration

# Server
PORT=3001

# Router Settings
CLARIFICATION_THRESHOLD=0.6
MAX_ALTERNATIVES=3
ENABLE_LLM_FALLBACK=true
ENABLE_PERSONALIZATION=true
DEBUG_MODE=false

# Ollama LLM Settings
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
OLLAMA_TIMEOUT=30000
OLLAMA_TEMPERATURE=0.3
OLLAMA_MAX_TOKENS=1000

# Profile Storage
PROFILE_STORAGE_PATH=./data/profiles
PERSIST_PROFILES=true
`;
}
