/**
 * Routing Context Module
 * 
 * Exports for modular context injection system.
 */

export {
  RoutingContextLoader,
  createRoutingContextLoader,
  getRoutingContextLoader,
  detectRoutingSignals,
  needsRoutingContext
} from './routing-context-loader.js';

export type {
  ContextInjectionConfig,
  DetectedSignals,
  InjectedContext
} from './routing-context-loader.js';

