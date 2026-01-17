/**
 * Module Registry Audit
 * 
 * Audits compound patterns to ensure all referenced modules are registered.
 */

import { COMPOUND_PATTERNS, ModuleId } from './types.js';
import { IntentCompositionOrchestrator } from './intent-composition-orchestrator.js';

/**
 * Audit compound patterns for unregistered modules
 */
export function auditCompoundPatterns(
  orchestrator: IntentCompositionOrchestrator
): {
  unregisteredModules: Map<string, string[]>;
  missingModules: string[];
  recommendations: string[];
} {
  const unregisteredModules = new Map<string, string[]>();
  const missingModules: string[] = [];
  const recommendations: string[] = [];
  
  // Get registered module IDs
  const registeredModules = new Set(orchestrator['modules'].keys());
  
  // Check each compound pattern
  for (const pattern of COMPOUND_PATTERNS) {
    const missing: string[] = [];
    
    for (const moduleId of pattern.requiredModules) {
      if (!registeredModules.has(moduleId)) {
        missing.push(moduleId);
        if (!missingModules.includes(moduleId)) {
          missingModules.push(moduleId);
        }
      }
    }
    
    if (missing.length > 0) {
      unregisteredModules.set(pattern.id, missing);
      recommendations.push(
        `Pattern "${pattern.id}" references unregistered modules: ${missing.join(', ')}`
      );
    }
  }
  
  // Check PREPROCESSOR_CARD_TRIGGERS
  const preprocessorTriggers = orchestrator['PREPROCESSOR_CARD_TRIGGERS'] || {};
  for (const [cardName, modules] of Object.entries(preprocessorTriggers)) {
    const missing: string[] = [];
    for (const moduleId of modules as ModuleId[]) {
      if (!registeredModules.has(moduleId)) {
        missing.push(moduleId);
        if (!missingModules.includes(moduleId)) {
          missingModules.push(moduleId);
        }
      }
    }
    
    if (missing.length > 0) {
      recommendations.push(
        `Card trigger "${cardName}" references unregistered modules: ${missing.join(', ')}`
      );
    }
  }
  
  return {
    unregisteredModules,
    missingModules,
    recommendations
  };
}

/**
 * Validate module registration on orchestrator initialization
 */
export function validateModuleRegistration(
  orchestrator: IntentCompositionOrchestrator
): void {
  const audit = auditCompoundPatterns(orchestrator);
  
  if (audit.missingModules.length > 0) {
    console.warn('[MODULE AUDIT] Unregistered modules detected:');
    console.warn('  Missing modules:', audit.missingModules.join(', '));
    console.warn('  Recommendations:');
    audit.recommendations.forEach(rec => console.warn(`    - ${rec}`));
  } else {
    console.log('[MODULE AUDIT] All referenced modules are registered ✓');
  }
}

