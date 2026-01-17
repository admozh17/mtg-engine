/**
 * CombatResolution Handler - Unit Tests
 * 
 * Tests combat damage calculation, keyword interactions,
 * and state-based actions in combat.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { CombatResolutionHandler } from '../../../adaptive/handlers/example-handlers.js';
import { HandlerInput } from '../../../adaptive/core/types.js';
import { createAdaptiveRouter } from '../../../adaptive/core/adaptive-intent-router.js';

describe('CombatResolutionHandler', () => {
  let handler: CombatResolutionHandler;
  let router: ReturnType<typeof createAdaptiveRouter>;
  
  beforeEach(() => {
    handler = new CombatResolutionHandler();
    router = createAdaptiveRouter();
  });
  
  const createInput = (question: string): HandlerInput => {
    const routedIntent = router.route(question);
    return {
      routedIntent,
      questionText: question,
      userProfile: undefined,
      allowLLMFallback: false,
      requestId: 'test_' + Date.now()
    };
  };
  
  // ==========================================================================
  // CANHANDLE
  // ==========================================================================
  
  describe('canHandle', () => {
    it('returns true for CombatResolution intent', () => {
      expect(handler.canHandle('CombatResolution')).toBe(true);
    });
    
    it('returns false for other intents', () => {
      expect(handler.canHandle('CardInteraction')).toBe(false);
      expect(handler.canHandle('KeywordRules')).toBe(false);
    });
  });
  
  // ==========================================================================
  // BASIC COMBAT
  // ==========================================================================
  
  describe('Basic Combat', () => {
    it('calculates mutual kill scenario', async () => {
      const input = createInput('A 3/3 blocks a 3/3');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/die|destroy|kill/);
    });
    
    it('calculates attacker survives', async () => {
      const input = createInput('A 5/5 blocks a 2/2');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // The 5/5 should survive
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('calculates blocker survives', async () => {
      const input = createInput('A 2/6 blocks a 3/3');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('handles unblocked attacker', async () => {
      const input = createInput('A 4/4 attacks and is not blocked');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer).toMatch(/4 damage|player/i);
    });
  });
  
  // ==========================================================================
  // FIRST STRIKE
  // ==========================================================================
  
  describe('First Strike Combat', () => {
    it('calculates first strike advantage', async () => {
      const input = createInput('A 3/3 with first strike blocks a 4/4');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // First striker kills 4/4 before it deals damage
      expect(response.citations.some(c => c.includes('510'))).toBe(true);
    });
    
    it('handles first strike vs first strike', async () => {
      const input = createInput('A 2/2 first strike attacks a 3/3 first strike');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes first strike citation', async () => {
      const input = createInput('First strike creature in combat');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // DOUBLE STRIKE
  // ==========================================================================
  
  describe('Double Strike Combat', () => {
    it('calculates double strike damage', async () => {
      const input = createInput('How much damage does a 4/4 double strike deal?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer).toMatch(/8|twice|both/i);
    });
    
    it('handles double strike blocking', async () => {
      const input = createInput('A 3/3 double strike blocks a 5/5');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
  });
  
  // ==========================================================================
  // DEATHTOUCH
  // ==========================================================================
  
  describe('Deathtouch Combat', () => {
    it('calculates deathtouch lethal', async () => {
      const input = createInput('A 1/1 deathtouch blocks a 10/10');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // 1/1 deathtouch kills the 10/10
      expect(response.answer.toLowerCase()).toMatch(/die|destroy|kill/);
    });
    
    it('handles deathtouch + indestructible', async () => {
      const input = createInput('A 1/1 deathtouch blocks a 5/5 indestructible');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // Indestructible survives deathtouch
      expect(response.answer.toLowerCase()).toMatch(/indestructible|not destroy/);
    });
    
    it('includes deathtouch citation', async () => {
      const input = createInput('Deathtouch creature deals damage');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702.2'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // TRAMPLE
  // ==========================================================================
  
  describe('Trample Combat', () => {
    it('calculates trample overflow', async () => {
      const input = createInput('A 6/6 trample attacks and is blocked by a 2/2');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // 4 damage tramples through
      expect(response.answer).toMatch(/4|trample|excess/i);
    });
    
    it('handles deathtouch + trample combo', async () => {
      const input = createInput('A 5/5 trample deathtouch is blocked by a 4/4');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      // Only 1 damage needed, 4 tramples through
      expect(response.answer).toMatch(/4|trample/i);
    });
    
    it('includes trample citation', async () => {
      const input = createInput('Trample damage calculation');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702.19'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // LIFELINK
  // ==========================================================================
  
  describe('Lifelink Combat', () => {
    it('calculates lifelink gain', async () => {
      const input = createInput('A 4/4 lifelink attacks unblocked');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer).toMatch(/4 life|gain/i);
    });
    
    it('handles lifelink with first strike', async () => {
      const input = createInput('A 3/3 lifelink first strike in combat');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes lifelink citation', async () => {
      const input = createInput('Lifelink damage');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702.15'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // INDESTRUCTIBLE
  // ==========================================================================
  
  describe('Indestructible Combat', () => {
    it('handles indestructible surviving combat', async () => {
      const input = createInput('A 2/2 indestructible blocks a 10/10');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/indestructible|survive/);
    });
    
    it('includes indestructible citation', async () => {
      const input = createInput('Indestructible creature in combat');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702.12'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // RESPONSE STRUCTURE
  // ==========================================================================
  
  describe('Response Structure', () => {
    it('returns success for valid combat', async () => {
      const input = createInput('A 3/3 blocks a 2/2');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes explanation steps', async () => {
      const input = createInput('A 5/5 trample attacks');
      const response = await handler.handle(input);
      
      expect(response.explanation).toBeInstanceOf(Array);
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('includes CR citations', async () => {
      const input = createInput('Combat damage calculation');
      const response = await handler.handle(input);
      
      expect(response.citations).toBeInstanceOf(Array);
      expect(response.citations.some(c => c.includes('CR'))).toBe(true);
    });
    
    it('sets high confidence for clear scenarios', async () => {
      const input = createInput('A 5/5 blocks a 3/3');
      const response = await handler.handle(input);
      
      expect(response.confidence).toBeGreaterThan(0.8);
    });
    
    it('includes debug info', async () => {
      const input = createInput('Combat test');
      const response = await handler.handle(input);
      
      expect(response.debug).toBeDefined();
      expect(response.debug?.handlerName).toBe('CombatResolutionHandler');
    });
  });
  
  // ==========================================================================
  // EDGE CASES
  // ==========================================================================
  
  describe('Edge Cases', () => {
    it('handles 0 power creatures', async () => {
      const input = createInput('A 0/4 blocks a 3/3');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('handles very large creatures', async () => {
      const input = createInput('A 100/100 blocks a 1/1 deathtouch');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('handles no P/T provided gracefully', async () => {
      const input = createInput('What happens in combat?');
      const response = await handler.handle(input);
      
      // Should either provide generic answer or indicate need for more info
      expect(response).toBeDefined();
    });
  });
});
