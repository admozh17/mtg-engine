/**
 * MTG Rules Judge Backend
 * 
 * Complete backend integration with:
 * - Express API server
 * - Ollama semantic parsing (NLIntent)
 * - Intent Router (deterministic refinement)
 * - Keyword Interaction Brain
 * - Intent validation
 * - Rules kernel (deterministic)
 * - Conversion utilities
 */

// Types
export * from './types.js';
export * from './intent-types.js';

// Conversion utilities
export {
  convertNLIntentToEngineRequest,
  convertCombatScenarioToEngineRequest,
  convertQAResultToEngineResponse,
  buildErrorResponse,
  parseKeywordsFromString
} from './conversion-utils.js';

// Semantic parser
export {
  OllamaSemanticParser,
  semanticParser,
  fallbackParse
} from './ollama-semantic-parser.js';

// Intent router
export {
  IntentRouter,
  intentRouter
} from './intent-router.js';

// Keyword interaction brain
export {
  KeywordInteractionBrain,
  keywordBrain
} from './keyword-interactions.js';

// Intent validator
export {
  IntentValidator,
  intentValidator
} from './intent-validator.js';

// Rules kernel
export {
  RulesKernel,
  rulesKernel
} from './rules-kernel.js';

// Orchestrator
export {
  MTGHybridOrchestrator,
  orchestrator
} from './hybrid-orchestrator.js';

// Server (run directly with ts-node or compile)
// import './server.js' to start the server
