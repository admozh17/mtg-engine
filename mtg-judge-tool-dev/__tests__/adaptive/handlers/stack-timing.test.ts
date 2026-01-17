/**
 * StackTiming Handler - Unit Tests
 * 
 * Tests stack mechanics, priority, fizzle rules,
 * and response timing.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { StackTimingHandler } from '../../../adaptive/handlers/example-handlers.js';
import { HandlerInput } from '../../../adaptive/core/types.js';
import { createAdaptiveRouter } from '../../../adaptive/core/adaptive-intent-router.js';

describe('StackTimingHandler', () => {
  let handler: StackTimingHandler;
  let router: ReturnType<typeof createAdaptiveRouter>;
  
  beforeEach(() => {
    handler = new StackTimingHandler();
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
    it('returns true for StackTiming intent', () => {
      expect(handler.canHandle('StackTiming')).toBe(true);
    });
    
    it('returns false for other intents', () => {
      expect(handler.canHandle('CombatResolution')).toBe(false);
      expect(handler.canHandle('CardInteraction')).toBe(false);
    });
  });
  
  // ==========================================================================
  // FIZZLE RULES
  // ==========================================================================
  
  describe('Fizzle Rules', () => {
    it('explains fizzle when target becomes illegal', async () => {
      const input = createInput('What happens if the target dies before my spell resolves?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/fizzle|counter|illegal/);
    });
    
    it('explains all targets illegal = countered', async () => {
      const input = createInput('If all targets are illegal when the spell resolves');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.citations.some(c => c.includes('608.2b'))).toBe(true);
    });
    
    it('explains partial target legality', async () => {
      const input = createInput('If some but not all targets are illegal');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
  });
  
  // ==========================================================================
  // SPLIT SECOND
  // ==========================================================================
  
  describe('Split Second', () => {
    it('explains split second prevents responses', async () => {
      const input = createInput('Can I respond to a split second spell?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/cannot|can't|no/);
    });
    
    it('explains mana abilities still work', async () => {
      const input = createInput('How does split second work?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/mana abilit/);
    });
    
    it('explains triggers still happen', async () => {
      const input = createInput('Do triggers still work with split second?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes split second citation', async () => {
      const input = createInput('Split second rules');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('702.60'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // PRIORITY
  // ==========================================================================
  
  describe('Priority', () => {
    it('explains priority passing', async () => {
      const input = createInput('When do I get priority to respond?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/priority/);
    });
    
    it('explains active player gets priority first', async () => {
      const input = createInput('Who gets priority first?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes priority citation', async () => {
      const input = createInput('Priority rules');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('117'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // STACK ORDER
  // ==========================================================================
  
  describe('Stack Order', () => {
    it('explains LIFO resolution', async () => {
      const input = createInput('Which spell resolves first on the stack?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
      expect(response.answer.toLowerCase()).toMatch(/last|first|lifo|top/);
    });
    
    it('includes stack citation', async () => {
      const input = createInput('Stack resolution order');
      const response = await handler.handle(input);
      
      expect(response.citations.some(c => c.includes('405'))).toBe(true);
    });
  });
  
  // ==========================================================================
  // RESPONSE TIMING
  // ==========================================================================
  
  describe('Response Timing', () => {
    it('explains responding to spells', async () => {
      const input = createInput('Can I cast Lightning Bolt in response to Giant Growth?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('explains responding to abilities', async () => {
      const input = createInput('Can I respond to an activated ability?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
  });
  
  // ==========================================================================
  // RESPONSE STRUCTURE
  // ==========================================================================
  
  describe('Response Structure', () => {
    it('returns success for timing questions', async () => {
      const input = createInput('When can I respond?');
      const response = await handler.handle(input);
      
      expect(response.success).toBe(true);
    });
    
    it('includes explanation steps', async () => {
      const input = createInput('Fizzle rules');
      const response = await handler.handle(input);
      
      expect(response.explanation).toBeInstanceOf(Array);
      expect(response.explanation.length).toBeGreaterThan(0);
    });
    
    it('includes CR citations', async () => {
      const input = createInput('Stack timing');
      const response = await handler.handle(input);
      
      expect(response.citations).toBeInstanceOf(Array);
      expect(response.citations.length).toBeGreaterThan(0);
    });
    
    it('includes debug info', async () => {
      const input = createInput('Stack test');
      const response = await handler.handle(input);
      
      expect(response.debug).toBeDefined();
      expect(response.debug?.handlerName).toBe('StackTimingHandler');
    });
  });
});
