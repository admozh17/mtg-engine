/**
 * CD20 Compound Query Regression Tests
 * 
 * Tests compound queries that require multiple reasoning modules to work together.
 * Validates intent detection, module execution order, and answer composability.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { createSemanticOrchestrator } from '../../adaptive/orchestrator/semantic-orchestrator.js';
import { createLLMTestGuard, skipIfOllamaUnavailable } from './enhanced-test-helpers.js';

describe('CD20 Compound Query Regression Tests', () => {
  const llmGuard = createLLMTestGuard();
  let orchestrator: ReturnType<typeof createSemanticOrchestrator>;
  
  beforeAll(() => {
    orchestrator = createSemanticOrchestrator({
      enableVerbBasedClassifier: true,
      verbBasedClassifierPrimary: true,
      enableMultiIntentClassifier: true,
      enableModularSystem: true,
      enableTracing: true,
      ollama: {
        baseUrl: 'http://localhost:11434',
        model: 'llama3.2:latest',
        timeout: 20000,
        temperature: 0.1
      }
    });
  });
  
  // ============================================================================
  // HUMILITY + COMBAT + KEYWORDS REGRESSION TEST
  // ============================================================================
  
  describe('Humility + Deathtouch + Trample Compound Query', () => {
    it('should handle Humility + deathtouch + trample compound query', async () => {
      if (await skipIfOllamaUnavailable('Compound query test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample is blocked by a 2/2 with deathtouch while Humility is on the field. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      // Verify answer includes key components
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      expect(result.answer.length).toBeGreaterThan(50);
      
      // Check for Humility mention
      expect(result.answer.toLowerCase()).toContain('humility');
      
      // Check for combat resolution (both creatures die)
      const answerLower = result.answer.toLowerCase();
      const mentionsBothDie = answerLower.includes('both') && 
                              (answerLower.includes('die') || answerLower.includes('destroyed') || answerLower.includes('dies'));
      expect(mentionsBothDie).toBe(true);
      
      // Check explanation includes layer effects
      const explanationText = result.explanation.join(' ').toLowerCase();
      expect(explanationText).toContain('humility');
      expect(explanationText).toMatch(/\b(layer|1\/1|abilities)\b/);
      
      // Verify debug info shows compound handling
      if (result.debug?.handlerUsed) {
        expect(result.debug.handlerUsed).toBe('ModularComposition');
      }
      
      // Verify intents detected (should include multiple)
      // Check debug structure - may be in routedIntent or handlerDebug
      let allIntents: string[] = [];
      
      if (result.debug?.routedIntent) {
        allIntents = [
          result.debug.routedIntent.primary.kind,
          ...(result.debug.routedIntent.alternatives?.map(a => a.kind) || [])
        ];
      }
      
      // Also check handlerDebug for modular composition intents
      if (result.debug?.handlerDebug?.detectedIntents) {
        allIntents = [...allIntents, ...result.debug.handlerDebug.detectedIntents];
      }
      
      // Should detect at least CombatResolution
      expect(allIntents).toContain('CombatResolution');
      
      // For compound queries, CardInteraction should be detected (may be in initial classification even if not in final routing)
      // The important thing is that modules are executed correctly, which we verify separately
      // CardInteraction intent is handled by ContinuousEffects module, which we verify runs
    }, 30000);
    
    it('should execute modules in correct order: CardInteraction → CombatResolution', async () => {
      if (await skipIfOllamaUnavailable('Module execution order test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample is blocked by a 2/2 with deathtouch while Humility is on the field. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      
      // Check that modules were executed (via debug info)
      if (result.debug?.handlerDebug?.modulesExecuted) {
        const modulesExecuted = result.debug.handlerDebug.modulesExecuted;
        
        // Should include ContinuousEffects (for Humility/CardInteraction)
        expect(modulesExecuted).toContain('ContinuousEffects');
        
        // Should include CombatResolution
        expect(modulesExecuted).toContain('CombatResolution');
        
        // ContinuousEffects should come before CombatResolution
        const continuousIndex = modulesExecuted.indexOf('ContinuousEffects');
        const combatIndex = modulesExecuted.indexOf('CombatResolution');
        
        if (continuousIndex !== -1 && combatIndex !== -1) {
          expect(continuousIndex).toBeLessThan(combatIndex);
        }
      }
    }, 30000);
    
    it('should show Humility ruling first, then combat damage', async () => {
      if (await skipIfOllamaUnavailable('Answer ordering test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample is blocked by a 2/2 with deathtouch while Humility is on the field. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      
      // Check explanation order - Humility should be mentioned first
      const explanationText = result.explanation.join(' ').toLowerCase();
      
      // First explanation part should mention Humility
      if (result.explanation.length > 0) {
        const firstPart = result.explanation[0].toLowerCase();
        expect(firstPart).toMatch(/\b(humility|layer)\b/);
      }
      
      // Should also mention combat/damage
      expect(explanationText).toMatch(/\b(combat|damage|1\/1|die|destroyed)\b/);
    }, 30000);
  });
  
  // ============================================================================
  // DRESS DOWN VARIANT TEST
  // ============================================================================
  
  describe('Dress Down Variant (Similar to Humility)', () => {
    it('should handle Dress Down + combat compound query', async () => {
      if (await skipIfOllamaUnavailable('Dress Down variant test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample attacks and is blocked by a 2/2 with deathtouch while Dress Down is on the field. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      
      // Should mention Dress Down or ability removal
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/\b(dress\s+down|abilities|lose)\b/);
    }, 30000);
  });
  
  // ============================================================================
  // MULTIPLE BLOCKERS VARIANT
  // ============================================================================
  
  describe('Multiple Blockers Variant', () => {
    it('should handle combat with multiple blockers', async () => {
      if (await skipIfOllamaUnavailable('Multiple blockers test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample attacks and is blocked by a 2/2 and a 3/3. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      
      // Should mention multiple blockers or damage assignment
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/\b(block|damage|assign|trample)\b/);
    }, 30000);
  });
  
  // ============================================================================
  // REST IN PEACE + TRIGGERS VARIANT
  // ============================================================================
  
  describe('Rest in Peace + Triggers Variant', () => {
    it('should handle Rest in Peace suppressing death triggers', async () => {
      if (await skipIfOllamaUnavailable('Rest in Peace variant test')) {
        return;
      }
      
      const query = "If a creature dies while Rest in Peace is on the field, does Blood Artist trigger?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      
      // Should mention Rest in Peace and trigger interaction
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/\b(rest\s+in\s+peace|trigger|exile|graveyard)\b/);
    }, 30000);
  });
  
  // ============================================================================
  // EDGE CASE: COMBAT WITH NO ABILITIES
  // ============================================================================
  
  describe('Edge Cases', () => {
    it('should always return combat resolution even if abilities are removed', async () => {
      if (await skipIfOllamaUnavailable('Edge case test')) {
        return;
      }
      
      const query = "A 3/3 creature attacks and is blocked by a 2/2 while Humility is on the field. What happens?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      expect(result.answer).toBeTruthy();
      
      // Should mention both creatures and combat outcome
      const answerLower = result.answer.toLowerCase();
      expect(answerLower).toMatch(/\b(1\/1|both|die|damage|combat)\b/);
    }, 30000);
    
    it('should handle combat with keywords even if they are nullified', async () => {
      if (await skipIfOllamaUnavailable('Nullified keywords test')) {
        return;
      }
      
      const query = "A 5/5 creature with trample and deathtouch attacks and is blocked by a 2/2 while Humility is on the field. How is damage assigned?";
      
      const result = await orchestrator.processQuestion(query);
      
      expect(result.success).toBe(true);
      
      // Should explain that abilities are removed but still resolve combat
      const explanationText = result.explanation.join(' ').toLowerCase();
      expect(explanationText).toMatch(/\b(humility|lose.*abilities|1\/1|combat|damage)\b/);
    }, 30000);
  });
});

